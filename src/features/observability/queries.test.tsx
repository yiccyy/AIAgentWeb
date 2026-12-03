import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useObservationPages } from './queries';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function createQueryWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: PropsWithChildren) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { wrapper, client };
}

function page(id: string, nextCursor: string | null = null) {
  return new Response(JSON.stringify({ items: [{ id }], nextCursor, snapshotAt: '2026-11-14T00:00:00Z' }));
}

describe('观测游标分页', () => {
  it('读取下一页后刷新会重新从首项取水位，不重用旧页的游标', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page('old-first', 'old-cursor'))
      .mockResolvedValueOnce(page('old-second')).mockResolvedValueOnce(page('new-first', 'new-cursor'));
    vi.stubGlobal('fetch', fetcher);
    const { wrapper, client } = createQueryWrapper();
    const { result } = renderHook(() => useObservationPages('/tasks', 'mode=ALL'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(fetcher.mock.calls[1][0]).toContain('cursor=old-cursor');
    await act(() => result.current.refresh());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));
    await waitFor(() => expect(result.current.data?.pages[0].items[0].id).toBe('new-first'));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2][0]).not.toContain('cursor');
    client.clear();
  });

  it('游标失效保留已有页，显式恢复从首项开始', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page('first', 'expired-cursor'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'OBS_CURSOR_EXPIRED', message: '游标已失效' }),
        { status: 400 })).mockResolvedValueOnce(page('recovered'));
    vi.stubGlobal('fetch', fetcher);
    const { wrapper, client } = createQueryWrapper();
    const { result } = renderHook(() => useObservationPages('/tasks'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.error).toMatchObject({ code: 'OBS_CURSOR_EXPIRED' }));
    expect(result.current.data?.pages[0].items[0].id).toBe('first');
    await act(() => result.current.refresh());
    await waitFor(() => expect(result.current.data?.pages[0].items[0].id).toBe('recovered'));
    expect(fetcher.mock.calls[2][0]).not.toContain('cursor');
    client.clear();
  });
});
