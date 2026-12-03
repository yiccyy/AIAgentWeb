/** 管理接口类型与后端共同契约对应，未知数据保留为空。 */
export interface AdminSession {
  account: { username: string; tenantScope: string };
  csrfToken: string;
  expiresAt: string;
}

export interface Metric {
  value: number | null;
  unit: string;
  state: string;
  sampleCount: number;
  missingCount: number;
  p50?: number | null;
  p95?: number | null;
  numerator?: number | null;
  denominator?: number | null;
  watermark?: string | null;
  method?: string | null;
  scope?: 'TENANT' | 'DEPLOYMENT';
}

export type DataRow = Record<string, unknown>;

export interface DataPage {
  items: DataRow[];
  nextCursor: string | null;
  snapshotAt: string;
  state?: string;
}

export interface Overview {
  asOf: string;
  range: { from: string; to: string; mode: string };
  metrics: Record<string, Metric | DataRow[] | number | null>;
  sources: DataRow[];
}

export interface TaskDetail {
  task: DataRow;
  asOf: string;
  models: DataPage;
  tools: DataPage;
  stages: DataPage;
  events: DataPage;
  batches: DataRow[];
  truncated: boolean;
}

export interface Usage {
  asOf: string;
  groups: DataRow[];
  unknownUsageCount: number;
  unknownPriceCount: number;
}

export interface Trend {
  points: Array<{ at: string; value: number; sampleCount: number }>;
  asOf: string;
}

export interface Health {
  checkedAt: string;
  sources: DataRow[];
  grafanaUrl: string;
}

/** 工具摘要只统计真实记录，非成功终态不包含等待或运行中的调用。 */
export interface ToolSummary {
  callCount: number | null;
  succeededCount: number | null;
  nonSuccessCount: number | null;
  executionSuccessRate: Metric;
}

/** 压缩汇总保留覆盖状态，已知部分耗时不能冒充完整任务占比。 */
export interface CompressionSummary {
  state: 'OK' | 'NOT_APPLICABLE' | 'NOT_COLLECTED' | 'PARTIAL' | 'UNAVAILABLE';
  triggerCount: number | null;
  completedCount: number | null;
  activeCount: number | null;
  totalDurationMs: number | null;
  durationRatio: Metric;
  missingCount: number | null;
  firstNodeId: string | null;
}

/** 摘要接口只读取任务事实，分类明细在用户展开后加载。 */
export interface TaskSummary {
  task: DataRow;
  toolSummary?: ToolSummary | null;
  compression?: CompressionSummary | null;
  asOf: string;
  sources: DataRow[];
}

/** 统一节点保存原始关联；时间缺口不能按相邻节点推算。 */
export interface TimelineNode extends DataRow {
  id: string;
  kind: string;
  label: string;
  parentId: string | null;
  modelRound: number | null;
  batchNo: number | null;
  toolCallId: string | null;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  errorClass: string | null;
  missingFields: string[];
  details: DataRow;
}

export interface TimelinePage extends DataPage {
  items: TimelineNode[];
  sources: DataRow[];
  focusedNode: TimelineNode | null;
}
