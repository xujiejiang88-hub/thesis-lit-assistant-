import { quotableFromReads } from './deepRead';
import { askJson } from './llm';
import { clip, objectOf } from './llmJson';
import { projectReferences, screenedPapers, type Project } from './pipelineModel';
import { composeStageInstruction, type PromptSettings } from './prompts';
import type { LlmConfig } from './providers';
import { claimCitation } from './resultsModel';
import { parseReviewSections, verifyReview } from './review';
import {
  DEFAULT_QUALITY_ETHICAL_NOTICE,
  ensureWorkflow,
  type QualityIssue,
  type QualityIssueCategory,
  type QualityReport,
} from './workflowModel';

const LITERATURE_CUE_RE =
  /(?:研究表明|研究指出|学者指出|已有研究|前人研究|文献报道|文献表明|据报道|研究发现|prior studies|previous work|literature reports|has been reported|studies have shown)/i;

function normalizeForShingles(text: string): string {
  return text
    .replace(/\[\d+\]/g, '')
    .replace(/[#*_`>]/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

function buildShingles(text: string, k = 4): Set<string> {
  const norm = normalizeForShingles(text);
  const shingles = new Set<string>();
  if (norm.length < k) {
    if (norm.length > 0) shingles.add(norm);
    return shingles;
  }
  for (let i = 0; i <= norm.length - k; i += 1) {
    shingles.add(norm.slice(i, i + k));
  }
  return shingles;
}

export function jaccardSimilarity(a: string, b: string, k = 4): number {
  const setA = buildShingles(a, k);
  const setB = buildShingles(b, k);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

interface ParagraphBlock {
  section: string;
  paragraphIndex: number;
  text: string;
}

function extractSubstantiveParagraphs(markdown: string): ParagraphBlock[] {
  const parsed = parseReviewSections(markdown);
  const blocks: ParagraphBlock[] = [];
  const pushFrom = (section: string, body: string) => {
    const paras = body
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 24 && !p.startsWith('#') && !p.startsWith('|'));
    paras.forEach((text, index) => {
      blocks.push({ section, paragraphIndex: index + 1, text });
    });
  };
  if (parsed.preamble.trim()) pushFrom('导言', parsed.preamble);
  for (const sec of parsed.sections) {
    pushFrom(sec.heading, sec.body);
  }
  return blocks;
}

function issueKey(issue: Pick<QualityIssue, 'category' | 'location' | 'excerpt'>): string {
  const excerpt = issue.category === 'evidence-gap' ? issue.excerpt : issue.excerpt.slice(0, 60);
  return `${issue.category}::${issue.location}::${excerpt}`;
}

function draftEvidenceGaps(abstract: string, markdown: string): QualityIssue[] {
  const { preamble, sections } = parseReviewSections(markdown);
  const parts = [
    { heading: '摘要', body: abstract },
    { heading: '正文草稿', body: preamble },
    ...sections,
  ];
  const gaps: QualityIssue[] = [];
  for (const { heading, body } of parts) {
    const markers = new Set(body.match(/\[TODO(?:\s*[:：][^\]\r\n]*)?\]/gi));
    for (const marker of markers) {
      gaps.push({
        id: `draft-gap-${gaps.length + 1}`,
        category: 'evidence-gap',
        severity: 'medium',
        location: heading,
        excerpt: marker,
        detail: '草稿中仍有需要作者补齐的材料或证据。',
        honestGuidance: '核对原始资料或真实文献，补齐证据后移除占位；证据仍缺失时，收窄或删去相关论断。',
        resolved: false,
      });
    }
  }
  return gaps;
}

export function getCurrentQualityReview(project: Project): QualityReport {
  const { quality, thesis } = ensureWorkflow(project);
  if (!quality) return runDeterministicQualityReview(project);
  const previous = new Map(quality.issues.filter((issue) => issue.category === 'evidence-gap')
    .map((issue) => [issueKey(issue), issue]));
  const gaps = draftEvidenceGaps(thesis?.abstractZh ?? '', thesis?.bodyMarkdown || project.review?.text || '')
    .map((gap) => {
      const saved = previous.get(issueKey(gap));
      return saved ? { ...gap, resolved: saved.resolved, userNote: saved.userNote } : gap;
    });
  return { ...quality, issues: [...gaps, ...quality.issues.filter((issue) => issue.category !== 'evidence-gap')] };
}

/**
 * Deterministic, honest academic quality audit (NO plagiarism-evasion or AI-detector evasion).
 * Flags:
 * 1) Unsupported claims (from citation gate + Results claims)
 * 2) Invalid citation numbers / unknown DOIs
 * 3) Sentences attributing findings to literature without a [n] citation
 * 4) Overly similar / repeated passages within the draft or closely copied from source abstracts
 */
export function runDeterministicQualityReview(project: Project): QualityReport {
  const wf = ensureWorkflow(project);
  const markdown = (wf.thesis?.bodyMarkdown || project.review?.text || '').trim();
  const selected = screenedPapers(project);
  const refs = projectReferences(project);
  const issues = draftEvidenceGaps(wf.thesis?.abstractZh ?? '', markdown);
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  // 1) Citation gate on thesis/review draft
  if (markdown) {
    const checked = verifyReview(markdown, selected.length ? selected : refs);
    if (checked.invalidNumbers.length > 0) {
      issues.push({
        id: nextId('cite-err'),
        category: 'citation-error',
        severity: 'high',
        location: '正文引文编号',
        excerpt: checked.invalidNumbers.map((n) => `[${n}]`).join(' '),
        detail: `检测到 ${checked.invalidNumbers.length} 个超出已核验参考文献范围的编号，导出时会被自动剥离。`,
        honestGuidance: '请核对真实参考文献列表，将越界编号替换为实际纳入的文献编号 [n]，或删除无来源表述。',
        resolved: false,
      });
    }
    if (checked.unknownDois.length > 0) {
      issues.push({
        id: nextId('doi-err'),
        category: 'citation-error',
        severity: 'high',
        location: '正文 DOI 核验',
        excerpt: checked.unknownDois.join('、'),
        detail: '正文中出现不在已核验题录中的 DOI，可能为未入库或模型编造记录。',
        honestGuidance: '请先在检索/导入阶段确认该 DOI 的真实元数据并加入文献列表，否则请删除。',
        resolved: false,
      });
    }

    const unsupported = checked.unsupportedClaims ?? [];
    for (const snippet of unsupported) {
      issues.push({
        id: nextId('unsup'),
        category: 'unsupported-claim',
        severity: 'high',
        location: '正文段落（无文献支撑）',
        excerpt: snippet,
        detail: '该正文段落缺少有效的真实 [n] 文献引用，已被引文门控标记为「无文献支撑」。',
        honestGuidance:
          '若该段引用了前人结论，请核对原文后补充真实 [n] 引用；若属于你的实测结果或研究设想，请明确标注为本文实验/研究假设。',
        resolved: false,
      });
    }

    // 2) Literature-cue sentences missing [n]
    const blocks = extractSubstantiveParagraphs(markdown);
    for (const block of blocks) {
      const sentences = block.text.split(/[。！？!?\n]+/).map((s) => s.trim()).filter(Boolean);
      for (const sentence of sentences) {
        if (LITERATURE_CUE_RE.test(sentence) && !/\[\d+\]/.test(sentence)) {
          issues.push({
            id: nextId('miss-cite'),
            category: 'missing-citation',
            severity: 'medium',
            location: `${block.section} · 第 ${block.paragraphIndex} 段`,
            excerpt: sentence.slice(0, 140),
            detail: '该句出现“研究表明 / 文献报道”等文献归因表述，但句内未附具体 [n] 引文编号。',
            honestGuidance: '请在保留原意的前提下，为该归因陈述补充对应的真实文献编号 [n]，确保读者可追溯原始文献。',
            resolved: false,
          });
          break; // at most one sentence cue per paragraph to avoid noise
        }
      }
    }

    // 3) Overly similar / repeated passages within the draft
    for (let i = 0; i < blocks.length; i += 1) {
      for (let j = i + 1; j < blocks.length; j += 1) {
        const left = blocks[i]!;
        const right = blocks[j]!;
        const sim = jaccardSimilarity(left.text, right.text, 4);
        if (sim >= 0.42) {
          issues.push({
            id: nextId('sim-internal'),
            category: 'similar-passage',
            severity: sim >= 0.65 ? 'high' : 'medium',
            location: `${left.section}（第 ${left.paragraphIndex} 段）↔ ${right.section}（第 ${right.paragraphIndex} 段）`,
            excerpt: `${left.text.slice(0, 90)}…`,
            detail: `两处正文段落字符片段重叠度达 ${Math.round(sim * 100)}%，存在明显重复表述。`,
            honestGuidance:
              '请合并重复论述或在不同章节聚焦不同维度（如“背景提出问题”与“讨论解释机理”），在保留原意与原有 [n] 引用的前提下自行重写。',
            similarityScore: Number(sim.toFixed(2)),
            resolved: false,
          });
        }
      }
    }

    // 4) Near-verbatim copy from source abstracts (honest citation/paraphrase hygiene)
    const papersWithAbstract = (selected.length ? selected : refs).filter((p) => p.abstract.trim().length >= 40);
    for (const block of blocks) {
      for (let pIdx = 0; pIdx < papersWithAbstract.length; pIdx += 1) {
        const paper = papersWithAbstract[pIdx]!;
        const sim = jaccardSimilarity(block.text, paper.abstract, 4);
        if (sim >= 0.48) {
          issues.push({
            id: nextId('sim-abstract'),
            category: 'similar-passage',
            severity: 'high',
            location: `${block.section} · 第 ${block.paragraphIndex} 段 ↔ 文献《${paper.title.slice(0, 40)}》摘要`,
            excerpt: block.text.slice(0, 110),
            detail: `该段与原始摘要重叠度约 ${Math.round(sim * 100)}%，可能过于贴近原文逐字表述。`,
            honestGuidance:
              '请用自己的学术语言综合概括其核心方法与结论，并保留准确引用 [n]（如确需逐字引述请加引号并注明出处）。本提示仅为学术写作规范检查，非查重规避。',
            similarityScore: Number(sim.toFixed(2)),
            resolved: false,
          });
          break;
        }
      }
    }
  } else {
    issues.push({
      id: nextId('no-draft'),
      category: 'structure-clarity',
      severity: 'info',
      location: '正文草稿',
      excerpt: '尚未生成或填写论文正文草稿。',
      detail: '当前没有可核验的正文内容，质量审校仅检查了已有成果论断。',
      honestGuidance: '请先在阶段 3 完成论文排版/正文编写后再运行质量审校。',
      resolved: false,
    });
  }

  // 5) Check Results & Discussion claims against hard evidence gate
  if (project.results?.claims.length) {
    for (const [idx, claim] of project.results.claims.entries()) {
      const checkedClaim = claimCitation(claim, refs, quotableFromReads(project.deepReads));
      if (!checkedClaim.supported) {
        issues.push({
          id: nextId('claim-unsup'),
          category: 'unsupported-claim',
          severity: 'high',
          location: `结果讨论论断 #${idx + 1}`,
          excerpt: claim.statement.slice(0, 140),
          detail:
            checkedClaim.gateStatus === 'contrasted'
              ? '该论断仅有对照/相反文献，缺少直接支持文献，已标为「仅对照 · 无文献支撑」。'
              : '该讨论论断未匹配到经摘要或已读全文逐字核验的支持文献，已标为「无文献支撑」。',
          honestGuidance: '请补充检索真实文献支持该解释，或在正文中明确写明其为待进一步验证的推测。',
          resolved: false,
        });
      }
    }
  }

  // Preserve previously resolved flags / user notes on matching issues.
  const prevByKey = new Map(
    (wf.quality?.issues ?? []).map((item) => [issueKey(item), item]),
  );
  const mergedIssues = issues.map((item) => {
    const prev = prevByKey.get(issueKey(item));
    if (!prev) return item;
    return { ...item, resolved: prev.resolved, userNote: prev.userNote };
  });

  return {
    checkedAt: new Date().toISOString(),
    issues: mergedIssues,
    ethicalNotice: DEFAULT_QUALITY_ETHICAL_NOTICE,
    aiSummary: wf.quality?.aiSummary,
    userEdited: wf.quality?.userEdited,
  };
}

export async function runAiQualityReview(options: {
  config: LlmConfig;
  project: Project;
  prompts?: PromptSettings;
  steering?: string;
  signal: AbortSignal;
}): Promise<QualityReport> {
  const base = runDeterministicQualityReview(options.project);
  const wf = ensureWorkflow(options.project);
  const markdown = (wf.thesis?.bodyMarkdown || options.project.review?.text || '').trim();
  if (!markdown || !options.config.apiKey.trim()) {
    return base;
  }

  const papers = projectReferences(options.project);
  const instruction = composeStageInstruction({
    coreContract:
      '你是严谨的中文毕业论文学术质量审校专家。请仅从学术严谨性、证据充分性、章节逻辑衔接与引文规范角度审阅正文，绝不提供「降AI / 绕过检测器」或「规避查重」建议，绝不编造新文献。返回 JSON：{"summary":"2-3句整体质量评价","issues":[{"category":"unsupported-claim|missing-citation|structure-clarity","severity":"high|medium|info","location":"章节或段落位置","excerpt":"问题句摘录","detail":"具体学术问题说明","honestGuidance":"给作者的诚实修改建议（保留原意与真实引用）"}]}，最多 6 条。',
    stage: 'quality',
    prompts: options.prompts,
    steering: options.steering,
    includeUserPrompt: true,
  });

  const parsed = await askJson(
    options.config,
    instruction,
    {
      topic: options.project.topic.slice(0, 600),
      referenceCount: papers.length,
      papers: papers.slice(0, 10).map((paper, index) => ({
        n: index + 1,
        title: paper.title.slice(0, 200),
        abstract: paper.abstract.slice(0, 450),
      })),
      candidateFindings: wf.ingest?.candidateFindings.slice(0, 8),
      abstractZh: wf.thesis?.abstractZh.slice(0, 1200),
      draftMarkdown: markdown.slice(0, 9000),
      existingFindingsCount: base.issues.length,
    },
    3500,
    options.signal,
  );

  const aiSummary = clip(parsed.summary, 600);
  const rawIssues = Array.isArray(parsed.issues) ? parsed.issues.map(objectOf).slice(0, 6) : [];
  const validCategories = new Set<QualityIssueCategory>([
    'unsupported-claim',
    'similar-passage',
    'missing-citation',
    'citation-error',
    'structure-clarity',
  ]);
  const existingKeys = new Set(base.issues.map(issueKey));
  const aiIssues: QualityIssue[] = [];

  for (const [idx, row] of rawIssues.entries()) {
    const rawCat = String(row.category ?? 'structure-clarity') as QualityIssueCategory;
    const category: QualityIssueCategory = validCategories.has(rawCat) ? rawCat : 'structure-clarity';
    const rawSev = String(row.severity ?? 'medium');
    const severity: QualityIssue['severity'] =
      rawSev === 'high' || rawSev === 'medium' || rawSev === 'info' ? rawSev : 'medium';
    const location = clip(row.location, 120) || '论文正文';
    const excerpt = clip(row.excerpt, 180) || '（请核对对应段落）';
    const detail = clip(row.detail, 350);
    const honestGuidance = clip(row.honestGuidance, 350);
    if (!detail || !honestGuidance) continue;
    const candidate: QualityIssue = {
      id: `ai-q-${idx + 1}`,
      category,
      severity,
      location,
      excerpt,
      detail,
      honestGuidance,
      resolved: false,
    };
    const key = issueKey(candidate);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      aiIssues.push(candidate);
    }
  }

  return {
    ...base,
    checkedAt: new Date().toISOString(),
    aiSummary: aiSummary || base.aiSummary,
    issues: [...base.issues, ...aiIssues],
    ethicalNotice: DEFAULT_QUALITY_ETHICAL_NOTICE,
  };
}
