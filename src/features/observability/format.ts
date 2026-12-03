/** 空值与真实零值分开，避免未知信息在界面上被误读为正常。 */
export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '是' : '否';
  return '—';
}

export function displayTime(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value));
}

export const stateLabels: Record<string, string> = {
  OK: '正常', NO_DATA: '暂无样本', NOT_COLLECTED: '尚未采集', UNKNOWN: '未知',
  UNAVAILABLE: '不可用', STALE: '数据过期', PARTIAL: '数据有缺口', NOT_APPLICABLE: '不适用',
  RUNNING: '执行中', PENDING: '等待中', SUCCEEDED: '成功', FAILED: '失败', TIMEOUT: '超时',
  REJECTED: '已拒绝', CANCELLED: '已取消', INTERRUPTED: '已中断', COMPLETED: '执行完成',
  CONTINUE: '继续排查', NEED_USER_CONFIRMATION: '需要用户补充', RESOLVED: '模型判定已解决',
  UNABLE_TO_CONFIRM: '无法确认', CONFIRMED_RESOLVED: '人工确认已解决', NOT_RESOLVED: '尚未解决',
  UNSURE: '暂无法判断', MAIN_LOOP: '主循环', CONTEXT_SUMMARY: '上下文摘要',
  CONVERSATION_TITLE: '会话标题', EVALUATION: '独立评测', LEGACY_UNKNOWN: '历史用途未知',
  AUTH_REQUIRED: '服务在线，需要登录', KNOWLEDGE: '知识答疑', PROBLEM: '问题排查', DERIVED: '持久化记录还原',
  PLANNED: '计划已保存', TERMINAL: '成员已终态', PROVIDER: '供应商实际用量',
  TASK_START: '任务开始', TASK_END: '任务结束', MODEL: '模型调用', TOOL: '工具调用', BATCH: '工具批次',
  RESULT_APPEND: '工具结果回填', FIRST_ANSWER: '首段回答已写出',
  APPENDED: '完整结果已回填', STOPPED: '批次已中止', PUBLISHED: '已投递',
  RECORDED: '实际采集', CONTEXT_PREPARE: '上下文准备', CONTEXT_COMPRESS: '上下文压缩',
  KNOWLEDGE_SEARCH: '知识检索', SERVICE_ENTRY_SEARCH: '服务入口检索',
  TASK_DB: '任务数据', MODEL_DB: '模型调用数据', TOOL_DB: '工具执行数据',
  STAGE_DB: '阶段执行数据', TASK_TIMELINE: '任务链路数据', QUALITY_DB: '反馈与评测数据',
  PROMETHEUS: 'Prometheus 采集', GRAFANA: 'Grafana 图表', RULE: '规则评测',
  HUMAN: '人工评测', MODEL_JUDGE: '模型评测',
  AGENT_SERVICE: '智能体服务', MCP_SERVICE: '工具服务', RAG_SERVICE: '知识检索服务',
  RAG_MANAGER: '知识库管理服务', SANDBOX_SERVICE: '沙箱服务',
};

export function stateText(value: unknown): string {
  return typeof value === 'string' ? stateLabels[value] ?? value : '—';
}
