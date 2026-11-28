import { useMemo, useState } from 'react';
import type { AttendanceStatus, Delegation, VoteChoice, VoteMode, VoteRecord } from '../domain/types';
import { VOTE_CHOICE_SHORT, VOTE_MODE_LABEL, type VoteTally } from '../domain/voting';

interface Props {
  vote: VoteRecord;
  delegations: Delegation[];
  tally: VoteTally;
  attendance: Record<string, AttendanceStatus>;
  onCast: (delegationId: string, choice: VoteChoice) => void;
  onUncast: (delegationId: string) => void;
  onMode: (mode: VoteMode) => void;
  onClose: () => void;
  onAbort: () => void;
}

const CHOICES: VoteChoice[] = ['yes', 'no', 'abstain', 'pass'];

const MODES: VoteMode[] = ['simple', 'two_thirds', 'veto'];

const MODE_SHORT: Record<VoteMode, string> = {
  simple: '简单多数',
  two_thirds: '三分之二',
  veto: '五常否决',
};

type Filter = 'all' | 'unvoted' | 'voted';

export function VoteBoard({
  vote,
  delegations,
  tally,
  attendance,
  onCast,
  onUncast,
  onMode,
  onClose,
  onAbort,
}: Props) {
  const decided = tally.cast > 0;
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const unvoted = delegations.length - tally.cast;

  /** 出席的代表排在前面：没出席的人不投票，混在一起只会让主席找错人 */
  const ordered = useMemo(() => {
    const rank = (d: Delegation) => (attendance[d.id] === 'absent' ? 2 : 1);
    return [...delegations].sort((a, b) => rank(a) - rank(b));
  }, [delegations, attendance]);

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return ordered.filter((d) => {
      const c = vote.ballots[d.id];
      if (filter === 'unvoted' && c) return false;
      if (filter === 'voted' && !c) return false;
      if (kw && !`${d.shortZh}${d.nameZh}${d.nameEn}`.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [ordered, vote.ballots, filter, q]);

  const handleClose = () => {
    if (!decided) {
      if (!window.confirm('还没有任何人投票就关闭表决？\n\n关闭后计票为 0 / 0，结果会是「未通过」。')) return;
    } else if (unvoted > 0) {
      if (
        !window.confirm(
          `还有 ${unvoted} 国没有投票，现在关闭并公布结果？\n\n已投票的 ${tally.cast} 国会参与计票。`,
        )
      )
        return;
    }
    onClose();
  };

  return (
    <section className="panel vote-board">
      <div className="panel-head">
        <h2>表决</h2>
        <span className="en">Voting</span>
        <span className="spacer" />
        <div className="mode-switch">
          {MODES.map((m) => (
            <button
              key={m}
              className={vote.mode === m ? 'on' : ''}
              onClick={() => onMode(m)}
              title={VOTE_MODE_LABEL[m]}
            >
              {MODE_SHORT[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="vote-subject">{vote.titleZh || '表决事项'}</div>

      <div className="tally-strip">
        <div className="tally-cell yes">
          <div className="k">赞成</div>
          <div className="v num">{tally.yes}</div>
        </div>
        <div className="tally-cell no">
          <div className="k">反对</div>
          <div className="v num">{tally.no}</div>
        </div>
        <div className="tally-cell abstain">
          <div className="k">弃权</div>
          <div className="v num">{tally.abstain}</div>
        </div>
        <div className="tally-cell pass">
          <div className="k">过</div>
          <div className="v num">{tally.pass}</div>
        </div>
        <div className="tally-cell meta">
          <div className="k">分母 / 通过线</div>
          <div className="v num">
            {tally.basis}
            <small> / {tally.threshold}</small>
          </div>
        </div>
        <div className="tally-verdict">
          {decided ? (
            <span className={`verdict ${tally.passed ? 'ok' : 'bad'}`}>
              {tally.passed ? '通过' : '未通过'}
            </span>
          ) : (
            <span className="verdict">待投票</span>
          )}
          {tally.vetoedBy.length > 0 && (
            <div className="veto-note">被否决：{tally.vetoedBy.map((d) => d.shortZh).join('、')}</div>
          )}
        </div>
      </div>

      <div className="vote-tools">
        <div className="rc-filters" style={{ padding: 0 }}>
          {(
            [
              ['all', `全部 ${delegations.length}`],
              ['unvoted', `未投 ${unvoted}`],
              ['voted', `已投 ${tally.cast}`],
            ] as Array<[Filter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`pill pill-btn ${filter === id ? 'info on' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="vote-search"
          placeholder="搜索国家…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="搜索国家"
        />
      </div>

      <div className="vote-grid">
        {shown.map((d) => {
          const c = vote.ballots[d.id];
          const absent = attendance[d.id] === 'absent';
          return (
            <div className={`vote-cell${c ? ` cast-${c}` : ''}${absent && !c ? ' is-absent' : ''}`} key={d.id}>
              <span className="flag">{d.flag}</span>
              <span className="nm" title={d.nameZh}>
                {d.shortZh}
              </span>
              {d.isP5 && <span className="p5">P5</span>}
              <span className="choices">
                {CHOICES.map((ch) => (
                  <button
                    key={ch}
                    className={c === ch ? `on on-${ch}` : ''}
                    // 再点一次已选的票 = 撤销这票（点错了不用整场重来）
                    onClick={() => (c === ch ? onUncast(d.id) : onCast(d.id, ch))}
                    title={
                      c === ch
                        ? '再点一次撤销这一票'
                        : ch === 'yes'
                          ? '赞成'
                          : ch === 'no'
                            ? '反对'
                            : ch === 'abstain'
                              ? '弃权'
                              : '过'
                    }
                  >
                    {VOTE_CHOICE_SHORT[ch]}
                  </button>
                ))}
              </span>
            </div>
          );
        })}
        {shown.length === 0 && <div className="empty">没有匹配的国家</div>}
      </div>

      <div className="panel-foot vote-foot">
        <span className="vote-meta">
          已投 <b className="num">{tally.cast}</b> / 出席 <b className="num">{vote.presentAtVote ?? '—'}</b>
          {unvoted > 0 && <span className="vote-pending"> · 还剩 {unvoted} 国</span>}
        </span>
        <span style={{ flex: 1 }} />
        <button onClick={onAbort} title="取消本次表决，回到上一阶段（表决对象不会被记为通过或否决）">
          取消表决
        </button>
        <button className="primary" onClick={handleClose}>
          关闭并公布结果
        </button>
      </div>
    </section>
  );
}
