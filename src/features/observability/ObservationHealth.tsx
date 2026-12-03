import { Alert, Button, Typography } from 'antd';
import { displayTime } from './format';
import { ObservationHeading, ObservationTable, QueryView } from './ObservationCommon';
import { useObservationQuery } from './queries';
import type { Health } from './types';

export function Component() {
  const query = useObservationQuery<Health>('/health');
  const grafana = query.data?.grafanaUrl;
  const safeLink = grafana && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(grafana) ? grafana : null;
  return <div className="obs-page"><ObservationHeading title="组件健康" detail="分别查看业务事实源与可选观测组件的连接情况。"
    action={<Button loading={query.isFetching} onClick={() => void query.refetch()}>检查连接</Button>} />
    <Alert type="info" showIcon title="观测组件故障不会被显示为业务正常"
      description="组件不可用时保留明确状态；Grafana 使用独立登录，管理会话不会传递给数据源。" />
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refetch()}>
      {query.data && <section className="obs-panel"><ObservationTable rows={query.data.sources}
        fields={[
          ['source', '数据来源'], ['state', '连接状态'], ['checkedAt', '检查时间'],
        ]} /><Typography.Paragraph className="obs-data-time">
          检查于 {displayTime(query.data.checkedAt)}</Typography.Paragraph>
        {safeLink && <Button href={safeLink} target="_blank" rel="noopener noreferrer">打开 Grafana 运行指标 →</Button>}
      </section>}
    </QueryView></div>;
}
