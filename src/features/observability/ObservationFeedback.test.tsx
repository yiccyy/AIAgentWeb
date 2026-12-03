import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObservationFeedback } from './ObservationFeedback';

beforeEach(() => {
  // jsdom 不实现布局观察和伪元素样式，测试补齐浏览器接口，不替换业务行为。
  vi.stubGlobal('ResizeObserver', class {
    observe() { }
    unobserve() { }
    disconnect() { }
  });
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => computedStyle(element));
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query) => ({ matches: false, media: query,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function mountFeedback() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><ObservationFeedback taskId="task-test" /></QueryClientProvider>);
  return client;
}

describe('人工反馈并发更新', () => {
  it('冲突后停止提交，读取最新版本并由用户再次确认后才提交新版本', async () => {
    let reads = 0;
    const writes: Array<{ label: string; expectedVersion: number }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/feedback/history?size=20')) {
        return Response.json({ items: [], nextCursor: null });
      }
      if (init?.method === 'PUT') {
        writes.push(JSON.parse(String(init.body)));
        if (writes.length === 1) return Response.json({ code: 'OBS_VERSION_CONFLICT',
          message: '反馈已被修改，请刷新后重新确认' }, { status: 409 });
        return Response.json({ label: 'UNSURE', version: 3 });
      }
      reads += 1;
      return Response.json({ label: reads === 1 ? 'NOT_RESOLVED' : 'UNSURE', version: reads === 1 ? 1 : 2 });
    }));
    const client = mountFeedback();
    await screen.findByText('人工确认结果 · 当前版本 1');
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }));
    await screen.findByText('反馈已被修改，请刷新后重新确认');
    expect(screen.getByRole('button', { name: '保存反馈' })).toBeDisabled();
    expect(writes).toEqual([{ label: 'NOT_RESOLVED', expectedVersion: 1 }]);
    fireEvent.click(screen.getByRole('button', { name: '读取最新版本' }));
    await screen.findByText('人工确认结果 · 当前版本 2');
    expect(writes).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual({ label: 'UNSURE', expectedVersion: 2 });
    await screen.findByText('反馈已保存 · 版本 3');
    client.clear();
  });

  it('无标注时必须选择结果，不能以默认正反馈发送请求', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') throw new Error('未校验表单不应提交');
      return Response.json(url.includes('/history')
        ? { items: [], nextCursor: null } : { label: null, version: 0 });
    });
    vi.stubGlobal('fetch', fetcher);
    const client = mountFeedback();
    await screen.findByText('人工确认结果 · 当前版本 0');
    fireEvent.click(screen.getByRole('button', { name: '保存反馈' }));
    await screen.findByText('请选择有依据的确认结果');
    expect(fetcher.mock.calls.every(([, init]) => !init || init.method !== 'PUT')).toBe(true);
    client.clear();
  });
});
