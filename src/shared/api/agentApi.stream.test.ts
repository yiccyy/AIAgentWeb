import { describe, expect, it, vi } from 'vitest';

import { streamAgentTaskEvents } from './agentApi';

describe('SSE 事件读取', () => {
  it('跨数据块解析事件 ID，并在恢复请求中发送上次事件 ID', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('id: 12-0\r\ndata: {"type":"CONTENT_'));
        controller.enqueue(encoder.encode('DELTA","content":"回答"}\r\n\r\n'));
        controller.close();
      },
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true, status: 200, body,
    } as Response);
    const received: Array<{ id: string | null; content?: string }> = [];

    try {
      await streamAgentTaskEvents('task-1', (event, id) => {
        received.push({ id, content: event.content });
      }, undefined, '11-0');

      expect(received).toEqual([{ id: '12-0', content: '回答' }]);
      expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ 'Last-Event-ID': '11-0' });
    } finally {
      fetchMock.mockRestore();
    }
  });
});
