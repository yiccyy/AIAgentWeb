export function getSelectedMenuKey(pathname: string) {
  // 旧版路径仍可能被浏览器收藏，保留路由判断契约，避免历史入口失去归属。
  if (pathname.startsWith('/knowledge/documents')) return '/knowledge/documents';
  if (pathname.startsWith('/knowledge')) return '/knowledge';
  return '/agent';
}
