import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AgentHttpError,
  getAgentTaskTimeline,
  streamAgentTaskEvents,
  submitAgentTask,
  type AgentTaskEvent,
} from './agentApi';
import { followAgentTask, submitTaskWithRecovery } from './taskConnection';

vi.mock('./agentApi', () => ({
  AgentHttpError: class AgentHttpError extends Error {
    constructor(message: string, readonly status: number) {
      super(message);
    }
  },
  getAgentTaskTimeline: vi.fn(),
  streamAgentTaskEvents: vi.fn(),
  submitAgentTask: vi.fn(),
}));

describe('任务连接恢复', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('流中断后携带最后事件 ID 重连且不重复提交任务', async () => {
    vi.useFakeTimers();
    const events: AgentTaskEvent[] = [];
    const controller = new AbortController();
    vi.mocked(getAgentTaskTimeline).mockResolvedValue({
      taskId: 'task-1', status: 'RUNNING', elapsedMillis: 0, steps: [],
    });
    vi.mocked(streamAgentTaskEvents)
      .mockImplementationOnce(async (_taskId, onEvent) => {
        onEvent({ type: 'CONTENT_DELTA', content: '前半段' }, '1-0');
        throw new TypeError('网络已断开');
      })
      .mockImplementationOnce(async (_taskId, onEvent) => {
        onEvent({ type: 'TASK_COMPLETED', answer: '完整回答' }, '2-0');
      });

    const following = followAgentTask({
      taskId: 'task-1', signal: controller.signal,
      onEvent: (event) => events.push(event),
      onConnectionIssue: vi.fn(), onConnectionRestored: vi.fn(),
    });
    await vi.waitFor(() => expect(streamAgentTaskEvents).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(2000);
    await following;

    expect(streamAgentTaskEvents).toHaveBeenCalledTimes(2);
    expect(vi.mocked(streamAgentTaskEvents).mock.calls[1][3]).toBe('1-0');
    expect(events.map((event) => event.type)).toEqual(['CONTENT_DELTA', 'TASK_COMPLETED']);
    expect(submitAgentTask).not.toHaveBeenCalled();
  });

  it('流断开后若服务端已完成则返回终态，不再建立新连接', async () => {
    vi.mocked(streamAgentTaskEvents).mockRejectedValue(new TypeError('网络已断开'));
    vi.mocked(getAgentTaskTimeline).mockResolvedValue({
      taskId: 'task-2', status: 'COMPLETED', elapsedMillis: 10, steps: [],
    });

    const result = await followAgentTask({
      taskId: 'task-2', signal: new AbortController().signal,
      onEvent: vi.fn(), onConnectionIssue: vi.fn(), onConnectionRestored: vi.fn(),
    });

    expect(result?.status).toBe('COMPLETED');
    expect(streamAgentTaskEvents).toHaveBeenCalledTimes(1);
  });

  it('发布补偿产生不同 Redis ID 时按持久化事件序号去重', async () => {
    vi.useFakeTimers();
    const events: AgentTaskEvent[] = [];
    vi.mocked(getAgentTaskTimeline).mockResolvedValue({
      taskId: 'task-repeat', status: 'RUNNING', elapsedMillis: 0, steps: [],
    });
    vi.mocked(streamAgentTaskEvents)
      .mockImplementationOnce(async (_taskId, onEvent) => {
        onEvent({ type: 'CONTENT_DELTA', content: '回答', eventSequence: 1 }, '1-0');
        throw new TypeError('连接中断');
      })
      .mockImplementationOnce(async (_taskId, onEvent) => {
        onEvent({ type: 'CONTENT_DELTA', content: '回答', eventSequence: 1 }, '2-0');
        onEvent({ type: 'TASK_COMPLETED', answer: '回答', eventSequence: 2 }, '3-0');
      });

    const following = followAgentTask({
      taskId: 'task-repeat', signal: new AbortController().signal,
      onEvent: (event) => events.push(event),
      onConnectionIssue: vi.fn(), onConnectionRestored: vi.fn(),
    });
    await vi.waitFor(() => expect(streamAgentTaskEvents).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(2000);
    await following;

    expect(events.map((event) => event.type)).toEqual(['CONTENT_DELTA', 'TASK_COMPLETED']);
  });

  it('提交响应丢失后复用原请求和幂等键，不创建第二条任务', async () => {
    vi.useFakeTimers();
    vi.mocked(submitAgentTask)
      .mockRejectedValueOnce(new TypeError('响应丢失'))
      .mockResolvedValueOnce('task-3');
    const options = {
      conversationId: 'conversation-1', content: '排查故障', mode: 'PROBLEM',
      problemAction: 'NEW', currentProblemId: null, previousAssistantMessageId: null,
      idempotencyKey: 'same-request', signal: new AbortController().signal,
    } as const;
    const submitting = submitTaskWithRecovery(options, vi.fn());
    await vi.waitFor(() => expect(submitAgentTask).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(2000);
    const taskId = await submitting;

    expect(taskId).toBe('task-3');
    expect(submitAgentTask).toHaveBeenCalledTimes(2);
    expect(vi.mocked(submitAgentTask).mock.calls[0][0])
      .toBe(vi.mocked(submitAgentTask).mock.calls[1][0]);
  });

  it('查询尚无任务时重试提交仍使用原幂等键', async () => {
    vi.useFakeTimers();
    vi.mocked(submitAgentTask)
      .mockRejectedValueOnce(new TypeError('网络暂时不可用'))
      .mockResolvedValueOnce('task-4');
    const options = {
      conversationId: 'conversation-1', content: '排查故障', mode: 'PROBLEM' as const,
      problemAction: 'NEW' as const, currentProblemId: null, previousAssistantMessageId: null,
      idempotencyKey: 'stable-key', signal: new AbortController().signal,
    };

    const submitting = submitTaskWithRecovery(options, vi.fn());
    await vi.waitFor(() => expect(submitAgentTask).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(2000);
    expect(await submitting).toBe('task-4');
    expect(vi.mocked(submitAgentTask).mock.calls.map(([request]) => request.idempotencyKey))
      .toEqual(['stable-key', 'stable-key']);
  });

  it('服务端明确拒绝同键不同请求时不能恢复成旧任务', async () => {
    vi.mocked(submitAgentTask).mockRejectedValue(new AgentHttpError('请求内容不同', 409));

    await expect(submitTaskWithRecovery({
      conversationId: 'conversation-1', content: '新问题', mode: 'PROBLEM',
      problemAction: 'NEW', currentProblemId: null, previousAssistantMessageId: null,
      idempotencyKey: 'reused-key', signal: new AbortController().signal,
    }, vi.fn())).rejects.toMatchObject({ status: 409 });
    expect(submitAgentTask).toHaveBeenCalledTimes(1);
  });
});
