import { Alert, Button, Select, Space, Typography } from 'antd';
import { displayTime } from './format';
import { ObservationHeading, ObservationTable, QueryView, RangeToolbar } from './ObservationCommon';
import { useObservationQuery } from './queries';
import type { Usage } from './types';
import { useObservationRange } from './useObservationRange';

const fields: Array<[string, string]> = [['purpose', '调用用途'], ['provider', '提供方'], ['model', '模型'],
  ['callCount', '调用数'], ['promptTokens', '输入 Token'], ['completionTokens', '输出 Token'],
  ['knownCost', '已知估算费用'], ['currency', '币种'], ['priceVersion', '价格版本'], ['state', '完整度']];

export function Component() {
  const range = useObservationRange();
  const query = useObservationQuery<Usage>('/usage', range.query);
  return <div className="obs-page"><ObservationHeading title="用量与费用" detail="按供应商实际用量统计，费用保留币种和价格版本。"
    action={<Button loading={query.isFetching} onClick={() => void query.refetch()}>刷新数据</Button>} />
    <RangeToolbar range={range} /><Space><Typography.Text>调用用途</Typography.Text>
      <Select aria-label="模型调用用途" value={range.search.get('purpose') ?? 'ALL'}
        onChange={(purpose) => range.update({ purpose })} options={[
          { value: 'ALL', label: '在线业务（不含评测）' }, { value: 'MAIN_LOOP', label: '主循环' },
          { value: 'CONTEXT_SUMMARY', label: '上下文摘要' }, { value: 'CONVERSATION_TITLE', label: '会话标题' },
          { value: 'EVALUATION', label: '独立评测' }, { value: 'LEGACY_UNKNOWN', label: '历史用途未知' },
        ]} /></Space><Alert type="info" showIcon title="未知用量与缺少价格的调用不按零成本统计"
      description="已知费用只覆盖有供应商用量和适用价格的调用；不同币种分别汇总，不代表供应商账单。" />
    <QueryView pending={query.isPending} error={query.error} hasData={Boolean(query.data)}
      retry={() => void query.refetch()}>
      {query.data && <><div className="obs-toolbar"><span>用量缺失：{query.data.unknownUsageCount} 次</span>
        <span>价格缺失：{query.data.unknownPriceCount} 次</span>
        <span>读取时间：{displayTime(query.data.asOf)}</span></div>
        <section className="obs-panel"><ObservationTable rows={query.data.groups} fields={fields} /></section></>}
    </QueryView></div>;
}
