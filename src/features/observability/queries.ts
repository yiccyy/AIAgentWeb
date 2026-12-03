import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import { observationRequest } from './api';
import type { DataPage } from './types';

/** 查询随页面卸载或筛选变化取消，不额外保留后台轮询。 */
export function useObservationQuery<T>(path: string, query = '', { poll = true } = {}) {
  return useQuery({ queryKey: ['observation', path, query], retry: false, refetchInterval: poll ? 30_000 : false,
    queryFn: ({ signal }) => observationRequest<T>(`${path}${query ? `?${query}` : ''}`, { signal }) });
}

/** 下一页只使用后端返回的游标；改变筛选后自动形成独立缓存与首项查询。 */
export function useObservationPages<T extends DataPage = DataPage>(path: string, query = '') {
  const client = useQueryClient();
  const queryKey = ['observation', path, 'pages', query];
  const result = useInfiniteQuery({ queryKey,
    initialPageParam: undefined as string | undefined, retry: false,
    queryFn: ({ signal, pageParam }) => {
      const search = new URLSearchParams(query);
      if (pageParam) search.set('cursor', pageParam);
      return observationRequest<T>(`${path}?${search}`, { signal });
    }, getNextPageParam: (last) => last.nextCursor ?? undefined });
  // 刷新必须从首项重新取得水位；保留旧首项用于刷新失败提示，禁止复用旧批次的后续游标。
  const refresh = async () => {
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<InfiniteData<T>>(queryKey, (data) => data
      ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data);
    return result.refetch();
  };
  return { ...result, refresh };
}
