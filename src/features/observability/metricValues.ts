import { displayValue } from './format';
import type { Metric, Overview } from './types';

/** 指标对象和数组分开读取，未知值保持空白，不以0代替采集缺口。 */
export function readMetric(data: Overview, key: string): Metric | null {
  const item = data.metrics[key];
  return item && !Array.isArray(item) && typeof item === 'object' ? item as Metric : null;
}

/** 比例按百分数展示，其余数值沿用统一格式，未知保持空白。 */
export function metricValue(metric: Metric | null): string {
  if (metric?.value === null || metric?.value === undefined) return '—';
  return metric.unit === 'ratio' ? `${(metric.value * 100).toFixed(1)}%` : displayValue(metric.value);
}

