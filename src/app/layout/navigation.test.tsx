import { describe, expect, it } from 'vitest';

import { getSelectedMenuKey } from '@/app/layout/navigation';

describe('getSelectedMenuKey', () => {
  it('优先匹配文档处理的嵌套路由', () => {
    expect(getSelectedMenuKey('/knowledge/documents/processing')).toBe(
      '/knowledge/documents',
    );
  });

  it('未知路由默认回到 Agent 菜单', () => {
    expect(getSelectedMenuKey('/unknown')).toBe('/agent');
  });
});
