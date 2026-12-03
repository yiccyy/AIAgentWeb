import {
  ArrowRightOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Descriptions, Row, Statistic, Tag } from 'antd';
import { useLocation, useNavigate } from 'react-router';

import { PageFrame } from '@/shared/components/PageFrame';
import { ragManagerApi } from '@/shared/api/ragManagerApi';
import { useKnowledgeBaseSelection } from '@/shared/hooks/useKnowledgeBaseSelection';

export function Component() {
  const navigate = useNavigate();
  const location = useLocation();
  const { knowledgeBasesQuery, selectedId, selectedKnowledgeBase } = useKnowledgeBaseSelection();
  const documentsQuery = useQuery({
    queryKey: ['rag-documents', selectedId],
    queryFn: () => ragManagerApi.listDocuments(selectedId),
    enabled: !knowledgeBasesQuery.isPending,
  });

  const documents = documentsQuery.data ?? [];
  const readyCount = documents.filter((document) => document.status === 'READY').length;
  const indexingCount = documents.filter((document) => document.status === 'INDEXING').length;

  return (
    <PageFrame
      title="知识库概览"
      description="查看已接入知识库的索引规模和处理状态，并可从顶部切换管理范围。"
      actions={
        <Button
          type="primary"
          icon={<FileTextOutlined />}
          onClick={() => navigate({ pathname: '/management/documents', search: location.search })}
        >
          管理文档
        </Button>
      }
    >
      {documentsQuery.isError && (
        <Alert
          type="error"
          showIcon
          message="暂时无法读取知识库"
          description="请确认 rag-manager 和 rag-service 已启动后重试。"
          action={
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => documentsQuery.refetch()}
            >
              重试
            </Button>
          }
        />
      )}
      {knowledgeBasesQuery.isError && (
        <Alert
          type="warning"
          showIcon
          message="知识库列表读取失败"
          description={`当前使用回退知识库：${selectedId}。请确认 rag-manager 已实现知识库发现接口。`}
          action={<Button onClick={() => knowledgeBasesQuery.refetch()}>重试</Button>}
        />
      )}
      <Card className="surface-card" bordered={false}>
        <Descriptions
          title="当前知识库"
          column={{ xs: 1, sm: 2, md: 3 }}
          items={[
            {
              key: 'id',
              label: '知识库标识',
              children: <Tag color="blue">{selectedId}</Tag>,
            },
            {
              key: 'scope',
              label: '管理范围',
              children: '文档与 Chunk 生命周期',
            },
            {
              key: 'status',
              label: '接入状态',
              children: documentsQuery.isLoading ? '读取中' : '已连接',
            },
            {
              key: 'document-count',
              label: '知识库文档数',
              children: selectedKnowledgeBase?.documentCount ?? documents.length,
            },
          ]}
        />
      </Card>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card className="surface-card" bordered={false}>
            <Statistic title="文档总数" value={documents.length} prefix={<DatabaseOutlined />} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="surface-card" bordered={false}>
            <Statistic title="已就绪" value={readyCount} valueStyle={{ color: '#16804b' }} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="surface-card" bordered={false}>
            <Statistic title="处理中" value={indexingCount} valueStyle={{ color: '#b26a00' }} />
          </Card>
        </Col>
      </Row>
      <Card className="surface-card knowledge-next-card" bordered={false}>
        <div>
          <Tag color="gold">MVP 范围</Tag>
          <h3>文档是知识库的唯一操作入口</h3>
          <p>
            新增或修改文档后，系统会自动完成结构感知分块、Embedding 和 ES 索引；预览可以检查原文与检索内容是否一致。
          </p>
        </div>
        <Button
          type="link"
          icon={<ArrowRightOutlined />}
          onClick={() => navigate({ pathname: '/management/documents', search: location.search })}
        >
          前往文档管理
        </Button>
      </Card>
    </PageFrame>
  );
}
