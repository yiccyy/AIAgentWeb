import { Spin, Typography } from 'antd';

export function RouteLoadingFallback() {
  return (
    <main className="route-loading" aria-live="polite">
      <Spin size="large" />
      <Typography.Text type="secondary">正在加载工作台…</Typography.Text>
    </main>
  );
}
