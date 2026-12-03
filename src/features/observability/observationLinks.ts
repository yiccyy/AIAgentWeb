/** 下钻只携带共同时间和模式，再显式设置来源，避免沿用无关筛选造成漏查。 */
export function taskListLink(query: string, values: Record<string, string> = {}): string {
  const current = new URLSearchParams(query);
  const next = new URLSearchParams();
  ['from', 'to', 'mode'].forEach((key) => {
    const value = current.get(key);
    if (value) next.set(key, value);
  });
  Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); });
  return `/management/observability/tasks?${next}`;
}

/** 相关调用只影响详情定位，原筛选完整保留以支持返回列表。 */
export function taskDetailLink(taskId: string, query: string, nodeId: unknown = null): string {
  const next = new URLSearchParams(query);
  if (typeof nodeId === 'string' && nodeId) next.set('focusId', nodeId);
  else next.delete('focusId');
  return `/management/observability/tasks/${encodeURIComponent(taskId)}?${next}`;
}
