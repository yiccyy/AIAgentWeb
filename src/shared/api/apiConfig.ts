export const apiConfig = {
  agentBaseUrl: import.meta.env.VITE_AGENT_API_BASE_URL ?? '/api/agent',
  ragManagerBaseUrl:
    import.meta.env.VITE_RAG_MANAGER_API_BASE_URL ?? '/api/rag-manager',
} as const;
