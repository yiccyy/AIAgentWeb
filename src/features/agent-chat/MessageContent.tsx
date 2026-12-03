import ReactMarkdown from 'react-markdown';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import remarkGfm from 'remark-gfm';

interface MessageContentProps {
  role?: 'USER' | 'ASSISTANT';
  content?: string;
  animate?: boolean;
  terminal?: boolean;
  taskId?: string;
  onDisplayChange?: (taskId: string, finished: boolean) => void;
}

const ignoreDisplayChange = () => undefined;

/**
 * 只控制浏览器绘制进度，不阻塞服务端内容。
 * 执行步骤：1、内容更新只推进目标长度；2、独立动画循环追赶；
 * 3、切回页面时展示已收到的全文。
 */
function useVisibleCount(targetCount: number, animate: boolean) {
  const [shownCount, setShownCount] = useState(0);
  const shownCountRef = useRef(0);
  const targetCountRef = useRef(targetCount);
  const timerRef = useRef<number | null>(null);
  const drawNext = useCallback(function drawNextText() {
    const target = targetCountRef.current;
    const next = Math.min(target, shownCountRef.current + Math.max(1, Math.ceil(target / 60)));
    shownCountRef.current = next;
    setShownCount(next);
    timerRef.current = next < target ? window.setTimeout(drawNextText, 24) : null;
  }, []);

  // 严格模式会重放副作用；先注册清理，再启动定时器，避免清理后留下已失效的循环。
  useEffect(() => {
    const showReceivedText = () => {
      if (document.visibilityState === 'visible') {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        shownCountRef.current = targetCountRef.current;
        setShownCount(targetCountRef.current);
      }
    };
    document.addEventListener('visibilitychange', showReceivedText);
    return () => {
      document.removeEventListener('visibilitychange', showReceivedText);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    targetCountRef.current = targetCount;
    if (animate && timerRef.current === null && shownCountRef.current < targetCount) {
      timerRef.current = window.setTimeout(drawNext, 24);
    }
  }, [animate, drawNext, targetCount]);
  return shownCount;
}

/** 实时回答首字同步显示；历史消息保持完整渲染，避免每个事件重解析整段历史。 */
function MessageContentView({ role = 'USER', content = '', animate = false, terminal = false,
  taskId, onDisplayChange = ignoreDisplayChange }: MessageContentProps) {
  const characters = useMemo(() => Array.from(new Intl.Segmenter(undefined,
    { granularity: 'grapheme' }).segment(content), (part) => part.segment), [content]);
  const shouldAnimate = animate && role === 'ASSISTANT' && !document.hidden
    && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shownCount = useVisibleCount(characters.length, shouldAnimate);
  const visibleCount = shouldAnimate
    ? Math.min(characters.length, Math.max(shownCount, content ? 1 : 0))
    : characters.length;

  useEffect(() => {
    if (animate && role === 'ASSISTANT' && taskId) {
      onDisplayChange(taskId, terminal && visibleCount >= characters.length);
    }
  }, [animate, characters.length, onDisplayChange, role, taskId, terminal, visibleCount]);

  if (role === 'ASSISTANT') {
    return (
      <div className="message-content markdown-content">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{characters.slice(0, visibleCount).join('')}</ReactMarkdown>
      </div>
    );
  }
  return <div className="message-content">{content}</div>;
}

export const MessageContent = memo(MessageContentView);
