import { Empty } from 'antd';
import { displayTime, displayValue } from './format';
import { QueryView } from './ObservationCommon';
import { useObservationQuery } from './queries';
import type { Trend } from './types';

/** 趋势延续固定窗口，只展示真实样本，空桶不补造为零。 */
interface TrendProps { query?: string }
export function ObservationTaskTrend({ query = '' }: TrendProps) {
  const parameters = new URLSearchParams(query);
  const hours = (Date.parse(parameters.get('to') ?? '') - Date.parse(parameters.get('from') ?? '')) / 3_600_000;
  parameters.set('step', hours > 400 ? '1d' : hours > 30 ? '1h' : '5m');
  const result = useObservationQuery<Trend>('/trends', parameters.toString());
  return <QueryView pending={result.isPending} error={result.error} retry={() => void result.refetch()}>
    {result.data?.points.length ? <TrendChart points={result.data.points} />
      : <Empty description="当前窗口暂无任务趋势，执行真实任务后会显示数据" />}</QueryView>;
}

interface ChartProps { points?: Trend['points'] }
/** 趋势只连接真实桶，保留原始时间和任务数量供查看。 */
function TrendChart({ points = [] }: ChartProps) {
  const maximum = Math.max(1, ...points.map((point) => point.value));
  const width = 800, height = 200, inset = 24;
  const coordinates = points.map((point, index) => ({ ...point,
    x: inset + (index / Math.max(1, points.length - 1)) * (width - inset * 2),
    y: height - inset - (point.value / maximum) * (height - inset * 2),
  }));
  return <><svg className="obs-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="真实任务进入趋势">
    {[0, 0.5, 1].map((tick) => <g key={tick}><line className="obs-chart-grid" x1={inset} x2={width - inset}
      y1={inset + tick * (height - inset * 2)} y2={inset + tick * (height - inset * 2)} />
      <text className="obs-chart-axis" x={0} y={inset + tick * (height - inset * 2)}>
        {displayValue(maximum * (1 - tick))}</text></g>)}
    <polyline className="obs-chart-line" points={coordinates.map((point) => `${point.x},${point.y}`).join(' ')} />
    {coordinates.map((point) => <circle className="obs-chart-point" key={point.at} cx={point.x} cy={point.y} r={4}>
      <title>{displayTime(point.at)}：{point.value} 个任务</title></circle>)}</svg>
    <div className="obs-chart-labels"><span>{displayTime(points[0]?.at)}</span>
      <span>{displayTime(points.at(-1)?.at)}</span></div></>;
}
