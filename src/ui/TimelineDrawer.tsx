import { useEffect, useMemo, useState } from 'react';
import { EVENT_LABELS } from '../domain/events';
import type { SessionEvent } from '../domain/events';
import type { Delegation } from '../domain/types';
import { describeEvent } from './describeEvent';

interface Props {
  open: boolean;
  onClose: () => void;
  events: SessionEvent[];
  index: Map<string, Delegation>;
  onUndoTo: (keep: number) => void;
}

/** 时间轴里最常翻的几类事件，给主席一个快速过滤 */
const FILTERS: Array<{ id: string; label: string; match: (e: SessionEvent) => boolean }> = [
  { id: 'all', label: '全部', match: () => true },
  { id: 'speech', label: '发言 / 计时', match: (e) => e.kind.startsWith('gsl/') || e.kind.startsWith('timer/') || e.kind.startsWith('yield/') || e.kind.startsWith('caucus/') },
  { id: 'motion', label: '动议 / 表决', match: (e) => e.kind.startsWith('motion/') || e.kind.startsWith('vote/') },
  { id: 'doc', label: '文件', match: (e) => e.kind.startsWith('doc/') },
  { id: 'roll', label: '点名', match: (e) => e.kind.startsWith('rollcall/') },
];

function hhmmss(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * 操作时间轴。
 *
 * 事件本身就存着，这里不产生任何新状态；它的价值是让主席看得见
 * 「刚才那一下到底记成什么了」，并且能从任意一点把事件流截回去。
 */
export function TimelineDrawer({ open, onClose, events, index, onUndoTo }: Props) {
  const [filter, setFilter] = useState('all');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) setConfirmId(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0];
  const rows = useMemo(() => {
    const list = events.map((ev, i) => ({ ev, i })).filter(({ ev }) => f.match(ev));
    return list.reverse();
  }, [events, f]);

  if (!open) return null;

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal tl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>操作时间轴</h2>
          <span className="en">Event log</span>
          <span className="spacer" />
          <span className="pill">{events.length} 条</span>
          <button className="ghost sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="tl-filters">
          {FILTERS.map((x) => (
            <button
              key={x.id}
              className={`pill pill-btn ${filter === x.id ? 'info on' : ''}`}
              onClick={() => setFilter(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>

        <div className="modal-body tl-body">
          {rows.length === 0 && <div className="empty">本场次还没有记录</div>}
          {rows.map(({ ev, i }) => {
            const confirm = confirmId === ev.key;
            return (
              <div className="tl-row" key={ev.key}>
                <span className="tl-time num">{hhmmss(ev.ts)}</span>
                <span className="tl-kind">{EVENT_LABELS[ev.kind] ?? ev.kind}</span>
                <span className="tl-desc" title={describeEvent(ev, index)}>
                  {describeEvent(ev, index)}
                </span>
                <span style={{ flex: 1 }} />
                {confirm ? (
                  <span className="tl-confirm">
                    <span>回退到这一步之前？</span>
                    <button
                      className="sm danger"
                      onClick={() => {
                        onUndoTo(i);
                        setConfirmId(null);
                        onClose();
                      }}
                    >
                      确认回退
                    </button>
                    <button className="sm ghost" onClick={() => setConfirmId(null)}>
                      取消
                    </button>
                  </span>
                ) : (
                  <button
                    className="sm ghost tl-undo"
                    disabled={i === 0}
                    title="把这一步及之后的所有操作一起撤销"
                    onClick={() => setConfirmId(ev.key)}
                  >
                    回退到此
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="modal-foot">
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>
            每一次操作都是一条不可变事件。「回退到此」= 截断这条之前的所有事件后重放，界面会立刻回到那一刻的状态。
          </span>
        </div>
      </div>
    </div>
  );
}
