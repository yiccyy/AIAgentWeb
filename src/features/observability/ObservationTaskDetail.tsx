import { Alert, Button, Space, Tabs, Typography } from 'antd';
import { Link, useParams, useSearchParams } from 'react-router';
import { ObservationExecutionSummary } from './ObservationExecutionSummary';
import { ObservationFeedback } from './ObservationFeedback';
import { ObservationRecords } from './ObservationRecords';
import { ObservationTimeline } from './ObservationTimeline';
import { displayTime, displayValue, stateText } from './format';
import { ObservationHeading, QueryView } from './ObservationCommon';
import { useObservationPages, useObservationQuery } from './queries';
import type { DataRow, TaskSummary, TimelinePage } from './types';

/** 1、独立读取任务与执行摘要；2、按focusId读取时间线；3、保留筛选以支持刷新和返回。 */
export function Component() {
  const { taskId = '' } = useParams();
  const [search] = useSearchParams();
  const focusId = search.get('focusId') ?? '';
  const summary = useObservationQuery<TaskSummary>(`/tasks/${encodeURIComponent(taskId)}/summary`, '', { poll: false });
  const parameters = new URLSearchParams({ size: '50' });
  if (focusId) parameters.set('focusId', focusId);
  const timeline = useObservationPages<TimelinePage>(
    `/tasks/${encodeURIComponent(taskId)}/timeline`, String(parameters));
  const back = new URLSearchParams(search);
  back.delete('focusId');
  const refresh = () => void Promise.all([summary.refetch(), timeline.refresh()]);
  return <div className="obs-page"><Link to={`/management/observability/tasks?${back}`}>← 返回任务列表</Link>
    <ObservationHeading title="任务执行链路" detail="按真实节点与关联复盘排障过程，展开查看模型、工具和阶段明细。"
      action={<Button aria-label="刷新任务链路" loading={summary.isFetching || timeline.isFetching}
        onClick={refresh}>刷新任务链路</Button>} />
    <QueryView pending={summary.isPending} error={summary.error} hasData={Boolean(summary.data)}
      retry={() => void summary.refetch()}>
      {summary.data && <><TaskSummaryFacts task={summary.data.task} />
        <ObservationExecutionSummary data={summary.data} taskId={taskId} query={search.toString()} />
        <SummarySources sources={summary.data.sources} /></>}
    </QueryView>
    <section className="obs-panel"><Tabs key={taskId} defaultActiveKey="timeline" destroyOnHidden items={[
      { key: 'timeline', label: '执行时间线', children: <ObservationTimeline query={timeline} focusId={focusId} /> },
      { key: 'records', label: '分类明细', children: <ObservationRecords taskId={taskId} /> },
      { key: 'feedback', label: '人工反馈', children: <ObservationFeedback taskId={taskId} /> },
    ]} /></section>
    <Typography.Text className="obs-data-time">任务标识：{taskId} · 摘要读取：{displayTime(summary.data?.asOf)} ·
      时间线水位：{displayTime(timeline.data?.pages[0]?.snapshotAt)} · 只读执行元数据</Typography.Text>
  </div>;
}

interface FactsProps { task?: DataRow }
/** 摘要只展示持久化事实，业务结论、执行状态和用量缺失分别保留。 */
function TaskSummaryFacts({ task = {} }: FactsProps) {
  const fields = [['status', '执行状态'], ['outcome', '业务结论'], ['mode', '模式'],
    ['durationMs', '完整耗时 / ms'], ['firstAnswerMs', '服务端首段回答 / ms'], ['modelRequestCount', '主模型轮数'],
    ['toolCallCount', '工具调用次数'], ['totalTokens', '供应商已知 Token'], ['unknownUsageCount', '缺用量调用次数'],
    ['startedAt', '开始时间'], ['completedAt', '执行结束时间'], ['errorClass', '任务错误分类']];
  return <section className="obs-panel obs-detail-facts" aria-label="任务摘要">{fields.map(([key, label]) => <dl key={key}>
    <dt>{label}</dt><dd>{key.endsWith('At') ? displayTime(task[key])
      : ['status', 'outcome', 'mode'].includes(key) ? stateText(task[key])
        : displayValue(task[key])}</dd></dl>)}</section>;
}


interface SourcesProps { sources?: DataRow[] }
/** 摘要采集缺口与请求失败分开提示，不能因读取成功便宣称记录完整。 */
function SummarySources({ sources = [] }: SourcesProps) {
  const issues = sources.filter((source) => source.state !== 'OK');
  if (!issues.length) return null;
  return <Alert type="warning" showIcon title="任务摘要存在记录缺口" description={<Space wrap>
    {issues.map((source) => <span key={String(source.source)}>
      {stateText(source.source)}：{stateText(source.state)}</span>)}</Space>} />;
}
