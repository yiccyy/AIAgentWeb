import { describe, expect, it } from 'vitest';

import {
  findLatestTimelineContentAfterAnchor,
  hasAssistantMessageAfterAnchor,
  hasTurnAnchorLayout,
  hasTimelineContentAfterAnchor,
} from '@/features/agent-chat/messageThreadScroll';

describe('hasAssistantMessageAfterAnchor', () => {
  it('执行阶段只有进度面板时不认为已经出现助手回答', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <section class="task-progress"></section>
    `;

    expect(hasAssistantMessageAfterAnchor(messageThread, 'question-1')).toBe(false);
  });

  it('助手正文出现在锚点后才允许跟随最新内容', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <section class="task-progress"></section>
      <article class="chat-message chat-message-assistant"></article>
    `;

    expect(hasAssistantMessageAfterAnchor(messageThread, 'question-1')).toBe(true);
  });

  it('只有更早轮次的助手消息时仍保持当前问题锚点', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-assistant"></article>
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <section class="task-progress"></section>
    `;

    expect(hasAssistantMessageAfterAnchor(messageThread, 'question-1')).toBe(false);
  });
});

describe('hasTimelineContentAfterAnchor', () => {
  it('思考面板出现在锚点后时允许避开输入框滚动', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <section class="task-progress"></section>
    `;

    expect(hasTimelineContentAfterAnchor(messageThread, 'question-1')).toBe(true);
  });

  it('没有当前轮次内容时不触发流式跟随', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
    `;

    expect(hasTimelineContentAfterAnchor(messageThread, 'question-1')).toBe(false);
  });
});

describe('findLatestTimelineContentAfterAnchor', () => {
  it('返回当前轮次最后一个助手内容而不是尾部占位空间', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <section class="task-progress"></section>
      <article class="chat-message chat-message-assistant"></article>
      <div class="message-thread-turn-tail"></div>
    `;

    expect(findLatestTimelineContentAfterAnchor(messageThread, 'question-1')?.className)
      .toBe('chat-message chat-message-assistant');
  });
});

describe('hasTurnAnchorLayout', () => {
  it('固定尾部空间存在时允许首轮完成中上方定位', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
      <div class="message-thread-turn-tail"></div>
    `;

    expect(hasTurnAnchorLayout(messageThread, 'question-1')).toBe(true);
  });

  it('没有当前轮次节点或尾部空间时不提前定位', () => {
    const messageThread = document.createElement('div');
    messageThread.innerHTML = `
      <article class="chat-message chat-message-user" data-message-id="question-1"></article>
    `;

    expect(hasTurnAnchorLayout(messageThread, 'question-1')).toBe(false);
  });
});
