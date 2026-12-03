import { StrictMode } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MessageContent } from './MessageContent';

afterEach(() => vi.useRealTimers());

describe('实时回答展示', () => {
  it('首字立即出现，后续逐字显示，终态内容不会突然整段跳出', () => {
    vi.useFakeTimers();
    const view = render(<MessageContent role="ASSISTANT" content="你好" animate />);
    const text = () => view.container.querySelector('.message-content')?.textContent;

    expect(text()).toBe('你');
    view.rerender(<MessageContent role="ASSISTANT" content="你好，世界" animate />);
    expect(text()).toBe('你');
    for (let index = 0; index < 6; index += 1) {
      act(() => vi.advanceTimersByTime(24));
    }
    expect(text()).toBe('你好，世界');
  });

  it('重新进入会话时直接展示完整结果，不重播打字效果', () => {
    const view = render(<MessageContent role="ASSISTANT" content="已经完成的回答" />);
    expect(view.container.querySelector('.message-content')?.textContent).toBe('已经完成的回答');
  });

  it('把组合字符作为一个显示单位，避免出现半个表情', () => {
    vi.useFakeTimers();
    const view = render(<MessageContent role="ASSISTANT" content="👨‍👩‍👧 已完成" animate />);
    expect(view.container.querySelector('.message-content')?.textContent).toBe('👨‍👩‍👧');
  });

  it('严格模式重新运行副作用后，逐字定时器仍能继续推进', () => {
    vi.useFakeTimers();
    const view = render(
      <StrictMode><MessageContent role="ASSISTANT" content="你好，世界" animate /></StrictMode>,
    );
    const text = () => view.container.querySelector('.message-content')?.textContent;

    expect(text()).toBe('你');
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(24));
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(96));
    expect(text()).toBe('你好，世界');
  });

  it('结束事件不会中断逐字显示，完整显示后再通知页面停止自动跟随', () => {
    vi.useFakeTimers();
    const onDisplayChange = vi.fn();
    const view = render(<MessageContent role="ASSISTANT" content="完整回答" taskId="task-test" animate terminal
      onDisplayChange={onDisplayChange} />);
    expect(view.container.querySelector('.message-content')?.textContent).toBe('完');
    expect(onDisplayChange).toHaveBeenCalledWith('task-test', false);
    for (let index = 0; index < 5; index += 1) {
      act(() => vi.advanceTimersByTime(24));
    }
    expect(view.container.querySelector('.message-content')?.textContent).toBe('完整回答');
    expect(onDisplayChange).toHaveBeenLastCalledWith('task-test', true);
  });
});
