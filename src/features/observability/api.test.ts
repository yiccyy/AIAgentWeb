import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearObservationSession, login, observationRequest, ObservationApiError } from './api';

const session = { account: { username: 'test-admin', tenantScope: 'test-tenant' },
  csrfToken: 'test-csrf', expiresAt: '2026-11-15T00:00:00Z' };

afterEach(() => { clearObservationSession(); vi.unstubAllGlobals(); });

describe('观测请求身份隔离', () => {
  it('只在受保护写入中使用当前 CSRF，保留 Cookie 与调用方的取消信号', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(session)));
    vi.stubGlobal('fetch', fetcher);
    await login('test-admin', 'test-password');
    const controller = new AbortController();
    fetcher.mockResolvedValue(new Response('{}'));
    await observationRequest('/tasks/example/feedback', { method: 'PUT', body: '{}', signal: controller.signal });
    const [url, init] = fetcher.mock.calls[1];
    const headers = new Headers(init.headers);
    expect(url).toBe('/api/agent/management/observability/tasks/example/feedback');
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBe(controller.signal);
    expect(headers.get('X-Observation-CSRF')).toBe('test-csrf');
    expect(headers.has('X-Tenant-Id')).toBe(false);
    expect(headers.has('X-User-Id')).toBe(false);
    expect(new Headers(fetcher.mock.calls[0][1].headers).has('X-Observation-CSRF')).toBe(false);
  });

  it('会话过期通知界面并清理令牌，保留可关联的服务端错误', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(session)));
    vi.stubGlobal('fetch', fetcher);
    await login('test-admin', 'test-password');
    const expired = vi.fn();
    window.addEventListener('observation-session-expired', expired);
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'OBS_UNAUTHENTICATED',
      message: '管理会话已失效', requestId: 'request-test' }), { status: 401 }));
    await expect(observationRequest('/overview')).rejects.toMatchObject({
      status: 401, code: 'OBS_UNAUTHENTICATED', requestId: 'request-test',
    });
    expect(expired).toHaveBeenCalledOnce();
    fetcher.mockResolvedValueOnce(new Response('{}'));
    await observationRequest('/tasks/example/feedback', { method: 'PUT', body: '{}' });
    expect(new Headers(fetcher.mock.calls[2][1].headers).has('X-Observation-CSRF')).toBe(false);
    window.removeEventListener('observation-session-expired', expired);
    expect(new ObservationApiError('冲突', 409, 'OBS_VERSION_CONFLICT')).toBeInstanceOf(Error);
  });
});
