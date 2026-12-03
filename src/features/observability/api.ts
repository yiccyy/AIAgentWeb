import type { AdminSession } from './types';
import { apiConfig } from '@/shared/api/apiConfig';

const baseUrl = `${apiConfig.agentBaseUrl}/management/observability`;
let csrfToken = '';

/** 状态码必须保留，界面才能分别处理未登录、版本冲突和依赖失败。 */
export class ObservationApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly requestId = '') {
    super(message);
    this.name = 'ObservationApiError';
  }
}

/** 会话失效和退出必须同时清理内存令牌，防止下一位管理员复用旧令牌。 */
export function clearObservationSession() {
  csrfToken = '';
}

/** Cookie 仅由浏览器管理，模块内只保存当前会话的防跨站令牌。 */
export async function observationRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (csrfToken && init.method && !['GET', 'HEAD'].includes(init.method) && path !== '/session') {
    headers.set('X-Observation-CSRF', csrfToken);
  }
  if (csrfToken && init.method === 'DELETE' && path === '/session') {
    headers.set('X-Observation-CSRF', csrfToken);
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) {
      clearObservationSession();
      window.dispatchEvent(new Event('observation-session-expired'));
    }
    throw new ObservationApiError(body?.message ?? `请求失败（${response.status}）`,
      response.status, body?.code ?? 'OBS_SOURCE_UNAVAILABLE', body?.requestId ?? '');
  }
  return body as T;
}

export async function readSession(signal?: AbortSignal): Promise<AdminSession | null> {
  try {
    const session = await observationRequest<AdminSession>('/session', { signal });
    csrfToken = session.csrfToken;
    return session;
  } catch (error) {
    if (error instanceof ObservationApiError && error.status === 401) return null;
    throw error;
  }
}

export async function login(username: string, password: string): Promise<AdminSession> {
  const session = await observationRequest<AdminSession>('/session', {
    method: 'POST', body: JSON.stringify({ username, password }),
  });
  csrfToken = session.csrfToken;
  return session;
}

export async function logout(): Promise<void> {
  await observationRequest('/session', { method: 'DELETE' });
  clearObservationSession();
}
