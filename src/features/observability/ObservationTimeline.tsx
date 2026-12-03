import { Alert, Button, Empty, Space, Typography } from 'antd';
import { displayTime, displayValue, stateText } from './format';
import { QueryView, StatusTag } from './ObservationCommon';
import { useObservationPages } from './queries';
import type { DataRow, TimelineNode, TimelinePage } from './types';
import { nodeDurationLabel, nodeTimeFields } from './timelineTime';

type TimelineQuery = ReturnType<typeof useObservationPages<TimelinePage>>;
interface TimelineProps { query?: TimelineQuery; focusId?: string }
const missingLabels: Record<string, string> = { startedAt: '开始时间', completedAt: '结束时间',
  parentId: '父节点关联', modelRound: '模型轮次', toolCallId: '工具调用关联', durationMs: '耗时' };

/** 服务端决定节点顺序与关联，前端不按到达顺序推断轮次，也不补造缺失节点。 */
export function ObservationTimeline({ query = undefined, focusId = '' }: TimelineProps) {
  if (!query) return null;
  const pages = query.data?.pages ?? [];
  const nodes = pages.flatMap((page) => page.items);
  const focused = pages[0]?.focusedNode;
  const outside = focused && !nodes.some((node) => node.id === focused.id);
  return <div className="obs-page"><div className="obs-panel-heading"><h3>真实执行过程</h3>
    <span>已加载 {nodes.length} 个节点 · 批次耗时不累加并发工具耗时</span></div>
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refresh()}>
      <TimelineSources page={pages[0]} />
      {outside && <section className="obs-focus-panel" aria-label="已定位的调用"><h4>已定位的调用</h4>
        <p className="obs-muted">该节点位于尚未加载的分页，下面的时间线仍按原始顺序展示。</p>
        <TimelineItem node={focused} focused /></section>}
      {focusId && pages.length > 0 && !focused && !nodes.some((node) => node.id === focusId)
        && <Alert type="warning" showIcon title="当前响应没有返回指定定位节点" description={focusId} />}
      {nodes.length ? <ol className="obs-timeline" aria-label="任务执行时间线">{nodes.map((node) =>
        <li key={node.id}><TimelineItem node={node} focused={node.id === focusId} /></li>)}</ol>
        : <Empty description="当前任务暂无可读取的执行节点，不生成模拟链路" />}
      {query.hasNextPage && !query.error && <div className="obs-load-more"><Button loading={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}>继续读取执行节点</Button></div>}
    </QueryView>
  </div>;
}

interface ItemProps { node?: TimelineNode; focused?: boolean }
/** 节点按真实生命周期显示时间，并明确批次成员、关联与记录缺口。 */
function TimelineItem({ node = undefined, focused = false }: ItemProps) {
  if (!node) return null;
  const member = node.kind === 'TOOL' && node.parentId?.startsWith('batch:');
  return <article className={`obs-timeline-node${member ? ' obs-batch-member' : ''}${focused ? ' obs-node-focus' : ''}`}
    aria-label={`${node.label} · ${stateText(node.status)}`}>
    <div className="obs-node-heading"><Space wrap><strong>{node.label}</strong><StatusTag value={node.status} />
      {node.kind === 'TOOL' && typeof node.details?.toolName === 'string'
        && <span className="obs-node-name">{node.details.toolName}</span>}
      {node.kind === 'MODEL' && typeof node.details?.model === 'string'
        && <span className="obs-node-name">{node.details.model}</span>}
      {node.modelRound != null && <span className="obs-muted">第 {node.modelRound} 轮模型</span>}
      {node.batchNo != null && <span className="obs-muted">工具批次 {node.batchNo}{member ? ' · 成员' : ''}</span>}
      {focused && <span className="obs-focus-label">当前定位</span>}</Space>
      <span>{nodeDurationLabel(node)}</span></div>
    <div className="obs-node-times">{nodeTimeFields(node).map(([label, value]) =>
      <span key={label}>{label}：{value}</span>)}</div>
    {node.errorClass && <p className="obs-node-error">错误分类：{stateText(node.errorClass)}</p>}
    {node.missingFields?.length > 0 && <p className="obs-node-missing">记录缺口：
      {node.missingFields.map((field) => missingLabels[field] ?? field).join('、')}</p>}
    <details open={focused || undefined}><summary aria-label={`查看${node.label}节点详情`}>查看节点详情</summary>
      <NodeDetails node={node} /></details>
  </article>;
}

const detailFields: Array<[string, string]> = [['purpose', '用途'], ['provider', '提供方'], ['model', '模型'],
  ['usageSource', '用量来源'], ['promptTokens', '输入 Token'], ['completionTokens', '输出 Token'],
  ['totalTokens', '供应商 Token'], ['firstTextMs', '模型首文本 / ms'], ['toolName', '工具'], ['attempts', '尝试次数'],
  ['queueMs', '排队 / ms'], ['plannedCount', '计划成员'], ['terminalCount', '已终态成员'],
  ['plannedAt', '规划时间'], ['allTerminalAt', '全部终态时间'], ['resultsAppendedAt', '完整回填时间'],
  ['barrierStatus', '回填状态'], ['searchType', '检索类型'], ['resultCount', '检索结果数'],
  ['tokenBefore', '压缩前估算'], ['tokenAfter', '压缩后估算'], ['tokenBudget', '上下文预算'],
  ['publishedAt', '事件发布时间'], ['eventType', '事件类型'], ['publishStatus', '事件投递状态']];

interface DetailProps { node?: TimelineNode }
/** 只展示约定的元数据，绝不把未知details对象或原始正文直接序列化到页面。 */
function NodeDetails({ node = undefined }: DetailProps) {
  if (!node) return null;
  const metadata = [['id', '节点标识'], ['parentId', '父节点标识'], ['toolCallId', '工具调用标识']]
    .map(([key, label]) => [key, label, node[key]]);
  const fields = [...metadata, ...detailFields.filter(([key]) => node.details?.[key] !== undefined)
    .map(([key, label]) => [key, label, node.details[key]])];
  return <dl className="obs-node-details">{fields.map(([key, label, value]) =>
    <div key={String(key)}><dt>{String(label)}</dt><dd>{String(key).endsWith('At') ? displayTime(value)
      : ['purpose', 'barrierStatus', 'searchType', 'publishStatus', 'usageSource'].includes(String(key))
        ? stateText(value) : displayValue(value)}</dd></div>)}</dl>;
}

interface SourceProps { page?: TimelinePage }
/** 时间线的来源缺口独立于请求成功状态，不将可读数据误称为完整。 */
function TimelineSources({ page = undefined }: SourceProps) {
  if (!page) return null;
  const issues: DataRow[] = (page.sources ?? []).filter((row) => row.state !== 'OK');
  if (!issues.length && (!page.state || page.state === 'OK' || page.state === 'NO_DATA')) return null;
  return <Alert type="warning" showIcon title="当前链路存在记录或来源缺口" description={<Space wrap>
    <Typography.Text>{stateText(page.state)}</Typography.Text>{issues.map((row) =>
      <span key={String(row.source)}>{stateText(row.source)}：{stateText(row.state)}</span>)}</Space>} />;
}
