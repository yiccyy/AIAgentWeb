import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/** 首次固定绝对窗口，页面刷新和下一页不悄悄移动时间范围。 */
export function useObservationRange() {
  const [initial] = useState(() => {
    const to = new Date();
    return { to: to.toISOString(), from: new Date(to.getTime() - 86_400_000).toISOString() };
  });
  const [search, setSearch] = useSearchParams();
  const from = search.get('from') ?? initial.from;
  const to = search.get('to') ?? initial.to;
  const mode = search.get('mode') ?? 'ALL';
  // 首项绝对窗口进入 URL 后，刷新、详情返回和不同控件读取的是同一份时间范围。
  useEffect(() => {
    if (search.has('from') && search.has('to') && search.has('mode')) return;
    setSearch((current) => {
      const next = new URLSearchParams(current);
      if (!next.has('from')) next.set('from', from);
      if (!next.has('to')) next.set('to', to);
      if (!next.has('mode')) next.set('mode', mode);
      return next;
    }, { replace: true });
  }, [search, setSearch, from, to, mode]);
  const query = new URLSearchParams({ from, to, mode });
  ['status', 'outcome', 'errorClass', 'purpose', 'provider', 'model',
    'source', 'sourceStatus', 'timeField', 'toolName', 'executionOnly'].forEach((key) => {
    const value = search.get(key);
    if (value) query.set(key, value);
  });
  const update = (values: Record<string, string>) => {
    const next = new URLSearchParams(query);
    Object.entries(values).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key));
    next.delete('cursor');
    setSearch(next);
  };
  const preset = (hours: number) => {
    const end = new Date();
    update({ from: new Date(end.getTime() - hours * 3_600_000).toISOString(), to: end.toISOString() });
  };
  return { query: query.toString(), from, to, mode, update, preset, search };
}
