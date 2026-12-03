import { ApiOutlined } from '@ant-design/icons';
import { Alert } from 'antd';

interface ConnectionNoticeProps {
  serviceName?: string;
}

export function ConnectionNotice({
  serviceName = '后端服务',
}: ConnectionNoticeProps) {
  return (
    <Alert
      className="connection-notice"
      type="info"
      showIcon
      icon={<ApiOutlined />}
      message={`${serviceName}尚未提供业务接口`}
      description="当前页面已完成交互边界和请求层准备，接口实现后即可接入真实数据。"
    />
  );
}
