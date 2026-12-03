import { Button, Result } from 'antd';
import { useNavigate } from 'react-router';

export function Component() {
  const navigate = useNavigate();

  return (
    <Result
      status="404"
      title="页面不存在"
      subTitle="当前地址没有对应的工作台模块。"
      extra={
        <Button type="primary" onClick={() => navigate('/agent')}>
          返回 Agent 对话
        </Button>
      }
    />
  );
}
