import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObservationEvaluationDetail } from './ObservationEvaluationDetail';
import { Component as QualityPage } from './ObservationQuality';

const runId = '51e8564c-13fd-4f8f-8623-f1cb207d14cb';
const taskId = 'e6573760-8b31-4f7a-9c2c-5a6afd1ecf9e';
const range = 'from=2026-11-14T00%3A00%3A00Z&to=2026-11-15T00%3A00%3A00Z&mode=PROBLEM';
const base = '/api/agent/management/observability/evaluations';
const run = { id: runId, datasetVersion: 'dataset-v1', implementationHash: 'implementation-v1',
  sourceHash: 'a'.repeat(64), sampleCount: 2, passedCount: 1, createdAt: '2026-11-15T00:00:00Z' };
const clients: QueryClient[] = [];

beforeEach(() => {
  // 表格依赖浏览器尺寸观察；jsdom 无布局，补齐观察接口但仍渲染真实表格与抽屉。
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  });
  const computedStyle = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element));
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn() })));
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
});

/** 使用真实页面、抽屉、查询缓存和请求层，只替换网络以覆盖列表入口及样本分页。 */
function mount(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><ConfigProvider><MemoryRouter
    initialEntries={[`/management/observability/evaluations?${range}`]}>{children}</MemoryRouter>
  </ConfigProvider></QueryClientProvider>);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function page(items: unknown[], nextCursor: string | null = null) {
  return { items, nextCursor, snapshotAt: '2026-11-15T00:00:00Z' };
}

describe('评测运行与样本详情', () => {
  it('从列表查看样本，按后端游标读取下一页并保留关联任务的时间范围', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://test.local');
      if (url.pathname === base) return json(page([run]));
      if (url.pathname === `${base}/${runId}`) return json({ ...run, answer: '测试原始正文' });
      return json(url.searchParams.has('cursor')
        ? page([{ sampleId: 'sample-b', passed: false, method: 'HUMAN', taskId: null }])
        : page([{ sampleId: 'sample-a', passed: true, method: 'RULE', taskId,
          toolResult: '测试原始正文' }], 'cursor-next-1'));
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<QualityPage />);
    const openButton = await screen.findByRole('button', { name: '查看样本' });
    expect(openButton).toBeEnabled();
    fireEvent.click(openButton);
    await waitFor(() => expect(fetcher.mock.calls.some(([input]) => String(input) === `${base}/${runId}`)).toBe(true));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('评测运行与样本')).toBeInTheDocument();
    expect(await within(dialog).findByText('sample-a')).toBeInTheDocument();
    expect(within(dialog).getByText('implementation-v1')).toBeInTheDocument();
    expect(within(dialog).queryByText('测试原始正文')).not.toBeInTheDocument();
    const link = within(dialog).getByRole('link', { name: '查看关联任务' });
    const target = new URL(link.getAttribute('href') ?? '', 'http://test.local');
    expect(target.pathname).toBe(`/management/observability/tasks/${taskId}`);
    expect(target.searchParams.get('from')).toBe('2026-11-14T00:00:00Z');
    expect(target.searchParams.get('mode')).toBe('PROBLEM');
    fireEvent.click(within(dialog).getByRole('button', { name: '继续读取下一页' }));
    expect(await within(dialog).findByText('sample-b')).toBeInTheDocument();
    expect(within(dialog).getByText('sample-a')).toBeInTheDocument();
    expect(fetcher.mock.calls.some(([input]) => String(input).includes('cursor=cursor-next-1'))).toBe(true);
  });

  it('运行查询失败提供重试，成功后明确展示空样本而不生成模拟结果', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/samples')) return json(page([]));
      attempts += 1;
      return attempts === 1 ? json({ code: 'OBS_SOURCE_UNAVAILABLE', message: '评测来源暂不可用' }, 503) : json(run);
    }));
    mount(<ObservationEvaluationDetail runId={runId} range={range} />);
    expect(await screen.findByText('评测来源暂不可用')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    expect(await screen.findByText('当前窗口暂无记录')).toBeInTheDocument();
    expect(screen.getByText('有效样本数')).toBeInTheDocument();
  });

  it('关闭抽屉取消仍在加载的详情查询，不保留隐藏查询', async () => {
    const aborted = vi.fn();
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted();
          reject(new DOMException('请求取消', 'AbortError'));
        }, { once: true });
      }));
    vi.stubGlobal('fetch', fetcher);
    mount(<ClosableDetail />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(screen.getByText('正在读取真实运行数据')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(await screen.findByText('详情已关闭')).toBeInTheDocument();
    await waitFor(() => expect(aborted).toHaveBeenCalledOnce());
  });
});

/** 与列表一致，通过卸载关闭，验证关闭行为确实结束当前网络读取。 */
function ClosableDetail() {
  const [open, setOpen] = useState(true);
  return open ? <ObservationEvaluationDetail runId={runId} onClose={() => setOpen(false)} /> : <p>详情已关闭</p>;
}
