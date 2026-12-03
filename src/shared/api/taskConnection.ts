import {
  AgentHttpError,
  getAgentTaskTimeline,
  streamAgentTaskEvents,
  submitAgentTask,
  type AgentTaskEvent,
  type AgentTaskTimeline,
  type SubmitTaskOptions,
} from '@/shared/api/agentApi';

interface FollowTaskOptions {
  taskId: string;
  signal: AbortSignal;
  onEvent: (event: AgentTaskEvent) => void;
  onConnectionIssue: () => void;
  onConnectionRestored: () => void;
}

/** 等待网络恢复或退避时间结束，任务停止监听时立即取消等待。 */
function waitForReconnect(attempt: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('任务连接已取消', 'AbortError'));
      return;
    }
    let timer: number | undefined;
    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', complete);
      document.removeEventListener('visibilitychange', onVisible);
      signal.removeEventListener('abort', onAbort);
    };
    const complete = () => {
      cleanup();
      resolve();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        complete();
      }
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('任务连接已取消', 'AbortError'));
    };
    // 长时间故障继续低频探测；网络离线时只等待系统恢复通知，避免无意义请求。
    if (navigator.onLine) {
      const delay = Math.min(1000 * 2 ** Math.min(attempt, 5), 30_000);
      timer = window.setTimeout(complete, delay * (0.8 + Math.random() * 0.4));
    }
    window.addEventListener('online', complete);
    document.addEventListener('visibilitychange', onVisible);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 持续跟随服务端任务，连接错误只影响观察，不改变任务终态。
 * 执行步骤：1、带游标读取事件；2、断开时查询权威状态；3、仍运行则退避重连。
 */
export async function followAgentTask({
  taskId,
  signal,
  onEvent,
  onConnectionIssue,
  onConnectionRestored,
}: FollowTaskOptions): Promise<AgentTaskTimeline | null> {
  let lastEventId: string | undefined;
  let retryAttempt = 0;
  const receivedSequences = new Set<number>();
  while (!signal.aborted) {
    let terminalReceived = false;
    try {
      await streamAgentTaskEvents(taskId, (event, eventId) => {
        onConnectionRestored();
        lastEventId = eventId ?? lastEventId;
        if (event.eventSequence !== undefined) {
          if (receivedSequences.has(event.eventSequence)) {
            return;
          }
          receivedSequences.add(event.eventSequence);
        }
        onEvent(event);
        terminalReceived ||= event.type === 'TASK_COMPLETED' || event.type === 'TASK_FAILED';
        retryAttempt = 0;
      }, signal, lastEventId);
      if (terminalReceived) {
        return null;
      }
    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw error;
      }
      if (error instanceof SyntaxError || (error instanceof AgentHttpError && error.status < 500
        && error.status !== 429)) {
        throw error;
      }
    }
    // 流结束不代表任务失败；先读取数据库终态，避免把网络错误显示成执行错误。
    const timeline = await getAgentTaskTimeline(taskId).catch(() => null);
    if (timeline && timeline.status !== 'RUNNING') {
      return timeline;
    }
    onConnectionIssue();
    await waitForReconnect(retryAttempt, signal);
    retryAttempt += 1;
  }
  throw new DOMException('任务连接已取消', 'AbortError');
}

/**
 * 创建响应丢失时用原请求体和原幂等键重试，由服务端事务核对请求内容。
 * 执行步骤：1、提交；2、可恢复错误时等待网络；3、完整重试同一请求。
 */
export async function submitTaskWithRecovery(
  options: SubmitTaskOptions,
  onConnectionIssue: () => void,
): Promise<string> {
  let attempt = 0;
  while (!options.signal?.aborted) {
    try {
      return await submitAgentTask(options);
    } catch (error) {
      if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw error;
      }
      // 明确的客户端请求错误不是响应丢失，不能重试成另一条任务。
      if (error instanceof AgentHttpError && error.status < 500 && error.status !== 429) {
        throw error;
      }
      onConnectionIssue();
      await waitForReconnect(attempt, options.signal ?? new AbortController().signal);
      attempt += 1;
    }
  }
  throw new DOMException('任务提交已取消', 'AbortError');
}
