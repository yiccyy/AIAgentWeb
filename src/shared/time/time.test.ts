import { describe, expect, it } from 'vitest';

import { formatAbsoluteTime, parseAbsoluteTime } from './time';

describe('统一绝对时间处理', () => {
  it('应把带 UTC 标识的时间解析为同一个时间点', () => {
    expect(parseAbsoluteTime('2026-09-12T03:14:34Z')?.toISOString())
      .toBe('2026-09-12T03:14:34.000Z');
  });

  it('应对无效时间返回指定兜底文本', () => {
    expect(formatAbsoluteTime('invalid', { hour: '2-digit' }, '时间未知'))
      .toBe('时间未知');
  });
});
