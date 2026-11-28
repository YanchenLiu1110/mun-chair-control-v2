import { useMemo, useState } from 'react';
import type { QuorumInfo } from '../domain/derive';
import type { AttendanceStatus, Delegation } from '../domain/types';

interface Props {
  delegations: Delegation[];
  attendance: Record<string, AttendanceStatus>;
  quorum: QuorumInfo;
  onMark: (id: string, status: AttendanceStatus) => void;
  onMarkAll: (status: AttendanceStatus) => void;
  onReset: () => void;
  /** 点名表标签页里复用同一份组件时去掉外层面板壳 */
  embedded?: boolean;
  onAddDelegate: () => void;
}

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: '出席',
  present_voting: '票权',
  absent: '缺席',
};

type Filter = 'all' | 'unmarked' | 'present' | 'absent';

export function RollCallPanel({
  delegations,
  attendance,
  quorum,
  onMark,
  onMarkAll,
  onReset,
  embedded = false,
  onAddDelegate,
}: Props) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const counts = useMemo(() => {
    let present = 0;
    let voting = 0;
    let absent = 0;
    let unmarked = 0;
    for (const d of delegations) {
      const st = attendance[d.id];
      if (st === 'present') present += 1;
      else if (st === 'present_voting') voting += 1;
      else if (st === 'absent') absent += 1;
      else unmarked += 1;
    }
    return { present, voting, absent, unmarked };
  }, [delegations, attendance]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return delegations.filter((d) => {
      const st = attendance[d.id];
      if (filter === 'unmarked' && st !== undefined) return false;
      if (filter === 'present' && st !== 'present' && st !== 'present_voting') return false;
      if (filter === 'absent' && st !== 'absent') return false;
      if (!kw) return true;
      return (
        d.nameZh.toLowerCase().includes(kw) ||
        d.nameEn.toLowerCase().includes(kw) ||
        d.shortZh.toLowerCase().includes(kw)
      );
    });
  }, [delegations, q, filter, attendance]);

  const body = (
    <>
      <div className="quorum-grid">
        <div className="quorum-cell">
          <div className="k">出席</div>
          <div className="v">
            {quorum.present}
            <small>国</small>
          </div>
        </div>
        <div className="quorum-cell">
          <div className="k">出席并投票</div>
          <div className="v">
            {quorum.presentVoting}
            <small>国</small>
          </div>
        </div>
        <div className="quorum-cell hi">
          <div className="k">法定人数</div>
          <div className="v" style={{ color: quorum.quorumMet ? 'var(--ok)' : 'var(--danger)' }}>
            {quorum.quorum}
          </div>
        </div>
        <div className="quorum-cell">
          <div className="k">简单多数</div>
          <div className="v">{quorum.simpleMajority}</div>
        </div>
        <div className="quorum-cell">
          <div className="k">三分之二</div>
          <div className="v">{quorum.twoThirds}</div>
        </div>
        <div className="quorum-cell">
          <div className="k">20% 门槛</div>
          <div className="v">{quorum.motionThreshold}</div>
        </div>
      </div>

      <div className="rc-tools">
        <input
          placeholder="搜索国家 / Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="搜索国家"
        />
        <button
          className="sm"
          onClick={() => onMarkAll('present_voting')}
          title="把还没点名的国家全部标记为出席并投票（已标记的不动）"
        >
          全出席
        </button>
        <button className="sm ghost" onClick={onReset} title="清空全部点名结果">
          清空
        </button>
      </div>

      <div className="rc-filters">
        {(
          [
            ['all', `全部 ${delegations.length}`],
            ['unmarked', `未点名 ${counts.unmarked}`],
            ['present', `出席 ${counts.present + counts.voting}`],
            ['absent', `缺席 ${counts.absent}`],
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

      <div className="panel-body">
        {filtered.map((d) => {
          // 未点名的代表保持"未标记"外观，不预先显示为缺席
          const st = attendance[d.id];
          return (
            <div className={`rc-row${st === undefined ? ' unmarked' : ''}`} key={d.id}>
              <span className="flag">{d.flag}</span>
              <span className="name" title={`${d.nameZh} / ${d.nameEn}`}>
                {d.shortZh}
              </span>
              {d.isP5 && <span className="p5">P5</span>}
              <div className="seg">
                {(['present', 'present_voting', 'absent'] as AttendanceStatus[]).map((s) => (
                  <button
                    key={s}
                    className={st === s ? `on-${s}` : ''}
                    onClick={() => onMark(d.id, st === s ? 'absent' : s)}
                    title={
                      s === 'present'
                        ? '出席（无投票权）'
                        : s === 'present_voting'
                          ? '出席并投票'
                          : '缺席'
                    }
                  >
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && <div className="empty">没有匹配的国家</div>}
      </div>

      <div className="rc-foot">
        <span>
          已点名 {delegations.length - counts.unmarked} / {delegations.length}
          {counts.unmarked > 0 && <span className="rc-warn"> · 还有 {counts.unmarked} 国未点名</span>}
        </span>
        <span style={{ flex: 1 }} />
        <button className="sm ghost" onClick={onAddDelegate} title="中途到的代表可以补进名册">
          ＋ 补入代表
        </button>
      </div>
    </>
  );

  if (embedded) return <div className="rollcall-embedded">{body}</div>;

  return (
    <section className="panel rollcall-panel">
      <div className="panel-head">
        <h2>点名</h2>
        <span className="en">Roll Call</span>
        <span className="spacer" />
        <span className={`pill ${counts.unmarked > 0 ? '' : 'ok'}`}>
          {quorum.present}/{quorum.total}
        </span>
      </div>
      {body}
    </section>
  );
}
