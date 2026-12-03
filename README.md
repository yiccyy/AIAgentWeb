# AIAgentWeb

AIAgent 的独立前端工程，采用 React、TypeScript、Vite、Ant Design 和 Ant Design X。

## 当前模块

- `agent-chat`：Agent 任务输入、流式回答、工具进度和断线恢复；
- `conversations`：会话列表、消息历史及会话生命周期管理；
- `knowledge-base`：知识库元数据管理；
- `document-ingestion`：文档上传和索引状态跟踪；
- `observability`：独立管理员会话、运行总览、任务及调用明细、人工反馈、评测、费用与组件健康。

页面连接实际后端，不生成模拟业务数据。数据尚未采集、没有样本和依赖故障分别展示。

观测入口为 `/management/observability`，由独立会话保护；原知识库管理入口保持不变。
管理员需按后端部署说明显式初始化，没有通用默认密码；聊天用户身份不能提升为管理员。

## 环境要求

- Node.js 22.13 或更高版本；
- pnpm 11.9.0。

## 本地开发

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Vite 会在开发环境代理以下请求：

- `/api/agent/**` → `agent-service`，默认 `http://localhost:8000`；
- `/api/rag-manager/**` → `rag-manager`，默认 `http://localhost:8200`。

本机访问可使用 `pnpm dev --host 127.0.0.1 --port 5173 --strictPort`。
观测浏览器请求 `/api/agent/management/observability/**`，代理到后端 `/api/management/observability/**`。
会话 Cookie 由后端以浏览器路径设置，前端不读取 Cookie 或存储密码；写操作携带当前会话 CSRF 令牌。
运行总览和详情每 30 秒刷新，分页列表与反馈编辑使用手动刷新；页面离开后停止无效轮询。
列表刷新会重新获取首项水位，游标失效时保留条件并从首项重新读取。

## 质量检查

```bash
pnpm lint
pnpm test
pnpm build
```

## 接口契约

普通业务接口说明见 `docs/frontend-backend-contract.md`，观测功能共同规格见
[观测 SDD 入口](docs/observability-sdd.md)。模型、工具、阶段和事件明细均使用服务端分页对象，
前端不抓取全部任务来计算分位数，也不将不确定的工具结果作为未执行进行重放。
