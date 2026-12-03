import { apiConfig } from '@/shared/api/apiConfig';
import { request } from '@/shared/api/httpClient';

export const defaultKnowledgeBaseId =
  import.meta.env.VITE_RAG_KNOWLEDGE_BASE_ID ?? 'service-description';

export interface RagKnowledgeBaseSummary {
  knowledgeBaseId: string;
  documentCount: number;
}

export interface RagDocumentSummary {
  documentId: string;
  knowledgeBaseId: string;
  title: string;
  sourceUri: string;
  documentVersion: number;
  status: 'INDEXING' | 'READY' | 'FAILED' | string;
  chunkCount: number;
  chunkStrategyVersion: string;
  embeddingModel: string;
  contentHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface RagDocumentDetail extends RagDocumentSummary {
  content: string;
}

export interface RagChunkPreview {
  chunkId: string;
  title: string;
  content: string;
  retrievalContent: string;
  source: string;
  headingPath: string[];
  location: Record<string, unknown>;
}

export interface RagDocumentRequest {
  knowledgeBaseId: string;
  documentId?: string;
  title: string;
  content: string;
  sourceUri: string;
  documentVersion: number;
}

export interface RagDocumentIngestResult {
  documentId: string;
  chunkCount: number;
  chunkStrategyVersion: string;
  embeddingModel: string;
}

const documentsUrl = `${apiConfig.ragManagerBaseUrl}/api/v1/documents`;

export const ragManagerApi = {
  listKnowledgeBases() {
    return request<RagKnowledgeBaseSummary[]>(`${apiConfig.ragManagerBaseUrl}/api/v1/knowledge-bases`);
  },

  listDocuments(knowledgeBaseId: string) {
    return request<RagDocumentSummary[]>(
      `${documentsUrl}?knowledgeBaseId=${encodeURIComponent(knowledgeBaseId)}`,
    );
  },

  getDocument(knowledgeBaseId: string, documentId: string) {
    return request<RagDocumentDetail>(
      `${documentsUrl}/${encodeURIComponent(documentId)}?knowledgeBaseId=${encodeURIComponent(knowledgeBaseId)}`,
    );
  },

  listChunks(knowledgeBaseId: string, documentId: string) {
    return request<RagChunkPreview[]>(
      `${documentsUrl}/${encodeURIComponent(documentId)}/chunks?knowledgeBaseId=${encodeURIComponent(knowledgeBaseId)}`,
    );
  },

  createDocument(payload: RagDocumentRequest) {
    return request<RagDocumentIngestResult>(documentsUrl, {
      method: 'POST',
      body: payload,
    });
  },

  updateDocument(documentId: string, payload: RagDocumentRequest) {
    return request<RagDocumentIngestResult>(
      `${documentsUrl}/${encodeURIComponent(documentId)}`,
      { method: 'PUT', body: payload },
    );
  },

  deleteDocument(knowledgeBaseId: string, documentId: string) {
    return request<void>(
      `${documentsUrl}/${encodeURIComponent(documentId)}?knowledgeBaseId=${encodeURIComponent(knowledgeBaseId)}`,
      { method: 'DELETE' },
    );
  },
};
