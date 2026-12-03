import { Alert, Button, Typography } from 'antd';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ObservationEvaluationDetail } from './ObservationEvaluationDetail';
import { ObservationHeading, ObservationTable, QueryView, RangeToolbar } from './ObservationCommon';
import { useObservationPages } from './queries';
import { useObservationRange } from './useObservationRange';
import { displayTime } from './format';

export function Component() {
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const evaluation = useLocation().pathname.endsWith('/evaluations');
  const range = useObservationRange();
  const query = useObservationPages(evaluation ? '/evaluations' : '/feedback', range.query);
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const fields: Array<[string, string]> = evaluation
    ? [['datasetVersion', '样本集版本'], ['implementationHash', '实现版本'], ['sampleCount', '样本数'],
      ['passedCount', '通过样本'], ['createdAt', '核验导入时间'], ['id', '样本详情']]
    : [['taskId', '任务标识'], ['label', '人工结果'], ['version', '版本'], ['createdAt', '首次标注'], ['updatedAt', '最后修改']];
  return <div className="obs-page"><ObservationHeading title={evaluation ? '评测记录' : '人工反馈'}
    detail={evaluation ? '已核验来源与租户的离线评测，保留样本和实现版本。' : '有人工依据的确认结果，独立于任务执行和模型判定。'}
    action={<Button loading={query.isFetching} onClick={() => void query.refresh()}>刷新记录</Button>} />
    <RangeToolbar range={range} /><Alert type="info" showIcon
      title={evaluation ? '评测通过率只代表对应样本集的测试表现' : '未标注的任务属于未评估'}
      description={evaluation ? '没有核验导入的评测结果时，不展示生产真实准确率。'
        : <span>在 <Link to="/management/observability/tasks">任务详情</Link> 中登记反馈，并查看每次变更历史。</span>} />
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refresh()}>
      <section className="obs-panel"><ObservationTable rows={rows} fields={fields}
        next={query.hasNextPage && !query.error}
        renderers={evaluation ? { id: (value) => <Button type="link"
          disabled={typeof value !== 'string' || !value} onClick={() => setSelectedRun(String(value))}>
          查看样本</Button> } : { taskId: (value) => <Link
          to={`/management/observability/tasks/${encodeURIComponent(String(value))}?${range.query}`}>
          {String(value)}</Link> }}
        pending={query.isFetchingNextPage} loadMore={() => void query.fetchNextPage()} /></section>
      <Typography.Text className="obs-data-time">已加载 {rows.length} 条 · 读取水位：
        {displayTime(query.data?.pages[0]?.snapshotAt)} · 仅包含当前授权租户的数据</Typography.Text>
    </QueryView>{evaluation && selectedRun && <ObservationEvaluationDetail key={selectedRun}
      runId={selectedRun} range={range.query} onClose={() => setSelectedRun(null)} />}</div>;
}
