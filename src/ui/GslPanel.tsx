import { useMemo, useState } from 'react';
import type { SessionEvent } from '../domain/events';
import type { AttendanceStatus, Delegation, GslState } from '../domain/types';

interface Props {
  delegations: Delegation[];
  index: Map<string, Delegation>;
  gsl: GslState;
  currentSpeaker: string | null;
  attendance: Record<string, AttendanceStatus>;
  defaultSec: number;
  events: SessionEvent[];
  /** 已休会：名单可以看、可以改，但不能再把代表叫上台 */
  locked?: boolean;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onClear: () => void;
  onAdvance: (durationSec: number) => void;
}

const PRESETS = [60, 90, 120];

type Pick = 'present' | 'silent' | 'all';

export function GslPanel({
  delegations,
  index,
  gsl,
  currentSpeaker,
  attendance,
  defaultSec,
  events,
  locked = false,
  onAdd,
  onRemove,
  onMove,
  onClear,
  onAdvance,
}: Props) {
  const [sec, setSec] = useState(defaultSec);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Pick>('present');

  /** 已发过言的代表：用于「从没发言的优先」筛选 */
  const spoke = useMemo(() => {
    const s = new Set<string>();
    for (const ev of events) {
      if (ev.kind === 'gsl/advance' && ev.payload.delegationId) s.add(ev.payload.delegationId);
      else if (ev.kind === 'caucus/next' && ev.payload.delegationId) s.add(ev.payload.delegationId);
      else if (ev.kind === 'yield/set' && ev.payload.toDelegationId) s.add(ev.payload.toDelegationId);
    }
    return s;
  }, [events]);

  const available = useMemo(() => {
    const inList = new Set(gsl.order);
    const kw = q.trim().toLowerCase();
    return delegations.filter((d) => {
      if (inList.has(d.id)) return false;
      if (kw && !(`${d.shortZh}${d.nameZh}${d.nameEn}`.toLowerCase().includes(kw))) return false;
      const st = attendance[d.id];
      const present = st === 'present' || st === 'present_voting';
      if (pick === 'present' && !present) return false;
      if (pick === 'silent' && spoke.has(d.id)) return false;
      return true;
    });
  }, [delegations, gsl.order, q, pick, attendance, spoke]);

  const atEnd = gsl.currentIndex + 1 >= gsl.order.length;
  const nextId = atEnd ? undefined : gsl.order[gsl.currentIndex + 1];
  const next = nextId ? index.get(nextId) : null;
  const remainingCount = gsl.order.length - Math.max(0, gsl.currentIndex + 1);

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>主发言名单</h2>
        <span className="en">GSL</span>
        <span className="spacer" />
        <span className="pill info">{gsl.order.length} 国</span>
        {gsl.order.length > 0 && (
          <button
            className="sm ghost"
            onClick={() => {
              if (window.confirm(`清空主发言名单？（${gsl.order.length} 国）之后可以撤销。`)) onClear();
            }}
          >
            清空
          </button>
        )}
      </div>

      <div className="gsl-picker">
        <div className="rc-filters" style={{ padding: 0 }}>
          {(
            [
              ['present', '出席中'],
              ['silent', '未发言'],
              ['all', '全部'],
            ] as Array<[Pick, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`pill pill-btn ${pick === id ? 'info on' : ''}`}
              onClick={() => setPick(id)}
              title={id === 'present' ? '只看已出席的代表' : id === 'silent' ? '只看本场还没发过言的' : '忽略出席与发言记录'}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="rc-tools" style={{ padding: '6px 0 0', borderBottom: 0 }}>
          <input
            placeholder="搜索并添加代表…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索代表"
          />
        </div>
        <div className="gsl-candidates">
          {available.length === 0 && (
            <span className="chip-empty">
              {pick === 'present' ? '没有更多出席中的代表（可切到「全部」）' : '没有可添加的代表'}
            </span>
          )}
          {available.slice(0, 40).map((d) => (
            <button key={d.id} className="cand" onClick={() => onAdd(d.id)} title={`加入 ${d.nameZh}`}>
              <span>{d.flag}</span>
              {d.shortZh}
              <span className="cand-plus">＋</span>
            </button>
          ))}
          {available.length > 40 && (
            <span className="chip-empty">还有 {available.length - 40} 个 —— 用搜索缩小范围</span>
          )}
        </div>
      </div>

      <div className="panel-body">
        {gsl.order.length === 0 && (
          <div className="empty">
            名单为空
            <br />
            点上方的代表名字直接加入
          </div>
        )}
        <div className="gsl-list">
          {gsl.order.map((id, i) => {
            const d = index.get(id);
            const isCurrent = id === currentSpeaker;
            const isDone = i < gsl.currentIndex;
            const isNext = i === gsl.currentIndex + 1;
            return (
              <div
                key={id}
                className={`gsl-row${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}${isNext ? ' next' : ''}`}
              >
                <span className="idx">{i + 1}</span>
                <span className="flag">{d?.flag ?? '🏳️'}</span>
                <span className="nm">
                  {d?.shortZh ?? id}
                  {isNext && !isCurrent && <span className="gsl-next-tag">下一位</span>}
                </span>
                <span className="acts">
                  <button disabled={i === 0} onClick={() => onMove(i, i - 1)} title="上移">
                    ↑
                  </button>
                  <button
                    disabled={i === gsl.order.length - 1}
                    onClick={() => onMove(i, i + 1)}
                    title="下移"
                  >
                    ↓
                  </button>
                  <button onClick={() => onRemove(id)} title="移出名单">
                    ×
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel-foot">
        <div className="dur-row" style={{ marginTop: 0 }}>
          <span className="lbl">本轮时长</span>
          <div className="presets">
            {PRESETS.map((p) => (
              <button key={p} className={`sm ${sec === p ? 'on' : ''}`} onClick={() => setSec(p)}>
                {p}s
              </button>
            ))}
          </div>
          <input
            className="num"
            type="number"
            min={10}
            max={1200}
            step={5}
            value={sec}
            onChange={(e) => setSec(Math.min(1200, Math.max(10, Number(e.target.value) || 10)))}
            aria-label="本轮发言时长（秒）"
          />
          <span className="unit dur-unit-full">秒 / 人</span>
          <span className="unit dur-unit-short">秒</span>
        </div>
        <button
          className="primary gsl-advance"
          style={{ width: '100%', marginTop: 8, padding: '9px 0' }}
          disabled={atEnd || locked}
          onClick={() => onAdvance(sec)}
          title="让名单下一位上台并自动开始计时（快捷键：空格）"
        >
          {locked
            ? '已休会 · 本场不再发言'
            : atEnd
              ? gsl.order.length === 0
                ? '名单为空'
                : '名单已讲完'
              : `${next?.flag ?? ''} ${next?.shortZh ?? '下一位'} 上台发言 · ${sec}s`}
        </button>
        {!atEnd && !locked && (
          <div className="gsl-foot-meta">
            后面还有 <b className="num">{remainingCount}</b> 位 · 空格键也能触发
          </div>
        )}
      </div>
    </section>
  );
}
