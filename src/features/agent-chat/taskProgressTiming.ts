/** 判断阶段是否已经进入回答生成，生成阶段不再继续累计思考耗时。 */
export function isAnswerGenerationStage(stage?: string): boolean {
  return Boolean(stage?.startsWith('正在生成'));
}

/** 根据两个服务端或本地时间点计算非负耗时，统一处理时钟回拨。 */
export function calculateElapsedMillis(startedAt: number, endedAt: number): number {
  return Math.max(0, endedAt - startedAt);
}
