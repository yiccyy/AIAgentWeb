import { Layout, Skeleton } from 'antd';
import { Suspense, useState } from 'react';
import { Outlet } from 'react-router';

import { SideNavigation } from '@/app/layout/SideNavigation';
import { TopHeader } from '@/app/layout/TopHeader';
import '@/app/layout/AppShell.css';

const { Content } = Layout;

export function AppShell() {
  const [navigationCollapsed, setNavigationCollapsed] = useState(false);

  const handleNavigate = () => {
    // 小屏选择菜单后主动收起侧栏，避免遮挡目标页面内容。
    if (window.matchMedia('(max-width: 1024px)').matches) {
      setNavigationCollapsed(true);
    }
  };

  return (
    <Layout className="app-shell">
      <SideNavigation
        collapsed={navigationCollapsed}
        onCollapse={setNavigationCollapsed}
        onBreakpoint={setNavigationCollapsed}
        onNavigate={handleNavigate}
      />
      <Layout className="app-main">
        <TopHeader />
        <Content className="app-content">
          <Suspense fallback={<Skeleton active paragraph={{ rows: 8 }} />}>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
    </Layout>
  );
}
