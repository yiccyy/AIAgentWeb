import { displayTime, displayValue } from './format';
import type { TimelineNode } from './types';

const pointKinds = ['TASK_START', 'TASK_END', 'RESULT_APPEND', 'FIRST_ANSWER'];

/** 只有明确的未执行事实才归为预检拒绝，不能把未知起点统一解释成没有执行。 */
function notExecuted(node: TimelineNode): boolean {
  return node.kind === 'TOOL' && node.status === 'REJECTED'
    && node.startedAt === null && node.details?.attempts === 0;
}

/** 没有实际起点且仍在等待状态时，结束端点尚未发生，不属于采集缺失。 */
function waiting(node: TimelineNode): boolean {
  return node.startedAt === null && ['PENDING', 'PLANNED'].includes(node.status);
}

/** 仅真实规划与全部终态事实齐全时确认没有成员进入执行，历史推导与不完整批次保持未知。 */
function noToolStarted(node: TimelineNode): boolean {
  const facts = node.details;
  return node.kind === 'BATCH' && node.startedAt === null && node.completedAt !== null
    && facts?.source === 'RECORDED' && typeof facts.plannedAt === 'string'
    && Number.isFinite(Date.parse(facts.plannedAt)) && typeof facts.plannedCount === 'number'
    && facts.plannedCount > 0 && facts.terminalCount === facts.plannedCount;
}

/** 时间点、首段延迟和执行区间使用不同口径，避免将不适用的区间显示成采集缺失。 */
export function nodeDurationLabel(node: TimelineNode): string {
  if (node.kind === 'FIRST_ANSWER') {
    return node.durationMs == null ? '首段耗时未采集'
      : `距任务接收至首段写出：${displayValue(node.durationMs)} ms`;
  }
  if (pointKinds.includes(node.kind)) return '时间点';
  if (notExecuted(node)) return '未执行';
  if (noToolStarted(node)) return node.durationMs == null ? '批次收口耗时未采集'
    : `规划至全部终态：${displayValue(node.durationMs)} ms`;
  if (waiting(node)) return '尚未开始';
  if (node.status === 'RUNNING') return '执行中';
  return node.durationMs == null ? '耗时未知' : `${displayValue(node.durationMs)} ms`;
}

/** 端点只读取已记录事实；拒绝完成时刻不能冒充执行结束，等待与真正缺失分别展示。 */
export function nodeTimeFields(node: TimelineNode): Array<[string, string]> {
  if (pointKinds.includes(node.kind)) {
    const instant = node.startedAt ?? node.completedAt;
    return [[node.kind === 'FIRST_ANSWER' ? '写出时间' : '发生时间', instant ? displayTime(instant) : '时间未知']];
  }
  if (notExecuted(node)) {
    return [['执行', '未进入执行'], ['拒绝时间', node.completedAt ? displayTime(node.completedAt) : '时间未知']];
  }
  if (noToolStarted(node)) {
    return [['执行', '无工具进入执行'], ['规划时间', displayTime(node.details.plannedAt)],
      ['全部终态', displayTime(node.completedAt)]];
  }
  const start = node.startedAt ? displayTime(node.startedAt) : waiting(node) ? '尚未开始' : '时间未知';
  const end = node.completedAt ? displayTime(node.completedAt)
    : ['PENDING', 'PLANNED', 'RUNNING'].includes(node.status) ? '尚未结束' : '时间未知';
  return [['开始', start], ['结束', end]];
}
