import type { DataRow } from './types';

/** 各资源使用业务标识，避免批次、反馈和终态分布共用 undefined 行键后错误复用。 */
export function observationRowKey(row: DataRow): string {
  for (const field of ['id', 'callId', 'toolCallId', 'auditId', 'runId']) {
    if (row[field] !== null && row[field] !== undefined) return `${field}:${String(row[field])}`;
  }
  if (row.batchNo !== null && row.batchNo !== undefined) return `batch:${String(row.batchNo)}`;
  if (row.taskId) return JSON.stringify(['feedback', row.taskId, row.version]);
  if (row.purpose) {
    return JSON.stringify(['usage', row.purpose, row.provider, row.model, row.currency, row.priceVersion]);
  }
  // 部署来源和状态分布没有调用标识，使用其有限维度组合，而不是排列位置。
  return JSON.stringify(['dimension', row.source, row.name, row.type, row.status, row.state, row.sequence]);
}
