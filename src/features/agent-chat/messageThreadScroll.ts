/** 判断当前轮次是否已经出现助手正文，保留给需要区分回答阶段的调用方使用。 */
export function hasAssistantMessageAfterAnchor(messageThread: HTMLDivElement, messageId: string) {
  const anchor = Array.from(messageThread.querySelectorAll<HTMLElement>('.chat-message'))
    .find((item) => item.dataset.messageId === messageId);
  if (!anchor) {
    return false;
  }
  let nextElement = anchor.nextElementSibling;
  while (nextElement) {
    if (nextElement instanceof HTMLElement && nextElement.classList.contains('chat-message-assistant')) {
      return true;
    }
    nextElement = nextElement.nextElementSibling;
  }
  return false;
}

/** 判断锚点后是否已有当前轮次内容，思考面板和助手正文都需要避开输入框。 */
export function hasTimelineContentAfterAnchor(messageThread: HTMLDivElement, messageId: string) {
  return Boolean(findLatestTimelineContentAfterAnchor(messageThread, messageId));
}

/** 获取锚点后的最新时间线内容，用于回到底部时识别当前轮次的吸附目标。 */
export function findLatestTimelineContentAfterAnchor(messageThread: HTMLDivElement, messageId: string) {
  const anchor = Array.from(messageThread.querySelectorAll<HTMLElement>('.chat-message'))
    .find((item) => item.dataset.messageId === messageId);
  if (!anchor) {
    return null;
  }
  let latestContent: HTMLElement | null = null;
  let nextElement = anchor.nextElementSibling;
  while (nextElement) {
    if (nextElement instanceof HTMLElement
      && (nextElement.classList.contains('task-progress')
        || nextElement.classList.contains('chat-message-assistant'))) {
      latestContent = nextElement;
    }
    nextElement = nextElement.nextElementSibling;
  }
  return latestContent;
}

/** 判断当前轮次是否已有稳定的尾部阅读空间，允许首帧把用户消息定位到中上方。 */
export function hasTurnAnchorLayout(messageThread: HTMLDivElement, messageId: string) {
  const anchor = Array.from(messageThread.querySelectorAll<HTMLElement>('.chat-message'))
    .find((item) => item.dataset.messageId === messageId);
  if (!anchor) {
    return false;
  }
  let nextElement = anchor.nextElementSibling;
  while (nextElement) {
    if (nextElement instanceof HTMLElement
      && (nextElement.classList.contains('task-progress')
        || nextElement.classList.contains('chat-message-assistant')
        || nextElement.classList.contains('message-thread-turn-tail'))) {
      return true;
    }
    nextElement = nextElement.nextElementSibling;
  }
  return false;
}
