import { DashboardOutlined, DatabaseOutlined, ExperimentOutlined, HeartOutlined,
  LogoutOutlined, MessageOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Space, Spin, Tag, Typography } from 'antd';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { clearObservationSession, login, logout, readSession } from './api';
import type { AdminSession } from './types';
import './observability.css';

const sessionKey = ['observation', 'session'];
const navigation = [
  { path: '', label: '运行总览', icon: <DashboardOutlined /> },
  { path: '/tasks', label: '任务记录', icon: <UnorderedListOutlined /> },
  { path: '/usage', label: '用量与费用', icon: <DatabaseOutlined /> },
  { path: '/feedback', label: '人工反馈', icon: <MessageOutlined /> },
  { path: '/evaluations', label: '评测记录', icon: <ExperimentOutlined /> },
  { path: '/health', label: '组件健康', icon: <HeartOutlined /> },
];

/** 会话失效立即清理管理数据缓存，不能让旧页面继续显示为有权访问。 */
function useSessionExpiry() {
  const client = useQueryClient();
  useEffect(() => {
    const expire = () => {
      clearObservationSession();
      client.removeQueries({ predicate: (query) => query.queryKey[0] === 'observation'
        && query.queryKey[1] !== 'session' });
      client.setQueryData(sessionKey, null);
    };
    window.addEventListener('observation-session-expired', expire);
    return () => window.removeEventListener('observation-session-expired', expire);
  }, [client]);
}

export function Component() {
  useSessionExpiry();
  const session = useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => readSession(signal), retry: false });
  if (session.isPending) return <div className="obs-loading obs-full-height"><Spin description="正在验证管理会话" /></div>;
  if (session.error) return <div className="obs-login"><Alert type="error" showIcon title="管理服务暂不可用"
    description={session.error.message} action={<Button onClick={() => void session.refetch()}>重试连接</Button>} /></div>;
  if (!session.data) return <ObservationLogin />;
  return <ObservationShell session={session.data} />;
}

function ObservationLogin() {
  const client = useQueryClient();
  const mutation = useMutation({ mutationFn: (values: { username: string; password: string }) =>
    login(values.username, values.password), onSuccess: (data) => {
      // 保留活跃的会话查询，更新同一观察对象才能立即切换登录状态。
      client.removeQueries({ predicate: (query) => query.queryKey[0] === 'observation'
        && query.queryKey[1] !== 'session' });
      client.setQueryData(sessionKey, data);
    } });
  return <main className="obs-login"><section className="obs-login-intro">
    <Typography.Text className="obs-kicker">AIAgent · 运行观测</Typography.Text>
    <h1>让每一次排障，<br />都有迹可循。</h1><p>从运行趋势深入执行现场，查看真实任务、模型调用与工具结果。</p>
    <Space><Tag>真实数据</Tag><Tag>独立管理权限</Tag><Tag>执行过程可追溯</Tag></Space>
    <Link to="/agent" className="obs-back-link">返回排障工作台 →</Link>
  </section><section className="obs-login-panel"><Typography.Title level={2}>登录观测中心</Typography.Title>
    <Typography.Paragraph type="secondary">使用本机初始化的管理员账号。聊天用户身份不授予管理权限。</Typography.Paragraph>
    {mutation.error && <Alert type="error" showIcon title={mutation.error.message} />}
    <Form layout="vertical" initialValues={{ username: 'observer' }} onFinish={(values) => mutation.mutate(values)}>
      <Form.Item label="管理员账号" name="username" rules={[{ required: true, message: '请输入账号' },
        { max: 64, message: '账号最多 64 个字符' }]}><Input autoComplete="username" size="large" /></Form.Item>
      <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' },
        { max: 256, message: '密码过长' }]}><Input.Password autoComplete="current-password" size="large" /></Form.Item>
      <Button block type="primary" htmlType="submit" size="large" loading={mutation.isPending}>登录管理端</Button>
    </Form><p className="obs-login-note">会话仅用于本机管理入口，密码不会保存在浏览器中。</p>
  </section></main>;
}

interface ShellProps { session: AdminSession }
function ObservationShell({ session }: ShellProps) {
  const client = useQueryClient();
  const location = useLocation();
  const parameters = new URLSearchParams(location.search);
  const shared = new URLSearchParams();
  ['from', 'to', 'mode'].forEach((key) => { const value = parameters.get(key); if (value) shared.set(key, value); });
  const { message } = App.useApp();
  const mutation = useMutation({ mutationFn: logout, onSuccess: () => {
    // 会话查询保持订阅，只清空管理内容，避免退出后仍停留在旧工作区。
    client.removeQueries({ predicate: (query) => query.queryKey[0] === 'observation'
      && query.queryKey[1] !== 'session' });
    client.setQueryData(sessionKey, null);
  }, onError: (error) => void message.error(error.message) });
  return <div className="obs-workspace"><aside className="obs-sidebar"><Link to="/management/observability"
    className="obs-brand"><span className="obs-brand-mark">A</span><span>AIAgent<strong>观测中心</strong></span></Link>
    <nav aria-label="观测管理导航">{navigation.map((item) => <NavLink key={item.path}
      to={{ pathname: `/management/observability${item.path}`, search: shared.toString() }}
      end={item.path === ''} aria-label={item.label} title={item.label}>
      {item.icon}<span>{item.label}</span></NavLink>)}</nav>
    <Link className="obs-sidebar-back" to="/agent">← 返回排障工作台</Link>
  </aside><div className="obs-main"><header className="obs-topbar"><Space>
    <span className="obs-online-dot" /><Typography.Text>本地运行环境</Typography.Text></Space>
    <Space wrap><Tag>租户：{session.account.tenantScope}</Tag><Typography.Text>{session.account.username}</Typography.Text>
      <Button type="text" icon={<LogoutOutlined />} loading={mutation.isPending}
        onClick={() => mutation.mutate()}>退出</Button>
    </Space></header><main className="obs-content"><Outlet /></main></div></div>;
}
