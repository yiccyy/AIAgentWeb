import {
  CloseOutlined,
  FileTextOutlined,
  MenuOutlined,
  ReadOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import { Button, Layout, Menu, Select, Space, Tag, Typography } from 'antd';
import { Suspense, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';

import { RouteLoadingFallback } from '@/app/RouteLoadingFallback';
import { useKnowledgeBaseSelection } from '@/shared/hooks/useKnowledgeBaseSelection';
import '@/app/management/ManagementShell.css';

const { Header, Sider, Content } = Layout;

const managementNavigation = [
  {
    key: '/management/knowledge',
    icon: <ReadOutlined />,
    label: '知识库概览',
  },
  {
    key: '/management/documents',
    icon: <FileTextOutlined />,
    label: '文档管理',
  },
];

interface ManagementSideNavigationProps {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  onNavigate: (path: string) => void;
}

function ManagementSideNavigation({
  collapsed,
  onCollapse,
  onNavigate,
}: ManagementSideNavigationProps) {
  const location = useLocation();

  return (
    <Sider
      className="management-sider"
      width={248}
      breakpoint="lg"
      collapsedWidth={0}
      collapsible
      collapsed={collapsed}
      trigger={null}
      onCollapse={onCollapse}
      onBreakpoint={onCollapse}
    >
      <div className="management-brand-lockup">
        <span className="management-brand-mark" aria-hidden="true">
          <RobotOutlined />
        </span>
        <span>
          <strong>RAG 管理</strong>
          <small>知识运营中心</small>
        </span>
        <Button
          className="management-mobile-close"
          type="text"
          icon={<CloseOutlined />}
          aria-label="关闭管理导航"
          onClick={() => onCollapse(true)}
        />
      </div>
      <Menu
        className="management-menu"
        theme="dark"
        mode="inline"
        items={managementNavigation}
        selectedKeys={[location.pathname.startsWith('/management/documents')
          ? '/management/documents'
          : '/management/knowledge']}
        onClick={({ key }) => onNavigate(key)}
      />
      <div className="management-sider-footnote">
        <span className="status-dot" aria-hidden="true" />
        独立于聊天页面的管理入口
      </div>
    </Sider>
  );
}

export function ManagementShell() {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { knowledgeBases, knowledgeBasesQuery, selectedId, setSelectedId } =
    useKnowledgeBaseSelection();
  const knowledgeBaseOptions = knowledgeBases.length
    ? knowledgeBases.map((knowledgeBase) => ({
      value: knowledgeBase.knowledgeBaseId,
      label: `${knowledgeBase.knowledgeBaseId}（${knowledgeBase.documentCount} 篇）`,
    }))
    : [{ value: selectedId, label: selectedId }];

  const handleNavigate = (path: string) => {
    navigate({ pathname: path, search: location.search });
    if (window.matchMedia('(max-width: 1024px)').matches) {
      setCollapsed(true);
    }
  };

  return (
    <Layout className="management-shell">
      <ManagementSideNavigation
        collapsed={collapsed}
        onCollapse={setCollapsed}
        onNavigate={handleNavigate}
      />
      <Layout className="management-main">
        <Header className="management-header">
          <Space className="management-header-leading" size={12} align="center">
            <Button
              className="management-mobile-menu"
              type="text"
              icon={<MenuOutlined />}
              aria-label="打开管理导航"
              onClick={() => setCollapsed(false)}
            />
            <div>
              <Typography.Text className="management-header-kicker">
                KNOWLEDGE OPERATIONS
              </Typography.Text>
              <Typography.Title level={4}>RAG 知识管理</Typography.Title>
            </div>
          </Space>
          <Space className="management-header-actions" size={12}>
            <Select
              className="management-knowledge-base-select"
              aria-label="选择知识库"
              value={selectedId}
              options={knowledgeBaseOptions}
              loading={knowledgeBasesQuery.isPending}
              disabled={knowledgeBasesQuery.isError && knowledgeBases.length === 0}
              onChange={setSelectedId}
            />
            <Tag color="blue">管理端</Tag>
          </Space>
        </Header>
        <Content className="management-content">
          <Suspense fallback={<RouteLoadingFallback />}>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
    </Layout>
  );
}
