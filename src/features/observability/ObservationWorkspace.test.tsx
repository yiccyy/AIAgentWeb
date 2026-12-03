import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App, ConfigProvider } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearObservationSession } from './api';
import { Component } from './ObservationWorkspace';

const session = {
  account: { username: 'test-admin', tenantScope: 'test-tenant' },
  csrfToken: 'test-csrf-token',
  expiresAt: '2099-01-01T00:00:00Z',
};
const clients: QueryClient[] = [];

beforeEach(() => {
  // Ant Design 使用媒体查询分配表单布局，测试保留真实组件而补齐浏览器环境能力。
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  clearObservationSession();
  vi.unstubAllGlobals();
});

/** 渲染真实认证入口、查询缓存和嵌套路由，不能只测试 login 函数而漏掉页面没有切换。 */
function renderWorkspace() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><ConfigProvider><App><MemoryRouter
    initialEntries={['/management/observability']}><Routes>
    <Route path="/management/observability" element={<Component />}>
      <Route index element={<p>受保护的观测页面</p>} />
    </Route>
  </Routes></MemoryRouter></App></ConfigProvider></QueryClientProvider>);
  return client;
}

/** 只替换 HTTP 边界，实际会话读取、登录和退出仍经过产品请求层与事件处理。 */
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('观测管理入口会话切换', () => {
  it('初始未登录，提交真实登录表单后立即展示管理页面并清除旧管理数据', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') return response(session);
      return response({ code: 'OBS_UNAUTHENTICATED', message: '请先登录' }, 401);
    });
    vi.stubGlobal('fetch', fetcher);
    const client = renderWorkspace();
    await screen.findByRole('button', { name: '登录管理端' });
    client.setQueryData(['observation', '/overview'], { previousTenantData: true });
    fireEvent.change(screen.getByLabelText('管理员账号'), { target: { value: 'test-admin' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } });
    fireEvent.click(screen.getByRole('button', { name: '登录管理端' }));

    expect(await screen.findByText('受保护的观测页面')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '观测管理导航' })).toBeInTheDocument();
    expect(screen.getByText('test-admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '登录管理端' })).not.toBeInTheDocument();
    expect(client.getQueryData(['observation', '/overview'])).toBeUndefined();
    const posted = fetcher.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(posted?.[0]).toBe('/api/agent/management/observability/session');
    expect(JSON.parse(String(posted?.[1]?.body))).toEqual({ username: 'test-admin', password: 'test-password' });
  });

  it('退出成功后立即回到登录入口，移除受保护页面及旧数据缓存', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      response(init?.method === 'DELETE' ? { revoked: true } : session));
    vi.stubGlobal('fetch', fetcher);
    const client = renderWorkspace();
    await screen.findByText('受保护的观测页面');
    client.setQueryData(['observation', '/tasks', 'pages'], { privateTasks: ['task-test'] });
    fireEvent.click(screen.getByRole('button', { name: /退\s*出/ }));

    expect(await screen.findByRole('button', { name: '登录管理端' })).toBeInTheDocument();
    expect(screen.queryByText('受保护的观测页面')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '观测管理导航' })).not.toBeInTheDocument();
    expect(client.getQueryData(['observation', '/tasks', 'pages'])).toBeUndefined();
    const deleted = fetcher.mock.calls.find(([, init]) => init?.method === 'DELETE');
    expect(deleted?.[0]).toBe('/api/agent/management/observability/session');
    expect(new Headers(deleted?.[1]?.headers).get('X-Observation-CSRF')).toBe(session.csrfToken);
  });

  it('登录失败保留表单与错误提示，不能显示受保护管理页面', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      response({ code: 'OBS_UNAUTHENTICATED', message: init?.method === 'POST'
        ? '账号或密码不正确' : '请先登录' }, 401));
    vi.stubGlobal('fetch', fetcher);
    renderWorkspace();
    await screen.findByRole('button', { name: '登录管理端' });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: '登录管理端' }));

    await waitFor(() => expect(screen.getByText('账号或密码不正确')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '登录管理端' })).toBeInTheDocument();
    expect(screen.queryByText('受保护的观测页面')).not.toBeInTheDocument();
  });
});
