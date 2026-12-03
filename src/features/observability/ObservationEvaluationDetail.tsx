import { Alert, Button, Descriptions, Drawer, Typography } from 'antd';
import { Link } from 'react-router';
import { displayTime, displayValue } from './format';
import { ObservationTable, QueryView } from './ObservationCommon';
import { useObservationPages, useObservationQuery } from './queries';
import type { DataRow } from './types';

interface DetailProps { runId?: string; range?: string; onClose?: () => void }

/** 父页面只在选中运行时挂载；关闭即卸载详情和样本查询，避免隐藏抽屉持续读取。 */
export function ObservationEvaluationDetail({ runId = '', range = '', onClose = () => undefined }: DetailProps) {
  return <Drawer open title="评测运行与样本" size="large" closable={false} destroyOnHidden onClose={onClose}
    extra={<Button onClick={onClose}>关闭详情</Button>}>
    {runId && <EvaluationContent runId={runId} range={range} />}
  </Drawer>;
}

interface ContentProps { runId?: string; range?: string }
const runFields: Array<[string, string]> = [['id', '运行标识'], ['datasetVersion', '样本集版本'],
  ['implementationHash', '实现版本'], ['sourceHash', '核验来源摘要'], ['sampleCount', '有效样本数'],
  ['passedCount', '通过样本数'], ['createdAt', '导入时间']];

/** 先校验运行查询成功，再读取其样本；版本和来源仅展示已导入的脱敏元数据。 */
function EvaluationContent({ runId = '', range = '' }: ContentProps) {
  const detail = useObservationQuery<DataRow>(`/evaluations/${encodeURIComponent(runId)}`, '', { poll: false });
  const run = detail.data;
  return <div className="obs-page"><Alert type="info" showIcon title="评测结果仅代表此运行的样本表现"
    description="以下只展示版本、通过标记和可核验的任务关联，不包含原始回答或工具正文。" />
    <QueryView pending={detail.isPending} error={detail.error} hasData={Boolean(detail.data)}
      retry={() => void detail.refetch()}>
      {run && <><Descriptions column={1} items={runFields.map(([key, label]) => ({ key, label,
        children: key.endsWith('At') ? displayTime(run[key]) : displayValue(run[key]),
      }))} /><EvaluationSamples runId={runId} range={range} /></>}
    </QueryView></div>;
}

const sampleFields: Array<[string, string]> = [['sampleId', '样本标识'], ['passed', '核验结果'],
  ['method', '评测方法'], ['taskId', '关联任务'], ['createdAt', '导入时间']];
const methodLabels: Record<string, string> = { RULE: '规则核验', HUMAN: '人工标注', MODEL_JUDGE: '模型评测' };

/** 样本按后端游标逐页读取，失败保留已加载数据；重新读取从首项取得新水位。 */
function EvaluationSamples({ runId = '', range = '' }: ContentProps) {
  const query = useObservationPages(`/evaluations/${encodeURIComponent(runId)}/samples`, 'size=20');
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  return <section><Typography.Title level={5}>已核验样本</Typography.Title>
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refresh()}>
      <ObservationTable rows={rows} fields={sampleFields} next={query.hasNextPage && !query.error}
        pending={query.isFetchingNextPage} loadMore={() => void query.fetchNextPage()} renderers={{
          passed: (value) => value === true ? '通过' : value === false ? '未通过' : '未知',
          method: (value) => methodLabels[String(value)] ?? '未知',
          taskId: (value) => typeof value === 'string' && value ? <Link
            to={`/management/observability/tasks/${encodeURIComponent(value)}?${range}`}>
            查看关联任务</Link> : '无关联任务',
        }} />
      <Typography.Text type="secondary">已加载 {rows.length} 个样本 · 读取水位：
        {displayTime(query.data?.pages[0]?.snapshotAt)}</Typography.Text>
    </QueryView></section>;
}
