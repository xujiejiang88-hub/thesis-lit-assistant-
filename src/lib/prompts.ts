import { THESIS_WRITING_GUIDANCE } from './thesisWriting';

export interface PromptSettings {
  /** Global academic system prompt applied across thesis workflow AI tasks. */
  systemPrompt: string;
  /** Default thesis-workflow user guidance (structure, tone, focus). */
  userPrompt: string;
  /** Per-stage custom instructions (editable & persisted). */
  stages: {
    ingest: string;
    search: string;
    typeset: string;
    visuals: string;
    quality: string;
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
    '你是严谨的中文毕业论文全流程协作助手。所有论断、数据、表格与引用必须严格限定在用户上传的原始资料、实验数据与真实开放题录/摘要中；严禁编造论文、作者、年份、DOI 或实验数值。坚决拒绝「降AI / 绕过检测器」或「规避查重系统」等违规改写，只提供诚实、透明的学术质量改进建议。',
  userPrompt:
    '请按中文毕业论文规范推进六阶段工作流（材料校正 → 多源文献检索 → 排版与 GB/T 7714 引文校订 → 图表与答辩 PPT → 诚实质量审校 → 正式版与 AI 协作版导出）：结构清晰、论述连贯，所有文献依据严格对应真实 [n] 编号，缺少依据处诚实标注「无文献支撑」。',
  stages: {
    ingest:
      '整理并规范化用户上传的论文草稿、笔记、CSV/XLSX 数据表、图片说明与已导入题录，列出关键发现与明确的数据缺口（如缺少单位、样本量或对照条件），绝不补写或编造任何未出现的数据或文献。',
    search:
      '结合课题与已整理材料，给出最合适的开放文献源组合与优先级建议（OpenAlex、Crossref、已导入知网/RIS 题录、可选 Semantic Scholar）及中英文检索式；知网与谷歌学术仅通过官方检索页深链由用户手动导出，严禁抓取。',
    typeset:
      '按中文毕业论文结构（题目、中文摘要、关键词、引言、文献综述、材料与方法、结果与讨论、结论与展望）排版并校订术语与逻辑衔接；每条文献引用均严格对应真实编号 [n]，不生成虚假参考文献表，由程序按 GB/T 7714-2015 自动生成。',
    visuals:
      '仅基于用户已上传的表格数据、图片与论文正文，提炼规范三线表、可绘制的数据图建议与答辩 PPT 提纲（每页控制在 3–5 条要点并附演讲备注）；严禁臆造数据点或虚构实验图表。',
    quality:
      '执行诚实学术质量审校：逐项指出缺少真实文献支撑的论断、文内过度重复或高度相似段落、缺漏/越界引用与论述逻辑漏洞，指导作者在保留原意与真实引用的前提下自行改写；严禁提供规避查重或绕过 AI 检测的改写指令。',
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
  const writingGuidance = THESIS_WRITING_GUIDANCE[options.stage];
  if (writingGuidance) parts.push(`【论文写作与审校方法】${writingGuidance}`);
  const systemText = active.systemPrompt.trim();
  if (systemText) parts.push(`【系统写作要求】${systemText.slice(0, 1200)}`);
  if (options.includeUserPrompt) {
    const userText = active.userPrompt.trim();
    if (userText) parts.push(`【工作流总体要求】${userText.slice(0, 1200)}`);
  }
  const stageText = active.stages[options.stage]?.trim();
  if (stageText) parts.push(`【本阶段要求】${stageText.slice(0, 1000)}`);
  const steering = options.steering?.trim();
  if (steering) parts.push(`【用户即时要求（优先级高，但不得违反引文与证据约束）】${steering.slice(0, 800)}`);
  return parts.join('\n');
}
