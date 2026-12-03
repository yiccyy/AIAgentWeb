import { apiConfig } from '@/shared/api/apiConfig';

export type ConversationMode = 'KNOWLEDGE' | 'PROBLEM';
export type ProblemAction = 'CONTINUE' | 'NEW';

export interface AgentTaskEvent {
  type:
    | 'TASK_STARTED'
    | 'STAGE_CHANGED'
    | 'CONTENT_DELTA'
    | 'TOOL_CALL_STARTED'
    | 'TOOL_CALL_COMPLETED'
    | 'TASK_COMPLETED'
    | 'TASK_FAILED';
  taskId?: string;
  eventSequence?: number;
  conversationId?: string;
  userMessageId?: number;
  assistantMessageId?: number;
  stage?: string;
  content?: string;
  answer?: string;
  toolCallId?: string;
  toolName?: string;
  displayName?: string;
  status?: string;
  summary?: string;
  durationMillis?: number;
  evidenceCount?: number;
  success?: boolean;
  toolExecutions?: AgentToolExecution[];
  elapsedMillis?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface AgentToolExecution {
  toolCallId: string;
  displayName: string;
  status: string;
  summary: string;
  durationMillis?: number;
  evidenceCount: number;
  success: boolean;
}

export interface AgentTaskSummary {
  taskId: string;
  status: string;
  elapsedMillis: number;
  // 思考阶段耗时；旧服务端未返回时由前端回退到任务总耗时。
  thinkingElapsedMillis?: number;
  stages: string[];
}

export interface AgentTaskTimelineStep {
  id: string;
  title: string;
  status: string;
  summary?: string;
  tools: AgentToolExecution[];
}

export interface AgentTaskTimeline {
  taskId: string;
  status: string;
  elapsedMillis: number;
  // 时间线对应的思考阶段耗时；生成回答阶段不计入该数值。
  thinkingElapsedMillis?: number;
  steps: AgentTaskTimelineStep[];
}

export interface AgentTaskStatus {
  taskId: string;
  status: string;
}

export interface AgentConversation {
  id: string;
  title: string;
  status: string;
  mode: ConversationMode;
  activeTaskId: string | null;
  activeProblemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMessage {
  id: number;
  sequenceNo: number;
  taskId: string;
  // 消息所属问题，用于前端展示和问题上下文隔离。
  problemId: string | null;
  previousMessageId: number | null;
  role: 'USER' | 'ASSISTANT' | string;
  status: string;
  content: string;
  createdAt: string;
  completedAt: string | null;
}

interface ListAgentConversationsOptions {
  page?: number;
  size?: number;
}

interface ListAgentMessagesOptions {
  afterId?: number;
  limit?: number;
}

interface CreateConversationResponse {
  id: string;
  mode: ConversationMode;
}

export interface SubmitTaskOptions {
  conversationId: string;
  content: string;
  mode: ConversationMode;
  problemAction: ProblemAction;
  currentProblemId: string | null;
  previousAssistantMessageId: number | null;
  idempotencyKey: string;
  signal?: AbortSignal;
}

interface SubmitTaskResponse {
  taskId: string;
}

export class AgentHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const userHeaders = {
  'X-Tenant-Id': 'local-tenant',
  'X-User-Id': 'local-user',
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...userHeaders,
      ...init?.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`请求失败（${response.status}）`);
  }
  return (await response.json()) as T;
}

/** 1、按当前用户读取会话；2、按页返回可恢复的会话摘要。 */
export function listAgentConversations({
  page = 0,
  size = 30,
}: ListAgentConversationsOptions = {}): Promise<AgentConversation[]> {
  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });
  return requestJson<AgentConversation[]>(
    `${apiConfig.agentBaseUrl}/v1/conversations?${params.toString()}`,
  );
}

/** 1、按会话 ID读取详情；2、返回服务端权威的活动任务和问题状态。 */
export function getAgentConversation(conversationId: string): Promise<AgentConversation> {
  return requestJson<AgentConversation>(
    `${apiConfig.agentBaseUrl}/v1/conversations/${encodeURIComponent(conversationId)}`,
  );
}

/** 1、按会话读取一页消息；2、保留失败和取消消息供页面展示。 */
export function listAgentMessages(
  conversationId: string,
  { afterId, limit = 100 }: ListAgentMessagesOptions = {},
): Promise<AgentMessage[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (afterId !== undefined) {
    params.set('afterId', String(afterId));
  }
  return requestJson<AgentMessage[]>(
    `${apiConfig.agentBaseUrl}/v1/conversations/${conversationId}/messages?${params.toString()}`,
  );
}

/** 1、按会话批量读取任务摘要；2、返回每轮耗时、状态和阶段历史。 */
export function listAgentTaskSummaries(
  conversationId: string,
  { limit = 100 }: { limit?: number } = {},
): Promise<AgentTaskSummary[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  return requestJson<AgentTaskSummary[]>(
    `${apiConfig.agentBaseUrl}/v1/conversations/${conversationId}/tasks?${params.toString()}`,
  );
}

/** 按需读取单轮任务详情，展开思考面板时才请求工具和证据摘要。 */
export function getAgentTaskTimeline(taskId: string): Promise<AgentTaskTimeline> {
  return requestJson<AgentTaskTimeline>(
    `${apiConfig.agentBaseUrl}/v1/tasks/${taskId}/timeline`,
  );
}

/** 周期探测只读取任务状态，确认结束后才读取完整时间线。 */
export function getAgentTaskStatus(taskId: string): Promise<AgentTaskStatus> {
  return requestJson<AgentTaskStatus>(`${apiConfig.agentBaseUrl}/v1/tasks/${taskId}/status`);
}

/** 1、顺序读取全部消息页；2、到达末页后返回完整历史，避免长会话漏掉最新回答。 */
export async function listAllAgentMessages(conversationId: string): Promise<AgentMessage[]> {
  const pageSize = 200;
  const messages: AgentMessage[] = [];
  let afterId: number | undefined;
  while (true) {
    const page = await listAgentMessages(conversationId, { afterId, limit: pageSize });
    messages.push(...page);
    if (page.length < pageSize) {
      return messages;
    }
    const nextAfterId = page.at(-1)?.id;
    if (!nextAfterId || nextAfterId === afterId) {
      throw new Error('会话历史分页游标异常，请稍后重试');
    }
    afterId = nextAfterId;
  }
}

/** 1、创建服务端会话；2、固定本次会话的答疑或排查模式。 */
export async function createAgentConversation(
  mode: ConversationMode,
): Promise<CreateConversationResponse> {
  const response = await fetch(`${apiConfig.agentBaseUrl}/v1/conversations`, {
    method: 'POST',
    headers: {
      ...userHeaders,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ mode }),
  });
  if (!response.ok) {
    throw new Error(`会话创建失败（${response.status}）`);
  }
  return (await response.json()) as CreateConversationResponse;
}

/** 1、按稳定幂等键提交任务；2、取得任务标识；3、由事件接口独立读取执行过程。 */
export async function submitAgentTask({
  conversationId,
  content,
  mode,
  problemAction,
  currentProblemId,
  previousAssistantMessageId,
  idempotencyKey,
  signal,
}: SubmitTaskOptions): Promise<string> {
  const response = await fetch(
    `${apiConfig.agentBaseUrl}/v1/conversations/${conversationId}/tasks/submit`,
    {
      method: 'POST',
      headers: {
        ...userHeaders,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        content,
        previousAssistantMessageId,
        problemAction: mode === 'PROBLEM' ? problemAction : undefined,
        currentProblemId: mode === 'PROBLEM' ? currentProblemId : undefined,
      }),
      signal,
    },
  );
  if (!response.ok) {
    throw new AgentHttpError(`任务提交失败（${response.status}）`, response.status);
  }
  const result = (await response.json()) as SubmitTaskResponse;
  return result.taskId;
}

/** 1、按任务读取已保存事件；2、恢复阶段和回答；3、直到任务终态结束。 */
export async function streamAgentTaskEvents(
  taskId: string,
  onEvent: (event: AgentTaskEvent, eventId: string | null) => void,
  signal?: AbortSignal,
  lastEventId?: string,
): Promise<void> {
  const response = await fetch(`${apiConfig.agentBaseUrl}/v1/tasks/${taskId}/events`, {
    headers: {
      ...userHeaders,
      Accept: 'text/event-stream',
      ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
    },
    signal,
  });
  if (!response.ok || !response.body) {
    throw new AgentHttpError(`任务事件恢复失败（${response.status}）`, response.status);
  }
  await readSseStream(response.body, onEvent);
}

/** 请求后端停止当前任务；远端工具是否已结束由服务端记录为 CANCELLED 或 UNKNOWN。 */
export async function cancelAgentTask(taskId: string): Promise<void> {
  const response = await fetch(`${apiConfig.agentBaseUrl}/v1/tasks/${taskId}/cancel`, {
    method: 'POST',
    headers: userHeaders,
  });
  if (!response.ok) {
    throw new Error(`任务取消失败（${response.status}）`);
  }
}

/** 1、按换行切分 SSE 数据块；2、读取 data JSON；3、忽略无法识别的心跳内容。 */
async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: AgentTaskEvent, eventId: string | null) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  let lines: string[] = [];

  const handleBlock = () => {
    const data = lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    const eventId = lines.find((line) => line.startsWith('id:'))?.slice(3).trim() ?? null;
    lines = [];
    if (data) {
      onEvent(JSON.parse(data) as AgentTaskEvent, eventId);
    }
  };

  while (true) {
    const result = await reader.read();
    buffer += decoder.decode(result.value, { stream: !result.done });
    let lineEnd = buffer.indexOf('\n');
    while (lineEnd >= 0) {
      const line = buffer.slice(0, lineEnd).replace(/\r$/, '');
      buffer = buffer.slice(lineEnd + 1);
      if (line === '') {
        handleBlock();
      } else {
        lines.push(line);
      }
      lineEnd = buffer.indexOf('\n');
    }
    if (result.done) {
      if (buffer.trim()) {
        lines.push(buffer.replace(/\r$/, ''));
      }
      handleBlock();
      break;
    }
  }
}
