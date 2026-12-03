import {
  CheckCircleFilled,
  CheckOutlined,
  DownOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  PlusOutlined,
  RadarChartOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Sender } from '@ant-design/x';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Dropdown, Flex, Segmented, Typography } from 'antd';
import { Fragment, useCallback, useRef, useState } from 'react';
import type {
  CSSProperties,
  Dispatch,
  MouseEventHandler,
  RefObject,
  SetStateAction,
  UIEventHandler,
} from 'react';
import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import {
  type AgentTaskTimelineStep,
  type AgentTaskTimeline,
  type AgentTaskEvent,
  type AgentToolExecution,
  type AgentTaskSummary,
  type AgentMessage,
  type ConversationMode,
  getAgentConversation,
  getAgentTaskTimeline,
  getAgentTaskStatus,
  listAllAgentMessages,
  listAgentMessages,
  listAgentTaskSummaries,
  cancelAgentTask,
  createAgentConversation,
  type ProblemAction,
} from '@/shared/api/agentApi';
import { followAgentTask, submitTaskWithRecovery } from '@/shared/api/taskConnection';
import { formatAbsoluteTime } from '@/shared/time/time';
import {
  clearActiveTaskFromConversationCaches,
  refreshConversationCaches,
} from './conversationCache';
import {
  findLatestTimelineContentAfterAnchor,
  hasTimelineContentAfterAnchor,
  hasTurnAnchorLayout,
} from './messageThreadScroll';
import { calculateElapsedMillis, isAnswerGenerationStage } from './taskProgressTiming';
import { MessageContent } from './MessageContent';
import '@/features/agent-chat/agentChat.css';

interface ChatMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  createdAt?: string;
  completedAt?: string;
  serverId?: number;
  taskId?: string;
  // 消息所属问题，避免本地合并时丢失问题边界。
  problemId?: string | null;
  status?: string;
}

interface TaskProgressState {
  taskId: string;
  stage: string;
  steps: AgentTaskTimelineStep[];
  startedAt: number;
  // 仅统计进入回答生成阶段之前的耗时。
  thinkingElapsedMillis: number;
  // 已进入生成阶段后冻结计时，即使回答仍在流式输出也不再增长。
  thinkingFinished: boolean;
  finished: boolean;
  expanded: boolean;
  historical: boolean;
}

interface StreamScope {
  conversationId: string;
  generation: number;
}

interface ConversationHistoryItem {
  messageId: string;
  userExcerpt: string;
  assistantExcerpt: string;
}

// 只有最新内容真正接近输入框或已经到达滚动尾部时，才释放首帧定位占位空间。
const MESSAGE_THREAD_TAIL_RELEASE_THRESHOLD = 64;

/** 将消息层滚动到内容末尾，历史会话首次打开时使用。 */
function scrollMessageThreadToLatest(messageThread: HTMLDivElement) {
  messageThread.scrollTo({
    top: Math.max(0, messageThread.scrollHeight - messageThread.clientHeight),
    behavior: 'auto',
  });
}

/** 将最新消息或思考卡片抬到输入框上方，保证流式内容增长时始终可见。 */
function scrollMessageThreadToLatestContent(messageThread: HTMLDivElement) {
  const contentItems = Array.from(
    messageThread.querySelectorAll<HTMLElement>('.chat-message, .task-progress'),
  );
  const latestContent = contentItems.at(-1);
  if (!latestContent) {
    return;
  }
  const threadRect = messageThread.getBoundingClientRect();
  const latestBottom = latestContent.getBoundingClientRect().bottom
    - threadRect.top + messageThread.scrollTop;
  const bottomPadding = Number.parseFloat(window.getComputedStyle(messageThread).paddingBottom) || 0;
  const readableBottom = Math.max(0, messageThread.clientHeight - bottomPadding);
  const targetTop = latestBottom - readableBottom;
  const maxScrollTop = Math.max(0, messageThread.scrollHeight - messageThread.clientHeight);
  if (targetTop <= messageThread.scrollTop) {
    return;
  }
  messageThread.scrollTo({
    top: Math.min(maxScrollTop, targetTop),
    behavior: 'auto',
  });
}

/** 判断用户是否已经到达最新内容的底部边界，避免小幅滚动就改变当前布局。 */
function shouldReleaseTurnTail(messageThread: HTMLDivElement, messageId: string) {
  const latestContent = findLatestTimelineContentAfterAnchor(messageThread, messageId);
  if (!latestContent) {
    return false;
  }
  const threadRect = messageThread.getBoundingClientRect();
  const latestBottom = latestContent.getBoundingClientRect().bottom - threadRect.top;
  const computedStyle = window.getComputedStyle(messageThread);
  const bottomPadding = Number.parseFloat(computedStyle.paddingBottom) || 0;
  const readableBottom = Math.max(0, messageThread.clientHeight - bottomPadding);
  const latestContentNearBottom = latestBottom >= readableBottom - MESSAGE_THREAD_TAIL_RELEASE_THRESHOLD
    && latestBottom <= messageThread.clientHeight + MESSAGE_THREAD_TAIL_RELEASE_THRESHOLD;
  const maxScrollTop = Math.max(0, messageThread.scrollHeight - messageThread.clientHeight);
  const isNearScrollEnd = messageThread.scrollTop >= maxScrollTop - MESSAGE_THREAD_TAIL_RELEASE_THRESHOLD;
  return latestContentNearBottom || isNearScrollEnd;
}

/** 获取当前消息轮次的锚点元素，避免依赖消息数组下标造成滚动错位。 */
function findMessageThreadElement(messageThread: HTMLDivElement, messageId: string) {
  return Array.from(messageThread.querySelectorAll<HTMLElement>('.chat-message'))
    .find((item) => item.dataset.messageId === messageId) ?? null;
}

/** 把新用户消息放到聊天区域上方的稳定位置，为下方的助手回答预留阅读空间。 */
function scrollMessageThreadToAnchor(messageThread: HTMLDivElement, messageId: string) {
  const anchor = findMessageThreadElement(messageThread, messageId);
  if (!anchor) {
    return false;
  }
  const threadRect = messageThread.getBoundingClientRect();
  const anchorTop = anchor.getBoundingClientRect().top - threadRect.top + messageThread.scrollTop;
  const configuredAnchorTop = Number.parseFloat(
    window.getComputedStyle(messageThread).getPropertyValue('--conversation-turn-anchor-top'),
  ) || 160;
  const targetTop = Math.min(configuredAnchorTop, messageThread.clientHeight * 0.34);
  const maxScrollTop = Math.max(0, messageThread.scrollHeight - messageThread.clientHeight);
  messageThread.scrollTo({
    top: Math.min(maxScrollTop, Math.max(0, anchorTop - targetTop)),
    behavior: 'auto',
  });
  return true;
}

/** 生成历史缩略内容，保留用户问题和助手回答开头，避免缩略框承载完整正文。 */
function createMessageExcerpt(content: string, maxLength: number) {
  const normalized = content.replace(/[`*_#>-]/g, '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '暂无内容';
  }
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

/** 按用户消息切分会话轮次，让左侧缩略框和实际消息保持一一对应。 */
function buildConversationHistory(messages: ChatMessage[]): ConversationHistoryItem[] {
  const items: ConversationHistoryItem[] = [];
  for (const message of messages) {
    if (message.role === 'USER') {
      items.push({
        messageId: message.id,
        userExcerpt: createMessageExcerpt(message.content, 30),
        assistantExcerpt: '助手正在生成回答…',
      });
      continue;
    }
    const current = items.at(-1);
    if (current && current.assistantExcerpt === '助手正在生成回答…') {
      current.assistantExcerpt = createMessageExcerpt(message.content, 42);
    }
  }
  return items;
}

/** 根据滚动位置选择当前轮次，卡片跟随用户正在阅读的消息而不是跟随数组下标。 */
function findActiveHistoryMessageId(messageThread: HTMLDivElement): string | null {
  const userMessages = Array.from(messageThread.querySelectorAll<HTMLElement>('.chat-message-user'));
  if (userMessages.length === 0) {
    return null;
  }
  const threadTop = messageThread.getBoundingClientRect().top;
  const targetTop = threadTop + messageThread.clientHeight * 0.35;
  const activeMessage = [...userMessages].reverse()
    .find((item) => item.getBoundingClientRect().top <= targetTop);
  return activeMessage?.dataset.messageId ?? userMessages[0].dataset.messageId ?? null;
}

/** 优先使用浏览器剪贴板，权限或环境不支持时再使用兼容方案完成复制。 */
async function copyMessageContent(content: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(content);
      return true;
    } catch {
      // 剪贴板权限被拒绝时继续尝试兼容方案，避免浏览器环境差异导致功能不可用。
    }
  }
  const textArea = document.createElement('textarea');
  textArea.value = content;
  textArea.setAttribute('readonly', 'true');
  textArea.style.position = 'fixed';
  textArea.style.opacity = '0';
  document.body.appendChild(textArea);
  try {
    textArea.select();
    return document.execCommand('copy');
  } finally {
    textArea.remove();
  }
}

/** 使用与 Codex 接近的双层圆角方框，保持复制入口简洁且容易识别。 */
function CopyMessageIcon() {
  return (
    <svg
      className="message-copy-icon"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="6.25" y="2.5" width="10.25" height="11.25" rx="2.25" />
      <path d="M13.75 6.25v7.5A2.5 2.5 0 0 1 11.25 16H5a2.5 2.5 0 0 1-2.5-2.5V8.25A2.5 2.5 0 0 1 5 5.75h1.25" />
    </svg>
  );
}

interface ModePickerProps {
  mode: ConversationMode;
  disabled: boolean;
  onChange: (mode: ConversationMode) => void;
}

interface ProblemContextProps {
  hasCurrentProblem: boolean;
  mode: ConversationMode;
  action: ProblemAction;
  disabled: boolean;
  onChange: (action: ProblemAction) => void;
}

const modeOptions = [
  { label: '知识答疑', value: 'KNOWLEDGE' },
  { label: '问题排查', value: 'PROBLEM' },
] satisfies Array<{ label: string; value: ConversationMode }>;

// 菜单需要越过 Sender 输入区，停在输入框卡片上方，避免打开时覆盖输入内容。
const problemContextMenuAlign = { offset: [0, -80] as [number, number] };

/** 让用户在进入会话时固定选择工作模式，避免模型猜错任务类型。 */
function ModePicker({ mode, disabled, onChange }: ModePickerProps) {
  return (
    <div className="mode-picker">
      <span className="field-label">本次工作模式</span>
      <Segmented
        block
        value={mode}
        options={modeOptions}
        disabled={disabled}
        onChange={(value) => onChange(value as ConversationMode)}
      />
    </div>
  );
}

/** 问题排查模式下，把继续和新建问题放在用户输入附近。 */
function ProblemContext({
  hasCurrentProblem = false,
  mode,
  action = 'NEW',
  disabled = false,
  onChange,
}: ProblemContextProps) {
  if (mode === 'KNOWLEDGE') {
    return null;
  }

  return (
    <Dropdown
      trigger={['click']}
      placement="topLeft"
      align={problemContextMenuAlign}
      menu={{
        selectedKeys: [action],
        items: [
          {
            key: 'CONTINUE',
            label: '继续当前问题',
            icon: <span aria-hidden="true">↪</span>,
            disabled: !hasCurrentProblem,
          },
          {
            key: 'NEW',
            label: '本会话新问题',
            icon: <PlusOutlined />,
          },
        ],
        onClick: ({ key }) => onChange(key as ProblemAction),
      }}
    >
      <button
        className="problem-context-trigger"
        type="button"
        disabled={disabled}
        aria-label="选择下一条消息的问题范围"
        aria-haspopup="menu"
      >
        <span className="problem-context-dot" aria-hidden="true" />
        <span>{action === 'CONTINUE' ? '当前问题' : '本会话新问题'}</span>
        <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}

/** 只展示消息发生的时分，避免操作行承载日期等非必要信息。 */
function formatMessageTime(value?: string) {
  return formatAbsoluteTime(value, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }, '');
}

/** 以阅读优先的时间线呈现用户输入和 Agent 输出。 */
interface MessageThreadProps {
  messages: ChatMessage[];
  animatedTaskIds?: ReadonlySet<string>;
  onAnswerDisplayChange?: (taskId: string, finished: boolean) => void;
  progress: TaskProgressState | null;
  taskSummaries: AgentTaskSummary[];
  expandedTaskStates: Readonly<Record<string, boolean>>;
  turnAnchorMessageId: string | null;
  messageThreadRef: RefObject<HTMLDivElement | null>;
  onScroll: UIEventHandler<HTMLDivElement>;
  copiedMessageId: string | null;
  onCopyMessage: (messageId: string, content: string) => void;
  onToggleProgress: (taskId: string) => void;
}

const emptyAnimatedTaskIds: ReadonlySet<string> = new Set();
const ignoreAnswerDisplay = () => undefined;

/** 把用户消息、处理中摘要和回答放在同一条时间线上，避免状态漂移到页面空白处。 */
function MessageThread({
  messages,
  animatedTaskIds = emptyAnimatedTaskIds,
  onAnswerDisplayChange = ignoreAnswerDisplay,
  progress,
  taskSummaries,
  expandedTaskStates,
  turnAnchorMessageId,
  messageThreadRef,
  onScroll,
  copiedMessageId,
  onCopyMessage,
  onToggleProgress,
}: MessageThreadProps) {
  const latestUserId = [...messages].reverse().find((item) => item.role === 'USER')?.id;
  const taskSummaryMap = new Map(taskSummaries.map((summary) => [summary.taskId, summary]));
  return (
    <div
      ref={messageThreadRef}
      className="message-thread"
      onScroll={onScroll}
    >
      {messages.map((item) => {
        const displayProgress = resolveDisplayProgress(
          item, latestUserId, progress, taskSummaryMap, expandedTaskStates,
        );
        // 旧消息可能没有完成时间，回退创建时间，避免历史记录的操作行整体消失。
        const messageTimestamp = item.role === 'ASSISTANT'
          ? item.completedAt ?? item.createdAt
          : item.createdAt;
        const messageTime = formatMessageTime(messageTimestamp);
        const displayTaskId = item.taskId;
        return (
          <Fragment key={item.role === 'ASSISTANT' && item.taskId ? item.taskId : item.id}>
            <article
              className={`chat-message chat-message-${item.role.toLowerCase()}`}
              data-message-id={item.id}
            >
              <MessageContent role={item.role} content={item.content} taskId={displayTaskId}
                animate={item.role === 'ASSISTANT' && Boolean(item.taskId && animatedTaskIds.has(item.taskId))}
                terminal={isTerminalMessageStatus(item.status)}
                onDisplayChange={onAnswerDisplayChange} />
              {messageTime && (
                <time className="message-time" dateTime={messageTimestamp}>
                  {messageTime}
                </time>
              )}
              {item.content && (
                <button
                  className={`message-copy-button ${copiedMessageId === item.id ? 'is-copied' : ''}`}
                  type="button"
                  aria-label="复制消息"
                  title="复制消息"
                  onClick={() => onCopyMessage(item.id, item.content)}
                >
                  {copiedMessageId === item.id ? (
                    <>
                      <CheckOutlined />
                      <span>已复制</span>
                    </>
                  ) : <CopyMessageIcon />}
                </button>
              )}
            </article>
            {displayProgress && (
              <TaskProgressPanel
                progress={displayProgress}
                onToggle={() => onToggleProgress(displayProgress.taskId)}
              />
            )}
          </Fragment>
        );
      })}
      {turnAnchorMessageId && (
        <div className="message-thread-turn-tail" aria-hidden="true" />
      )}
    </div>
  );
}

interface ConversationHistoryMapProps {
  items: ConversationHistoryItem[];
  activeMessageId: string | null;
  onSelect: (messageId: string) => void;
}

const HISTORY_TICK_INFLUENCE_DISTANCE = 4;
const HISTORY_TICK_MAX_SCALE = 3.8;

/** 根据鼠标的连续位置计算邻近标记的长度，避免只按最近一项切换造成跳变。 */
function calculateHistoryTickScale(index: number, hoveredPosition: number | null) {
  if (hoveredPosition === null) {
    return 1;
  }
  const distance = Math.abs(index - hoveredPosition);
  const influence = Math.max(0, 1 - distance / HISTORY_TICK_INFLUENCE_DISTANCE);
  return 1 + influence * (HISTORY_TICK_MAX_SCALE - 1);
}

/** 展示会话缩略轨道，只保留当前轮次预览，避免左侧区域变成第二个聊天窗口。 */
function ConversationHistoryMap({
  items,
  activeMessageId,
  onSelect,
}: ConversationHistoryMapProps) {
  const [hoveredPosition, setHoveredPosition] = useState<number | null>(null);
  if (items.length <= 1) {
    // 只有一轮问答时没有可定位的历史，隐藏轨道避免在页面左侧留下孤立标记。
    return null;
  }
  const hoveredIndex = hoveredPosition === null ? null : Math.round(hoveredPosition);
  const activeItem = items.find((item) => item.messageId === activeMessageId) ?? items.at(-1);
  const previewItem = hoveredIndex === null
    ? activeItem
    : items[hoveredIndex] ?? activeItem;
  /** 空白间隔也归入最近的会话项，避免 hover 必须精确落在可见短线上。 */
  const handleRailMouseMove: MouseEventHandler<HTMLDivElement> = (event) => {
    const tickElements = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('.conversation-history-map-tick'),
    );
    const tickCenters = tickElements.map((tick) => {
      const bounds = tick.getBoundingClientRect();
      return bounds.top + bounds.height / 2;
    });
    const firstCenter = tickCenters[0];
    const lastCenter = tickCenters.at(-1) ?? firstCenter;
    const centerSpan = lastCenter - firstCenter;
    const hoveredPosition = centerSpan === 0
      ? 0
      : Math.min(
        items.length - 1,
        Math.max(0, ((event.clientY - firstCenter) / centerSpan) * (items.length - 1)),
      );
    setHoveredPosition((current) => current === hoveredPosition ? current : hoveredPosition);
  };

  return (
    <aside
      className="conversation-history-map"
      aria-label="会话历史导航"
      onMouseLeave={() => setHoveredPosition(null)}
    >
      <div
        className={`conversation-history-map-rail ${hoveredPosition === null ? '' : 'is-hovering'}`}
        onMouseMove={handleRailMouseMove}
      >
        {items.map((item, index) => (
          <button
            className={`conversation-history-map-tick ${item.messageId === activeItem?.messageId
              ? 'is-active' : ''} ${index === hoveredIndex ? 'is-hovered' : ''}`}
            key={item.messageId}
            type="button"
            aria-label={`定位到：${item.userExcerpt}`}
            style={{
              '--history-tick-scale': calculateHistoryTickScale(index, hoveredPosition),
            } as CSSProperties}
            onFocus={() => setHoveredPosition(index)}
            onBlur={() => setHoveredPosition(null)}
            onClick={() => onSelect(item.messageId)}
          />
        ))}
      </div>
      {previewItem && (
        <button
          className="conversation-history-map-card"
          type="button"
          onClick={() => onSelect(previewItem.messageId)}
        >
          <strong>{previewItem.userExcerpt}</strong>
          <span>{previewItem.assistantExcerpt}</span>
        </button>
      )}
    </aside>
  );
}

/** 优先使用当前任务实时状态；没有实时状态时再使用服务端历史摘要。 */
function resolveDisplayProgress(
  item: ChatMessage,
  latestUserId: string | undefined,
  progress: TaskProgressState | null,
  taskSummaryMap: ReadonlyMap<string, AgentTaskSummary>,
  expandedTaskStates: Readonly<Record<string, boolean>>,
): TaskProgressState | null {
  if (progress && item.id === latestUserId) {
    return progress;
  }
  if (item.role !== 'USER' || !item.taskId) {
    return null;
  }
  const summary = taskSummaryMap.get(item.taskId);
  return summary ? toHistoricalProgress(summary, expandedTaskStates[summary.taskId] ?? false) : null;
}

/** 将服务端历史摘要转换为现有进度组件状态，保持实时和历史展示使用同一套 UI。 */
function toHistoricalProgress(summary: AgentTaskSummary, expanded: boolean): TaskProgressState {
  const lastStage = summary.stages.at(-1) ?? '执行已完成';
  return {
    taskId: summary.taskId,
    stage: lastStage,
    steps: summary.stages.map((stage, index) => ({
      id: `${summary.taskId}-${index}`,
      title: stage,
      status: 'COMPLETED',
      tools: [],
    })),
    startedAt: 0,
    thinkingElapsedMillis: summary.thinkingElapsedMillis ?? summary.elapsedMillis,
    thinkingFinished: summary.status !== 'RUNNING'
      || summary.stages.some((stage) => isAnswerGenerationStage(stage)),
    finished: summary.status !== 'RUNNING',
    expanded,
    historical: true,
  };
}

interface TaskProgressPanelProps {
  progress: TaskProgressState;
  onToggle: () => void;
}

/** 展示思考耗时和阶段时间线；完成后收起为摘要，用户可主动展开查看过程。 */
function TaskProgressPanel({ progress, onToggle }: TaskProgressPanelProps) {
  const timelineQuery = useQuery({
    queryKey: ['agent-task-timeline', progress.taskId],
    queryFn: () => getAgentTaskTimeline(progress.taskId),
    enabled: progress.historical && progress.expanded,
    staleTime: 5 * 60 * 1000,
  });
  const elapsedText = formatElapsed(progress.thinkingElapsedMillis);
  const thinkingFinished = progress.finished || progress.thinkingFinished;
  const steps = progress.historical && timelineQuery.data
    ? timelineQuery.data.steps
    : progress.steps;
  return (
    <section className={`task-progress ${progress.finished ? 'task-progress-finished' : ''}`}>
      <button
        className="task-progress-toggle"
        type="button"
        aria-expanded={progress.expanded}
        onClick={onToggle}
      >
        {!thinkingFinished && <LoadingOutlined spin />}
        {/* 完成状态只保留耗时，避免状态已经结束后仍重复展示“思考”前缀。 */}
        <span>{thinkingFinished ? `用时 ${elapsedText}` : `思考中 ${elapsedText}`}</span>
        {progress.expanded ? <UpOutlined /> : <DownOutlined />}
      </button>
      {progress.expanded && (
        <div className="task-progress-detail">
          {timelineQuery.isLoading && progress.historical && (
            <div className="task-progress-loading">正在加载执行详情</div>
          )}
          {timelineQuery.isError && progress.historical && (
            <div className="task-progress-loading">执行详情暂时不可用</div>
          )}
          {steps.map((step) => {
            // 已结束任务即使残留旧的 RUNNING 阶段，也必须使用静态图标，
            // 避免完成卡片继续转圈。
            const isCurrent = !progress.finished && step.status === 'RUNNING';
            return (
              <div className={`task-progress-stage task-progress-stage-${step.status.toLowerCase()}`} key={step.id}>
                <span className="task-progress-stage-icon" aria-hidden="true">
                  {renderStepIcon(step.status, isCurrent)}
                </span>
                <div className="task-progress-stage-content">
                  <div className="task-progress-stage-heading">
                    <span>{step.title}</span>
                    {/* 单工具阶段由工具行展示结果，避免阶段摘要和工具摘要重复。 */}
                    {step.summary && step.tools.length !== 1 && <small>{step.summary}</small>}
                  </div>
                  {step.tools.map((tool) => (
                    <div className="task-progress-tool" key={tool.toolCallId}>
                      <span>{tool.displayName}</span>
                      <small>
                        {tool.summary}
                        {tool.evidenceCount > 0 && ` · ${tool.evidenceCount} 条证据`}
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
  </section>
  );
}

/** 根据阶段状态选择图标，未知和失败状态不使用成功图标，避免误导用户。 */
function renderStepIcon(status: string, isCurrent: boolean) {
  if (isCurrent) {
    return <LoadingOutlined spin />;
  }
  if (status === 'FAILED' || status === 'UNKNOWN') {
    return <ExclamationCircleOutlined />;
  }
  return <CheckCircleFilled />;
}

/** 统一识别所有任务终态，取消和实例中断也不能继续按流式草稿处理。 */
function isTerminalMessageStatus(status?: string): boolean {
  return status === 'COMPLETED' || status === 'FAILED'
    || status === 'CANCELLED' || status === 'INTERRUPTED';
}

/** 统一把毫秒转换为短而明确的中文耗时，避免页面出现过多计时细节。 */
function formatElapsed(elapsedMillis: number): string {
  const seconds = Math.max(0, elapsedMillis) / 1000;
  if (seconds < 10) {
    return `${seconds.toFixed(1)} 秒`;
  }
  if (seconds < 60) {
    return `${Math.round(seconds)} 秒`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${Math.round(seconds % 60)} 秒`;
}

/** 处理 SSE 事件，只把后端确认的安全阶段和文本反馈给页面，避免前端猜测执行进度。 */
function applyTaskEvent(
  event: AgentTaskEvent,
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  setProgress: Dispatch<SetStateAction<TaskProgressState | null>>,
  activeAssistantMessageId?: number | null,
): boolean {
  let terminal = false;
  if (event.type === 'TASK_STARTED' && event.taskId) {
    const taskId = event.taskId;
    setMessages((items) => attachTaskIds(items, event));
    setProgress((current) => {
      const restored = current?.taskId === taskId ? current : null;
      const startedAt = restored?.thinkingFinished
        ? 0
        : restored
          ? Date.now() - restored.thinkingElapsedMillis
          : Date.now();
      return {
        taskId,
        stage: event.stage ?? '正在处理任务',
        steps: restored?.steps ?? [createProgressStep(event.stage ?? '正在处理任务')],
        startedAt,
        thinkingElapsedMillis: restored?.thinkingElapsedMillis ?? 0,
        thinkingFinished: restored?.thinkingFinished ?? false,
        finished: false,
        expanded: restored?.expanded ?? true,
        historical: false,
      };
    });
  }
  if (event.type === 'CONTENT_DELTA') {
    setMessages((items) => appendAssistantText(
      items,
      event.content ?? '',
      event.taskId,
      activeAssistantMessageId,
    ));
    if (event.stage) {
      const stage = event.stage;
      setProgress((current) => updateProgressStage(current, stage));
    }
  }
  if (event.type === 'STAGE_CHANGED' && event.stage) {
    const stage = event.stage;
    setProgress((current) => updateProgressStage(current, stage));
  }
  if (event.type === 'TOOL_CALL_STARTED') {
    setProgress((current) => updateProgressTool(current, event, 'RUNNING'));
  }
  if (event.type === 'TOOL_CALL_COMPLETED') {
    setProgress((current) => updateProgressTool(current, event, event.status ?? 'FAILED'));
  }
  if (event.type === 'TASK_COMPLETED') {
    terminal = true;
    const completedAt = new Date().toISOString();
    setMessages((items) => replaceAssistantText(
      items,
      event.answer ?? '',
      event.assistantMessageId ?? activeAssistantMessageId,
      'COMPLETED',
      completedAt,
      event.taskId,
    ));
    setProgress((current) => current ? {
      ...current,
      steps: current.steps.map((step) => ({ ...step, status: 'COMPLETED' })),
      thinkingElapsedMillis: current.thinkingFinished
        ? current.thinkingElapsedMillis
        : event.elapsedMillis ?? calculateElapsedMillis(current.startedAt, Date.now()),
      thinkingFinished: true,
      finished: true,
      expanded: false,
    } : current);
  }
  if (event.type === 'TASK_FAILED') {
    terminal = true;
    const completedAt = new Date().toISOString();
    setMessages((items) => markAssistantFailed(
      items,
      event.taskId,
      activeAssistantMessageId,
      completedAt,
    ));
    setProgress((current) => current ? {
      ...current,
      steps: current.steps.map((step, index) => ({
        ...step,
        status: index === current.steps.length - 1 ? 'FAILED' : 'COMPLETED',
      })),
      thinkingElapsedMillis: current.thinkingFinished
        ? current.thinkingElapsedMillis
        : event.elapsedMillis ?? calculateElapsedMillis(current.startedAt, Date.now()),
      thinkingFinished: true,
      finished: true,
      expanded: false,
    } : current);
  }
  return terminal;
}

interface StreamAnswerState {
  text: string;
  assistantMessageId: number | null;
}

/** 按任务事件重建正文；断线回放时替换页面正文，避免增量重复追加。 */
function applyReliableTaskEvent(
  event: AgentTaskEvent,
  answerState: StreamAnswerState,
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  setProgress: Dispatch<SetStateAction<TaskProgressState | null>>,
): boolean {
  if (event.type === 'TASK_STARTED') {
    answerState.text = '';
    answerState.assistantMessageId = event.assistantMessageId ?? null;
  }
  if (event.type === 'CONTENT_DELTA') {
    answerState.text += event.content ?? '';
    if (event.stage) {
      const stage = event.stage;
      setProgress((current) => updateProgressStage(current, stage));
    }
    setMessages((items) => replaceAssistantText(items, answerState.text,
      answerState.assistantMessageId, 'PENDING', undefined, event.taskId));
    return false;
  }
  return applyTaskEvent(event, setMessages, setProgress, answerState.assistantMessageId);
}

/**
 * 当实时连接提前关闭时，使用服务端已经提交的任务状态收口本地进度。
 *
 * <p>为什么从时间线恢复：回答内容可能已经通过增量事件完整到达，只有最后的终态事件
 * 因网络或连接关闭丢失；重新回放整个事件流会重复追加回答，
 * 所以这里只补状态和耗时。
 * </p>
 */
function applyTaskTimelineState(
  timeline: AgentTaskTimeline,
  taskId: string,
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  setProgress: Dispatch<SetStateAction<TaskProgressState | null>>,
  activeAssistantMessageId?: number | null,
): boolean {
  if (timeline.status === 'RUNNING') {
    return false;
  }
  if (timeline.status === 'COMPLETED') {
    setMessages((items) => markAssistantCompleted(
      items, taskId, activeAssistantMessageId, new Date().toISOString(),
    ));
  } else {
    setMessages((items) => markAssistantFailed(
      items, taskId, activeAssistantMessageId, new Date().toISOString(),
    ));
  }
  setProgress((current) => current && current.taskId === taskId ? {
    ...current,
    steps: timeline.steps.length > 0
      ? timeline.steps
      : current.steps.map((step, index) => ({
        ...step,
        status: timeline.status === 'COMPLETED' || index < current.steps.length - 1
          ? 'COMPLETED' : 'FAILED',
      })),
    stage: timeline.steps.at(-1)?.title ?? current.stage,
    thinkingElapsedMillis: timeline.thinkingElapsedMillis ?? timeline.elapsedMillis,
    thinkingFinished: true,
    finished: true,
    expanded: false,
  } : current);
  return true;
}

/** 用服务端运行中时间线初始化进度，避免切回会话后从零开始计时。 */
function hydrateRunningTaskProgress(
  timeline: AgentTaskTimeline,
  setProgress: Dispatch<SetStateAction<TaskProgressState | null>>,
) {
  if (timeline.status !== 'RUNNING') {
    return;
  }
  const thinkingElapsedMillis = timeline.thinkingElapsedMillis ?? timeline.elapsedMillis;
  const thinkingFinished = timeline.steps.some((step) => isAnswerGenerationStage(step.title));
  const lastStage = timeline.steps.at(-1)?.title ?? '正在处理任务';
  const startedAt = thinkingFinished ? 0 : Date.now() - thinkingElapsedMillis;
  setProgress((current) => {
    // 时间线请求可能晚于终态事件返回，已完成的本地状态不能被旧快照回退。
    if (current?.taskId === timeline.taskId && current.finished) {
      return current;
    }
    if (current?.taskId === timeline.taskId
      && current.thinkingElapsedMillis > thinkingElapsedMillis) {
      return current;
    }
    return {
      taskId: timeline.taskId,
      stage: lastStage,
      steps: timeline.steps.length > 0 ? timeline.steps : [createProgressStep(lastStage)],
      startedAt,
      thinkingElapsedMillis,
      thinkingFinished,
      finished: false,
      expanded: !thinkingFinished,
      historical: false,
    };
  });
}

/** 追加新的后端阶段并去重。 */
function updateProgressStage(
  current: TaskProgressState | null,
  stage: string,
): TaskProgressState | null {
  if (!current || !stage || current.stage === stage) {
    return current;
  }
  // 阶段按事件顺序推进，切换阶段时先关闭上一个阶段的转圈状态，
  // 避免多个阶段同时显示执行中。
  const steps = current.steps.map((step) => ({ ...step, status: 'COMPLETED' }));
  const existingStepIndex = steps.findIndex((step) => step.title === stage);
  if (existingStepIndex >= 0) {
    steps[existingStepIndex] = { ...steps[existingStepIndex], status: 'RUNNING' };
  } else {
    steps.push(createProgressStep(stage));
  }
  const next = {
    ...current,
    stage,
    steps,
  };
  return isAnswerGenerationStage(stage)
    ? completeThinking(next)
    : next;
}

/** 首次进入生成阶段时冻结并收起思考区域，避免过程信息遮挡正在流式出现的答案。 */
function completeThinking(current: TaskProgressState | null): TaskProgressState | null {
  if (!current || current.thinkingFinished) {
    return current;
  }
  return {
    ...current,
    thinkingElapsedMillis: calculateElapsedMillis(current.startedAt, Date.now()),
    thinkingFinished: true,
    expanded: false,
  };
}

/** 创建统一的阶段状态对象，实时事件和历史接口使用同一套字段。 */
function createProgressStep(stage: string): AgentTaskTimelineStep {
  return { id: crypto.randomUUID(), title: stage, status: 'RUNNING', tools: [] };
}

/** 把工具调用挂到后端确认的阶段下，避免前端在页面底部另起一块展示。 */
function updateProgressTool(
  current: TaskProgressState | null,
  event: AgentTaskEvent,
  status: string,
): TaskProgressState | null {
  const existingStage = current?.steps.find((step) => step.tools.some(
    (tool) => tool.toolCallId === event.toolCallId,
  ))?.title;
  const stage = existingStage ?? event.stage ?? event.displayName ?? '执行查询';
  const next = updateProgressStage(current, stage);
  if (!next || !event.toolCallId) {
    return next;
  }
  const tool: AgentToolExecution = {
    toolCallId: event.toolCallId,
    displayName: event.displayName ?? '执行查询',
    status,
    summary: event.summary ?? (status === 'RUNNING' ? '正在查询' : '查询已结束'),
    durationMillis: event.durationMillis,
    evidenceCount: event.evidenceCount ?? 0,
    success: event.success ?? status === 'SUCCEEDED',
  };
  return {
    ...next,
    steps: next.steps.map((step) => step.title === stage
      ? {
        ...step,
        tools: step.tools.some((item) => item.toolCallId === tool.toolCallId)
          ? step.tools.map((item) => item.toolCallId === tool.toolCallId ? tool : item)
          : [...step.tools, tool],
      }
      : step),
  };
}

/** 把服务端消息主键绑定到本地乐观消息，后续历史合并时可以稳定去重。 */
function attachTaskIds(items: ChatMessage[], event: AgentTaskEvent): ChatMessage[] {
  const next = [...items];
  const userIndex = findLastMessageIndex(next, 'USER');
  if (userIndex >= 0) {
    next[userIndex] = {
      ...next[userIndex],
      serverId: event.userMessageId,
      taskId: event.taskId,
    };
  }
  return next;
}

/** 从后向前查找最近一条指定角色消息，保证当前任务只绑定到本轮输入。 */
function findLastMessageIndex(items: ChatMessage[], role: ChatMessage['role']): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index].role === role) {
      return index;
    }
  }
  return -1;
}

/** 追加最终回答时复用最后一条 Agent 消息，保证页面不会产生重复气泡。 */
function appendAssistantText(
  items: ChatMessage[],
  content: string,
  taskId?: string,
  serverId?: number | null,
): ChatMessage[] {
  if (!content) {
    return items;
  }
  const last = items.at(-1);
  if (last?.role === 'ASSISTANT') {
    return [...items.slice(0, -1), {
      ...last,
      taskId,
      serverId: serverId ?? last.serverId,
      status: 'PENDING',
      content: last.content + content,
    }];
  }
  return [...items, {
    id: crypto.randomUUID(),
    role: 'ASSISTANT',
    content,
    createdAt: new Date().toISOString(),
    serverId: serverId ?? undefined,
    taskId,
    status: 'PENDING',
  }];
}

/** 最终任务事件到达后统一收口回答，避免空的终态答案覆盖已生成正文。 */
function replaceAssistantText(
  items: ChatMessage[],
  content: string,
  serverId?: number | null,
  status = 'COMPLETED',
  completedAt?: string,
  taskId?: string,
): ChatMessage[] {
  const last = items.at(-1);
  if (last?.role === 'ASSISTANT') {
    // 增量正文可能已经完整到达，终态事件只带状态而不带答案时必须保留原内容。
    const finalContent = content.trim() ? content : last.content;
    return [...items.slice(0, -1), {
      ...last,
      content: finalContent,
      completedAt: completedAt ?? last.completedAt,
      serverId: serverId ?? last.serverId,
      taskId: taskId ?? last.taskId,
      status,
    }];
  }
  if (!content.trim()) {
    // 没有正文时不创建空助手气泡，避免页面出现只有阶段卡片的空白回答区域。
    return items;
  }
  return [...items, {
    id: crypto.randomUUID(),
    role: 'ASSISTANT',
    content,
    createdAt: new Date().toISOString(),
    completedAt,
    serverId: serverId ?? undefined,
    taskId,
    status,
  }];
}

/** 失败任务不允许成为下一轮上下文锚点，避免把未完成回答当作有效结论。 */
function markAssistantFailed(
  items: ChatMessage[],
  taskId?: string,
  serverId?: number | null,
  completedAt?: string,
): ChatMessage[] {
  const index = findLastAssistantIndex(items, taskId);
  if (index < 0) {
    return [...items, {
      id: crypto.randomUUID(),
      role: 'ASSISTANT',
      content: '本次排查未完成，请稍后重试。',
      createdAt: new Date().toISOString(),
      completedAt,
      serverId: serverId ?? undefined,
      taskId,
      status: 'FAILED',
    }];
  }
  const next = [...items];
  next[index] = {
    ...next[index],
    completedAt: completedAt ?? next[index].completedAt,
    serverId: serverId ?? next[index].serverId,
    content: next[index].content || '本次排查未完成，请稍后重试。',
    status: 'FAILED',
  };
  return next;
}

/** 服务端确认任务完成但终态事件丢失时，只更新已有助手消息的状态。 */
function markAssistantCompleted(
  items: ChatMessage[],
  taskId: string,
  serverId?: number | null,
  completedAt?: string,
): ChatMessage[] {
  const index = findLastAssistantIndex(items, taskId);
  if (index < 0) {
    return items;
  }
  const next = [...items];
  next[index] = {
    ...next[index],
    completedAt: completedAt ?? next[index].completedAt,
    serverId: serverId ?? next[index].serverId,
    status: 'COMPLETED',
  };
  return next;
}

/** 从后向前定位当前任务的助手草稿，兼容项目当前 TypeScript 编译目标。 */
function findLastAssistantIndex(items: ChatMessage[], taskId?: string): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.role === 'ASSISTANT' && (!taskId || item.taskId === taskId)) {
      return index;
    }
  }
  return -1;
}

/** 失败历史没有正文时显示明确状态，避免用户只看到耗时卡片而误以为回答丢失。 */
function resolvePersistedMessageContent(item: AgentMessage): string {
  if (item.content.trim() || item.role !== 'ASSISTANT') {
    return item.content;
  }
  if (item.status === 'CANCELLED') {
    return '本次任务已取消，未生成完整回答。';
  }
  if (item.status === 'FAILED') {
    return '本次任务执行失败，未生成完整回答，请重新发起。';
  }
  return item.content;
}

/** 合并历史快照与本地任务消息，避免服务端尚未落库时覆盖用户刚刚发送的内容。 */
function mergeMessages(serverItems: AgentMessage[], localItems: ChatMessage[]): ChatMessage[] {
  const serverMessages = serverItems
    .filter((item) => item.role === 'USER' || item.role === 'ASSISTANT')
    .map((item) => ({
      id: String(item.id),
      role: item.role === 'USER' ? 'USER' as const : 'ASSISTANT' as const,
      content: resolvePersistedMessageContent(item),
      createdAt: item.createdAt,
      completedAt: item.completedAt ?? undefined,
      serverId: item.id,
      taskId: item.taskId,
      problemId: item.problemId,
      status: item.status,
    }));
  const serverIds = new Set(serverMessages.map((item) => item.serverId));
  const serverUsers = new Set(serverMessages.filter((item) => item.role === 'USER').map((item) => item.content));
  const merged = [...serverMessages];
  const localOnly = localItems.filter((item) => {
    if (item.serverId && serverIds.has(item.serverId)) {
      const sameServerIndex = merged.findIndex((serverItem) => serverItem.serverId === item.serverId);
      const serverItem = sameServerIndex >= 0 ? merged[sameServerIndex] : undefined;
      if (serverItem && serverItem.status !== 'COMPLETED'
        && item.content.length > serverItem.content.length) {
        // 已完成回答以数据库为准；失败消息为空时仍保留本地已经显示的部分正文。
        merged[sameServerIndex] = {
          ...serverItem,
          ...item,
          id: serverItem.id,
          serverId: serverItem.serverId,
          content: item.content,
        };
      }
      return false;
    }
    const sameTaskIndex = item.taskId
      ? merged.findIndex((serverItem) => serverItem.taskId === item.taskId && serverItem.role === item.role)
      : -1;
    if (sameTaskIndex >= 0) {
      // 服务端可能先落下空助手占位消息，保留本地较新的增量，避免重复气泡。
      if (merged[sameTaskIndex].status !== 'COMPLETED'
        && item.content.length > merged[sameTaskIndex].content.length) {
        merged[sameTaskIndex] = {
          ...merged[sameTaskIndex],
          content: item.content,
          status: item.status ?? merged[sameTaskIndex].status,
        };
      }
      return false;
    }
    return item.role !== 'USER' || !serverUsers.has(item.content);
  });
  return [...merged, ...localOnly];
}

/** 只选择已完成助手消息，优先使用刚从服务端读取的历史，
 * 保证续聊基于真实会话状态。 */
function findLatestCompletedAssistantMessageId(
  serverItems: AgentMessage[],
  localItems: ChatMessage[],
): number | null {
  const serverMessage = [...serverItems].reverse().find(
    (item) => item.role === 'ASSISTANT' && item.status === 'COMPLETED',
  );
  if (serverMessage) {
    return serverMessage.id;
  }
  const localMessage = [...localItems].reverse().find(
    (item) => item.role === 'ASSISTANT' && item.status === 'COMPLETED' && item.serverId,
  );
  return localMessage?.serverId ?? null;
}

export function Component() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const routeConversationId = searchParams.get('conversationId');
  const [mode, setMode] = useState<ConversationMode>('PROBLEM');
  const [problemAction, setProblemAction] = useState<ProblemAction>('NEW');
  const [conversationId, setConversationId] = useState<string | null>(routeConversationId);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeTaskConversationId, setActiveTaskConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState<TaskProgressState | null>(null);
  const [expandedTaskStates, setExpandedTaskStates] = useState<Record<string, boolean>>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [activeHistoryMessageId, setActiveHistoryMessageId] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeAssistantMessageIdRef = useRef<number | null>(null);
  const restoredTaskIdsRef = useRef(new Set<string>());
  const [animatedTaskIds, setAnimatedTaskIds] = useState<ReadonlySet<string>>(new Set());
  const animatedTaskIdsRef = useRef(new Set<string>());
  const pendingFinalDisplayTaskIdRef = useRef<string | null>(null);
  const hydratedConversationRef = useRef<string | null>(null);
  const shouldFollowLatestRef = useRef(true);
  const [turnAnchorMessageId, setTurnAnchorMessageId] = useState<string | null>(null);
  const followAnchorMessageIdRef = useRef<string | null>(null);
  const followAnchorConversationIdRef = useRef<string | null>(null);
  const pendingAnchorScrollRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollFrameRef = useRef<number | null>(null);
  const messageThreadRef = useRef<HTMLDivElement | null>(null);
  const composerWrapRef = useRef<HTMLDivElement | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const conversationScopeRef = useRef<string | null>(routeConversationId);
  const conversationGenerationRef = useRef(0);
  const messagesConversationIdRef = useRef<string | null>(routeConversationId);
  const activeStreamScopeRef = useRef<StreamScope | null>(null);
  const conversationQuery = useQuery({
    queryKey: ['agent-conversation', routeConversationId],
    queryFn: () => getAgentConversation(routeConversationId ?? ''),
    enabled: Boolean(routeConversationId),
    // 切回会话时必须读取数据库中的活动任务，不能复用旧的详情缓存。
    refetchOnMount: 'always',
  });
  const messagesQuery = useQuery({
    queryKey: ['agent-messages', routeConversationId],
    queryFn: () => listAgentMessages(routeConversationId ?? ''),
    enabled: Boolean(routeConversationId),
    // 离开期间可能已完成回答，重新进入时立即补读数据库最终消息。
    refetchOnMount: 'always',
  });
  // 当前会话只使用精确详情接口，避免会话列表缓存中的旧活动任务状态干扰恢复。
  const currentConversation = conversationQuery.data;
  // 只有服务端仍标记为活动中的任务才需要恢复 SSE；
  // 历史任务通过摘要和时间线接口展示。
  const restorableTaskId = currentConversation?.activeTaskId ?? null;
  const progressTaskId = progress?.taskId;
  const scopedActiveTaskId = routeConversationId && activeTaskConversationId === routeConversationId
    ? activeTaskId : null;
  const trackedTaskId = scopedActiveTaskId ?? restorableTaskId;
  const progressFinished = progress?.finished ?? true;
  const progressStartedAt = progress?.startedAt ?? 0;
  const progressThinkingFinished = progress?.thinkingFinished ?? true;
  const taskSummariesQuery = useQuery({
    queryKey: ['agent-task-summaries', routeConversationId],
    queryFn: () => listAgentTaskSummaries(routeConversationId ?? ''),
    enabled: Boolean(routeConversationId),
  });
  const refetchConversation = conversationQuery.refetch;
  const refetchMessages = messagesQuery.refetch;
  const refetchTaskSummaries = taskSummariesQuery.refetch;
  const taskBusy = isSending || Boolean(currentConversation?.activeTaskId);

  useEffect(() => {
    if (!routeConversationId) {
      return;
    }
    // 1、读取会话权威详情；2、读取离开期间新增的消息；
    // 3、刷新任务摘要后再恢复事件流。
    void refetchConversation();
    void refetchMessages();
    void refetchTaskSummaries();
  }, [refetchConversation, refetchMessages, refetchTaskSummaries, routeConversationId]);

  /**
   * 按场景统一处理滚动：1、首次加载历史滚到底部；2、新消息只定位一次；3、回答增长时只补足被输入框遮挡的部分。
   *
   * <p>思考阶段和任务完成收起不会触发重新定位；用户首次手动滚动后关闭首帧占位，避免位置被抢回。</p>
   */
  const syncMessageThreadScroll = useCallback((messageThread: HTMLDivElement) => {
    isProgrammaticScrollRef.current = true;
    const anchorMessageId = followAnchorMessageIdRef.current;
    let anchoredCurrentTurn = false;
    if (anchorMessageId && pendingAnchorScrollRef.current) {
      // 等待当前轮次节点或固定尾部空间进入时间线，确保首帧定位不会被最大滚动值截断。
      if (!hasTurnAnchorLayout(messageThread, anchorMessageId)) {
        isProgrammaticScrollRef.current = false;
        return;
      }
      const anchorFound = scrollMessageThreadToAnchor(messageThread, anchorMessageId);
      if (!anchorFound) {
        // 锚点尚未完成渲染时只重试定位，不退化成滚动到底部，避免新消息位置闪动。
        window.requestAnimationFrame(() => {
          if (!messageThread.isConnected || !pendingAnchorScrollRef.current
            || followAnchorMessageIdRef.current !== anchorMessageId) {
            isProgrammaticScrollRef.current = false;
            return;
          }
          isProgrammaticScrollRef.current = true;
          if (scrollMessageThreadToAnchor(messageThread, anchorMessageId)) {
            pendingAnchorScrollRef.current = false;
          }
          isProgrammaticScrollRef.current = false;
        });
        return;
      }
      // 新轮次首帧完成一次定位，后续阶段变化不得再次把用户消息拉回锚点。
      pendingAnchorScrollRef.current = false;
      anchoredCurrentTurn = true;
    }
    if (anchorMessageId) {
      if (!anchoredCurrentTurn && shouldFollowLatestRef.current
        && hasTimelineContentAfterAnchor(messageThread, anchorMessageId)) {
        // 思考面板和助手正文都属于当前轮次，只向上补足输入框遮挡的部分，不重新定位用户消息。
        scrollMessageThreadToLatestContent(messageThread);
      }
    } else if (shouldFollowLatestRef.current) {
      // 没有活动轮次锚点时只用于首次加载历史，不用于任务完成后的二次定位。
      scrollMessageThreadToLatest(messageThread);
    }
    if (programmaticScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(programmaticScrollFrameRef.current);
    }
    programmaticScrollFrameRef.current = window.requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
      programmaticScrollFrameRef.current = null;
    });
  }, []);

  /** 逐字增长时补足可视区域；完整显示后才停止自动跟随，用户手动滚动始终优先。 */
  const handleAnswerDisplayChange = useCallback((taskId: string, finished: boolean) => {
    const messageThread = messageThreadRef.current;
    if (messageThread && shouldFollowLatestRef.current) {
      isProgrammaticScrollRef.current = true;
      scrollMessageThreadToLatestContent(messageThread);
      if (programmaticScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(programmaticScrollFrameRef.current);
      }
      programmaticScrollFrameRef.current = window.requestAnimationFrame(() => {
        isProgrammaticScrollRef.current = false;
        programmaticScrollFrameRef.current = null;
      });
    }
    if (finished && pendingFinalDisplayTaskIdRef.current === taskId) {
      pendingFinalDisplayTaskIdRef.current = null;
      followAnchorMessageIdRef.current = null;
      followAnchorConversationIdRef.current = null;
      pendingAnchorScrollRef.current = false;
      shouldFollowLatestRef.current = false;
    }
  }, []);

  /**
   * 统一收口任务终态，实时事件、断线恢复和轮询都必须经过这里。
   *
   * <p>这样做是为了让当前页面、输入框和侧栏缓存同时结束，避免某个入口遗漏清理动作。</p>
   */
  const finishTaskView = useCallback((conversationId: string | null, taskId: string | null) => {
    if (conversationId && taskId) {
      clearActiveTaskFromConversationCaches(queryClient, conversationId, taskId);
      refreshConversationCaches(queryClient, conversationId);
      void queryClient.invalidateQueries({ queryKey: ['agent-task-summaries', conversationId] });
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    activeStreamScopeRef.current = null;
    activeAssistantMessageIdRef.current = null;
    if (taskId && animatedTaskIdsRef.current.has(taskId)) {
      pendingFinalDisplayTaskIdRef.current = taskId;
    } else {
      followAnchorMessageIdRef.current = null;
      followAnchorConversationIdRef.current = null;
      pendingAnchorScrollRef.current = false;
      shouldFollowLatestRef.current = false;
    }
    setActiveTaskId((current) => !taskId || current === taskId ? null : current);
    setActiveTaskConversationId((current) => !conversationId || current === conversationId ? null : current);
    setIsSending(false);
  }, [queryClient]);

  useEffect(() => {
    if (!progressTaskId || progressThinkingFinished) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setProgress((current) => current && !current.thinkingFinished
        ? {
          ...current,
          thinkingElapsedMillis: calculateElapsedMillis(current.startedAt, Date.now()),
        }
        : current);
    }, 250);
    return () => window.clearInterval(timer);
  }, [progressStartedAt, progressTaskId, progressThinkingFinished]);

  useEffect(() => {
    if (!trackedTaskId || (progressTaskId === trackedTaskId && progressFinished)) {
      return undefined;
    }
    let disposed = false;
    let checking = false;
    const checkTaskState = async () => {
      if (disposed || checking) {
        return;
      }
      checking = true;
      try {
        const taskStatus = await getAgentTaskStatus(trackedTaskId);
        if (!disposed && taskStatus.status !== 'RUNNING') {
          const timeline = await getAgentTaskTimeline(trackedTaskId);
          if (routeConversationId) {
            try {
              const persistedMessages = await listAllAgentMessages(routeConversationId);
              if (!disposed) {
                // 终态事件可能先于最终消息落库通知到达，补读消息保证答案不会只存在数据库里。
                queryClient.setQueryData(['agent-messages', routeConversationId], persistedMessages);
                setMessages((items) => mergeMessages(persistedMessages, items));
              }
            } catch {
              // 消息补读失败不能阻断终态收敛，保留当前已收到的内容并由后续历史刷新重试。
            }
          }
          // SSE 连接可能仍未触发结束回调，服务端终态是停止前端计时的权威依据。
          applyTaskTimelineState(
            timeline,
            trackedTaskId,
            setMessages,
            setProgress,
            activeAssistantMessageIdRef.current,
          );
          finishTaskView(routeConversationId, trackedTaskId);
        }
      } catch {
        // 单次状态查询失败不改变实时回答，下一次轮询继续尝试，避免瞬时网络抖动
        // 误报失败。
      } finally {
        checking = false;
      }
    };
    void checkTaskState();
    // 任务标识一旦可用就独立核对终态；SSE 建立前、Redis 故障时也不会无限等待。
    const timer = window.setInterval(checkTaskState, 5000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [finishTaskView, progressFinished, progressTaskId, queryClient, routeConversationId, trackedTaskId]);

  useEffect(() => {
    // 1、识别会话边界；2、清理旧会话状态；3、同步当前会话上下文。
    /* eslint-disable react-hooks/set-state-in-effect */
    const conversationChanged = conversationScopeRef.current !== routeConversationId;
    if (conversationChanged) {
      conversationScopeRef.current = routeConversationId;
      messagesConversationIdRef.current = routeConversationId;
      conversationGenerationRef.current += 1;
      animatedTaskIdsRef.current.clear();
      pendingFinalDisplayTaskIdRef.current = null;
      setAnimatedTaskIds(new Set());

      // 只中止旧会话的前端流监听，不取消后端任务，避免切换会话造成任务丢失。
      if (activeStreamScopeRef.current?.conversationId !== routeConversationId) {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        activeStreamScopeRef.current = null;
      }
      activeAssistantMessageIdRef.current = null;
      shouldFollowLatestRef.current = true;
      if (followAnchorConversationIdRef.current !== routeConversationId) {
        followAnchorMessageIdRef.current = null;
        followAnchorConversationIdRef.current = null;
        pendingAnchorScrollRef.current = false;
      }
      setMessages([]);
      setActiveTaskId(null);
      setActiveTaskConversationId(null);
      setProgress(null);
      setTurnAnchorMessageId(null);
      setActiveHistoryMessageId(null);
      setExpandedTaskStates({});
      setErrorText(null);
      setIsSending(false);
    }
    setConversationId(routeConversationId);
    if (currentConversation) {
      setMode(currentConversation.mode);
      setProblemAction(currentConversation.activeProblemId ? 'CONTINUE' : 'NEW');
    } else if (!routeConversationId) {
      setMode('PROBLEM');
      setProblemAction('NEW');
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [currentConversation, routeConversationId]);

  useEffect(() => {
    // 1、校验当前会话；2、合并服务端历史消息；3、保留本地尚未落库的消息。
    if (!messagesQuery.data || !routeConversationId) {
      return;
    }
    if (messagesConversationIdRef.current !== routeConversationId) {
      return;
    }
    setMessages((items) => mergeMessages(messagesQuery.data, items));
  }, [messagesQuery.data, routeConversationId]);

  useEffect(() => {
    if (!routeConversationId || messages.length === 0) {
      return undefined;
    }
    if (messagesQuery.data && messages.length < messagesQuery.data.length
      && !pendingAnchorScrollRef.current) {
      return undefined;
    }
    if (hydratedConversationRef.current !== routeConversationId) {
      hydratedConversationRef.current = routeConversationId;
      shouldFollowLatestRef.current = true;
    }
    if (!shouldFollowLatestRef.current && !pendingAnchorScrollRef.current) {
      return undefined;
    }
    // 首次进入滚动到历史末尾；新轮次和流式输出按当前轮次锚点跟随。
    const frameId = window.requestAnimationFrame(() => {
      const messageThread = messageThreadRef.current;
      if (messageThread) {
        syncMessageThreadScroll(messageThread);
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [messages, messagesQuery.data, progress?.expanded, progress?.finished, progress?.stage,
    progress?.steps, progress?.taskId, progress?.thinkingFinished, routeConversationId,
    syncMessageThreadScroll, taskSummariesQuery.data]);

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      if (programmaticScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(programmaticScrollFrameRef.current);
      }
      isProgrammaticScrollRef.current = false;
    };
  }, []);

  useEffect(() => {
    const composerWrap = composerWrapRef.current;
    if (!composerWrap || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const syncBottomSpace = () => {
      const messageThread = messageThreadRef.current;
      const sender = composerWrap.querySelector<HTMLElement>('.ant-sender');
      if (!messageThread || !sender) {
        return;
      }
      const composerRect = composerWrap.getBoundingClientRect();
      const senderRect = sender.getBoundingClientRect();
      const configuredGap = Number.parseFloat(
        window.getComputedStyle(messageThread).getPropertyValue('--conversation-bottom-gap'),
      ) || 40;
      const composerBottomInset = Math.max(0, composerRect.bottom - senderRect.bottom);
      // 输入框高度可能因多行输入变化，动态同步底部空间才能维持固定阅读间距。
      messageThread.style.setProperty(
        '--conversation-bottom-space',
        `${senderRect.height + composerBottomInset + configuredGap}px`,
      );
      if (shouldFollowLatestRef.current) {
        syncMessageThreadScroll(messageThread);
      }
    };
    const resizeObserver = new ResizeObserver(syncBottomSpace);
    resizeObserver.observe(composerWrap);
    syncBottomSpace();
    return () => resizeObserver.disconnect();
  }, [messages.length, routeConversationId, syncMessageThreadScroll]);

  useEffect(() => {
    const restoredTaskIds = restoredTaskIdsRef.current;
    if (!routeConversationId || !restorableTaskId || restoredTaskIds.has(restorableTaskId)) {
      return undefined;
    }
    restoredTaskIds.add(restorableTaskId);
    const controller = new AbortController();
    const restoringActiveTask = currentConversation?.activeTaskId === restorableTaskId;
    const restoreConversationId = routeConversationId;
    const restoreGeneration = conversationGenerationRef.current;
    let restoreFinished = false;
    // 1、先读取服务端当前耗时；2、用权威时间线初始化进度；3、再订阅增量事件。
    void getAgentTaskTimeline(restorableTaskId).then((timeline) => {
      if (!controller.signal.aborted) {
        hydrateRunningTaskProgress(timeline, setProgress);
      }
    }).catch(() => {
      // 时间线读取失败不阻断事件恢复，后续事件仍可正常收口任务。
    });
    if (restoringActiveTask) {
      abortControllerRef.current = controller;
    }
    const answerState: StreamAnswerState = { text: '', assistantMessageId: null };
    void followAgentTask({
      taskId: restorableTaskId,
      signal: controller.signal,
      onConnectionIssue: () => setErrorText('连接已中断，正在自动恢复任务进度'),
      onConnectionRestored: () => setErrorText(null),
      onEvent: (event) => {
        if (controller.signal.aborted
          || conversationScopeRef.current !== restoreConversationId
          || conversationGenerationRef.current !== restoreGeneration) {
          return;
        }
        if (event.type === 'TASK_STARTED' && event.taskId) {
          setActiveTaskId(event.taskId);
          setActiveTaskConversationId(restoreConversationId);
        }
        if (event.type === 'TASK_FAILED') {
          setErrorText(event.errorMessage ?? '任务执行失败');
        }
        const terminal = applyReliableTaskEvent(event, answerState, setMessages, setProgress);
        if (terminal) {
          restoreFinished = true;
          finishTaskView(restoreConversationId, event.taskId ?? restorableTaskId);
        }
      },
    }).then(async (timeline) => {
      if (timeline && !restoreFinished && !controller.signal.aborted) {
        // 任务已经终止时以数据库消息收口，流连接无需继续等待。
        try {
          const persistedMessages = await listAllAgentMessages(restoreConversationId);
          if (!controller.signal.aborted) {
            // 刷新恢复场景也必须补读最终消息，不能只把任务标记为已完成。
            queryClient.setQueryData(['agent-messages', restoreConversationId], persistedMessages);
            setMessages((items) => mergeMessages(persistedMessages, items));
          }
        } catch {
          // 消息补读失败不影响任务终态处理，避免刷新恢复再次卡在执行中。
        }
        const terminal = applyTaskTimelineState(
          timeline,
          restorableTaskId,
          setMessages,
          setProgress,
          answerState.assistantMessageId,
        );
        if (terminal) {
          restoreFinished = true;
          finishTaskView(restoreConversationId, restorableTaskId);
        }
      }
    }).catch((error) => {
      if (error instanceof Error
        && error.name !== 'AbortError'
        && conversationScopeRef.current === restoreConversationId
        && conversationGenerationRef.current === restoreGeneration) {
        setErrorText('连接中断，任务状态仍以服务端为准，请重新进入会话查看');
      }
    });
    return () => {
      controller.abort();
      if (!restoreFinished) {
        restoredTaskIds.delete(restorableTaskId);
      }
    };
  }, [currentConversation?.activeTaskId, finishTaskView, queryClient, restorableTaskId, routeConversationId]);

  const handleMessageThreadScroll: UIEventHandler<HTMLDivElement> = (event) => {
    if (isProgrammaticScrollRef.current) {
      return;
    }
    const target = event.currentTarget;
    const nextActiveMessageId = findActiveHistoryMessageId(target);
    if (nextActiveMessageId) {
      setActiveHistoryMessageId((current) => current === nextActiveMessageId
        ? current : nextActiveMessageId);
    }
    // 用户一旦手动滚动，当前轮次交还给用户控制，后续生成和收起都不再自动跟随。
    shouldFollowLatestRef.current = false;
    if (turnAnchorMessageId && shouldReleaseTurnTail(target, turnAnchorMessageId)) {
      // 到达最新内容边界后才移除首帧占位，避免小幅滚动触发布局收缩和浏览器强制回弹。
      setTurnAnchorMessageId(null);
    }
  };

  /** 点击缩略历史时定位到对应用户问题，并暂停自动跟随，保证用户可以阅读旧轮次。 */
  const handleSelectHistoryMessage = (messageId: string) => {
    const messageThread = messageThreadRef.current;
    if (!messageThread || !findMessageThreadElement(messageThread, messageId)) {
      return;
    }
    setActiveHistoryMessageId(messageId);
    shouldFollowLatestRef.current = false;
    isProgrammaticScrollRef.current = true;
    scrollMessageThreadToAnchor(messageThread, messageId);
    if (programmaticScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(programmaticScrollFrameRef.current);
    }
    programmaticScrollFrameRef.current = window.requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
      programmaticScrollFrameRef.current = null;
    });
  };

  const handleCopyMessage = async (messageId: string, content: string) => {
    const copied = await copyMessageContent(content);
    if (copied) {
      setCopiedMessageId(messageId);
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setCopiedMessageId(null);
        copyFeedbackTimerRef.current = null;
      }, 1800);
    } else {
      message.error('复制失败，请检查浏览器权限');
    }
  };

  const handleModeChange = (nextMode: ConversationMode) => {
    if (conversationId) {
      void message.info('当前会话模式已经固定，请新建会话后切换模式');
      return;
    }
    setMode(nextMode);
  };

  /** 新问题会暂停当前问题，先确认再改变下一条消息的落点，避免用户误操作。 */
  const handleProblemActionChange = (nextAction: ProblemAction) => {
    if (taskBusy || nextAction === problemAction) {
      return;
    }
    if (nextAction === 'NEW' && currentConversation?.activeProblemId) {
      modal.confirm({
        title: '在当前会话内新建问题？',
        content: '不会新建会话窗口，历史消息仍保留；下一条消息将从新的排查问题开始。',
        okText: '确认新建问题',
        cancelText: '暂不新建',
        onOk: () => setProblemAction('NEW'),
      });
      return;
    }
    setProblemAction(nextAction);
  };

  const handleSubmit = async (content: string) => {
    const trimmedContent = content.trim();
    if (!trimmedContent || taskBusy) {
      return;
    }
    setDraft('');
    setErrorText(null);
    shouldFollowLatestRef.current = true;
    pendingFinalDisplayTaskIdRef.current = null;
    setProgress(null);
    setIsSending(true);
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    const selectedProblemAction = problemAction;
    let submissionGeneration = conversationGenerationRef.current;
    let submissionConversationId = conversationScopeRef.current;
    let streamScope: StreamScope | null = null;
    let submittedTaskId: string | null = null;
    let terminalEventReceived = false;
    const isSubmissionCurrent = () => !abortController.signal.aborted
      && conversationGenerationRef.current === submissionGeneration
      && conversationScopeRef.current === submissionConversationId;
    try {
      const existingConversationId = conversationId ?? routeConversationId;
      if (!isSubmissionCurrent()) {
        return;
      }
      const currentConversationId = existingConversationId
        ?? (await createAgentConversation(mode)).id;
      if (!isSubmissionCurrent()) {
        return;
      }
      if (conversationScopeRef.current !== currentConversationId) {
        conversationScopeRef.current = currentConversationId;
        messagesConversationIdRef.current = currentConversationId;
        conversationGenerationRef.current += 1;
        submissionGeneration = conversationGenerationRef.current;
        submissionConversationId = currentConversationId;
      }
      streamScope = {
        conversationId: currentConversationId,
        generation: conversationGenerationRef.current,
      };
      activeStreamScopeRef.current = streamScope;
      const persistedMessages = existingConversationId
        ? await listAllAgentMessages(currentConversationId)
        : [];
      if (!isSubmissionCurrent()) {
        return;
      }
      const previousAssistantMessageId = findLatestCompletedAssistantMessageId(
        persistedMessages,
        messages,
      );
      if (existingConversationId) {
        queryClient.setQueryData(['agent-messages', currentConversationId], persistedMessages);
      }
      const userMessageId = crypto.randomUUID();
      followAnchorMessageIdRef.current = userMessageId;
      followAnchorConversationIdRef.current = currentConversationId;
      pendingAnchorScrollRef.current = true;
      // 尾部空间与新消息同帧建立，保证首轮定位有稳定的可滚动范围，后续阶段变化不再改它。
      setTurnAnchorMessageId(userMessageId);
      setMessages((items) => [
        ...items,
        {
          id: userMessageId,
          role: 'USER',
          content: trimmedContent,
          createdAt: new Date().toISOString(),
          status: 'PENDING',
        },
      ]);
      activeAssistantMessageIdRef.current = null;
      setConversationId(currentConversationId);
      navigate(`/agent?conversationId=${encodeURIComponent(currentConversationId)}`, {
        replace: true,
      });
      const idempotencyKey = crypto.randomUUID();
      const answerState: StreamAnswerState = { text: '', assistantMessageId: null };
      submittedTaskId = await submitTaskWithRecovery({
        conversationId: currentConversationId,
        content: trimmedContent,
        mode,
        problemAction,
        currentProblemId: currentConversation?.activeProblemId ?? null,
        previousAssistantMessageId,
        idempotencyKey,
        signal: abortController.signal,
      }, () => setErrorText('连接已中断，正在确认任务是否已提交'));
      if (!isSubmissionCurrent()) {
        return;
      }
      restoredTaskIdsRef.current.add(submittedTaskId);
      const animatedTaskId = submittedTaskId;
      animatedTaskIdsRef.current.add(animatedTaskId);
      setAnimatedTaskIds((current) => new Set([...current, animatedTaskId]));
      setActiveTaskId(submittedTaskId);
      setActiveTaskConversationId(currentConversationId);
      setErrorText(null);
      // 提交事务已经完成首轮标题更新，立即回读权威会话，
      // 避免默认标题滞留到下一次进入。
      refreshConversationCaches(queryClient, currentConversationId);
      if (selectedProblemAction === 'NEW') {
        setProblemAction('CONTINUE');
      }
      const timeline = await followAgentTask({
        taskId: submittedTaskId,
        signal: abortController.signal,
        onConnectionIssue: () => setErrorText('连接已中断，正在自动恢复任务进度'),
        onConnectionRestored: () => setErrorText(null),
        onEvent: (event) => {
          if (!streamScope
            || activeStreamScopeRef.current !== streamScope
            || conversationScopeRef.current !== streamScope.conversationId
            || conversationGenerationRef.current !== streamScope.generation) {
            return;
          }
          if (event.type === 'TASK_STARTED' && event.taskId) {
            activeAssistantMessageIdRef.current = event.assistantMessageId ?? null;
          }
          if (event.type === 'TASK_FAILED') {
            setErrorText(event.errorMessage ?? '任务执行失败，请根据提示调整排查范围');
          }
          if (event.type === 'TASK_COMPLETED' || event.type === 'TASK_FAILED') {
            terminalEventReceived = true;
          }
          const terminal = applyReliableTaskEvent(event, answerState, setMessages, setProgress);
          if (terminal) {
            finishTaskView(currentConversationId, event.taskId ?? submittedTaskId);
          }
        },
      });
      if (timeline && submittedTaskId && !terminalEventReceived) {
        // 连接结束时仅使用数据库权威终态收口，避免连接错误被误认为执行失败。
        try {
          const persistedMessages = await listAllAgentMessages(currentConversationId);
          if (isSubmissionCurrent()) {
            // 终态恢复不仅补进度，还要补齐可能已经落库但未经过当前 SSE 连接的最终回答。
            queryClient.setQueryData(['agent-messages', currentConversationId], persistedMessages);
            setMessages((items) => mergeMessages(persistedMessages, items));
          }
        } catch {
          // 消息补读失败时仍按任务时间线结束本轮，避免输入框一直处于发送状态。
        }
        const terminal = applyTaskTimelineState(
          timeline,
          submittedTaskId,
          setMessages,
          setProgress,
          activeAssistantMessageIdRef.current,
        );
        if (terminal) {
          finishTaskView(currentConversationId, submittedTaskId);
        }
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError' && isSubmissionCurrent()) {
        setErrorText(submittedTaskId
          ? '连接中断，任务状态仍以服务端为准，请重新进入会话查看'
          : error instanceof Error ? error.message : '任务提交失败，请稍后重试');
      }
    } finally {
      if (submittedTaskId && abortController.signal.aborted && !terminalEventReceived) {
        // 离开会话只结束本地监听，清除去重标记后返回该会话才能重新订阅。
        restoredTaskIdsRef.current.delete(submittedTaskId);
      }
      const canFinalizeSubmission = streamScope
        ? activeStreamScopeRef.current === streamScope
          && conversationScopeRef.current === streamScope.conversationId
          && conversationGenerationRef.current === streamScope.generation
        : conversationScopeRef.current === submissionConversationId
          && conversationGenerationRef.current === submissionGeneration;
      if (canFinalizeSubmission && !submittedTaskId) {
        finishTaskView(submissionConversationId, null);
      }
    }
  };

  const handleCancel = async () => {
    if (!activeTaskId) {
      if (isSending) {
        // 尚未取得任务标识时只能停止本地等待，不能声称已经取消服务端任务。
        abortControllerRef.current?.abort();
        setIsSending(false);
        setErrorText('已停止等待提交确认；任务可能仍在运行，请重新进入会话查看状态');
      }
      return;
    }
    const cancelTaskId = activeTaskId;
    const cancelConversationId = conversationScopeRef.current;
    const cancelGeneration = conversationGenerationRef.current;
    try {
      await cancelAgentTask(cancelTaskId);
      if (conversationScopeRef.current !== cancelConversationId
        || conversationGenerationRef.current !== cancelGeneration) {
        return;
      }
      abortControllerRef.current?.abort();
      setErrorText('任务已停止，已完成的查询结果仍保留在当前问题中。');
    } catch (error) {
      if (conversationScopeRef.current === cancelConversationId
        && conversationGenerationRef.current === cancelGeneration) {
        setErrorText(error instanceof Error ? error.message : '任务取消失败，请稍后重试');
      }
    }
  };

  // 1、路由选中会话后立即进入活动布局；2、消息区域始终只承载真实消息或空背景。
  // 路由状态优先于本地消息状态，切换会话时不会先回到新建会话布局。
  const hasStarted = Boolean(routeConversationId) || messages.length > 0 || Boolean(conversationId);
  const historyItems = buildConversationHistory(messages);

  return (
    <div className={`agent-page ${hasStarted ? 'agent-page-active' : 'agent-page-empty'}`}>
      <div className="agent-page-heading">
        <div>
          <div className="page-overline">只读智能排障</div>
          <Typography.Title level={2}>
            {hasStarted
              ? currentConversation?.title ?? '当前排查问题'
              : mode === 'PROBLEM'
                ? '从现象开始排查'
                : '从问题开始答疑'}
          </Typography.Title>
          <Typography.Paragraph>
            {hasStarted
              ? '每一轮查询都会留下依据，下一次从当前问题继续。'
              : '先选择工作模式，再描述你想解决的问题。'}
          </Typography.Paragraph>
        </div>
        <div className="agent-page-status">
          <span className="status-dot status-dot-live" />
          <span>{taskBusy ? '正在执行' : '只读工具已就绪'}</span>
        </div>
      </div>
      <div className="agent-toolbar">
        <ModePicker mode={mode} disabled={Boolean(conversationId)} onChange={handleModeChange} />
        <div className="toolbar-caption">
          <span className="toolbar-caption-mark">当前模式</span>
          {mode === 'PROBLEM'
            ? problemAction === 'NEW'
              ? '新建问题'
              : '继续当前问题'
            : '只检索知识库'}
        </div>
      </div>
      <section
        className={`chat-surface ${hasStarted && mode === 'PROBLEM' ? 'chat-surface-problem' : ''}`}
      >
        {hasStarted && (
          <div className="conversation-panel-header">
            <div>
              <span className="panel-eyebrow">
                <RadarChartOutlined />
                当前问题
              </span>
              <Typography.Title level={4}>
                {currentConversation?.title ?? (conversationId ? '当前排查问题' : '准备开始')}
              </Typography.Title>
            </div>
          </div>
        )}
        {hasStarted && (
          <ConversationHistoryMap
            items={historyItems}
            activeMessageId={activeHistoryMessageId}
            onSelect={handleSelectHistoryMessage}
          />
        )}
        {hasStarted && (
          <MessageThread
            messages={messages}
            animatedTaskIds={animatedTaskIds}
            onAnswerDisplayChange={handleAnswerDisplayChange}
            progress={progress}
            taskSummaries={taskSummariesQuery.data ?? []}
            expandedTaskStates={expandedTaskStates}
            turnAnchorMessageId={turnAnchorMessageId}
            messageThreadRef={messageThreadRef}
            onScroll={handleMessageThreadScroll}
            copiedMessageId={copiedMessageId}
            onCopyMessage={(messageId, content) => void handleCopyMessage(messageId, content)}
            onToggleProgress={(taskId) => {
              const currentExpanded = progress?.taskId === taskId
                ? progress.expanded
                : expandedTaskStates[taskId] ?? false;
              const nextExpanded = !currentExpanded;
              setProgress((current) => current?.taskId === taskId
                ? { ...current, expanded: nextExpanded }
                : current);
              setExpandedTaskStates((current) => ({ ...current, [taskId]: nextExpanded }));
            }}
          />
        )}
        {errorText && (
          <div className="inline-error">
            <span>{errorText}</span>
            <Button type="link" onClick={() => setErrorText(null)}>
              知道了
            </Button>
          </div>
        )}
        <div ref={composerWrapRef} className="composer-wrap">
          <Sender
            value={draft}
            onChange={setDraft}
            onSubmit={(value) => void handleSubmit(value)}
            placeholder={
              mode === 'KNOWLEDGE'
                ? '不清楚问问我'
                : '描述现象、影响范围和你希望先查的方向'
            }
            autoSize={{ minRows: 2, maxRows: 6 }}
            submitType="enter"
            loading={taskBusy}
            onCancel={() => void handleCancel()}
            footer={mode === 'PROBLEM' ? (
              <Flex className="sender-problem-footer" align="center" gap={10}>
                <ProblemContext
                  hasCurrentProblem={Boolean(currentConversation?.activeProblemId)}
                  mode={mode}
                  action={problemAction}
                  disabled={taskBusy}
                  onChange={handleProblemActionChange}
                />
                <span className="problem-context-hint">
                  {problemAction === 'CONTINUE'
                    ? '下一条消息继续当前排查'
                    : '下一条消息开启新的排查问题'}
                </span>
              </Flex>
            ) : undefined}
          />
          <Flex className="composer-meta" justify="space-between" align="center">
            <span>Enter 发送 · Shift + Enter 换行</span>
            <span>{mode === 'PROBLEM' ? '只读查询 · 结果自动留痕' : '知识库检索'}</span>
          </Flex>
        </div>
      </section>
    </div>
  );
}
