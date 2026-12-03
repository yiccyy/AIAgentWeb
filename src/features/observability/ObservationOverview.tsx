import { ReloadOutlined } from '@ant-design/icons';
import { Button, Typography } from 'antd';
import { ObservationHeading, QueryView, RangeToolbar } from './ObservationCommon';
import { ObservationMetric } from './ObservationMetric';
import { readMetric } from './metricValues';
import { OverviewRuntime, OverviewSources, OverviewTaskStates } from './ObservationOverviewPanels';
import { ObservationTaskTrend } from './ObservationTaskTrend';
import { taskListLink } from './observationLinks';
import { displayTime } from './format';
import { useObservationQuery } from './queries';
import { useObservationRange } from './useObservationRange';
import type { Overview } from './types';

const taskCards: Array<[string, string, string]> = [
  ['M01', '任务进入量', '个'], ['M02', '任务执行完成率', ''],
  ['M06', '首段回答 P95', 'ms'], ['M07', '完整任务 P95', 'ms'],
];

/** 总览只回答任务表现和模型、工具健康，更多细节从对应任务展开。 */
export function Component() {
  const range = useObservationRange();
  const query = useObservationQuery<Overview>('/overview', range.query);
  return <div className="obs-page"><ObservationHeading title="运行总览"
    detail="先看任务表现，再沿模型与工具异常进入具体排障过程。"
    action={<Button icon={<ReloadOutlined />} loading={query.isFetching}
      onClick={() => void query.refetch()}>刷新数据</Button>} />
    <RangeToolbar range={range} />
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refetch()}>
      {query.data && <OverviewContent data={query.data} query={range.query} />}
    </QueryView>
  </div>;
}

interface ContentProps { data?: Overview | null; query?: string }
/** 首屏依次呈现任务概况、依赖健康和异常入口。 */
function OverviewContent({ data = null, query = '' }: ContentProps) {
  if (!data) return null;
  return <><div className="obs-metrics">{taskCards.map(([key, label, unit]) =>
    <ObservationMetric key={key} label={label} unit={unit} metric={readMetric(data, key)}
      target={taskListLink(query, { timeField: key === 'M01' ? 'STARTED_AT' : 'COMPLETED_AT' })} />)}</div>
    <OverviewTaskStates data={data} query={query} />
    <OverviewRuntime data={data} query={query} />
    <section className="obs-panel"><div className="obs-panel-heading"><h3>任务进入趋势</h3>
      <span>固定时间窗口 · 按实际任务统计</span></div><ObservationTaskTrend query={query} /></section>
    <OverviewSources data={data} />
    <Typography.Text className="obs-data-time">最后读取：{displayTime(data.asOf)} · 当前授权租户 ·
      完成率表示执行正常结束，诊断结论和人工核验请进入任务详情。</Typography.Text>
  </>;
}
