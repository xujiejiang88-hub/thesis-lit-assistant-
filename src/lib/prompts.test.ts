import { describe, expect, it } from 'vitest';
import {
  cloneDefaultPrompts,
  composeStageInstruction,
  DEFAULT_PROMPTS,
  isPromptCustomized,
  normalizePrompts,
} from './prompts';

describe('persisted literature-review prompts', () => {
  it('detects defaults vs customized prompts and normalizes partial stored data', () => {
    const fresh = cloneDefaultPrompts();
    expect(isPromptCustomized(fresh)).toBe(false);

    const edited = { ...fresh, userPrompt: '请重点对比不同催化剂的法拉第效率与稳定性。' };
    expect(isPromptCustomized(edited)).toBe(true);

    const restored = normalizePrompts({ systemPrompt: '   ', stages: { review: '按时间线组织综述' } });
    expect(restored.systemPrompt).toBe(DEFAULT_PROMPTS.systemPrompt);
    expect(restored.stages.review).toBe('按时间线组织综述');
    expect(restored.stages.keywords).toBe(DEFAULT_PROMPTS.stages.keywords);
  });

  it('composes core contract with editable system/user/stage prompts and mid-run steering', () => {
    const custom = cloneDefaultPrompts();
    custom.systemPrompt = '保持化工本科毕业论文学术语气';
    custom.userPrompt = '重点梳理近五年研究进展';
    custom.stages.review = '每个小节不超过三段';

    const instruction = composeStageInstruction({
      coreContract: 'CORE_JSON_CONTRACT',
      stage: 'review',
      prompts: custom,
      steering: '优先讨论铜基电催化 CO2 还原选择性',
      includeUserPrompt: true,
    });

    expect(instruction).toContain('CORE_JSON_CONTRACT');
    expect(instruction).toContain('保持化工本科毕业论文学术语气');
    expect(instruction).toContain('重点梳理近五年研究进展');
    expect(instruction).toContain('每个小节不超过三段');
    expect(instruction).toContain('优先讨论铜基电催化 CO2 还原选择性');
  });
});
