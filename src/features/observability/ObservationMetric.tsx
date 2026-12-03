import { Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { metricValue } from './metricValues';
import { StatusTag } from './ObservationCommon';
import type { Metric } from './types';

interface MetricProps { label?: string; unit?: string; metric?: Metric | null; target?: string }
/** 主卡仅承担任务概况，样本和缺失口径始终随数字展示。 */
export function ObservationMetric({ label = '', unit = '', metric = null, target = '' }: MetricProps) {
  const value = metricValue(metric);
  return <section className="obs-metric" aria-label={label}><div className="obs-metric-label"><span>{label}</span>
    <StatusTag value={metric?.state ?? 'NOT_COLLECTED'} /></div><div className="obs-metric-value">
    {target ? <Link to={target} aria-label={`${label}：${value}，查看相关任务`}>{value}</Link> : value}
    {value !== '—' && <small>{unit}</small>}</div>
    <MetricCoverage metric={metric} /></section>;
}

interface CompactProps extends MetricProps { children?: ReactNode }
/** 模型与工具指标使用紧凑行，更多口径按需查看，避免总览不断增加卡片。 */
export function CompactMetric({ label = '', unit = '', metric = null, target = '', children = null }: CompactProps) {
  const value = metricValue(metric);
  return <div className="obs-compact-metric"><dt>{label}</dt><dd>
    <Tooltip title={<MetricCoverage metric={metric} />}>
      {target ? <Link to={target} aria-label={`${label}：${value}，查看相关任务`}>{value}</Link> : <span>{value}</span>}
    </Tooltip>{value !== '—' && unit && <small>{unit}</small>}
    {metric?.state !== 'OK' && <StatusTag value={metric?.state ?? 'NOT_COLLECTED'} />}{children}</dd></div>;
}

interface CoverageProps { metric?: Metric | null }
/** 样本、缺失与分子分母随指标展示，防止把局部数据误读成全量结果。 */
function MetricCoverage({ metric = null }: CoverageProps) {
  return <div className="obs-metric-foot">样本 {metric?.sampleCount ?? '—'} · 缺失 {metric?.missingCount ?? '—'}
    {metric?.numerator != null && metric.denominator != null
      && <span> · {metric.numerator} / {metric.denominator}</span>}
    {metric?.method === 'HISTOGRAM' && <span> · 直方图桶上界</span>}</div>;
}
