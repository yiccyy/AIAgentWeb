import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useObservationRange } from './useObservationRange';

describe('观测窗口与筛选状态', () => {
  it('初次窗口写入 URL，详情返回和控件共享固定范围', async () => {
    const wrapper = ({ children }: PropsWithChildren) => <MemoryRouter>{children}</MemoryRouter>;
    const { result } = renderHook(() => ({ range: useObservationRange(), location: useLocation() }), { wrapper });
    await waitFor(() => expect(result.current.location.search).toContain('from='));
    const params = new URLSearchParams(result.current.location.search);
    expect(params.get('from')).toBe(result.current.range.from);
    expect(params.get('to')).toBe(result.current.range.to);
    expect(Date.parse(result.current.range.to) - Date.parse(result.current.range.from)).toBe(86_400_000);
    await act(() => result.current.range.update({ status: 'FAILED' }));
    expect(result.current.range.from).toBe(params.get('from'));
    expect(result.current.range.to).toBe(params.get('to'));
    expect(result.current.range.search.get('status')).toBe('FAILED');
  });

  it('筛选改变清除旧游标，保留原绝对窗口与其余筛选', async () => {
    const initial = '/?from=2026-11-13T00:00:00Z&to=2026-11-14T00:00:00Z&mode=ALL&cursor=old&errorClass=TIMEOUT';
    const wrapper = ({ children }: PropsWithChildren) =>
      <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>;
    const { result } = renderHook(() => useObservationRange(), { wrapper });
    await act(() => result.current.update({ mode: 'PROBLEM' }));
    expect(result.current.search.has('cursor')).toBe(false);
    expect(result.current.search.get('errorClass')).toBe('TIMEOUT');
    expect(result.current.from).toBe('2026-11-13T00:00:00Z');
    expect(result.current.mode).toBe('PROBLEM');
  });

  it('工具执行下钻和模式切换保留执行范围、完成窗口和工具名称', async () => {
    const initial = '/?from=2026-11-18T00:00:00Z&to=2026-11-19T00:00:00Z&mode=ALL'
      + '&source=TOOL&sourceStatus=UNKNOWN&timeField=COMPLETED_AT&toolName=rag.search_knowledge&executionOnly=true';
    const wrapper = ({ children }: PropsWithChildren) =>
      <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>;
    const { result } = renderHook(() => useObservationRange(), { wrapper });
    await act(() => result.current.update({ mode: 'PROBLEM' }));
    const query = new URLSearchParams(result.current.query);
    expect(query.get('source')).toBe('TOOL');
    expect(query.get('executionOnly')).toBe('true');
    expect(query.get('sourceStatus')).toBe('UNKNOWN');
    expect(query.get('timeField')).toBe('COMPLETED_AT');
    expect(query.get('toolName')).toBe('rag.search_knowledge');
  });

});
