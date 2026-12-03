import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api/agent': {
          target: env.VITE_AGENT_PROXY_TARGET ?? 'http://localhost:8000',
          changeOrigin: true,
          // 保留后端统一的 /api 前缀，避免请求被转发到不存在的 /v1 路径。
          rewrite: (path) => path.replace(/^\/api\/agent/, '/api'),
        },
        '/api/rag-manager': {
          target: env.VITE_RAG_MANAGER_PROXY_TARGET ?? 'http://localhost:8200',
          changeOrigin: true,
          // 去掉前端代理前缀，保留后端接口的 /api/v1 路径，避免重复拼接 /api。
          rewrite: (path) => path.replace(/^\/api\/rag-manager/, ''),
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/test/setup.ts',
      css: true,
    },
  };
});
