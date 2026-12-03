import { Tooltip } from 'antd';
import { Link } from 'react-router';
import { StatusTag } from './ObservationCommon';
import { metricValue } from './metricValues';
import type { Metric } from './types';

interface RateProps { metric?: Metric | null; target?: string }
/** 只展示已进入执行且已终态的确认成功比例，UNKNOWN仍在分母内，不能解释为准确率。 */
export function ToolExecutionRate({ metric = null, target = '' }: RateProps) {
  const empty = metric?.value == null && metric?.sampleCount === 0
    && ['OK', 'NO_DATA', 'PARTIAL'].includes(metric.state);
  const value = empty ? '无执行样本' : metricValue(metric);
  return <span className="obs-execution-rate"><Tooltip title="成功 / 已执行终态；结果未知计入分母，不代表已确认失败。">
    {target ? <Link to={target} aria-label={`实际执行成功率：${value}，查看相关任务`}>{value}</Link>
      : <span>{value}</span>}</Tooltip>
    {metric?.numerator != null && metric.denominator != null && <small>
      {metric.numerator} / {metric.denominator}</small>}
    {metric?.state !== 'OK' && metric?.state !== 'NO_DATA'
      && <StatusTag value={metric?.state ?? 'NOT_COLLECTED'} />}
    <small>缺失 {metric?.missingCount ?? '—'} · 含结果未知终态</small>
  </span>;
}
