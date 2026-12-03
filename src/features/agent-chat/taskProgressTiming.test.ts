import { describe, expect, it } from 'vitest';

import { calculateElapsedMillis, isAnswerGenerationStage } from '@/features/agent-chat/taskProgressTiming';

describe('任务思考计时', () => {
  it('进入回答或结论生成阶段后识别为非思考阶段', () => {
    expect(isAnswerGenerationStage('正在生成回答')).toBe(true);
    expect(isAnswerGenerationStage('正在生成结论')).toBe(true);
    expect(isAnswerGenerationStage('正在分析资料')).toBe(false);
  });

  it('时钟回拨时不产生负耗时', () => {
    expect(calculateElapsedMillis(2_000, 1_500)).toBe(0);
    expect(calculateElapsedMillis(2_000, 8_500)).toBe(6_500);
  });
});
