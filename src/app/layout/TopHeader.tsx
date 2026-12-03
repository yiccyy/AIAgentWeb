import { Layout } from 'antd';

const { Header } = Layout;

export function TopHeader() {
  // 顶部保留统一背景高度，功能入口统一归入左侧导航，避免知识库入口重复出现。
  return <Header className="app-header" />;
}
