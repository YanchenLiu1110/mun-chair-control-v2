import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeQuorum } from '../domain/derive';
import { getRuleset } from '../domain/rulesets';
import type { AttendanceStatus, VoteMode, YieldTarget } from '../domain/types';
import { tallyVote } from '../domain/voting';
import { setPickerIntent, useSession } from '../store/sessionStore';
import { AgendaModal } from './AgendaModal';
import { BlocMap } from './BlocMap';
import { CaucusPanel } from './CaucusPanel';
import { ChairScript } from './ChairScript';
import { describeEvent } from './describeEvent';
import { DocumentsPanel } from './DocumentsPanel';
import { GslPanel } from './GslPanel';
import { MinutesModal } from './MinutesModal';
import { MotionsPanel } from './MotionsPanel';
import { PostMortemModal } from './PostMortem';
import { RadarPanel } from './RadarPanel';
import { RollCallPanel } from './RollCallPanel';
import { StagePanel } from './StagePanel';
import { TimelineDrawer } from './TimelineDrawer';
import { useMediaQuery } from './useMediaQuery';
import { VoteBoard } from './VoteBoard';

const PHASE_LABEL: Record<string, string> = {
  idle: '未开场',
  rollcall: '点名中',
  agenda: '设定议题',
  debate: '正式辩论',
  moderated: '有主持磋商',
  unmoderated: '自由磋商',
  voting: '投票程序',
  closed: '已休会',
};

type Tab = 'roster' | 'gsl' | 'motions' | 'docs';

export function ChairConsole() {
  const {
    committee,
    sessions,
    activeSessionId,
    state,
    events,
    append,
    undoTo,
    exportJson,
    startSession,
    closeSession,
    backToPicker,
    openVote,
    closeVote,
  } = useSession();

  const [tab, setTab] = useState<Tab>('gsl');
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [agendaOpen, setAgendaOpen] = useState(false);
  const [blocOpen, setBlocOpen] = useState(false);
  const [pmOpen, setPmOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [notice, setNotice] = useState('');

  /** 宽屏才渲染雷达整栏：它是 grid item，用 CSS 隐藏会留下空行 */
  const showRadar = useMediaQuery('(min-width: 1401px)');
  /** 窄屏（≤1100px）左侧点名栏被收进标签页；宽屏时它常驻左边，标签页里就不再重复一遍 */
  const rollcallInTab = useMediaQuery('(max-width: 1100px)');

  const index = useMemo(
    () => new Map((committee?.delegations ?? []).map((d) => [d.id, d])),
    [committee],
  );

  const ruleset = getRuleset(committee?.rulesetId ?? 'ga');

  const quorum = useMemo(() => {
    if (!state || !committee) return null;
    return computeQuorum(state, committee.delegations, ruleset);
  }, [state, committee, ruleset]);

  const tally = useMemo(() => {
    if (!state?.activeVote || !committee) return null;
    return tallyVote(state.activeVote, committee.delegations);
  }, [state, committee]);

  const lastEvent = events.length > 0 ? events[events.length - 1] : null;

  /* 轻量提示条：有些操作（撤销、导出）必须有反馈，否则主席点了不知道有没有生效 */
  const noticeTimer = useRef<number | null>(null);
  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2600);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const openProjection = useCallback(() => {
    const url = `${window.location.pathname}?view=projection`;
    const w = window.open(url, 'mun-projection', 'width=1440,height=900');
    if (!w) flash('浏览器拦截了弹窗 —— 请允许本页弹出窗口后重试');
  }, [flash]);

  const handleExport = useCallback(async () => {
    const json = await exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mun-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    flash('已导出 JSON 备份');
  }, [exportJson, flash]);

  const handleUndo = useCallback(async () => {
    if (!lastEvent) return;
    await undoTo(events.length - 1);
    flash(`已撤销：${describeEvent(lastEvent, index)}`);
  }, [undoTo, events.length, lastEvent, index, flash]);

  const handleClose = useCallback(async () => {
    if (
      !window.confirm(
        '宣布休会？本场次将标记为「已结束」，三个计时器会一起停掉。\n\n休会不是删除：之后仍可在会期列表里重新打开，也可以用「撤销」退回来。',
      )
    )
      return;
    await closeSession();
  }, [closeSession]);

  const handleBack = useCallback(
    async (intent?: 'roster') => {
      // 点名表的「＋ 补入代表」与顶栏「名册设置」都落到会期列表页，
      // 那页默认展开名册编辑器（见 SetupScreen 的 viaQuery）
      if (intent === 'roster') setPickerIntent('roster');
      else setPickerIntent(null);
      if (state && state.phase !== 'closed' && !intent) {
        if (!window.confirm('本场次还没有休会，确定离开主席台？\n\n操作已实时保存，随时可以回来继续。')) return;
      }
      await backToPicker();
    },
    [backToPicker, state],
  );

  /* ---------------- 键盘快捷键：高频操作不用去点按钮 ---------------- */
  const actionRef = useRef<{ advance: () => void; undo: () => void }>({ advance: () => {}, undo: () => {} });
  actionRef.current = {
    advance: () => {
      const nextId = state?.gsl.order[state.gsl.currentIndex + 1];
      if (!nextId) return;
      void append('gsl/advance', { durationSec: ruleset.defaultSpeechSec, delegationId: nextId });
    },
    undo: () => void handleUndo(),
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable);
      if (typing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        actionRef.current.undo();
        return;
      }
      // 空格 / 回车：下一位发言。会场里最常用的一步。
      if (e.key === ' ' || e.key === 'Enter') {
        if (el?.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        actionRef.current.advance();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!committee || !state || !quorum) return null;

  const session = sessions.find((s) => s.id === activeSessionId);
  const pendingMotions = state.motions.filter((m) => m.status === 'pending').length;
  /** 还没点过名的代表数 —— 窄屏时点名栏收进了标签页，得让主席看得见 */
  const unmarkedCount = committee.delegations.filter((d) => state.attendance[d.id] === undefined).length;

  const markAll = (status: AttendanceStatus) =>
    append('rollcall/markAll', { status, delegationIds: committee.delegations.map((d) => d.id) });

  const nextSpeakerId = state.gsl.order[state.gsl.currentIndex + 1];

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand" title={`${committee.nameZh} ${committee.nameEn}`}>
          {committee.nameZh}
          <span>{committee.nameEn}</span>
        </span>
        <span className="pill">{session?.label ?? '—'}</span>
        <span className={`pill ${state.phase === 'closed' ? '' : 'info'}`}>
          {PHASE_LABEL[state.phase] ?? state.phase}
        </span>
        <button className="pill pill-btn" onClick={() => setAgendaOpen(true)} title="设定或修改本场议题">
          {state.agenda ? `议题 · ${state.agenda.topicZh}` : '＋ 设定议题'}
        </button>
        <span className={`pill ${quorum.quorumMet ? 'ok' : 'bad'}`}>
          法定 {quorum.quorum} · 出席 {quorum.present}/{quorum.total} ·{' '}
          {quorum.quorumMet ? '已达成' : '未达成'}
        </span>

        <span className="spacer" />

        <button onClick={openProjection} title="打开只读的大屏镜像窗口">
          投影视图
        </button>
        <button className={blocOpen ? 'primary' : ''} onClick={() => setBlocOpen((v) => !v)}>
          阵营图谱
        </button>
        <button onClick={() => setMinutesOpen(true)}>会议纪要</button>
        <button onClick={() => setPmOpen(true)}>会后复盘</button>
        <button onClick={() => void handleExport()} title="把委员会、会期与全部事件导出成 JSON 备份">
          导出备份
        </button>
        <button onClick={() => void handleBack('roster')} title="回到会期列表，可以调整名册、查看历史会期或重置系统">
          名册设置
        </button>
        <span className="topbar-divider" />
        <button onClick={() => void handleBack()} title="回到会期列表（数据已自动保存）">
          会期列表
        </button>
        {state.phase === 'closed' ? (
          <button className="primary" onClick={() => void startSession()}>
            新会期
          </button>
        ) : (
          <button className="danger" onClick={() => void handleClose()} title="宣布休会，结束本场次">
            休会
          </button>
        )}
      </header>

      <div className="consolebar">
        <button className="sm" onClick={() => setTimelineOpen(true)} title="查看本场次的全部操作记录">
          时间轴
          <span className="num">{events.length}</span>
        </button>
        <button
          className="sm"
          disabled={!lastEvent}
          onClick={() => void handleUndo()}
          title={lastEvent ? `撤销：${describeEvent(lastEvent, index)}（⌘Z）` : '没有可撤销的操作'}
        >
          撤销一步
        </button>
        <span className="undo-hint" title={lastEvent ? describeEvent(lastEvent, index) : undefined}>
          {lastEvent ? `上一步 · ${describeEvent(lastEvent, index)}` : '还没有任何操作'}
        </span>
        <span style={{ flex: 1 }} />
        {notice && <span className="notice">{notice}</span>}
        <span className="kbd-hint">
          <kbd>空格</kbd> 下一位发言 · <kbd>Ctrl/⌘ + Z</kbd> 撤销
        </span>
      </div>

      {blocOpen ? (
        <BlocMap state={state} delegations={committee.delegations} index={index} />
      ) : (
        <main className="console">
          <RollCallPanel
            delegations={committee.delegations}
            attendance={state.attendance}
            quorum={quorum}
            onMark={(id, status) => void append('rollcall/marked', { delegationId: id, status })}
            onMarkAll={(status) => void markAll(status)}
            onReset={() => void append('rollcall/reset', {})}
            onAddDelegate={() => void handleBack('roster')}
          />

          <div className="center-col">
            {state.activeVote && tally ? (
              <VoteBoard
                vote={state.activeVote}
                delegations={committee.delegations}
                tally={tally}
                attendance={state.attendance}
                onCast={(delegationId, choice) => void append('vote/cast', { delegationId, choice })}
                onUncast={(delegationId) => void append('vote/uncast', { delegationId })}
                onMode={(mode: VoteMode) => void append('vote/mode', { mode })}
                onClose={() => void closeVote()}
                onAbort={() => void append('vote/abort', {})}
              />
            ) : state.moderation.kind ? (
              <CaucusPanel
                moderation={state.moderation}
                delegations={committee.delegations}
                index={index}
                warningSec={ruleset.warningSec}
                onNext={() =>
                  void append('caucus/next', {
                    delegationId: state.moderation.queue[0],
                    perSpeakerSec: state.moderation.perSpeakerSec,
                  })
                }
                onEnqueue={(id) => void append('caucus/enqueue', { delegationId: id })}
                onDequeue={(id) => void append('caucus/dequeue', { delegationId: id })}
                onClose={() => void append('caucus/close', {})}
                onPause={(target) => void append('timer/pause', { target })}
                onResume={(target) => void append('timer/resume', { target })}
                onExtend={(target, addSec) => void append('timer/extend', { target, addSec })}
                onExpire={(target) => void append('timer/expire', { target })}
              />
            ) : (
              <StagePanel
                state={state}
                index={index}
                delegations={committee.delegations}
                ruleset={ruleset}
                quorum={quorum}
                nextSpeaker={nextSpeakerId ? (index.get(nextSpeakerId) ?? null) : null}
                onStart={(durationSec) =>
                  void append('timer/start', { durationSec, speakerId: state.floor.speakingId })
                }
                onPause={() => void append('timer/pause', {})}
                onResume={() => void append('timer/resume', {})}
                onReset={() => void append('timer/reset', {})}
                onExtend={(addSec) => void append('timer/extend', { addSec })}
                onExpire={() => void append('timer/expire', {})}
                onYield={(target: YieldTarget, toDelegationId?: string) =>
                  void append('yield/set', { target, toDelegationId })
                }
              />
            )}
            <ChairScript state={state} quorum={quorum} warningSec={ruleset.warningSec} />
          </div>

          <div className="right-col">
            <div className="tabbar">
              <button className={tab === 'gsl' ? 'on' : ''} onClick={() => setTab('gsl')}>
                名单
                <span className="tab-num">{state.gsl.order.length}</span>
              </button>
              <button className={tab === 'motions' ? 'on' : ''} onClick={() => setTab('motions')}>
                动议
                {pendingMotions > 0 && <span className="tab-num hot">{pendingMotions}</span>}
              </button>
              <button className={tab === 'docs' ? 'on' : ''} onClick={() => setTab('docs')}>
                文件
                <span className="tab-num">{state.documents.length}</span>
              </button>
              {rollcallInTab && (
                <button
                  className={tab === 'roster' ? 'on' : ''}
                  onClick={() => setTab('roster')}
                  title="点名与出席情况"
                >
                  点名
                  {unmarkedCount > 0 && <span className="tab-num hot">{unmarkedCount}</span>}
                </button>
              )}
            </div>

            {tab === 'roster' && (
              <div className="scroll-pane">
                <RollCallPanel
                  embedded
                  delegations={committee.delegations}
                  attendance={state.attendance}
                  quorum={quorum}
                  onMark={(id, status) => void append('rollcall/marked', { delegationId: id, status })}
                  onMarkAll={(status) => void markAll(status)}
                  onReset={() => void append('rollcall/reset', {})}
                  onAddDelegate={() => void handleBack('roster')}
                />
              </div>
            )}

            {tab === 'gsl' && (
              <GslPanel
                delegations={committee.delegations}
                index={index}
                gsl={state.gsl}
                currentSpeaker={state.floor.speakingId}
                attendance={state.attendance}
                defaultSec={ruleset.defaultSpeechSec}
                events={events}
                locked={state.phase === 'closed'}
                onAdd={(id) => void append('gsl/add', { delegationId: id })}
                onRemove={(id) => void append('gsl/remove', { delegationId: id })}
                onMove={(from, to) => void append('gsl/move', { from, to })}
                onClear={() => void append('gsl/clear', {})}
                onAdvance={(durationSec) =>
                  void append('gsl/advance', {
                    durationSec,
                    delegationId: state.gsl.order[state.gsl.currentIndex + 1],
                  })
                }
              />
            )}

            {tab === 'motions' && (
              <MotionsPanel
                motions={state.motions}
                delegations={committee.delegations}
                index={index}
                ruleset={ruleset}
                activeVote={state.activeVote}
                caucusOpen={state.moderation.kind !== null}
                onPropose={(p) => void append('motion/propose', p)}
                onStatus={(motionId, status) => void append('motion/status', { motionId, status })}
                onOpenVote={(motion, mode) =>
                  void openVote({
                    subjectKind: 'motion',
                    subjectId: motion.id,
                    titleZh: `${motion.typeNameZh}${motion.topicZh ? ` · ${motion.topicZh}` : ''}`,
                    mode,
                  })
                }
                onOpenCaucus={(m) =>
                  void append('caucus/open', {
                    kind: m.typeId === 'unmoderated_caucus' ? 'unmoderated' : 'moderated',
                    topicZh: m.topicZh,
                    totalSec: m.totalSec || 600,
                    perSpeakerSec: m.perSpeakerSec || 60,
                  })
                }
              />
            )}

            {tab === 'docs' && (
              <DocumentsPanel
                documents={state.documents}
                delegations={committee.delegations}
                index={index}
                activeVote={state.activeVote}
                onRegister={(p) => void append('doc/register', p)}
                onRole={(docId, delegationId, role, action) =>
                  void append('doc/role', { docId, delegationId, role, action })
                }
                onPromote={(docId) => void append('doc/promote', { docId })}
                onStatus={(docId, status) => void append('doc/status', { docId, status })}
                onOpenVote={(doc, mode) =>
                  void openVote({
                    subjectKind: 'document',
                    subjectId: doc.id,
                    titleZh: `${doc.code} ${doc.titleZh}`,
                    mode,
                  })
                }
              />
            )}
          </div>

          {showRadar && (
            <RadarPanel
              delegations={committee.delegations}
              index={index}
              events={events}
              gslOrder={state.gsl.order}
              onAddToGsl={(id) => void append('gsl/add', { delegationId: id })}
            />
          )}
        </main>
      )}

      <MinutesModal
        open={minutesOpen}
        onClose={() => setMinutesOpen(false)}
        committee={committee}
        session={session ?? null}
        ruleset={ruleset}
        state={state}
        events={events}
      />

      <AgendaModal
        open={agendaOpen}
        initial={state.agenda}
        onClose={() => setAgendaOpen(false)}
        onSave={(topicZh, topicEn) => void append('agenda/set', { topicZh, topicEn })}
      />

      <PostMortemModal
        open={pmOpen}
        onClose={() => setPmOpen(false)}
        committee={committee}
        session={session ?? null}
        state={state}
        events={events}
      />

      <TimelineDrawer
        open={timelineOpen}
        onClose={() => setTimelineOpen(false)}
        events={events}
        index={index}
        onUndoTo={(keep) => void undoTo(keep)}
      />
    </div>
  );
}
