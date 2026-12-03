import { Alert, Button, Empty, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { displayTime, displayValue, stateText } from './format';
import type { DataRow } from './types';
import { useObservationRange } from './useObservationRange';
import { observationRowKey } from './tableRows';
import { ObservationApiError } from './api';

interface StatusProps { value?: unknown }
export function StatusTag({ value = null }: StatusProps) {
  const color = ['FAILED', 'TIMEOUT', 'UNAVAILABLE', 'UNKNOWN', 'STOPPED'].includes(String(value)) ? 'error'
    : ['OK', 'SUCCEEDED', 'CONFIRMED_RESOLVED'].includes(String(value)) ? 'success' : 'default';
  return <Tag color={color}>{stateText(value)}</Tag>;
}

interface QueryViewProps {
  pending?: boolean; error?: Error | null; empty?: boolean; children?: ReactNode; retry?: () => void;
  hasData?: boolean;
}
export function QueryView({ pending = false, error = null, empty = false, children = null,
  retry = () => window.location.reload(), hasData = false }: QueryViewProps) {
  if (pending) return <div className="obs-loading"><Spin description="正在读取真实运行数据" /></div>;
  const expired = error instanceof ObservationApiError && error.code === 'OBS_CURSOR_EXPIRED';
  const denied = error instanceof ObservationApiError && [401, 403].includes(error.status);
  const notice = error ? <Alert type={hasData && !denied ? 'warning' : 'error'} showIcon
    title={denied ? '无法读取管理数据' : hasData ? '刷新或分页失败，以下保留上次成功数据' : '数据读取失败'}
    description={error.message}
    action={<Button onClick={retry}>{expired ? '从首项重新读取' : '重试'}</Button>} /> : null;
  if (error && (!hasData || denied)) return notice;
  if (empty) return <Empty description="当前范围暂无真实记录" />;
  return <>{notice}{children}</>;
}

interface HeadingProps { title?: string; detail?: string; action?: ReactNode }
export function ObservationHeading({ title = '', detail = '', action = null }: HeadingProps) {
  return <header className="obs-heading"><div><Typography.Text className="obs-kicker">AIAgent / 运行观测</Typography.Text>
    <Typography.Title level={2}>{title}</Typography.Title><Typography.Paragraph>{detail}</Typography.Paragraph>
  </div>{action}</header>;
}

interface RangeToolbarProps { range: ReturnType<typeof useObservationRange> }
export function RangeToolbar({ range }: RangeToolbarProps) {
  return <div className="obs-toolbar"><Space wrap>
    <Typography.Text type="secondary">时间窗口</Typography.Text>
    {[1, 6, 24, 168, 720].map((hours) => <Button key={hours} size="small" onClick={() => range.preset(hours)}>
      {hours < 24 ? `${hours} 小时` : `${hours / 24} 天`}</Button>)}
    <Select aria-label="会话模式" value={range.mode} onChange={(mode) => range.update({ mode })}
      options={[{ value: 'ALL', label: '全部模式' }, { value: 'KNOWLEDGE', label: '知识答疑' },
        { value: 'PROBLEM', label: '问题排查' }]} />
  </Space><Typography.Text type="secondary">{displayTime(range.from)} — {displayTime(range.to)}</Typography.Text></div>;
}

interface DataTableProps {
  rows?: DataRow[]; fields?: Array<[string, string]>; pending?: boolean; next?: boolean; loadMore?: () => void;
  renderers?: Record<string, (value: unknown, row: DataRow) => ReactNode>;
}
export function ObservationTable({ rows = [], fields = [], pending = false, next = false,
  loadMore = () => undefined, renderers = {} }: DataTableProps) {
  const columns: ColumnsType<DataRow> = fields.map(([key, title]) => ({ key, title, dataIndex: key,
    render: (value: unknown, row) => renderers[key] ? renderers[key](value, row)
      : ['status', 'state', 'label', 'oldLabel', 'barrierStatus', 'publishStatus'].includes(key)
        ? <StatusTag value={value} /> : key.endsWith('At') || key === 'watermark'
          ? displayTime(value) : ['purpose', 'type', 'source', 'method'].includes(key)
            ? stateText(value) : displayValue(value),
  }));
  return <><Table<DataRow> rowKey={observationRowKey}
    dataSource={rows} columns={columns} pagination={false} loading={pending} scroll={{ x: 'max-content' }}
    locale={{ emptyText: <Empty description="当前窗口暂无记录" /> }} size="middle" />
    {next && <div className="obs-load-more"><Button loading={pending} onClick={loadMore}>继续读取下一页</Button></div>}</>;
}

export function WorkbenchLink() {
  return <Link to="/agent">前往工作台执行真实任务</Link>;
}
