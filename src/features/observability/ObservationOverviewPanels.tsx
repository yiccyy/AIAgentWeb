import { Alert, Collapse, Space } from 'antd';
import { Link } from 'react-router';
import { displayValue, stateText } from './format';
import { ObservationTable, StatusTag } from './ObservationCommon';
import { CompactMetric } from './ObservationMetric';
import { metricValue, readMetric } from './metricValues';
import { ToolExecutionRate } from './ToolExecutionRate';
import { taskListLink } from './observationLinks';
import type { DataRow, Metric, Overview } from './types';

interface PanelProps { data?: Overview | null; query?: string }
const modelMetrics = [['modelCallCount', '调用次数', '次'], ['M09', '调用异常率', ''],
  ['M08', '调用 P95', 'ms'], ['M17', '已知 Token', ''], ['usageCoverage', '用量覆盖率', '']];
const toolMetrics = [['M10', '调用次数', '次'], ['M11', '执行 P95', 'ms']];

/** 分布只接受服务端数组，避免将指标对象误作明细行。 */
function rows(data: Overview, key: string): DataRow[] {
  const value = data.metrics[key];
  return Array.isArray(value) ? value : [];
}

/** 终态和进入量使用不同时间口径，下钻必须明确完成窗口。 */
export function OverviewTaskStates({ data = null, query = '' }: PanelProps) {
  if (!data) return null;
  return <section className="obs-panel obs-task-states"><div><strong>任务状态</strong>
    <span className="obs-muted">当前运行中 {metricValue(readMetric(data, 'M03'))} 个</span></div>
    <Space wrap>{rows(data, 'taskStates').map((row) => <Link key={String(row.status)}
      to={taskListLink(query, { source: 'TASK', timeField: 'COMPLETED_AT', status: String(row.status) })}>
      <StatusTag value={row.status} />{displayValue(row.count)}</Link>)}</Space>
    <span className="obs-muted">终态按完成时间统计 · 运行中为当前快照</span></section>;
}

/** 模型与工具各自保持一块摘要，异常定位不依赖任务最终是否FAILED。 */
export function OverviewRuntime({ data = null, query = '' }: PanelProps) {
  if (!data) return null;
  return <div className="obs-two-columns"><RuntimePanel data={data} query={query} source="MODEL" />
    <RuntimePanel data={data} query={query} source="TOOL" /></div>;
}

interface RuntimeProps extends PanelProps { source?: 'MODEL' | 'TOOL' }
/** 模型与工具共用摘要结构，下钻来源和时间口径分别绑定。 */
function RuntimePanel({ data = null, query = '', source = 'MODEL' }: RuntimeProps) {
  if (!data) return null;
  const model = source === 'MODEL';
  const target = (status = '') => taskListLink(query,
    { source, timeField: 'COMPLETED_AT', sourceStatus: status });
  return <section className="obs-panel"><div className="obs-panel-heading"><h3>{model ? '模型调用' : '工具执行'}</h3>
    <Link to={target('ABNORMAL')}>{model ? '查看调用异常' : '查看非成功调用'}</Link></div>
    <dl className="obs-compact-metrics">{(model ? modelMetrics : toolMetrics).map(([key, label, unit]) =>
      <CompactMetric key={key} label={label} unit={unit} metric={readMetric(data, key)}
        target={target(key === 'M09' ? 'ABNORMAL' : '')} />)}
      {!model && <div className="obs-compact-metric"><dt>实际执行成功率</dt><dd>
        <ToolExecutionRate metric={readMetric(data, 'toolExecutionSuccessRate')}
          target={taskListLink(query, { source: 'TOOL', timeField: 'COMPLETED_AT', executionOnly: 'true' })} />
      </dd></div>}</dl>
    <div className="obs-status-counts">{rows(data, model ? 'modelStates' : 'toolStates').map((row) =>
      <Link key={String(row.status)} to={target(String(row.status))}>
        <StatusTag value={row.status} />{displayValue(row.count)}</Link>)}</div>
    {model ? <p className="obs-muted">默认排除评测调用；缺失用量不计为0。</p>
      : <><ToolRanking data={data} query={query} /><p className="obs-muted">
        拒绝、取消和结果未知分别保留；预检拒绝不等于下游执行故障。</p></>}
  </section>;
}

/** 工具分布按需展开，成功率下钻只匹配已进入执行的同完成窗口调用。 */
function ToolRanking({ data = null, query = '' }: PanelProps) {
  if (!data) return null;
  const target = (row: DataRow, sourceStatus = '') => taskListLink(query,
    { source: 'TOOL', toolName: String(row.name), timeField: 'COMPLETED_AT', sourceStatus });
  return <details className="obs-tool-ranking"><summary>查看工具分布（{rows(data, 'toolRanking').length} 个）</summary>
    <ObservationTable rows={rows(data, 'toolRanking')} fields={[
    ['name', '工具'], ['count', '调用'], ['succeeded', '成功'], ['averageMs', '平均耗时 / ms'],
    ['executionSuccessRate', '实际执行成功率'],
  ]} renderers={{ name: (value, row) => <Link to={target(row)}>{displayValue(value)}</Link>,
    count: (value, row) => <Link to={target(row)}>{displayValue(value)}</Link>,
    succeeded: (value, row) => <Link to={target(row, 'SUCCEEDED')}>{displayValue(value)}</Link>,
    executionSuccessRate: (value, row) => <ToolExecutionRate metric={value as Metric | null}
      target={taskListLink(query, { source: 'TOOL', toolName: String(row.name),
        timeField: 'COMPLETED_AT', executionOnly: 'true' })} /> }} /></details>;
}

/** 来源缺口始终可见，详细水位默认折叠，不将来源正常误称为全部业务数据完整。 */
export function OverviewSources({ data = null }: PanelProps) {
  if (!data) return null;
  const issues = data.sources.filter((row) => row.state !== 'OK');
  const backlog = readMetric(data, 'M14');
  const heartbeat = readMetric(data, 'heartbeatOverdue');
  const abnormal = issues.length > 0 || (backlog?.value ?? 0) > 0 || (heartbeat?.value ?? 0) > 0;
  return <div className="obs-page">{abnormal && <Alert type="warning" showIcon title="运行或观测存在待关注项"
    description={<Space wrap>{issues.map((row) => <span key={String(row.source)}>
      {stateText(row.source)}：{stateText(row.state)}</span>)}<span>待投递事件 {metricValue(backlog)}</span>
      <span>心跳超龄任务 {metricValue(heartbeat)}</span><Link to="/management/observability/health">查看组件健康</Link>
    </Space>} />}
    <Collapse items={[{ key: 'sources', label: issues.length ? '查看数据来源与记录缺口' : '数据来源与更新时间',
      children: <ObservationTable rows={data.sources} fields={[
        ['source', '来源'], ['state', '状态'], ['checkedAt', '检查时间'], ['watermark', '数据水位'],
      ]} /> }]} />
  </div>;
}
