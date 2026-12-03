import { Navigate, createBrowserRouter } from 'react-router';

import { AppShell } from '@/app/layout/AppShell';
import { ManagementShell } from '@/app/management/ManagementShell';
import { RouteLoadingFallback } from '@/app/RouteLoadingFallback';

// 路由页面按 React Router 约定导出 Component，使代码分割无需额外包装组件。
export const appRouter = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    // 首次加载懒路由时提供明确反馈，避免工作台出现无内容的短暂空白。
    HydrateFallback: RouteLoadingFallback,
    children: [
      { index: true, element: <Navigate to="/agent" replace /> },
      {
        path: 'agent',
        lazy: () => import('@/features/agent-chat/AgentChatPage'),
      },
      {
        path: 'conversations',
        lazy: () => import('@/features/conversations/ConversationsPage'),
      },
      {
        path: '*',
        lazy: () => import('@/features/not-found/NotFoundPage'),
      },
    ],
  },
  {
    path: '/management/observability',
    lazy: () => import('@/features/observability/ObservationWorkspace'),
    HydrateFallback: RouteLoadingFallback,
    children: [
      { index: true, lazy: () => import('@/features/observability/ObservationOverview') },
      { path: 'tasks', lazy: () => import('@/features/observability/ObservationTasks') },
      { path: 'tasks/:taskId', lazy: () => import('@/features/observability/ObservationTaskDetail') },
      { path: 'usage', lazy: () => import('@/features/observability/ObservationUsage') },
      { path: 'feedback', lazy: () => import('@/features/observability/ObservationQuality') },
      { path: 'evaluations', lazy: () => import('@/features/observability/ObservationQuality') },
      { path: 'health', lazy: () => import('@/features/observability/ObservationHealth') },
    ],
  },
  {
    path: '/management',
    element: <ManagementShell />,
    HydrateFallback: RouteLoadingFallback,
    children: [
      { index: true, element: <Navigate to="/management/knowledge" replace /> },
      {
        path: 'knowledge',
        lazy: () => import('@/features/knowledge-base/KnowledgeBasePage'),
      },
      {
        path: 'documents',
        lazy: () =>
          import('@/features/document-ingestion/DocumentIngestionPage'),
      },
      {
        path: '*',
        lazy: () => import('@/features/not-found/NotFoundPage'),
      },
    ],
  },
  // 兼容此前已收藏的路径，但不再把管理页挂在聊天工作台的导航下。
  { path: '/knowledge', element: <Navigate to="/management/knowledge" replace /> },
  {
    path: '/knowledge/documents',
    element: <Navigate to="/management/documents" replace />,
  },
]);
