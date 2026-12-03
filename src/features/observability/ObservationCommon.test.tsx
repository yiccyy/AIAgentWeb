import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ObservationApiError } from './api';
import { QueryView } from './ObservationCommon';

afterEach(cleanup);

describe('数据刷新与授权状态', () => {
  it('依赖失败保留旧数据并明确标明不是最新结果', () => {
    render(<QueryView hasData error={new ObservationApiError('采集暂不可用', 503, 'OBS_SOURCE_UNAVAILABLE')}>
      <p>上次成功记录</p></QueryView>);
    expect(screen.getByText('上次成功记录')).toBeInTheDocument();
    expect(screen.getByText('刷新或分页失败，以下保留上次成功数据')).toBeInTheDocument();
    expect(screen.getByText('采集暂不可用')).toBeInTheDocument();
  });

  it('权限撤销不能继续展示旧的受限数据', () => {
    render(<QueryView hasData error={new ObservationApiError('权限不足', 403, 'OBS_FORBIDDEN')}>
      <p>受限任务元数据</p></QueryView>);
    expect(screen.queryByText('受限任务元数据')).not.toBeInTheDocument();
    expect(screen.getByText('无法读取管理数据')).toBeInTheDocument();
  });
});
