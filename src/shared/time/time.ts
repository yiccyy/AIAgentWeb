/**
 * 统一处理后端返回的绝对时间。
 *
 * 绝对时间必须携带时区信息（例如 `Z` 或 `+08:00`），解析后再交给浏览器
 * 的用户时区展示，避免各个页面分别处理时区导致同一时间显示不一致。
 */
export function parseAbsoluteTime(value?: string | number | null): Date | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 使用当前用户的浏览器时区展示绝对时间，格式由页面按场景传入。 */
export function formatAbsoluteTime(
  value: string | number | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = '时间未知',
): string {
  const date = parseAbsoluteTime(value);
  if (!date) {
    return fallback;
  }
  return new Intl.DateTimeFormat('zh-CN', options).format(date);
}
