import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component as OverviewPage } from './ObservationOverview';
import { Component as DetailPage } from './ObservationTaskDetail';
import { Component as TasksPage } from './ObservationTasks';
import type { CompressionSummary, Metric, Overview, TaskSummary, TimelineNode } from './types';

const range = 'from=2026-11-18T00%3A00%3A00Z&to=2026-11-19T00%3A00%3A00Z&mode=PROBLEM';
const clients: QueryClient[] = [];

beforeEach(() => {
  // 使用真实组件和请求层，只补齐测试环境缺少的浏览器布局接口。
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => computedStyle(element));
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn() })));
});
afterEach(() => {
  cleanup(); clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

/** 工具成功率包含UNKNOWN分母，压缩占比使用完整任务耗时，两者均返回真实比例。 */
function rate(value: number | null = 0.5, state = 'OK', denominator = 4): Metric {
  return { value, unit: 'ratio', state, numerator: denominator ? 2 : 0, denominator,
    sampleCount: denominator, missingCount: state === 'PARTIAL' ? 1 : 0 };
}
/** 构建压缩覆盖与累计样本，空值由各场景显式提供。 */
function compression(values: Partial<CompressionSummary> = {}): CompressionSummary {
  return { state: 'OK', triggerCount: 2, completedCount: 2, activeCount: 0, totalDurationMs: 2000,
    durationRatio: rate(0.2, 'OK', 10000), missingCount: 0, firstNodeId: 'stage:compress:2', ...values };
}
/** 构建任务轻量摘要，不通过前端推导缺失事实。 */
function summary(values: Partial<TaskSummary> = {}): TaskSummary {
  return { task: { id: 'one', status: 'COMPLETED', completedAt: '2026-11-18T00:00:10Z', durationMs: 10000 },
    sources: [], asOf: '', toolSummary: { callCount: 8, succeededCount: 2, nonSuccessCount: 4,
      executionSuccessRate: rate() }, compression: compression(), ...values };
}
/** 构建嵌套工具指标，防止把Metric对象当成普通数值。 */
function overview(successRate = rate()): Overview {
  return { asOf: '', range: { from: '', to: '', mode: 'ALL' }, sources: [], metrics: {
    toolExecutionSuccessRate: successRate, toolStates: [{ status: 'UNKNOWN', count: 1 }],
    toolRanking: [{ name: 'findServiceEntry', count: 8, succeeded: 2, averageMs: 80,
      executionCount: 3, executionSucceeded: 2, executionSuccessRate: rate(2 / 3, 'PARTIAL', 3) }],
  } };
}
/** 构建分页外的稳定压缩节点，验证真实关联和Token元数据。 */
function node(): TimelineNode {
  return { id: 'stage:compress:2', kind: 'CONTEXT_COMPRESS', label: '第三轮上下文压缩', status: 'SUCCEEDED',
    parentId: null, modelRound: 3, batchNo: null, toolCallId: null, startedAt: '2026-11-18T00:00:01Z',
    completedAt: '2026-11-18T00:00:02Z', durationMs: 1000, errorClass: null, missingFields: [],
    details: { tokenBefore: 12000, tokenAfter: 4000 } };
}
/** 构建实际查询分页响应，定位节点与分页列表分别返回。 */
function page(items: unknown[] = [], focusedNode: TimelineNode | null = null) {
  return { items, focusedNode, nextCursor: null, snapshotAt: '', sources: [], state: 'OK' };
}
/** 通过HTTP响应测试真实请求与解析流程。 */
function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
}
/** 每次挂载使用独立查询缓存，模拟刷新或重新进入页面。 */
function mount(path = '/management/observability') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  return render(<QueryClientProvider client={client}><ConfigProvider><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/management/observability" element={<OverviewPage />} />
      <Route path="/management/observability/tasks" element={<TasksPage />} />
      <Route path="/management/observability/tasks/:taskId" element={<DetailPage />} /></Routes>
  </MemoryRouter></ConfigProvider></QueryClientProvider>);
}
/** 仅替换摘要HTTP来源，页面与子组件保持真实运行。 */
function stubSummary(value: TaskSummary) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    json(String(input).includes('/summary') ? value : page())));
  mount(`/management/observability/tasks/one?${range}`);
}

/** 从页面交互验证比例口径和筛选传递，不能用静态字符串代替真实请求回归。 */
describe('工具实际执行成功率', () => {
  it('总览保持四张主卡，嵌套工具比例按百分数展示并携带执行筛选下钻', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://test.local');
      return json(url.pathname.endsWith('/overview') ? overview()
        : url.pathname.endsWith('/trends') ? { points: [] } : page());
    });
    vi.stubGlobal('fetch', fetcher); mount(`/management/observability?${range}`);
    const link = await screen.findByRole('link', { name: '实际执行成功率：50.0%，查看相关任务' });
    expect(screen.getAllByRole('region')).toHaveLength(4);
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /未知/ })).toBeInTheDocument();
    fireEvent.click(screen.getByText('查看工具分布（1 个）'));
    const nested = screen.getByRole('link', { name: '实际执行成功率：66.7%，查看相关任务' });
    const params = new URL(nested.getAttribute('href') ?? '', 'http://test.local').searchParams;
    expect(Object.fromEntries(params)).toMatchObject({ source: 'TOOL', executionOnly: 'true',
      timeField: 'COMPLETED_AT', toolName: 'findServiceEntry', mode: 'PROBLEM' });
    expect(params.has('status')).toBe(false);
    fireEvent.click(link);
    await waitFor(() => expect(fetcher.mock.calls.some(([input]) => {
      const url = new URL(String(input), 'http://test.local');
      return url.pathname.endsWith('/tasks') && url.searchParams.get('executionOnly') === 'true'
        && url.searchParams.get('timeField') === 'COMPLETED_AT';
    })).toBe(true));
    expect(screen.getByRole('combobox', { name: '工具执行范围' })).toBeInTheDocument();
  });

  it.each(['NO_DATA', 'PARTIAL'])('零样本%s保持无执行样本，缺失不伪造零成功率', async (state) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => json(String(input).includes('/trends')
      ? { points: [] } : overview(rate(null, state, 0)))));
    mount(`/management/observability?${range}`);
    expect(await screen.findByRole('link', { name: '实际执行成功率：无执行样本，查看相关任务' }))
      .toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '实际执行成功率：0.0%，查看相关任务' })).not.toBeInTheDocument();
    if (state === 'PARTIAL') expect(screen.getAllByText('数据有缺口').length).toBeGreaterThan(0);
  });
});

/** 不适用、历史未知、运行中和不完整分别表达，任何缺口都不能补零或生成虚假占比。 */
describe('任务工具与压缩紧凑摘要', () => {
  it.each([
    ['NOT_APPLICABLE', '未触发'], ['NOT_COLLECTED', '未采集'], ['UNAVAILABLE', '不可用'],
  ] as const)('%s展示%s，不生成0ms', async (state, label) => {
    stubSummary(summary({ compression: compression({ state, triggerCount: null, totalDurationMs: null }) }));
    const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
    expect(within(section).getByText(label)).toBeInTheDocument();
    expect(within(section).queryByText(/0 ms|20.0%|触发 .* 次/)).not.toBeInTheDocument();
    expect(within(section).getByText('非成功终态 4 次')).toBeInTheDocument();
    expect(within(section).getByText('等待与运行中不计入非成功终态')).toBeInTheDocument();
  });

  it('工具来源不可用时保留空计数与不可用状态，不冒充无执行样本', async () => {
    stubSummary(summary({ toolSummary: { callCount: null, succeededCount: null, nonSuccessCount: null,
      executionSuccessRate: rate(null, 'UNAVAILABLE', 0) }, compression: compression({ state: 'UNAVAILABLE' }),
    sources: [{ source: 'TOOL_DB', state: 'UNAVAILABLE' }, { source: 'STAGE_DB', state: 'UNAVAILABLE' }] }));
    const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
    expect(within(section).getByText('调用 — 次')).toBeInTheDocument();
    expect(within(section).getByText('成功 — 次')).toBeInTheDocument();
    expect(within(section).getByText('非成功终态 — 次')).toBeInTheDocument();
    expect(within(section).queryByText('无执行样本')).not.toBeInTheDocument();
    expect(within(section).queryByText('0.0%')).not.toBeInTheDocument();
    expect(screen.getByText('工具执行数据：不可用')).toBeInTheDocument();
  });

  it('完整压缩显示真实累计与完整任务占比', async () => {
    stubSummary(summary());
    const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
    expect(within(section).getByText('触发 2 次')).toBeInTheDocument();
    expect(within(section).getByText('累计耗时 2,000 ms')).toBeInTheDocument();
    expect(within(section).getByText('占完整任务耗时 20.0%')).toBeInTheDocument();
  });

  it('部分记录保留已知累计，空缺占比且不把运行中当失败', async () => {
    stubSummary(summary({ compression: compression({ state: 'PARTIAL', completedCount: 1, missingCount: 2 }) }));
    const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
    expect(within(section).getByText('已知累计 2,000 ms')).toBeInTheDocument();
    expect(within(section).getByText('记录不完整 · 缺口 2')).toBeInTheDocument();
    expect(within(section).getByText('占完整任务耗时 —')).toBeInTheDocument();
  });

  it('运行中展示已完成部分，任务未结束不生成完整占比', async () => {
    stubSummary(summary({ task: { status: 'RUNNING', completedAt: null },
      compression: compression({ activeCount: 1, completedCount: 1 }) }));
    const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
    expect(within(section).getByText('进行中 · 活跃压缩 1 次')).toBeInTheDocument();
    expect(within(section).getByText('已完成 1 次')).toBeInTheDocument();
    expect(within(section).getByText('已知累计 2,000 ms')).toBeInTheDocument();
    expect(within(section).getByText('占完整任务耗时 —')).toBeInTheDocument();
    expect(within(section).queryByText(/失败/)).not.toBeInTheDocument();
  });

  it.each([rate(null, 'NO_DATA', 0), rate(1.2), rate(0.2, 'OK', 0)])(
    '缺失、零分母或矛盾占比保持空值', async (durationRatio) => {
      stubSummary(summary({ compression: compression({ durationRatio }) }));
      const section = await screen.findByRole('region', { name: '工具与上下文压缩摘要' });
      expect(within(section).getByText('占完整任务耗时 —')).toBeInTheDocument();
      expect(within(section).queryByText(/120.0%|100.0%/)).not.toBeInTheDocument();
      if (durationRatio.value != null) expect(within(section).getByText('记录不完整')).toBeInTheDocument();
    });
});

/** 定位沿用focusedNode和原始筛选，刷新或重新进入都不重放执行节点。 */
describe('压缩定位与筛选恢复', () => {
  it('定位未加载节点，刷新、返回、重新进入仍保留执行筛选及真实节点', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://test.local');
      return json(url.pathname.endsWith('/summary') ? summary()
        : url.pathname.endsWith('/timeline') ? page([], url.searchParams.has('focusId') ? node() : null)
          : page([{ id: 'one', status: 'COMPLETED', matchedNodeId: 'stage:compress:2' }]));
    });
    vi.stubGlobal('fetch', fetcher);
    const filter = `${range}&source=TOOL&executionOnly=true&timeField=COMPLETED_AT&toolName=findServiceEntry`;
    const view = mount(`/management/observability/tasks/one?${filter}`);
    const locate = await screen.findByRole('link', { name: '定位压缩节点' });
    const destination = locate.getAttribute('href') ?? '';
    expect(destination).toContain('executionOnly=true');
    expect(destination).toContain('focusId=stage%3Acompress%3A2');
    fireEvent.click(locate);
    await screen.findByRole('article', { name: '第三轮上下文压缩 · 成功' });
    expect(screen.getByText('12,000')).toBeInTheDocument();
    expect(screen.getByText('当前定位')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新任务链路' }));
    await waitFor(() => expect(fetcher.mock.calls.filter(([input]) => String(input).includes('focusId=')))
      .toHaveLength(2));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: '← 返回任务列表' }));
    const returnLink = await screen.findByRole('link', { name: '定位相关节点' });
    expect(returnLink.getAttribute('href')).toContain('executionOnly=true');
    expect(returnLink.getAttribute('href')).toContain('toolName=findServiceEntry');
    view.unmount(); mount(destination);
    await screen.findByRole('article', { name: '第三轮上下文压缩 · 成功' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(fetcher.mock.calls.every(([input]) => !String(input).includes('/execute'))).toBe(true);
  });
});
