import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Form, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import { ObservationApiError, observationRequest } from './api';
import { ObservationTable, QueryView } from './ObservationCommon';
import { useObservationPages, useObservationQuery } from './queries';

interface FeedbackProps { taskId?: string }
interface Feedback { label: string | null; version: number }

/** 当前反馈不后台轮询，避免填写期间被新版本静默覆盖；冲突后由用户读取并重新确认。 */
export function ObservationFeedback({ taskId = '' }: FeedbackProps) {
  const path = `/tasks/${encodeURIComponent(taskId)}/feedback`;
  const query = useObservationQuery<Feedback>(path, '', { poll: false });
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  return <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
    retry={() => void query.refetch()}>
    {savedVersion !== null && <Alert type="success" showIcon title={`反馈已保存 · 版本 ${savedVersion}`} />}
    {query.data && <FeedbackForm key={query.data.version} taskId={taskId} feedback={query.data}
      onSaved={setSavedVersion} onReload={async () => !(await query.refetch()).isError} />}
    <FeedbackHistory taskId={taskId} />
  </QueryView>;
}

interface FormProps extends FeedbackProps {
  feedback?: Feedback; onReload?: () => Promise<boolean>; onSaved?: (version: number) => void;
}

/** 1、提交原版本；2、成功后更新当前事实和相关查询；3、冲突时禁止盲目覆盖。 */
function FeedbackForm({ taskId = '', feedback = { label: null, version: 0 },
  onReload = async () => false, onSaved = () => undefined }: FormProps) {
  const client = useQueryClient();
  const path = `/tasks/${encodeURIComponent(taskId)}/feedback`;
  const mutation = useMutation({ mutationFn: (label: string) => observationRequest<Feedback>(path,
    { method: 'PUT', body: JSON.stringify({ label, expectedVersion: feedback.version }) }),
  onSuccess: (latest) => {
    onSaved(latest.version);
    client.setQueryData(['observation', path, ''], latest);
    void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'observation'
      && [path + '/history', '/feedback', '/overview'].includes(String(queryKey[1])) });
  } });
  const conflict = mutation.error instanceof ObservationApiError && mutation.error.status === 409;
  const reload = async () => { if (await onReload()) mutation.reset(); };
  return <div className="obs-page"><Alert type="info" showIcon title="人工确认独立于模型判定"
    description="反馈保留版本与变更历史，不改写任务执行状态或模型原始结论。" />
    {mutation.error && <Alert type="error" showIcon title={mutation.error.message}
      action={conflict ? <Button onClick={() => void reload()}>读取最新版本</Button> : undefined} />}
    <Form layout="vertical" initialValues={{ label: feedback.label }}
      onFinish={(values: { label: string }) => {
        if (!mutation.isPending && !conflict) mutation.mutate(values.label);
      }}>
      <Form.Item name="label" label={`人工确认结果 · 当前版本 ${feedback.version}`}
        rules={[{ required: true, message: '请选择有依据的确认结果' }]}>
        <Select aria-label="人工确认结果" options={[
          { value: 'CONFIRMED_RESOLVED', label: '人工确认已解决' },
          { value: 'NOT_RESOLVED', label: '尚未解决' }, { value: 'UNSURE', label: '暂无法判断' },
        ]} /></Form.Item><Space>
        <Button type="primary" htmlType="submit" disabled={conflict} loading={mutation.isPending}>保存反馈</Button>
        <Typography.Text type="secondary">未标注不视为正反馈</Typography.Text>
      </Space></Form></div>;
}

/** 历史分页刷新只重读首项，不能继续使用已经过期的旧游标。 */
function FeedbackHistory({ taskId = '' }: FeedbackProps) {
  const query = useObservationPages(`/tasks/${encodeURIComponent(taskId)}/feedback/history`, 'size=20');
  return <section><Typography.Title level={5}>反馈变更历史</Typography.Title>
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refresh()}>
      <ObservationTable rows={query.data?.pages.flatMap((page) => page.items) ?? []}
        fields={historyFields} next={query.hasNextPage && !query.error} pending={query.isFetchingNextPage}
        loadMore={() => void query.fetchNextPage()} /></QueryView></section>;
}

const historyFields: Array<[string, string]> = [['version', '版本'], ['oldLabel', '原标签'],
  ['label', '新标签'], ['createdAt', '变更时间']];
