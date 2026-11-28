import type { SessionEvent } from '../domain/events';
import { EVENT_LABELS } from '../domain/events';
import type { Delegation } from '../domain/types';

/**
 * 把一条事件翻译成「给主席看的一句话」，用于撤销按钮的提示与时间轴。
 *
 * 纪要用的是另一套更啰嗦的叙述（domain/minutes.ts），这里的口径是：
 * 一句话说清「这一步做了什么」，能在按钮 hover 里一眼看懂。
 */
export function describeEvent(
  ev: SessionEvent,
  index: Map<string, Delegation>,
  state?: { motions: Array<{ id: string; typeNameZh: string }>; documents: Array<{ id: string; code: string }> },
): string {
  const p = ev.payload as Record<string, unknown>;
  const name = (id: unknown) => (typeof id === 'string' ? (index.get(id)?.shortZh ?? id) : '');
  const label = EVENT_LABELS[ev.kind] ?? ev.kind;

  switch (ev.kind) {
    case 'gsl/add':
    case 'gsl/remove':
      return `${name(p.delegationId)}${ev.kind === 'gsl/add' ? ' 加入' : ' 移出'}主发言名单`;
    case 'gsl/advance':
      return `${p.delegationId ? name(p.delegationId) : '下一位'} 上台发言`;
    case 'rollcall/marked':
      return `${name(p.delegationId)} → ${
        p.status === 'present' ? '出席' : p.status === 'present_voting' ? '出席并投票' : '缺席'
      }`;
    case 'rollcall/markAll':
      return `批量点名 ${(p.delegationIds as unknown[]).length} 国`;
    case 'timer/start':
      return `开始计时 ${p.durationSec}s`;
    case 'timer/extend':
      return `加时 ${p.addSec}s`;
    case 'yield/set':
      return p.target === 'delegate'
        ? `让渡给 ${name(p.toDelegationId)}`
        : `让渡给${p.target === 'chair' ? '主席' : p.target === 'questions' ? '问题' : '评论'}`;
    case 'caucus/open':
      return `${p.kind === 'moderated' ? '开启有主持磋商' : '开启自由磋商'}${p.topicZh ? ` · ${p.topicZh}` : ''}`;
    case 'caucus/next':
      return `${p.delegationId ? name(p.delegationId) : '下一位'} 开始磋商发言`;
    case 'motion/propose':
      return `提出动议：${p.typeNameZh}`;
    case 'vote/open':
      return `开始表决：${p.titleZh}`;
    case 'vote/cast':
      return `${name(p.delegationId)} 投票`;
    case 'vote/close':
      return `公布结果：${p.result === 'passed' ? '通过' : '未通过'}`;
    case 'doc/register':
      return `登记文件：${p.titleZh}`;
    case 'doc/promote': {
      const doc = state?.documents.find((d) => d.id === p.docId);
      return `${doc?.code ?? '工作文件'} 升级为决议草案`;
    }
    case 'agenda/set':
      return `设定议题：${p.topicZh}`;
    case 'session/closed':
      return '宣布休会';
    default:
      return label;
  }
}
