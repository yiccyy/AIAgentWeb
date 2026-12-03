import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import type { AgentConversation } from '@/shared/api/agentApi';
import {
  clearActiveTaskFromConversationCaches,
  refreshConversationCaches,
} from './conversationCache';

function createConversation(): AgentConversation {
  return {
    id: 'conversation-1',
    title: '检查订单服务',
    status: 'ACTIVE',
    mode: 'PROBLEM',
    activeTaskId: 'task-1',
    activeProblemId: 'problem-1',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };
}

describe('会话缓存同步', () => {
  it('任务完成后同时清理详情、管理列表和侧栏中的活动任务', () => {
    const queryClient = new QueryClient();
    const conversation = createConversation();
    queryClient.setQueryData(['agent-conversations'], [conversation]);
    queryClient.setQueryData(['agent-conversation', conversation.id], conversation);
    queryClient.setQueryData(['agent-conversations-feed'], {
      pages: [[conversation]],
      pageParams: [0],
    });

    clearActiveTaskFromConversationCaches(queryClient, conversation.id, 'task-1');

    expect(queryClient.getQueryData<AgentConversation>(
      ['agent-conversation', conversation.id],
    )?.activeTaskId).toBeNull();
    expect(queryClient.getQueryData<AgentConversation[]>(
      ['agent-conversations'],
    )?.[0].activeTaskId).toBeNull();
    expect(queryClient.getQueryData<{ pages: AgentConversation[][] }>(
      ['agent-conversations-feed'],
    )?.pages[0][0].activeTaskId).toBeNull();
  });

  it('任务提交后刷新所有展示会话标题的权威查询', () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    refreshConversationCaches(queryClient, 'conversation-1');

    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['agent-conversation', 'conversation-1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['agent-conversations'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['agent-conversations-feed'] });
  });
});
