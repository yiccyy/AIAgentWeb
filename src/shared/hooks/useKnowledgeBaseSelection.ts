import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';

import {
  defaultKnowledgeBaseId,
  ragManagerApi,
  type RagKnowledgeBaseSummary,
} from '@/shared/api/ragManagerApi';

/**
 * 管理端知识库选择状态。
 *
 * <p>执行步骤：1、读取后端实际存在的知识库；2、优先使用 URL 中的选择；3、无选择时回退到首个知识库。</p>
 * URL 保存选择值，保证用户在概览和文档管理页面之间切换时不会丢失知识库范围。
 */
export function useKnowledgeBaseSelection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const knowledgeBasesQuery = useQuery({
    queryKey: ['rag-knowledge-bases'],
    queryFn: ragManagerApi.listKnowledgeBases,
    staleTime: 30_000,
  });
  const requestedId = searchParams.get('knowledgeBaseId')?.trim();
  const knowledgeBases = knowledgeBasesQuery.data ?? [];
  const requestedKnowledgeBaseExists = knowledgeBases.some(
    (knowledgeBase) => knowledgeBase.knowledgeBaseId === requestedId,
  );
  const selectedId = requestedId && (knowledgeBasesQuery.isPending || requestedKnowledgeBaseExists)
    ? requestedId
    : knowledgeBases[0]?.knowledgeBaseId || defaultKnowledgeBaseId;
  const selectedKnowledgeBase = knowledgeBases.find(
    (knowledgeBase) => knowledgeBase.knowledgeBaseId === selectedId,
  );

  const setSelectedId = (knowledgeBaseId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('knowledgeBaseId', knowledgeBaseId);
    setSearchParams(nextParams);
  };

  return {
    knowledgeBases,
    knowledgeBasesQuery,
    selectedId,
    selectedKnowledgeBase,
    setSelectedId,
  } as {
    knowledgeBases: RagKnowledgeBaseSummary[];
    knowledgeBasesQuery: typeof knowledgeBasesQuery;
    selectedId: string;
    selectedKnowledgeBase?: RagKnowledgeBaseSummary;
    setSelectedId: (knowledgeBaseId: string) => void;
  };
}
