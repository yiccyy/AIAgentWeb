import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import type { AgentConversation } from '@/shared/api/agentApi';

/**
 * 任务进入终态时先清理缓存中的活动任务，避免界面等待后台刷新后才能继续输入。
 *
 * 执行步骤：1、更新会话管理页缓存；2、更新当前会话详情；3、更新侧栏分页缓存。
 */
export function clearActiveTaskFromConversationCaches(
  queryClient: QueryClient,
  conversationId: string,
  taskId: string,
) {
  const clearTask = (conversation: AgentConversation) => conversation.id === conversationId
    && conversation.activeTaskId === taskId
    ? { ...conversation, activeTaskId: null }
    : conversation;
  queryClient.setQueryData<AgentConversation[]>(['agent-conversations'], (current) =>
    current?.map(clearTask));
  queryClient.setQueryData<AgentConversation>(['agent-conversation', conversationId], (current) =>
    current ? clearTask(current) : current);
  queryClient.setQueryData<InfiniteData<AgentConversation[]>>(
    ['agent-conversations-feed'],
    (current) => current
      ? { ...current, pages: current.pages.map((page) => page.map(clearTask)) }
      : current,
  );
}

/**
 * 从服务端重新读取会话权威状态，统一同步标题、更新时间和活动任务。
 *
 * 执行步骤：1、刷新当前会话详情；2、刷新管理页列表；3、刷新侧栏分页列表。
 */
export function refreshConversationCaches(queryClient: QueryClient, conversationId: string) {
  void queryClient.invalidateQueries({ queryKey: ['agent-conversation', conversationId] });
  void queryClient.invalidateQueries({ queryKey: ['agent-conversations'] });
  void queryClient.invalidateQueries({ queryKey: ['agent-conversations-feed'] });
}
