import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileAddOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Row,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';

import { PageFrame } from '@/shared/components/PageFrame';
import {
  ragManagerApi,
  type RagChunkPreview,
  type RagDocumentDetail,
  type RagDocumentRequest,
  type RagDocumentSummary,
} from '@/shared/api/ragManagerApi';
import { useKnowledgeBaseSelection } from '@/shared/hooks/useKnowledgeBaseSelection';
import { formatAbsoluteTime } from '@/shared/time/time';
import '@/features/document-ingestion/documentIngestion.css';

interface DocumentFormValues {
  title: string;
  sourceUri?: string;
  content: string;
}

const STATUS_META: Record<string, { color: string; label: string }> = {
  READY: { color: 'success', label: '已就绪' },
  INDEXING: { color: 'processing', label: '处理中' },
  FAILED: { color: 'error', label: '失败' },
};

const newDocumentId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `document-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const formatDateTime = (value: string) => {
  return formatAbsoluteTime(value, { dateStyle: 'short', timeStyle: 'short' }, '—');
};

const getStatusTag = (status: string) => {
  const meta = STATUS_META[status] ?? { color: 'default', label: status || '未知' };
  return <Tag color={meta.color}>{meta.label}</Tag>;
};

export function Component() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<DocumentFormValues>();
  const [searchText, setSearchText] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDocumentId, setEditingDocumentId] = useState<string>();
  const [previewDocumentId, setPreviewDocumentId] = useState<string>();
  const { knowledgeBasesQuery, selectedId } = useKnowledgeBaseSelection();

  const documentsQuery = useQuery({
    queryKey: ['rag-documents', selectedId],
    queryFn: () => ragManagerApi.listDocuments(selectedId),
    enabled: !knowledgeBasesQuery.isPending,
  });
  const detailQuery = useQuery({
    queryKey: ['rag-document', selectedId, editingDocumentId],
    queryFn: () => ragManagerApi.getDocument(selectedId, editingDocumentId!),
    enabled: editorOpen && Boolean(editingDocumentId) && !knowledgeBasesQuery.isPending,
  });
  const chunksQuery = useQuery({
    queryKey: ['rag-document-chunks', selectedId, previewDocumentId],
    queryFn: () => ragManagerApi.listChunks(selectedId, previewDocumentId!),
    enabled: Boolean(previewDocumentId) && !knowledgeBasesQuery.isPending,
  });

  const saveMutation = useMutation({
    mutationFn: (payload: RagDocumentRequest) =>
      editingDocumentId
        ? ragManagerApi.updateDocument(editingDocumentId, payload)
        : ragManagerApi.createDocument(payload),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['rag-documents', selectedId] });
      await queryClient.invalidateQueries({
        queryKey: ['rag-document', selectedId, result.documentId],
      });
      setEditorOpen(false);
      message.success(editingDocumentId ? '文档已更新，正在重新建立索引' : '文档已创建，正在建立索引');
    },
    onError: () => message.error('保存文档失败，请检查 rag-manager 和 rag-service 状态'),
  });

  const deleteMutation = useMutation({
    mutationFn: (documentId: string) =>
      ragManagerApi.deleteDocument(selectedId, documentId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rag-documents', selectedId] });
      message.success('文档已删除');
    },
    onError: () => message.error('删除文档失败，请稍后重试'),
  });

  useEffect(() => {
    if (!editorOpen) return;
    if (!editingDocumentId) {
      form.setFieldsValue({ title: '', sourceUri: '', content: '' });
      return;
    }
    if (detailQuery.data) {
      form.setFieldsValue({
        title: detailQuery.data.title,
        sourceUri: detailQuery.data.sourceUri,
        content: detailQuery.data.content,
      });
    }
  }, [detailQuery.data, editingDocumentId, editorOpen, form]);

  const documents = useMemo(() => {
    const normalizedSearch = searchText.trim().toLowerCase();
    const source = documentsQuery.data ?? [];
    if (!normalizedSearch) return source;
    return source.filter((document) =>
      [document.title, document.documentId, document.sourceUri]
        .join(' ')
        .toLowerCase()
        .includes(normalizedSearch),
    );
  }, [documentsQuery.data, searchText]);

  const readyCount = (documentsQuery.data ?? []).filter(
    (document) => document.status === 'READY',
  ).length;
  const indexingCount = (documentsQuery.data ?? []).filter(
    (document) => document.status === 'INDEXING',
  ).length;

  const openCreate = () => {
    setEditingDocumentId(undefined);
    form.resetFields();
    setEditorOpen(true);
  };

  const openEdit = (document: RagDocumentSummary) => {
    setEditingDocumentId(document.documentId);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (!saveMutation.isPending) setEditorOpen(false);
  };

  const handleSubmit = async (values: DocumentFormValues) => {
    const detail = detailQuery.data;
    const payload: RagDocumentRequest = {
      knowledgeBaseId: selectedId,
      documentId: editingDocumentId ?? newDocumentId(),
      title: values.title.trim(),
      sourceUri: values.sourceUri?.trim() ?? '',
      content: values.content.trim(),
      documentVersion: editingDocumentId ? (detail?.documentVersion ?? 0) + 1 : 1,
    };
    saveMutation.mutate(payload);
  };

  const columns: TableProps<RagDocumentSummary>['columns'] = [
    {
      title: '文档',
      key: 'document',
      render: (_, document) => (
        <div className="document-primary-cell">
          <Typography.Text strong>{document.title}</Typography.Text>
          <Typography.Text type="secondary" ellipsis={{ tooltip: document.documentId }}>
            {document.documentId}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 108,
      render: (status: string) => getStatusTag(status),
    },
    {
      title: 'Chunk',
      dataIndex: 'chunkCount',
      key: 'chunkCount',
      width: 92,
      render: (count: number) => <Typography.Text>{count || '—'}</Typography.Text>,
    },
    {
      title: '版本',
      dataIndex: 'documentVersion',
      key: 'documentVersion',
      width: 74,
      render: (version: number) => `v${version}`,
    },
    {
      title: '最近更新',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 170,
      render: (updatedAt: string) => formatDateTime(updatedAt),
    },
    {
      title: '操作',
      key: 'actions',
      width: 190,
      render: (_, document) => (
        <Space size={4}>
          <Button
            type="text"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => setPreviewDocumentId(document.documentId)}
          >
            预览
          </Button>
          <Button
            type="text"
            size="small"
            icon={<EditOutlined />}
            onClick={() => openEdit(document)}
          >
            编辑
          </Button>
          <Popconfirm
            title="确认删除这份文档？"
            description="文档和已建立的 Chunk 索引都会被删除。"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
            onConfirm={() => deleteMutation.mutateAsync(document.documentId)}
          >
            <Button type="text" danger size="small" icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <PageFrame
      title="文档管理"
      description="维护知识库中的原始文档，并在入库后检查 Chunk 的检索上下文和原文位置。"
      actions={
        <Button type="primary" icon={<FileAddOutlined />} onClick={openCreate}>
          新增文档
        </Button>
      }
    >
      <Row className="document-stat-grid" gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card className="surface-card document-stat-card" bordered={false}>
            <Statistic title="文档总数" value={documentsQuery.data?.length ?? 0} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="surface-card document-stat-card" bordered={false}>
            <Statistic title="已就绪" value={readyCount} valueStyle={{ color: 'var(--color-success)' }} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="surface-card document-stat-card" bordered={false}>
            <Statistic title="处理中" value={indexingCount} valueStyle={{ color: 'var(--color-processing)' }} />
          </Card>
        </Col>
      </Row>

      <Card className="surface-card document-table-card" bordered={false}>
        <Flex className="document-table-toolbar" justify="space-between" align="center" gap={16}>
          <div>
            <Typography.Title level={4}>知识文档</Typography.Title>
            <Typography.Text type="secondary">知识库：{selectedId}</Typography.Text>
          </div>
          <Space.Compact className="document-search-control">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="搜索标题、ID 或来源"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
            <Button
              icon={<ReloadOutlined />}
              aria-label="刷新文档列表"
              loading={documentsQuery.isFetching}
              onClick={() => documentsQuery.refetch()}
            />
          </Space.Compact>
        </Flex>

        {documentsQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="暂时无法读取文档列表"
            description="请确认 rag-manager 和 rag-service 已启动后重试。"
            action={<Button onClick={() => documentsQuery.refetch()}>重试</Button>}
          />
        ) : documentsQuery.isLoading ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : documents.length ? (
          <Table
            rowKey="documentId"
            columns={columns}
            dataSource={documents}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: 880 }}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={searchText ? '没有匹配的文档' : '还没有文档'}
          >
            {!searchText && (
              <Button type="primary" icon={<FileAddOutlined />} onClick={openCreate}>
                新增第一份文档
              </Button>
            )}
          </Empty>
        )}
      </Card>

      <DocumentEditorModal
        form={form}
        open={editorOpen}
        editingDocumentId={editingDocumentId}
        loading={saveMutation.isPending}
        detail={detailQuery.data}
        detailLoading={detailQuery.isLoading}
        onCancel={closeEditor}
        onSubmit={handleSubmit}
      />

      <ChunkPreviewDrawer
        document={documentsQuery.data?.find((item) => item.documentId === previewDocumentId)}
        chunks={chunksQuery.data}
        loading={chunksQuery.isLoading}
        error={chunksQuery.isError}
        open={Boolean(previewDocumentId)}
        onClose={() => setPreviewDocumentId(undefined)}
        onRetry={() => chunksQuery.refetch()}
      />
    </PageFrame>
  );
}

interface DocumentEditorModalProps {
  form: ReturnType<typeof Form.useForm<DocumentFormValues>>[0];
  open: boolean;
  editingDocumentId?: string;
  loading: boolean;
  detail?: RagDocumentDetail;
  detailLoading: boolean;
  onCancel: () => void;
  onSubmit: (values: DocumentFormValues) => void;
}

function DocumentEditorModal({
  form,
  open,
  editingDocumentId,
  loading,
  detail,
  detailLoading,
  onCancel,
  onSubmit,
}: DocumentEditorModalProps) {
  return (
    <Modal
      title={editingDocumentId ? '编辑文档' : '新增文档'}
      open={open}
      width={720}
      destroyOnHidden
      confirmLoading={loading}
      okText={editingDocumentId ? '保存并重新索引' : '创建并建立索引'}
      cancelText="取消"
      onCancel={onCancel}
      onOk={() => form.submit()}
    >
      {editingDocumentId && detailLoading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : detail || !editingDocumentId ? (
        <Form form={form} layout="vertical" onFinish={onSubmit} requiredMark="optional">
          <Form.Item
            name="title"
            label="文档标题"
            rules={[{ required: true, whitespace: true, message: '请输入文档标题' }]}
          >
            <Input showCount maxLength={160} placeholder="例如：订单服务连接池排障手册" />
          </Form.Item>
          <Form.Item name="sourceUri" label="来源地址" extra="可填写文件路径、Wiki 地址或仓库链接。">
            <Input placeholder="例如：docs/order-service/connection-pool.md" />
          </Form.Item>
          <Form.Item
            name="content"
            label="文档正文"
            rules={[{ required: true, whitespace: true, message: '请输入文档正文' }]}
          >
            <Input.TextArea
              showCount
              maxLength={200_000}
              autoSize={{ minRows: 14, maxRows: 24 }}
              placeholder="支持 Markdown 或纯文本。保存后会自动分块、Embedding 并写入 ES。"
            />
          </Form.Item>
        </Form>
      ) : (
        <Alert type="error" showIcon message="文档详情读取失败" />
      )}
    </Modal>
  );
}

interface ChunkPreviewDrawerProps {
  document?: RagDocumentSummary;
  chunks?: RagChunkPreview[];
  loading: boolean;
  error: boolean;
  open: boolean;
  onClose: () => void;
  onRetry: () => void;
}

function ChunkPreviewDrawer({
  document,
  chunks,
  loading,
  error,
  open,
  onClose,
  onRetry,
}: ChunkPreviewDrawerProps) {
  return (
    <Drawer
      title={document?.title ?? 'Chunk 预览'}
      open={open}
      width={760}
      onClose={onClose}
      destroyOnClose
      extra={document ? getStatusTag(document.status) : null}
    >
      {document && (
        <Descriptions
          className="chunk-preview-meta"
          size="small"
          column={{ xs: 1, sm: 2 }}
          items={[
            { key: 'id', label: '文档 ID', children: document.documentId },
            { key: 'version', label: '版本', children: `v${document.documentVersion}` },
            { key: 'count', label: 'Chunk 数量', children: document.chunkCount || '—' },
            { key: 'strategy', label: '分块策略', children: document.chunkStrategyVersion || '—' },
          ]}
        />
      )}
      {error ? (
        <Alert
          type="error"
          showIcon
          message="暂时无法读取 Chunk"
          action={<Button onClick={onRetry}>重试</Button>}
        />
      ) : loading ? (
        <Skeleton active paragraph={{ rows: 10 }} />
      ) : chunks?.length ? (
        <List
          className="chunk-preview-list"
          dataSource={chunks}
          split={false}
          renderItem={(chunk, index) => <ChunkPreviewItem chunk={chunk} index={index} />}
        />
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂时没有可预览的 Chunk" />
      )}
    </Drawer>
  );
}

function ChunkPreviewItem({ chunk, index }: { chunk: RagChunkPreview; index: number }) {
  const location = Object.entries(chunk.location ?? {})
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' · ');

  return (
    <List.Item className="chunk-preview-item">
      <div className="chunk-preview-header">
        <Space size={8} wrap>
          <Tag color="blue">Chunk {index + 1}</Tag>
          {chunk.headingPath?.length ? (
            <Typography.Text type="secondary">
              {chunk.headingPath.join(' / ')}
            </Typography.Text>
          ) : (
            <Typography.Text type="secondary">未识别章节</Typography.Text>
          )}
        </Space>
        <Typography.Text type="secondary" ellipsis={{ tooltip: chunk.chunkId }}>
          {chunk.chunkId}
        </Typography.Text>
      </div>
      <Row className="chunk-preview-columns" gutter={[12, 12]}>
        <Col xs={24} lg={12}>
          <div className="chunk-content-panel">
            <Typography.Text className="chunk-panel-label">原文 content</Typography.Text>
            <Typography.Paragraph className="chunk-plain-text">
              {chunk.content || '—'}
            </Typography.Paragraph>
          </div>
        </Col>
        <Col xs={24} lg={12}>
          <div className="chunk-content-panel chunk-retrieval-panel">
            <Typography.Text className="chunk-panel-label">检索 retrievalContent</Typography.Text>
            <Typography.Paragraph className="chunk-plain-text">
              {chunk.retrievalContent || '—'}
            </Typography.Paragraph>
          </div>
        </Col>
      </Row>
      {location && <Typography.Text type="secondary">位置：{location}</Typography.Text>}
    </List.Item>
  );
}
