# 前后端交互契约

本文档描述前端模块与后端服务的职责边界。Agent 对话接口为当前实现，
其他模块列出的路径仍是设计建议，应以对应服务的实际接口为准。

## HTTP 与 OpenAPI 的关系

HTTP 是前后端传输请求和响应的协议；OpenAPI 是描述 HTTP 接口的机器可读契约。

例如，一个真实接口仍然是 HTTP 请求：

```http
GET /api/v1/conversations?page=1&pageSize=20
```

OpenAPI 文档则说明这个请求需要哪些参数、返回哪些字段、可能出现哪些错误码。
Spring Boot 可以输出一份 JSON 格式的 OpenAPI 文档，前端再据此生成 TypeScript
类型和请求客户端，减少手工维护造成的字段不一致。

## 浏览器可访问的后端服务

| 前端模块 | 后端服务 | 说明 |
| --- | --- | --- |
| Agent 对话 | `agent-service` | 发起运行、接收流式事件、取消运行、提交反馈 |
| 会话记录 | `agent-service` | 查询会话和消息历史，重命名、归档、删除会话 |
| 知识库 | `rag-manager` | 管理知识库元数据和管理策略 |
| 文档处理 | `rag-manager` | 上传文档，查询解析、分块、向量化和索引状态 |

浏览器不直接访问 `rag-service` 和 `mcp-server`。它们是后端内部能力，由 `agent-service` 或
`rag-manager` 调用。

## Agent 对话

Agent 对话不只对应一个接口，而是一次完整运行：

1. 创建或选择会话。
2. 使用稳定幂等键提交用户消息，取得任务 ID。
3. 通过独立 SSE 接口接收文本增量、运行阶段和工具事件。
4. 连接中断时按事件 ID 重连；任务结束后以数据库消息为最终结果。
5. 用户可取消正在执行的任务。

当前接口：

```text
POST /api/v1/conversations
POST /api/v1/conversations/{conversationId}/tasks/submit
GET  /api/v1/conversations/{conversationId}/tasks/requests/{idempotencyKey}
GET  /api/v1/tasks/{taskId}/events
GET  /api/v1/tasks/{taskId}/timeline
GET  /api/v1/conversations/{conversationId}/messages
POST /api/v1/tasks/{taskId}/cancel
```

提交接口返回任务 ID；创建响应丢失时先按幂等键查询，不使用新键重新提交。
事件接口接受 `Last-Event-ID`，后端只发送该 ID 之后的事件。
前端网络断开时逐渐延长重试间隔，任务结束后改读数据库终态和完整回答。

## 会话记录建议

`conversations` 不负责执行 Agent，而是管理可持久化的会话资源：

```text
GET    /api/v1/conversations
POST   /api/v1/conversations
GET    /api/v1/conversations/{conversationId}
GET    /api/v1/conversations/{conversationId}/messages
PATCH  /api/v1/conversations/{conversationId}
POST   /api/v1/conversations/{conversationId}/archive
DELETE /api/v1/conversations/{conversationId}
```

列表至少需要支持分页、更新时间排序、归档状态和关键词查询。
消息历史建议分页加载，避免长会话一次返回全部内容。

## 知识库与文档处理建议

知识库管理：

```text
GET    /api/v1/knowledge-bases
POST   /api/v1/knowledge-bases
GET    /api/v1/knowledge-bases/{knowledgeBaseId}
PATCH  /api/v1/knowledge-bases/{knowledgeBaseId}
DELETE /api/v1/knowledge-bases/{knowledgeBaseId}
```

文档处理：

```text
POST   /api/v1/knowledge-bases/{knowledgeBaseId}/documents
GET    /api/v1/knowledge-bases/{knowledgeBaseId}/documents
GET    /api/v1/documents/{documentId}
POST   /api/v1/documents/{documentId}/reindex
DELETE /api/v1/documents/{documentId}
```

文档状态建议统一为 `UPLOADED`、`PARSING`、`CHUNKING`、`INDEXING`、`READY`、`FAILED`，并由后端返回
失败阶段和可读错误信息。

## 模型与系统配置

模型配置不是浏览器本地配置。若未来提供管理员页面，前端只提交配置意图，后端负责：

- 保存 Agent 与模型供应商、模型名称或模型版本的绑定关系；
- 验证温度、最大输出长度等允许开放的参数；
- 保存系统提示词的版本；
- 加密保存供应商密钥，并确保密钥永远不会返回浏览器。

在模型治理和权限模型明确前，不建议提前制作正式的 `settings` 页面。
