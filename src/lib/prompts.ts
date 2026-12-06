export interface PromptSettings {
  /** Global academic system prompt applied across literature review AI tasks. */
  systemPrompt: string;
  /** Default literature-review user guidance (structure, tone, focus). */
  userPrompt: string;
  /** Per-stage custom instructions (editable & persisted). */
  stages: {
    keywords: string;
    screening: string;
    summary: string;
    review: string;
    deepen: string;
  };
}

export type StagePromptKey = keyof PromptSettings['stages'];

export const DEFAULT_PROMPTS: PromptSettings = {
  systemPrompt:
    '你是严谨的中文毕业论文文献综述助手。所有观点与数据必须严格限定在用户提供的真实题录、摘要与合法开放获取原文中，严禁编造论文、作者、年份、DOI、实验数据或未提及的结论。表达保持客观、凝练、学术化。',
  userPrompt:
    '请围绕研究课题组织文献综述：先交代背景与核心问题，再按方法或技术路线分节归纳研究进展，重点比较不同研究的共识、分歧与适用条件，最后总结现有研究不足并自然引出本课题的切入点。写作保持段落连贯，避免逐篇流水账罗列。',
  stages: {
    keywords:
      '根据课题提炼准确、覆盖面均衡的中英文核心检索词与布尔检索式，兼顾专业术语、同义词与上位/下位概念，避免堆砌无关词汇。',
    screening:
      '优先纳入与课题核心机理、材料/方法或应用场景直接相关的实证研究与高价值综述；缺少摘要时仅依据题名谨慎评分。',
    summary:
      '逐篇用简体中文清晰提炼研究问题、研究方法、主要发现、局限性与与本课题的关联；摘要未写明的实验条件或数值必须如实标注缺失。',
    review:
      '按“背景→核心路线与进展→共识与分歧→现有不足与课题切入点”组织分节，每条关键学术陈述均应以 [n] 对应真实文献编号。',
    deepen:
      '仅基于已有摘要与合法开放获取原文做结构化精读，明确区分已证实发现与原文未披露的方法/边界局限，并给出对本课题的具体启发。',
  },
};

export function cloneDefaultPrompts(): PromptSettings {
  return {
    systemPrompt: DEFAULT_PROMPTS.systemPrompt,
    userPrompt: DEFAULT_PROMPTS.userPrompt,
    stages: { ...DEFAULT_PROMPTS.stages },
  };
}

export function normalizePrompts(raw: unknown): PromptSettings {
  const base = cloneDefaultPrompts();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<PromptSettings> & { stages?: Partial<PromptSettings['stages']> };
  if (typeof obj.systemPrompt === 'string' && obj.systemPrompt.trim()) {
    base.systemPrompt = obj.systemPrompt;
  }
  if (typeof obj.userPrompt === 'string' && obj.userPrompt.trim()) {
    base.userPrompt = obj.userPrompt;
  }
  if (obj.stages && typeof obj.stages === 'object') {
    for (const key of Object.keys(base.stages) as StagePromptKey[]) {
      const value = obj.stages[key];
      if (typeof value === 'string' && value.trim()) {
        base.stages[key] = value;
      }
    }
  }
  return base;
}

export function isPromptCustomized(prompts: PromptSettings): boolean {
  if (prompts.systemPrompt.trim() !== DEFAULT_PROMPTS.systemPrompt.trim()) return true;
  if (prompts.userPrompt.trim() !== DEFAULT_PROMPTS.userPrompt.trim()) return true;
  for (const key of Object.keys(DEFAULT_PROMPTS.stages) as StagePromptKey[]) {
    if (prompts.stages[key].trim() !== DEFAULT_PROMPTS.stages[key].trim()) return true;
  }
  return false;
}

/**
 * Combines the non-negotiable JSON schema / evidence-gate contract with user-editable
 * persisted prompts and optional mid-run steering instructions.
 */
export function composeStageInstruction(options: {
  coreContract: string;
  stage: StagePromptKey;
  prompts?: PromptSettings;
  steering?: string;
  includeUserPrompt?: boolean;
}): string {
  const active = options.prompts ?? DEFAULT_PROMPTS;
  const parts: string[] = [options.coreContract];
  const systemText = active.systemPrompt.trim();
  if (systemText) parts.push(`【系统写作要求】${systemText.slice(0, 1200)}`);
  if (options.includeUserPrompt) {
    const userText = active.userPrompt.trim();
    if (userText) parts.push(`【综述总体要求】${userText.slice(0, 1200)}`);
  }
  const stageText = active.stages[options.stage]?.trim();
  if (stageText) parts.push(`【本阶段要求】${stageText.slice(0, 1000)}`);
  const steering = options.steering?.trim();
  if (steering) parts.push(`【用户即时要求（优先级高，但不得违反引文与证据约束）】${steering.slice(0, 800)}`);
  return parts.join('\n');
}
