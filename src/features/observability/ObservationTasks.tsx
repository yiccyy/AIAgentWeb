import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Input, Select, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Link } from 'react-router';
import { displayTime, displayValue, stateLabels, stateText } from './format';
import { ObservationHeading, QueryView, RangeToolbar, StatusTag, WorkbenchLink } from './ObservationCommon';
import { taskDetailLink } from './observationLinks';
import { useObservationPages } from './queries';
import type { DataRow } from './types';
import { useObservationRange } from './useObservationRange';

/** 调用异常通过服务端关联任务，即使任务最终完成，也能保留并定位内部异常。 */
export function Component() {
  const range = useObservationRange();
  const query = useObservationPages('/tasks', range.query);
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  return <div className="obs-page"><ObservationHeading title="任务记录"
    detail="从任务状态或模型、工具调用定位真实执行过程。"
    action={<Button icon={<ReloadOutlined />} loading={query.isFetching}
      onClick={() => void query.refresh()}>刷新列表</Button>} />
    <RangeToolbar range={range} /><TaskFilters range={range} />
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refresh()}>
      <section className="obs-panel"><TaskList rows={rows} search={range.query} />
        {query.hasNextPage && !query.error && <div className="obs-load-more"><Button loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}>读取下一页</Button></div>}</section>
      <Alert type="info" showIcon title="时间口径随筛选来源保留"
        description="模型或工具筛选使用对应调用的时间匹配任务；列表已去重，不额外限制任务开始时间。刷新从首项读取。" />
      <Typography.Text className="obs-data-time">已加载 {rows.length} 条 · 首项水位：
        {displayTime(query.data?.pages[0]?.snapshotAt)} · <WorkbenchLink /></Typography.Text>
    </QueryView></div>;
}

interface FilterProps { range: ReturnType<typeof useObservationRange> }
/** 改变来源时清除互不兼容的状态与执行范围，时间口径同步切换并进入URL。 */
function TaskFilters({ range }: FilterProps) {
  const source = range.search.get('source') ?? 'TASK';
  return <Space wrap className="obs-task-filters"><Select aria-label="筛选来源" value={source}
    onChange={(value) => range.update({ source: value, status: '', sourceStatus: '', toolName: '', errorClass: '',
      executionOnly: '', timeField: value === 'TASK' ? 'STARTED_AT' : 'COMPLETED_AT' })}
    options={[{ value: 'TASK', label: '任务执行' }, { value: 'MODEL', label: '模型调用' },
      { value: 'TOOL', label: '工具调用' }]} />
    <Select aria-label="统计时间口径" value={range.search.get('timeField') ?? 'STARTED_AT'}
      onChange={(timeField) => range.update({ timeField })} options={[
        { value: 'STARTED_AT', label: '按开始时间' }, { value: 'COMPLETED_AT', label: '按完成时间' }]} />
    <Select aria-label={source === 'TASK' ? '任务执行状态' : '调用执行状态'}
      value={range.search.get(source === 'TASK' ? 'status' : 'sourceStatus') ?? ''}
      onChange={(value) => range.update(source === 'TASK' ? { status: value } : { sourceStatus: value })}
      options={options('全部状态', source === 'TASK'
        ? ['RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED']
        : source === 'MODEL' ? ['ABNORMAL', 'SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED', 'UNKNOWN', 'RUNNING']
          : ['ABNORMAL', 'SUCCEEDED', 'FAILED', 'TIMEOUT', 'REJECTED', 'CANCELLED', 'UNKNOWN', 'RUNNING'])} />
    {source === 'TOOL' && <Select aria-label="工具执行范围" value={range.search.get('executionOnly') ?? 'false'}
      onChange={(executionOnly) => range.update({ executionOnly })} options={[
        { value: 'false', label: '全部工具调用' }, { value: 'true', label: '仅已执行终态调用' }]} />}
    {source === 'TOOL' && <Input.Search key={range.search.get('toolName') ?? ''} aria-label="工具名称" maxLength={160}
      placeholder="按完整工具名称筛选" defaultValue={range.search.get('toolName') ?? ''} allowClear
      onSearch={(toolName) => range.update({ toolName: toolName.trim() })} />}
    <Select aria-label="任务业务结果" value={range.search.get('outcome') ?? ''}
      onChange={(outcome) => range.update({ outcome })} options={options('全部业务结果',
        ['CONTINUE', 'NEED_USER_CONFIRMATION', 'RESOLVED', 'UNABLE_TO_CONFIRM'])} />
    <Input.Search key={range.search.get('errorClass') ?? ''} aria-label="错误分类" maxLength={64}
      placeholder="按任务错误分类筛选" defaultValue={range.search.get('errorClass') ?? ''} allowClear
      onSearch={(errorClass) => range.update({ errorClass: errorClass.trim() })} />
  </Space>;
}

/** 固定枚举使用统一中文名称，异常集合与单一终态保持区别。 */
function options(label: string, values: string[]) {
  return [{ value: '', label }, ...values.map((value) =>
    ({ value, label: value === 'ABNORMAL' ? '全部异常调用' : stateLabels[value] ?? value }))];
}

interface ListProps { rows?: DataRow[]; search?: string }
/** 任务行携带匹配节点标识，内部异常可以直接定位到执行详情。 */
function TaskList({ rows = [], search = '' }: ListProps) {
  const columns: ColumnsType<DataRow> = [
    { title: '任务', dataIndex: 'id', render: (id: string, row) => <Link className="obs-task-link"
      to={taskDetailLink(id, search, row.matchedNodeId)} title={id}>{id.slice(0, 12)}…</Link> },
    { title: '模式', dataIndex: 'mode', render: stateText },
    { title: '执行状态', dataIndex: 'status', render: (value: unknown) => <StatusTag value={value} /> },
    { title: '业务结果', dataIndex: 'outcome', render: stateText },
    { title: '模型轮数', dataIndex: 'modelRequestCount', render: displayValue },
    { title: '开始时间', dataIndex: 'startedAt', render: displayTime },
    { title: '耗时 / ms', dataIndex: 'durationMs', render: displayValue },
    { title: '错误分类', dataIndex: 'errorClass', render: displayValue },
    { title: '相关调用', dataIndex: 'matchedNodeId', render: (value: unknown, row) =>
      typeof value === 'string' && value ? <Link to={taskDetailLink(String(row.id), search, value)}>
        定位相关节点</Link> : '—' },
  ];
  return <Table<DataRow> rowKey={(row) => String(row.id)} dataSource={rows} columns={columns} pagination={false}
    scroll={{ x: 'max-content' }}
    locale={{ emptyText: <Empty description={<span>当前筛选暂无任务。<WorkbenchLink /></span>} /> }} />;
}
