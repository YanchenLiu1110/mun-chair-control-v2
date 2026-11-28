import { describe, expect, it } from 'vitest';
import { makeEvent } from '../domain/events';
import type { EventKind, EventPayloads, SessionEvent } from '../domain/events';
import { createInitialState, replay } from '../domain/reducer';
import { getRuleset } from '../domain/rulesets';
import { deriveScriptKey } from '../domain/script';
import { remainingNow } from '../domain/timer';
import type { SessionMeta } from '../domain/types';
import { tallyVote } from '../domain/voting';

/**
 * 事件流 + 折叠规则的回归测试。
 * 这里覆盖的都是「主席台上真点错一下就出事」的路径，
 * 重点：暂停/继续不能重置计时、撤销/回退必须精确、计票口径不能漂。
 */

const META: SessionMeta = {
  sessionId: 's-test',
  committeeId: 'c-test',
  committeeNameZh: '测试委员会',
  committeeNameEn: 'Test',
  rulesetId: 'ga',
  label: '第会期',
  ordinal: 1,
  status: 'idle',
};

let seq = 0;
function build(events: Array<[EventKind, EventPayloads[EventKind], number]>): SessionEvent[] {
  seq = 0;
  return events.map(([kind, payload, ts]) => {
    seq += 1;
    return makeEvent('s-test', seq, kind, payload, ts) as SessionEvent;
  });
}

function stateOf(events: SessionEvent[]) {
  return replay(createInitialState(META, getRuleset('ga').defaultSpeechSec), events);
}

describe('计时器：暂停 / 继续', () => {
  it('继续计时不会把剩余时间退回整轮时长', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['timer/start', { durationSec: 90, speakerId: 'd-china' }, 1_000],
      ]),
    );
    const afterStart = replay(s, [makeEvent('s-test', 3, 'timer/pause', {}, 11_000)]);
    // 跑了 10 秒后暂停
    expect(afterStart.floor.timer.status).toBe('paused');
    expect(remainingNow(afterStart.floor.timer, 60_000)).toBe(80_000);

    const resumed = replay(afterStart, [makeEvent('s-test', 4, 'timer/resume', {}, 60_000)]);
    expect(resumed.floor.timer.status).toBe('running');
    // 暂停期间不计时，从 80 秒继续跑
    expect(remainingNow(resumed.floor.timer, 60_000)).toBe(80_000);
    expect(remainingNow(resumed.floor.timer, 65_000)).toBe(75_000);
  });

  it('对已归零的计时器继续不会重新起跑', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['timer/start', { durationSec: 10, speakerId: 'd-china' }, 1_000],
        ['timer/expire', {}, 20_000],
      ]),
    );
    const resumed = replay(s, [makeEvent('s-test', 4, 'timer/resume', {}, 30_000)]);
    expect(resumed.floor.timer.remainingMs).toBe(0);
    expect(remainingNow(resumed.floor.timer, 30_000)).toBe(0);
  });

  it('加时在运行中会把基准点移到当下，读数不跳变', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['timer/start', { durationSec: 60, speakerId: 'd-china' }, 1_000],
      ]),
    );
    const extended = replay(s, [makeEvent('s-test', 3, 'timer/extend', { addSec: 30 }, 31_000)]);
    expect(remainingNow(extended.floor.timer, 31_000)).toBe(60_000);
    expect(extended.floor.timer.extendedMs).toBe(30_000);
  });
});

describe('主发言名单', () => {
  it('下一位发言会启动计时并推进 high light 下标', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['gsl/add', { delegationId: 'a' }, 2_000],
        ['gsl/add', { delegationId: 'b' }, 2_000],
        ['gsl/advance', { durationSec: 90, delegationId: 'a' }, 3_000],
      ]),
    );
    expect(s.gsl.currentIndex).toBe(0);
    expect(s.floor.speakingId).toBe('a');
    expect(s.floor.timer.status).toBe('running');
    expect(s.phase).toBe('debate');

    const next = replay(s, [makeEvent('s-test', 6, 'gsl/advance', { durationSec: 90, delegationId: 'b' }, 4_000)]);
    expect(next.gsl.currentIndex).toBe(1);
    expect(next.floor.speakingId).toBe('b');
  });

  it('同一代表不会被重复加入名单', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['gsl/add', { delegationId: 'a' }, 2_000],
        ['gsl/add', { delegationId: 'a' }, 2_000],
      ]),
    );
    expect(s.gsl.order).toEqual(['a']);
  });

  it('名单走完后再点下一位不会越界', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['gsl/add', { delegationId: 'a' }, 2_000],
        ['gsl/advance', { durationSec: 90, delegationId: 'a' }, 3_000],
        ['gsl/advance', { durationSec: 90 }, 4_000],
      ]),
    );
    expect(s.gsl.currentIndex).toBe(0);
  });
});

describe('表决', () => {
  function voteState(ballots: Record<string, 'yes' | 'no' | 'abstain' | 'pass'>, mode: 'simple' | 'two_thirds' | 'veto') {
    const evs = build([
      ['session/opened', { label: '第一会期' }, 1_000],
      ['vote/open', { subjectKind: 'document', subjectId: 'doc-1', titleZh: 'DR 1', mode, presentAtVote: 10 }, 2_000],
      ...Object.entries(ballots).map(
        ([id, choice], i) => ['vote/cast', { delegationId: id, choice }, 3_000 + i] as [EventKind, EventPayloads[EventKind], number],
      ),
    ]);
    return stateOf(evs);
  }

  const delegations = [
    { id: 'p5', isP5: true, nameZh: 'P5', nameEn: 'P5', shortZh: 'P5', flag: '' },
    { id: 'b', isP5: false, nameZh: 'B', nameEn: 'B', shortZh: 'B', flag: '' },
    { id: 'c', isP5: false, nameZh: 'C', nameEn: 'C', shortZh: 'C', flag: '' },
  ];

  it('弃权与「过」不进分母，简单多数按赞成>反对', () => {
    const s = voteState({ p5: 'yes', b: 'abstain', c: 'pass' }, 'simple');
    const t = tallyVote(s.activeVote!, delegations);
    expect([t.yes, t.no, t.abstain, t.pass]).toEqual([1, 0, 1, 1]);
    expect(t.basis).toBe(1);
    expect(t.passed).toBe(true);
  });

  it('三分之二按基数取整后比较', () => {
    const s = voteState({ p5: 'yes', b: 'yes', c: 'no' }, 'two_thirds');
    const t = tallyVote(s.activeVote!, delegations);
    expect(t.basis).toBe(3);
    expect(t.threshold).toBe(2); // ceil(3*2/3) = 2
    expect(t.passed).toBe(true);
  });

  it('五常否决只看常任理事国反对，P5 弃权不算否决', () => {
    const veto = tallyVote(voteState({ p5: 'no', b: 'yes', c: 'yes' }, 'veto').activeVote!, delegations);
    expect(veto.vetoedBy.map((d) => d.id)).toEqual(['p5']);
    expect(veto.passed).toBe(false);

    const abstain = tallyVote(voteState({ p5: 'abstain', b: 'yes', c: 'yes' }, 'veto').activeVote!, delegations);
    expect(abstain.vetoedBy).toEqual([]);
    expect(abstain.passed).toBe(true);
  });

  it('零票不进裁决为通过', () => {
    const t = tallyVote(voteState({}, 'simple').activeVote!, delegations);
    expect(t.basis).toBe(0);
    expect(t.passed).toBe(false);
  });

  it('可以撤销某一国的票', () => {
    const s0 = voteState({ p5: 'yes', b: 'yes' }, 'simple');
    const s1 = replay(s0, [makeEvent('s-test', 5, 'vote/uncast', { delegationId: 'p5' }, 9_000)]);
    expect(Object.keys(s1.activeVote!.ballots)).toEqual(['b']);
  });

  it('关闭表决会把结论与计票快照写进历史', () => {
    const s0 = voteState({ p5: 'yes', b: 'yes', c: 'no' }, 'simple');
    const closed = replay(s0, [
      makeEvent(
        's-test',
        6,
        'vote/close',
        { result: 'passed', vetoedBy: [], counts: { yes: 2, no: 1, abstain: 0, pass: 0 } },
        9_000,
      ),
    ]);
    expect(closed.activeVote).toBeNull();
    expect(closed.votes).toHaveLength(1);
    expect(closed.votes[0].result).toBe('passed');
    expect(closed.votes[0].counts).toEqual({ yes: 2, no: 1, abstain: 0, pass: 0 });
    expect(closed.phase).toBe('debate');
  });
});

describe('撤销 = 截断后重放', () => {
  it('回放到中间某一步的结果与当时完全一致', () => {
    const all = build([
      ['session/opened', { label: '第一会期' }, 1_000],
      ['rollcall/marked', { delegationId: 'a', status: 'present_voting' }, 2_000],
      ['gsl/add', { delegationId: 'a' }, 3_000],
      ['gsl/advance', { durationSec: 60, delegationId: 'a' }, 4_000],
      ['gsl/add', { delegationId: 'b' }, 5_000],
    ]);
    const atStep = (n: number) => stateOf(all.slice(0, n));
    expect(atStep(3).gsl.order).toEqual(['a']);
    expect(atStep(3).floor.speakingId).toBeNull();
    expect(atStep(5).gsl.order).toEqual(['a', 'b']);
    // 重放两次结果必须稳定（纯函数）
    expect(JSON.stringify(atStep(5))).toBe(JSON.stringify(atStep(5)));
  });
});

describe('提词器优先级', () => {
  it('磋商进行中不会被「刚通过的表决」台词盖掉', () => {
    const s = stateOf(
      build([
        ['session/opened', { label: '第一会期' }, 1_000],
        ['motion/propose', {
          typeId: 'moderated_caucus',
          typeNameZh: '有主持核心磋商',
          category: 'substantive',
          proposerId: 'a',
          topicZh: '能源',
          totalSec: 600,
          perSpeakerSec: 60,
          requiresVote: true,
          threshold: 'simple',
        }, 2_000],
        ['caucus/open', { kind: 'moderated', topicZh: '能源', totalSec: 600, perSpeakerSec: 60 }, 5_000],
      ]),
    );
    // 模拟「表决刚结束、磋商已开」的瞬间
    const withVote = {
      ...s,
      votes: [
        {
          id: 'v1',
          subjectKind: 'motion' as const,
          subjectId: 'm-1',
          titleZh: '有主持核心磋商',
          mode: 'simple' as const,
          ballots: {},
          openedAt: 3_000,
          closedAt: 4_500,
          result: 'passed' as const,
        },
      ],
    };
    expect(deriveScriptKey(withVote, null, 30, 6_000)).toBe('caucus_moderated');
  });

  it('表决进行中优先于任何结果播报', () => {
    const s = stateOf(build([['session/opened', { label: '第一会期' }, 1_000]]));
    const voting = {
      ...s,
      activeVote: {
        id: 'v2',
        subjectKind: 'document' as const,
        subjectId: 'doc-1',
        titleZh: 'DR 1',
        mode: 'simple' as const,
        ballots: {},
        openedAt: 2_000,
        presentAtVote: 10,
      },
    };
    expect(deriveScriptKey(voting, null, 30, 3_000)).toBe('voting_open');
  });
});
