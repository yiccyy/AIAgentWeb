import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  MessageOutlined,
  PlusOutlined,
  RadarChartOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Segmented, Tag, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import {
  type AgentConversation,
  listAgentConversations,
} from '@/shared/api/agentApi';
import { formatAbsoluteTime } from '@/shared/time/time';
import '@/features/conversations/conversationsPage.css';

type ConversationFilter = 'ALL' | 'PROBLEM' | 'KNOWLEDGE';

const filterOptions = [
  { label: '全部', value: 'ALL' },
  { label: '问题排查', value: 'PROBLEM' },
  { label: '知识答疑', value: 'KNOWLEDGE' },
] satisfies Array<{ label: string; value: ConversationFilter }>;

function formatTime(value: string) {
  return formatAbsoluteTime(value, { month: 'short', day: 'numeric' });
}

function modeLabel(mode: AgentConversation['mode']) {
  return mode === 'PROBLEM' ? '问题排查' : '知识答疑';
}

function ConversationCard({ item, onOpen }: { item: AgentConversation; onOpen: () => void }) {
  const isProblem = item.mode === 'PROBLEM';
  return (
    <button className="conversation-card" type="button" onClick={onOpen}>
      <span className={`conversation-card-icon ${isProblem ? 'is-problem' : ''}`}>
        {isProblem ? <RadarChartOutlined /> : <MessageOutlined />}
      </span>
      <span className="conversation-card-main">
        <span className="conversation-card-title">{item.title || '未命名会话'}</span>
        <span className="conversation-card-meta">
          <span>{modeLabel(item.mode)}</span>
          <span>·</span>
          <span>{formatTime(item.updatedAt)}</span>
        </span>
      </span>
      <span className="conversation-card-state">
        {item.activeTaskId ? (
          <Tag icon={<ClockCircleOutlined />}>执行中</Tag>
        ) : (
          <CheckCircleOutlined />
        )}
        <RightOutlined />
      </span>
    </button>
  );
}

export function Component() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<ConversationFilter>('ALL');
  const conversationsQuery = useQuery({
    queryKey: ['agent-conversations'],
    queryFn: () => listAgentConversations(),
  });
  const conversations = useMemo(() => {
    const items = conversationsQuery.data ?? [];
    return filter === 'ALL' ? items : items.filter((item) => item.mode === filter);
  }, [conversationsQuery.data, filter]);

  return (
    <div className="conversation-page">
      <div className="conversation-page-heading">
        <div>
          <div className="page-overline">WORK HISTORY</div>
          <Typography.Title level={2}>会话记录</Typography.Title>
          <Typography.Paragraph>
            找回之前的排查进度，继续同一个问题；或者从一个全新的问题开始。
          </Typography.Paragraph>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/agent')}>
          新建会话
        </Button>
      </div>

      <div className="conversation-page-toolbar">
        <Segmented
          value={filter}
          options={filterOptions}
          onChange={(value) => setFilter(value as ConversationFilter)}
        />
        <span>{conversations.length} 个会话</span>
      </div>

      {conversationsQuery.isError ? (
        <div className="conversation-list-state">
          <Empty description="会话记录暂时无法读取" />
          <Button onClick={() => void conversationsQuery.refetch()}>重新加载</Button>
        </div>
      ) : conversations.length === 0 ? (
        <div className="conversation-list-state">
          <Empty
            image={<span className="conversation-empty-icon"><MessageOutlined /></span>}
            description={
              filter === 'ALL' ? '还没有会话，从一次问题描述开始' : '没有符合条件的会话'
            }
          />
          <Button type="primary" onClick={() => navigate('/agent')}>
            开始一次对话
          </Button>
        </div>
      ) : (
        <div className="conversation-list">
          {conversations.map((item) => (
            <ConversationCard
              key={item.id}
              item={item}
              onOpen={() => navigate(`/agent?conversationId=${encodeURIComponent(item.id)}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
