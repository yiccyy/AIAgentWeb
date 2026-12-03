import { Button, InputNumber, Space, Tabs, Typography } from 'antd';
import { useState } from 'react';
import { ObservationTable, QueryView } from './ObservationCommon';
import { useObservationPages } from './queries';

interface DetailProps { taskId?: string }
/** 原有分类明细按需挂载，时间线首屏不再预读全部明细。 */
export function ObservationRecords({ taskId = '' }: DetailProps) {
  const [active, setActive] = useState('MODEL');
  const [batchNo, setBatchNo] = useState<number | null>(null);
  const items = [
    { key: 'MODEL', label: '模型调用', children: <RecordPane taskId={taskId} kind="MODEL" /> },
    { key: 'BATCH', label: '工具批次', children: <RecordPane taskId={taskId} kind="BATCH"
      onSelectBatch={(value) => { setBatchNo(value); setActive('TOOL'); }} /> },
    { key: 'TOOL', label: '工具调用', children: <><Space wrap>
      <Typography.Text>批次编号</Typography.Text><InputNumber aria-label="按批次查看工具"
        value={batchNo} min={1} precision={0} onChange={(value) => setBatchNo(value)} />
      <Button onClick={() => setBatchNo(null)}>全部工具</Button></Space>
      <RecordPane taskId={taskId} kind="TOOL" batchNo={batchNo} /></> },
    { key: 'STAGE', label: '上下文与检索', children: <RecordPane taskId={taskId} kind="STAGE" /> },
    { key: 'EVENT', label: '执行事件', children: <RecordPane taskId={taskId} kind="EVENT" /> },
  ];
  return <Tabs activeKey={active} onChange={setActive} items={items} destroyOnHidden />;
}

const recordFields: Record<string, Array<[string, string]>> = {
  MODEL: [['purpose', '用途'], ['modelRound', '轮次'], ['provider', '提供方'], ['model', '模型'], ['status', '状态'],
    ['promptTokens', '输入 Token'], ['completionTokens', '输出 Token'], ['firstTextMs', '首文本 / ms'],
    ['durationMs', '耗时 / ms'], ['createdAt', '开始时间'], ['errorClass', '错误分类'],
    ['modelVersion', '供应商版本'], ['configHash', '配置摘要'], ['promptHash', '请求摘要']],
  TOOL: [['toolName', '工具'], ['toolCallId', '调用关联标识'], ['status', '终态'], ['attempts', '尝试次数'],
    ['batchNo', '关联批次'], ['queueMs', '排队 / ms'], ['durationMs', '执行耗时 / ms'],
    ['errorClass', '错误分类'], ['createdAt', '创建时间'], ['startedAt', '实际开始'], ['completedAt', '结束时间']],
  BATCH: [['batchNo', '批次'], ['plannedCount', '计划数'], ['terminalCount', '终态数'],
    ['plannedAt', '规划开始'], ['startedAt', '实际开始'], ['allTerminalAt', '全部终态时间'],
    ['resultsAppendedAt', '完整回填时间'], ['wallMs', '墙钟耗时 / ms'],
    ['barrierStatus', '结果回填屏障'], ['source', '关联来源'], ['tools', '工具明细']],
  STAGE: [['type', '阶段'], ['status', '状态'], ['durationMs', '耗时 / ms'], ['tokenBefore', '压缩前估算'],
    ['tokenAfter', '压缩后估算'], ['resultCount', '结果数'], ['startedAt', '开始时间'],
    ['completedAt', '结束时间'], ['createdAt', '记录时间']],
  EVENT: [['sequence', '序号'], ['type', '事件'], ['source', '来源'], ['publishStatus', '投递状态'], ['createdAt', '发生时间']],
};

interface RecordsProps {
  taskId?: string; kind?: string; batchNo?: number | null; onSelectBatch?: (batchNo: number) => void;
}
/** 分类记录独立分页，工具筛选绑定原始批次，隐藏页卸载后停止查询。 */
export function RecordPane({ taskId = '', kind = 'MODEL', batchNo = null,
  onSelectBatch = () => undefined }: RecordsProps) {
  const parameters = new URLSearchParams({ kind, size: '50' });
  if (kind === 'TOOL' && batchNo !== null) parameters.set('batchNo', String(batchNo));
  const query = useObservationPages(`/tasks/${encodeURIComponent(taskId)}/records`, parameters.toString());
  return <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
    retry={() => void query.refresh()}>
    <ObservationTable rows={query.data?.pages.flatMap((page) => page.items) ?? []} fields={recordFields[kind] ?? []}
      renderers={kind === 'BATCH' ? { tools: (_, row) => typeof row.batchNo !== 'number' ? '关联未知'
        : <Button type="link" onClick={() => onSelectBatch(Number(row.batchNo))}>查看本批工具</Button> } : {}}
      pending={query.isFetchingNextPage} next={query.hasNextPage && !query.error}
      loadMore={() => void query.fetchNextPage()} />
    {kind === 'TOOL' && <Typography.Paragraph type="secondary">
      UNKNOWN 表示远端结果无法确认，不能据此认定工具没有执行；并发工具耗时不直接相加。</Typography.Paragraph>}
  </QueryView>;
}

