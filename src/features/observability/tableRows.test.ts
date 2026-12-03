import { describe, expect, it } from 'vitest';
import { observationRowKey } from './tableRows';

describe('观测表格行标识回归', () => {
  it('批次、状态、来源、反馈和费用分组具有可区分且与排序无关的标识', () => {
    const resources = [
      [{ batchNo: 0 }, { batchNo: 1 }],
      [{ status: 'FAILED' }, { status: 'COMPLETED' }],
      [{ source: 'TASK_DB' }, { source: 'PROMETHEUS' }],
      [{ taskId: 'task-a', version: 1 }, { taskId: 'task-b', version: 1 }],
      [{ purpose: 'MAIN_LOOP', provider: 'test', model: 'test', currency: 'CNY', priceVersion: 'v1' },
        { purpose: 'MAIN_LOOP', provider: 'test', model: 'test', currency: 'USD', priceVersion: 'v1' }],
    ];
    for (const rows of resources) {
      const keys = rows.map(observationRowKey);
      expect(new Set(keys).size).toBe(rows.length);
      expect([...rows].reverse().map(observationRowKey)).toEqual([...keys].reverse());
    }
  });
});
