// 侧栏入口统一使用圆润的线性图标，降低工具感并保持导航语义清晰。
import {
  ClockCircleOutlined,
  MessageOutlined,
  PlusCircleOutlined,
  ReadOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Empty, Layout, Spin, Tag, Tooltip } from 'antd';
import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode, UIEventHandler } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

import {
  type AgentConversation,
  listAgentConversations,
} from '@/shared/api/agentApi';
import { formatAbsoluteTime } from '@/shared/time/time';

const { Sider } = Layout;

interface SideNavigationProps {
  collapsed?: boolean;
  onCollapse?: (collapsed: boolean) => void;
  onBreakpoint?: (broken: boolean) => void;
  onNavigate?: () => void;
}

interface ConversationItemProps {
  item: AgentConversation;
  active?: boolean;
  onOpen?: () => void;
}

interface ConversationListStateProps {
  pending?: boolean;
  error?: boolean;
  conversations: AgentConversation[];
  visibleConversations: AgentConversation[];
  activeConversationId: string | null;
  hasNextPage?: boolean;
  loadingMore?: boolean;
  listRef?: { current: HTMLDivElement | null };
  onScroll?: UIEventHandler<HTMLDivElement>;
  onOpen?: (conversationId: string) => void;
  onRetry?: () => void;
}

interface ConversationSidebarProps {
  activeConversationId?: string | null;
  onOpen?: (conversationId: string) => void;
}

interface SidebarNavItemProps {
  icon: ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}

const noop = () => undefined;
const conversationFeedPageSize = 8;

/** 使用 Codex 风格的分栏圆角框表达“收起侧栏”，避免箭头图标带来的视觉噪音。 */
function SidebarCollapseIcon() {
  return (
    <svg
      className="sidebar-collapse-icon"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="3" width="14" height="14" rx="2.5" />
      <path d="M10 3.5v13" />
    </svg>
  );
}

/** 左侧主导航统一承载功能入口，展开和收起只改变展示方式。 */
function SidebarNavItem({ icon, label, active = false, onClick }: SidebarNavItemProps) {
  return (
    <button
      className={`sidebar-nav-item ${active ? 'is-active' : ''}`}
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="sidebar-nav-icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function formatConversationTime(value: string) {
  return formatAbsoluteTime(value, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getModeLabel(mode: AgentConversation['mode']) {
  return mode === 'PROBLEM' ? '问题排查' : '知识答疑';
}

/** 会话项保持整行可点击，避免用户必须准确点到标题或箭头。 */
function ConversationItem({ item, active = false, onOpen = noop }: ConversationItemProps) {
  return (
    <button
      className={`sidebar-conversation-item ${active ? 'is-active' : ''}`}
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onOpen}
    >
      <span className="sidebar-conversation-main">
        <strong>{item.title || '未命名会话'}</strong>
        <span>
          {getModeLabel(item.mode)} · {formatConversationTime(item.updatedAt)}
        </span>
      </span>
      {item.activeTaskId && (
        <span className="sidebar-conversation-state">
          <Tag icon={<ClockCircleOutlined />}>执行中</Tag>
        </span>
      )}
    </button>
  );
}

/** 把加载、失败、空数据和正常列表分开，避免列表主体被条件分支挤压。 */
function ConversationListState({
  pending = false,
  error = false,
  conversations,
  visibleConversations,
  activeConversationId,
  hasNextPage = false,
  loadingMore = false,
  listRef,
  onScroll,
  onOpen = noop,
  onRetry = noop,
}: ConversationListStateProps) {
  if (pending) {
    return (
      <div className="conversation-sidebar-state">
        <Spin size="small" />
        <span>正在读取会话</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="conversation-sidebar-state">
        <span>会话列表读取失败</span>
        <Button type="link" size="small" icon={<ReloadOutlined />} onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  }
  if (conversations.length === 0) {
    return (
      <div className="conversation-sidebar-state">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有会话" />
      </div>
    );
  }
  return (
    <div ref={listRef} className="conversation-sidebar-list" onScroll={onScroll}>
      {visibleConversations.map((item) => (
        <ConversationItem
          key={item.id}
          item={item}
          active={activeConversationId === item.id}
          onOpen={() => onOpen(item.id)}
        />
      ))}
      {loadingMore && (
        <div className="conversation-feed-state">
          <Spin size="small" />
          <span>正在加载更多</span>
        </div>
      )}
      {!hasNextPage && conversations.length > 0 && (
        <div className="conversation-feed-state">没有更多会话</div>
      )}
    </div>
  );
}

/** 左侧会话列表负责查询和分页，右侧页面只关注当前会话内容。 */
function ConversationSidebar({
  activeConversationId = null,
  onOpen = noop,
}: ConversationSidebarProps) {
  const conversationsQuery = useInfiniteQuery({
    queryKey: ['agent-conversations-feed'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      listAgentConversations({ page: pageParam, size: conversationFeedPageSize }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === conversationFeedPageSize ? allPages.length : undefined,
  });
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = conversationsQuery;
  const conversations = useMemo(
    () => conversationsQuery.data?.pages.flat() ?? [],
    [conversationsQuery.data?.pages],
  );
  const conversationListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = conversationListRef.current;
    if (
      !list
      || conversations.length === 0
      || !hasNextPage
      || isFetchingNextPage
    ) {
      return;
    }

    // 首屏数据不足以产生滚动时主动补页，避免“必须先滚动才能加载、但没有内容可滚动”的死锁。
    const hasScrollableOverflow = list.scrollHeight > list.clientHeight + 1;
    if (!hasScrollableOverflow) {
      void fetchNextPage();
    }
  }, [conversations.length, fetchNextPage, hasNextPage, isFetchingNextPage]);

  const handleConversationListScroll: UIEventHandler<HTMLDivElement> = (event) => {
    const list = event.currentTarget;
    const reachedBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 80;
    if (reachedBottom && conversationsQuery.hasNextPage && !conversationsQuery.isFetchingNextPage) {
      // 只有用户主动滚动到接近底部才加载下一页，避免首屏把全部历史会话一次性拉取。
      void conversationsQuery.fetchNextPage();
    }
  };

  return (
    <div className="conversation-sidebar-body">
      <div className="conversation-sidebar-heading">
        <strong>最近会话</strong>
      </div>
      <ConversationListState
        pending={conversationsQuery.isPending}
        error={conversationsQuery.isError}
        conversations={conversations}
        visibleConversations={conversations}
        activeConversationId={activeConversationId}
        hasNextPage={conversationsQuery.hasNextPage}
        loadingMore={conversationsQuery.isFetchingNextPage}
        listRef={conversationListRef}
        onScroll={handleConversationListScroll}
        onOpen={onOpen}
        onRetry={() => void conversationsQuery.refetch()}
      />
    </div>
  );
}

/** 左侧工作区集中承载新建会话、当前会话和历史会话，收起时保留竖向工具栏。 */
export function SideNavigation({
  collapsed = false,
  onCollapse = noop,
  onBreakpoint = noop,
  onNavigate = noop,
}: SideNavigationProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeConversationId =
    location.pathname === '/agent' ? searchParams.get('conversationId') : null;
  const knowledgeActive = location.pathname.startsWith('/management');

  const openNewConversation = () => {
    navigate('/agent');
    onNavigate();
  };

  const openConversation = (conversationId: string) => {
    navigate(`/agent?conversationId=${encodeURIComponent(conversationId)}`);
    onNavigate();
  };

  return (
    // 桌面端参考 ChatGPT 的侧栏比例设置宽度，移动端由样式恢复更适合触控的抽屉宽度。
    <Sider
      className="app-sider"
      width={260}
      breakpoint="lg"
      collapsedWidth={72}
      collapsible
      collapsed={collapsed}
      trigger={null}
      onCollapse={onCollapse}
      onBreakpoint={onBreakpoint}
    >
      {collapsed ? (
        <div className="sidebar-rail">
          <Tooltip title="展开会话列表" placement="right">
            <Button
              className="brand-mark-button"
              type="text"
              aria-label="展开会话列表"
              onClick={() => onCollapse(false)}
            >
              <span className="sidebar-rail-logo-surface">
                <MessageOutlined className="sidebar-rail-home-icon" />
              </span>
            </Button>
          </Tooltip>
          <div className="sidebar-rail-actions">
            <Tooltip title="新建对话" placement="right">
              <Button
                className="sidebar-rail-button"
                type="text"
                icon={<PlusCircleOutlined />}
                aria-label="新建对话"
                onClick={openNewConversation}
              />
            </Tooltip>
            <Tooltip title="知识库" placement="right">
              <Button
                className="sidebar-rail-button"
                type="text"
                icon={<ReadOutlined />}
                aria-label="打开知识库"
                onClick={() => navigate('/management/knowledge')}
              />
            </Tooltip>
          </div>
        </div>
      ) : (
        <>
          <div className="brand-lockup">
            <Tooltip title="工作台首页" placement="right">
              <Button
                className="brand-mark-button"
                type="text"
                icon={<MessageOutlined />}
                aria-label="打开工作台首页"
                onClick={openNewConversation}
              />
            </Tooltip>
            <span className="brand-copy">
              <small>AI AGENT</small>
            </span>
            <div className="brand-actions">
              <Tooltip title="收起会话列表" placement="bottom">
                <Button
                  className="sidebar-action-button sidebar-collapse-button"
                  type="text"
                  icon={<SidebarCollapseIcon />}
                  aria-label="收起会话列表"
                  onClick={() => onCollapse(true)}
                />
              </Tooltip>
              <Button
                className="mobile-sider-close"
                type="text"
                icon={<SidebarCollapseIcon />}
                aria-label="收起会话列表"
                onClick={() => onCollapse(true)}
              />
            </div>
          </div>
          <nav className="sidebar-primary-nav" aria-label="主导航">
            <SidebarNavItem
              icon={<PlusCircleOutlined />}
              label="新建会话"
              onClick={openNewConversation}
            />
            <SidebarNavItem
              icon={<ReadOutlined />}
              label="知识库"
              active={knowledgeActive}
              onClick={() => navigate('/management/knowledge')}
            />
          </nav>
          <ConversationSidebar
            activeConversationId={activeConversationId}
            onOpen={openConversation}
          />
        </>
      )}
    </Sider>
  );
}
