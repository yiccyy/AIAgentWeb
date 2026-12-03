import { Link } from 'react-router';
import { displayValue } from './format';
import { metricValue } from './metricValues';
import { taskDetailLink } from './observationLinks';
import { ToolExecutionRate } from './ToolExecutionRate';
import type { CompressionSummary, TaskSummary } from './types';

interface SummaryProps { data?: TaskSummary | null; taskId?: string; query?: string }
/** 1、读取工具与压缩独立摘要；2、保留记录缺口；3、沿原筛选定位真实压缩节点。 */
export function ObservationExecutionSummary({ data = null, taskId = '', query = '' }: SummaryProps) {
  if (!data) return null;
  const tools = data.toolSummary;
  const running = ['RUNNING', 'PENDING'].includes(String(data.task.status));
  const ended = !running && typeof data.task.completedAt === 'string';
  return <section className="obs-panel obs-execution-summary" aria-label="工具与上下文压缩摘要">
    <div className="obs-summary-line"><strong>工具调用</strong>
      <span>调用 {displayValue(tools?.callCount)} 次</span>
      <span>成功 {displayValue(tools?.succeededCount)} 次</span>
      <span>非成功终态 {displayValue(tools?.nonSuccessCount)} 次</span>
      <span>实际执行成功率 <ToolExecutionRate metric={tools?.executionSuccessRate} /></span>
      <small className="obs-muted">等待与运行中不计入非成功终态</small></div>
    <CompressionLine data={data.compression} running={running} ended={ended} taskId={taskId} query={query} />
  </section>;
}

interface CompressionProps {
  data?: CompressionSummary | null; running?: boolean; ended?: boolean; taskId?: string; query?: string;
}
/** 已知累计可用于观察等待成本，只有完整且已结束的任务才能展示完整耗时占比。 */
function CompressionLine({ data = null, running = false, ended = false, taskId = '', query = '' }: CompressionProps) {
  const absent = !data || data.state === 'NOT_COLLECTED';
  const unavailable = data?.state === 'UNAVAILABLE';
  const notTriggered = data?.state === 'NOT_APPLICABLE';
  const active = running || (data?.activeCount ?? 0) > 0;
  const ratio = data?.durationRatio;
  // 矛盾占比保留缺口提示，不能钳制为100%或宣称记录完整。
  const invalidRatio = ratio?.value != null && (ratio.value < 0 || ratio.value > 1
    || !Number.isFinite(ratio.value) || (ratio.denominator ?? 0) <= 0);
  const partial = data?.state === 'PARTIAL' || invalidRatio;
  const validRatio = ended && !active && !partial && data?.state === 'OK' && ratio?.state === 'OK'
    && ratio.value != null && ratio.value >= 0 && ratio.value <= 1 && (ratio.denominator ?? 0) > 0;
  return <div className="obs-summary-line"><strong>上下文压缩</strong>
    {unavailable ? <span>不可用</span> : absent ? <span>未采集</span> : notTriggered ? <span>未触发</span> : <>
      <span>触发 {displayValue(data.triggerCount)} 次</span>
      <span>已完成 {displayValue(data.completedCount)} 次</span>
      {active && <span>进行中 · 活跃压缩 {displayValue(data.activeCount)} 次</span>}
      <span>{partial || active ? '已知累计' : '累计耗时'} {data.totalDurationMs == null
        ? '—' : `${displayValue(data.totalDurationMs)} ms`}</span>
      <span>占完整任务耗时 {validRatio ? metricValue(ratio) : '—'}</span>
      {partial && <span>记录不完整{(data.missingCount ?? 0) > 0
        && ` · 缺口 ${displayValue(data.missingCount)}`}</span>}
      {active && <small className="obs-muted">任务结束且记录完整后计算占比</small>}
    </>}
    {data?.firstNodeId && <Link to={taskDetailLink(taskId, query, data.firstNodeId)}>定位压缩节点</Link>}
    <small className="obs-muted">同步压缩等待已包含在完整任务耗时中</small>
  </div>;
}
