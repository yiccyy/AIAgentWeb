import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component as OverviewPage } from './ObservationOverview';
import { Component as DetailPage } from './ObservationTaskDetail';
import { Component as TasksPage } from './ObservationTasks';
import type { Metric, Overview, TimelineNode } from './types';

const range = 'from=2026-11-18T00%3A00%3A00Z&to=2026-11-19T00%3A00%3A00Z&mode=PROBLEM';
const clients: QueryClient[] = [];
const task = { id: 'task-one', mode: 'PROBLEM', status: 'COMPLETED', outcome: 'UNABLE_TO_CONFIRM',
  startedAt: '2026-11-17T23:59:00Z', completedAt: '2026-11-18T00:00:04Z', durationMs: 64000,
  firstAnswerMs: 4599, modelRequestCount: 2, toolCallCount: 2, totalTokens: null, unknownUsageCount: 1 };

beforeEach(() => {
  // 使用真实AntD和查询层，仅补齐jsdom没有的布局观察接口。
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => computedStyle(element));
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn() })));
});
afterEach(() => { cleanup(); clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
function page(items: unknown[], nextCursor: string | null = null, focusedNode: TimelineNode | null = null) {
  return { items, nextCursor, focusedNode, snapshotAt: '2026-11-19T00:00:00Z', state: 'OK', sources: [] };
}
function metric(value: number | null, unit = 'count'): Metric {
  return { value, unit, state: value == null ? 'PARTIAL' : 'OK', sampleCount: 5, missingCount: value == null ? 2 : 0 };
}
function overview(): Overview {
  return { asOf: '2026-11-19T00:00:00Z', range: { from: '', to: '', mode: 'PROBLEM' }, sources: [], metrics: {
    M01: metric(5), M02: metric(0.8, 'ratio'), M03: metric(1), M06: metric(2000, 'ms'), M07: metric(5000, 'ms'),
    M08: metric(500), M09: metric(0.1, 'ratio'), modelCallCount: metric(8), M10: metric(10), M11: metric(80),
    M17: metric(null), usageCoverage: metric(0.5, 'ratio'), M14: metric(0), heartbeatOverdue: metric(0),
    taskStates: [{ status: 'COMPLETED', count: 4 }, { status: 'FAILED', count: 1 }],
    modelStates: [{ status: 'SUCCEEDED', count: 7 }, { status: 'FAILED', count: 1 }],
    toolStates: [{ status: 'REJECTED', count: 1 }],
    toolRanking: [{ name: 'findServiceEntry', count: 4, succeeded: 3, averageMs: 50 }],
  } };
}
function node(id: string, kind: string, values: Partial<TimelineNode> = {}): TimelineNode {
  return { id, kind, label: id, status: 'SUCCEEDED', parentId: null, modelRound: null, batchNo: null,
    toolCallId: null, startedAt: '2026-11-18T00:00:00Z', completedAt: '2026-11-18T00:00:01Z',
    durationMs: 1000, errorClass: null, missingFields: [], details: {}, ...values };
}
function mount(path = '/management/observability') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  const location = `${path}${path.includes('?') ? '&' : '?'}${range}`;
  render(<QueryClientProvider client={client}><ConfigProvider><MemoryRouter initialEntries={[location]}>
    <Routes><Route path="/management/observability" element={<OverviewPage />} />
      <Route path="/management/observability/tasks" element={<TasksPage />} />
      <Route path="/management/observability/tasks/:taskId" element={<><Link
        to={`/management/observability/tasks/task-two?${range}`}>切换另一个任务</Link><DetailPage /></>} />
    </Routes></MemoryRouter></ConfigProvider></QueryClientProvider>);
  return client;
}

/** 只替换HTTP，验证首页收敛及来源、时间口径、调用定位跨页面传递。 */
describe('核心总览与异常下钻', () => {
  it('四项主卡并列模型工具摘要，模型异常可定位到已完成任务的相关节点', async () => {
    const failed = node('model:2', 'MODEL', { label: '第二轮模型异常', status: 'FAILED', modelRound: 2 });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://test.local');
      if (url.pathname.endsWith('/overview')) return json(overview());
      if (url.pathname.endsWith('/trends')) return json({ points: [], asOf: '' });
      if (url.pathname.endsWith('/summary')) return json({ task, asOf: '2026-11-19T00:00:00Z', sources: [] });
      if (url.pathname.endsWith('/timeline')) return json(page([failed], null, failed));
      return json(page([{ ...task, matchedNodeId: 'model:2' }]));
    });
    vi.stubGlobal('fetch', fetcher); mount();
    await screen.findByRole('region', { name: '任务进入量' });
    expect(screen.getAllByRole('region')).toHaveLength(4);
    expect(screen.queryByText('模型判定解决率')).not.toBeInTheDocument();
    expect(screen.queryByText('待复核样本数')).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: '查看调用异常' });
    const params = new URL(link.getAttribute('href') ?? '', 'http://test.local').searchParams;
    expect(params.get('source')).toBe('MODEL');
    expect(params.get('sourceStatus')).toBe('ABNORMAL');
    expect(params.get('timeField')).toBe('COMPLETED_AT');
    fireEvent.click(link);
    fireEvent.click(await screen.findByRole('link', { name: '定位相关节点' }));
    expect(await screen.findByText('第二轮模型异常')).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: '任务摘要' });
    expect(within(summary).getByText('执行完成')).toBeInTheDocument();
    expect(screen.getByText('当前定位')).toBeInTheDocument();
    const back = screen.getByRole('link', { name: '← 返回任务列表' });
    expect(back.getAttribute('href')).toContain('sourceStatus=ABNORMAL');
    expect(back.getAttribute('href')).not.toContain('focusId');
    const timelineCall = fetcher.mock.calls.find(([input]) => String(input).includes('/timeline'));
    expect(String(timelineCall?.[0])).toContain('focusId=model%3A2');
  });

  it('工具状态与工具名称下钻保留完成窗口，不把拒绝伪装成下游失败', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      json(String(input).includes('/trends') ? { points: [] } : overview())));
    mount();
    await screen.findByRole('link', { name: '查看非成功调用' });
    const rejected = screen.getByRole('link', { name: /已拒绝/ });
    const query = new URL(rejected.getAttribute('href') ?? '', 'http://test.local').searchParams;
    expect(query.get('sourceStatus')).toBe('REJECTED');
    expect(query.get('source')).toBe('TOOL');
    expect(query.get('timeField')).toBe('COMPLETED_AT');
    fireEvent.click(screen.getByText('查看工具分布（1 个）'));
    const toolLink = await screen.findByRole('link', { name: 'findServiceEntry' });
    expect(toolLink.getAttribute('href')).toContain('toolName=findServiceEntry');
    expect(screen.getByText('拒绝、取消和结果未知分别保留；预检拒绝不等于下游执行故障。')).toBeInTheDocument();
  });
});

/** 分页、定位与刷新通过真实查询缓存测试，避免只验证静态时间线渲染。 */
describe('任务时间线分页与定位', () => {
  it('按服务端顺序分页，长任务可直接定位末页工具，明细延迟加载且不泄漏未知正文', async () => {
    const batch = node('batch:1', 'BATCH', { label: '第一批工具', batchNo: 1, parentId: 'model:1', durationMs: 70 });
    const tool = node('tool:last', 'TOOL', { label: '末页工具', parentId: 'batch:1', modelRound: 1, batchNo: 1,
      status: 'UNKNOWN', durationMs: null, completedAt: null, missingFields: ['completedAt'],
      details: { toolName: 'findServiceEntry', queueMs: 12, toolResult: '原始工具敏感正文' } });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://test.local');
      if (url.pathname.endsWith('/summary')) return json({ task, sources: [], asOf: '' });
      if (url.pathname.endsWith('/timeline')) return json(url.searchParams.has('cursor')
        ? page([tool], null, tool) : page([batch], 'next-page', tool));
      return json(page([]));
    });
    vi.stubGlobal('fetch', fetcher);
    mount('/management/observability/tasks/task-one?focusId=tool%3Alast');
    expect(await screen.findByText('已定位的调用')).toBeInTheDocument();
    expect(screen.getByText('耗时未知')).toBeInTheDocument();
    expect(screen.getByText('70 ms')).toBeInTheDocument();
    expect(screen.queryByText('原始工具敏感正文')).not.toBeInTheDocument();
    expect(fetcher.mock.calls.some(([input]) => String(input).includes('/records'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '继续读取执行节点' }));
    await waitFor(() => expect(screen.queryByText('已定位的调用')).not.toBeInTheDocument());
    const articles = within(screen.getByRole('list', { name: '任务执行时间线' })).getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveAccessibleName('第一批工具 · 成功');
    expect(articles[1]).toHaveAccessibleName('末页工具 · 未知');
    expect(screen.getByText('工具批次 1 · 成员')).toBeInTheDocument();
    const next = fetcher.mock.calls.find(([input]) => String(input).includes('cursor=next-page'));
    expect(String(next?.[0])).toContain('focusId=tool%3Alast');
    fireEvent.click(screen.getByRole('tab', { name: '分类明细' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([input]) => String(input).includes('/records'))).toBe(true));
  });

});

describe('任务时间线运行状态恢复', () => {
  it('开始节点刷新成同一失败节点，首项刷新丢弃旧分页游标，缺失端点保持未知', async () => {
    let reads = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/summary')) return json({ task, sources: [], asOf: '' });
      reads += 1;
      return json(page([node('stage:one', 'CONTEXT_PREPARE', { label: '准备上下文', completedAt: null,
        durationMs: null, status: reads === 1 ? 'RUNNING' : 'FAILED',
        errorClass: reads === 1 ? null : 'SOURCE_UNAVAILABLE', missingFields: ['completedAt'] })]));
    });
    vi.stubGlobal('fetch', fetcher); mount('/management/observability/tasks/task-one');
    await screen.findByRole('article', { name: '准备上下文 · 执行中' });
    expect(screen.getByText(/尚未结束/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新任务链路' }));
    await screen.findByRole('article', { name: '准备上下文 · 失败' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('错误分类：SOURCE_UNAVAILABLE')).toBeInTheDocument();
    expect(screen.getByText('耗时未知')).toBeInTheDocument();
    expect(fetcher.mock.calls.filter(([input]) => String(input).includes('/timeline'))).toHaveLength(2);
  });

});

describe('任务时间线失败与路由隔离', () => {
  it('分页失败保留已加载节点，显式刷新可恢复，摘要失败也不遮挡时间线', async () => {
    let reads = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/summary')) return json({ message: '摘要来源暂不可用' }, 503);
      reads += 1;
      if (reads === 2) return json({ message: '节点查询暂不可用' }, 503);
      return json(page([node('model:1', 'MODEL', { label: '可复核模型调用' })], reads === 1 ? 'next' : null));
    }));
    mount('/management/observability/tasks/task-one');
    await screen.findByText('可复核模型调用');
    expect(screen.getByText('摘要来源暂不可用')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '继续读取执行节点' }));
    await screen.findByText('节点查询暂不可用');
    expect(screen.getByText('可复核模型调用')).toBeInTheDocument();
    expect(screen.getByText('刷新或分页失败，以下保留上次成功数据')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新任务链路' }));
    await waitFor(() => expect(screen.queryByText('节点查询暂不可用')).not.toBeInTheDocument());
    expect(screen.getByText('可复核模型调用')).toBeInTheDocument();
  });

  it('切换任务使用独立查询，不残留前一任务的节点和定位', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const second = String(input).includes('/task-two/');
      if (String(input).includes('/summary')) return json({ task: { ...task, id: second ? 'task-two' : 'task-one' } });
      return json(page([node('task:start', 'TASK_START', { label: second ? '第二个任务开始' : '第一个任务开始' })]));
    }));
    mount('/management/observability/tasks/task-one');
    await screen.findByText('第一个任务开始');
    fireEvent.click(screen.getByRole('link', { name: '切换另一个任务' }));
    await screen.findByText('第二个任务开始');
    expect(screen.queryByText('第一个任务开始')).not.toBeInTheDocument();
  });
});


/** 事件时间点和运行区间分别展示，不能把明确不适用的端点报成缺失。 */
describe('时间点与首段计时口径', () => {
  it('任务边界和回填只展示发生时刻，首段耗时明确从任务接收开始', async () => {
    const nodes = [node('task:start', 'TASK_START', { label: '任务开始点', durationMs: null }),
      node('task:end', 'TASK_END', { label: '任务结束点', durationMs: null }),
      node('append:1', 'RESULT_APPEND', { label: '完整回填点', durationMs: null }),
      node('answer:first', 'FIRST_ANSWER', { label: '首段写出点', durationMs: 4599 })];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => json(String(input).includes('/summary')
      ? { task, sources: [], asOf: '' } : page(nodes))));
    mount('/management/observability/tasks/task-one');
    const first = await screen.findByRole('article', { name: '首段写出点 · 成功' });
    expect(within(first).getByText('距任务接收至首段写出：4,599 ms')).toBeInTheDocument();
    expect(within(first).getByText(/写出时间：/)).toBeInTheDocument();
    for (const label of ['任务开始点', '任务结束点', '完整回填点']) {
      const article = screen.getByRole('article', { name: `${label} · 成功` });
      expect(within(article).getByText('时间点')).toBeInTheDocument();
      expect(within(article).getByText(/发生时间：/)).toBeInTheDocument();
      expect(within(article).queryByText('耗时未知')).not.toBeInTheDocument();
      expect(within(article).queryByText(/开始：|结束：/)).not.toBeInTheDocument();
    }
  });
});

/** 未进入执行、等待、执行中与真实端点缺失是不同事实，逐一验证而非统一兜底。 */
describe('工具与阶段生命周期时间语义', () => {
  it('预检拒绝明确未执行，等待和运行中使用对应状态，真实缺失仍标未知', async () => {
    const nodes = [node('tool:rejected', 'TOOL', { label: '预检拒绝工具', status: 'REJECTED',
      startedAt: null, durationMs: null, details: { attempts: 0 } }),
      node('batch:1', 'BATCH', { label: '待执行批次', status: 'PLANNED', startedAt: null,
        completedAt: null, durationMs: null }),
      node('tool:pending', 'TOOL', { label: '待执行工具', status: 'PENDING', startedAt: null,
        completedAt: null, durationMs: null }),
      node('model:1', 'MODEL', { label: '运行中模型', status: 'RUNNING', completedAt: null, durationMs: null }),
      node('tool:unknown-time', 'TOOL', { label: '端点缺失工具', status: 'FAILED',
        startedAt: null, completedAt: null, durationMs: null, missingFields: ['startedAt', 'completedAt'] })];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => json(String(input).includes('/summary')
      ? { task, sources: [], asOf: '' } : page(nodes))));
    mount('/management/observability/tasks/task-one');
    const rejected = await screen.findByRole('article', { name: '预检拒绝工具 · 已拒绝' });
    expect(within(rejected).getByText('未执行')).toBeInTheDocument();
    expect(within(rejected).getByText('执行：未进入执行')).toBeInTheDocument();
    expect(within(rejected).getByText(/拒绝时间：/)).toBeInTheDocument();
    expect(within(rejected).queryByText(/时间未知|耗时未知/)).not.toBeInTheDocument();
    for (const label of ['待执行批次 · 计划已保存', '待执行工具 · 等待中']) {
      const article = screen.getByRole('article', { name: label });
      expect(within(article).getByText('尚未开始')).toBeInTheDocument();
      expect(within(article).getByText('开始：尚未开始')).toBeInTheDocument();
      expect(within(article).queryByText(/时间未知|耗时未知/)).not.toBeInTheDocument();
    }
    const running = screen.getByRole('article', { name: '运行中模型 · 执行中' });
    expect(within(running).getByText('结束：尚未结束')).toBeInTheDocument();
    const missing = screen.getByRole('article', { name: '端点缺失工具 · 失败' });
    expect(within(missing).getByText('耗时未知')).toBeInTheDocument();
    expect(within(missing).getByText('开始：时间未知')).toBeInTheDocument();
    expect(within(missing).getByText('结束：时间未知')).toBeInTheDocument();
  });
});


/** 批次规划和汇聚仍然真实发生，不能把所有成员未执行误报成批次时间缺失。 */
describe('无成员执行的真实批次', () => {
  it('完整真实事实显示未进入执行及规划收口耗时，历史推导批次仍保留未知', async () => {
    const facts = { plannedAt: '2026-11-18T00:00:00Z', plannedCount: 2, terminalCount: 2 };
    const nodes = [node('batch:1', 'BATCH', { label: '全部预检拒绝批次', status: 'APPENDED', startedAt: null,
      durationMs: 75, details: { ...facts, source: 'RECORDED' } }),
      node('batch:old', 'BATCH', { label: '历史推导批次', status: 'UNKNOWN', startedAt: null,
        durationMs: null, details: { ...facts, source: 'DERIVED' }, missingFields: ['startedAt'] })];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => json(String(input).includes('/summary')
      ? { task, sources: [], asOf: '' } : page(nodes))));
    mount('/management/observability/tasks/task-one');
    const recorded = await screen.findByRole('article', { name: '全部预检拒绝批次 · 完整结果已回填' });
    expect(within(recorded).getByText('执行：无工具进入执行')).toBeInTheDocument();
    expect(within(recorded).getByText('规划至全部终态：75 ms')).toBeInTheDocument();
    expect(within(recorded).getByText(/规划时间：/)).toBeInTheDocument();
    expect(within(recorded).queryByText(/时间未知|耗时未知/)).not.toBeInTheDocument();
    const historical = screen.getByRole('article', { name: '历史推导批次 · 未知' });
    expect(within(historical).getByText('开始：时间未知')).toBeInTheDocument();
    expect(within(historical).getByText('耗时未知')).toBeInTheDocument();
    expect(within(historical).queryByText('执行：无工具进入执行')).not.toBeInTheDocument();
  });
});
