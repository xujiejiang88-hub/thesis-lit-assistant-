import { dedupePapers } from './dedupe';
import { describeActiveBackend, LlmOutputError } from './llm';
import { suggestKeywords } from './literatureAi';
import { batches, delay } from './network';
import { draftReview, rankBatch, summarizeBatch } from './pipelineAi';
import { getOverrides, screenedPapers, SELECT_LIMIT, STAGES, type Project } from './pipelineModel';
import type { LlmConfig } from './providers';
import type { PromptSettings } from './prompts';
import { verifyReview } from './review';
import { mergePapers, searchPapers } from './search';
import { isEmail } from './text';
import { findOpenAccess } from './unpaywall';
import type { Paper } from '../types';

class CheckpointError extends Error {}

export interface PipelineRunOptions {
  prompts?: PromptSettings;
  getSteering?: () => string;
  shouldPauseAfterStage?: () => boolean;
  /** Stage indices explicitly forced to rerun even if user overrides exist. */
  forceStages?: ReadonlySet<number>;
  /** When true, runs only the current stage and pauses immediately after it. */
  singleStageOnly?: boolean;
  backendLabel?: string;
  onAction?: (message: string) => void;
}

async function retryModelOutput<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  try {
    return await run();
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof LlmOutputError)) throw error;
    return run();
  }
}

export function projectSearch(query: string, project: Pick<Project, 'useS2'>, email: string, count = 10) {
  return {
    query, yearFrom: 1900, yearTo: new Date().getFullYear(), minCitations: 0, oaOnly: false,
    page: 1, perPage: count, sort: 'relevance' as const, mailto: isEmail(email) ? email.trim() : '',
    sources: { openalex: true, crossref: true, semanticscholar: project.useS2 },
  };
}

export async function runPipeline(
  initial: Project,
  config: LlmConfig,
  email: string,
  signal: AbortSignal,
  save: (project: Project) => Promise<Project>,
  options?: PipelineRunOptions,
) {
  let project = initial;
  const backend = options?.backendLabel || describeActiveBackend(config);
  const currentSteering = () => (options?.getSteering ? options.getSteering() : project.steering ?? '').trim();

  const commit = async (patch: Partial<Project>) => {
    try {
      project = await save({ ...project, ...patch });
    } catch (error) {
      throw new CheckpointError(`项目进度保存失败。${error instanceof Error ? error.message : '请检查浏览器存储后重试。'}`, { cause: error });
    }
  };

  const announce = async (activeAction: string) => {
    options?.onAction?.(activeAction);
    await commit({ activeAction });
  };

  async function runStage(stage: number) {
    const ov = getOverrides(project);
    const forced = Boolean(options?.forceStages?.has(stage));
    const steering = currentSteering();
    const aiOptions = { prompts: options?.prompts, steering };

    switch (stage) {
      case 0: {
        if (!project.topic.trim()) throw new Error('请先填写课题。');
        // Respect user-edited keywords/queries unless explicitly forced to rerun stage 0.
        if (!forced && (ov.keywords || ov.queries) && project.queries.some((q) => q.trim())) {
          await commit({ progress: `保留你编辑的 ${project.queries.filter((q) => q.trim()).length} 条检索式`, activeAction: '' });
          break;
        }
        await announce(`正在通过 ${backend} 分析课题并生成中英文检索词…`);
        const keywords = await retryModelOutput(signal, () =>
          suggestKeywords({ config, topic: project.topic, signal, prompts: options?.prompts, steering }),
        );
        const queries =
          !forced && ov.queries && project.queries.some((q) => q.trim())
            ? project.queries
            : [...new Set([
                keywords.suggestedQuery,
                keywords.chineseKeywords.slice(0, 4).join(' ') || keywords.booleanQueryZh,
              ].filter(Boolean))];
        await commit({
          keywords,
          queries,
          overrides: forced ? { ...ov, keywords: false, queries: false } : ov,
          progress: `${queries.length} 条检索式`,
          activeAction: '',
        });
        break;
      }
      case 1: {
        const queries = [...new Set(project.queries.map((query) => query.trim()).filter(Boolean))].slice(0, 6);
        const imported = project.includeImports ? project.imports : [];
        if (!queries.length && !imported.length) throw new Error('请填写至少一条检索式，或添加项目导入文献。');
        const pending = queries.filter((query) => !project.searchedQueries.includes(query));
        const failed: string[] = [];
        for (const [index, query] of pending.entries()) {
          signal.throwIfAborted();
          await announce(`正在检索 OpenAlex / Crossref（第 ${index + 1}/${pending.length} 条检索式：「${query.slice(0, 40)}」）…`);
          const report = await searchPapers(projectSearch(query, project, email), signal);
          const succeeded = Object.values(report.fetched).some((count) => count !== null);
          if (!succeeded) failed.push(query);
          const warnings = [...new Set([
            ...project.searchWarnings.filter((item) => !item.startsWith(`${query} · `)),
            ...report.warnings.map((item) => `${query} · ${item}`),
          ])];
          const papers = dedupePapers([...project.papers, ...report.papers, ...imported], mergePapers);
          const searchedQueries = succeeded ? [...project.searchedQueries, query] : project.searchedQueries;
          await commit({
            papers,
            searchedQueries,
            searchWarnings: warnings,
            progress: `${searchedQueries.length}/${queries.length} 条检索式 · ${papers.length} 篇`,
          });
          if (index < pending.length - 1) await delay(1000, signal);
        }
        if (!queries.length) {
          await commit({
            papers: dedupePapers([...project.papers, ...imported], mergePapers),
            progress: `${imported.length} 篇导入题录`,
          });
        }
        if (failed.length) {
          throw new Error(`${failed.length} 条检索式未能连接到任何选定数据库。继续时将重试这些检索式。 ${project.searchWarnings.at(-1) ?? ''}`.trim());
        }
        if (!project.papers.length) {
          throw new Error(project.searchWarnings.at(-1) ?? '没有搜到题录。请调整检索词或导入已有文献。');
        }
        await commit({ activeAction: '' });
        break;
      }
      case 2: {
        const candidates = project.papers.filter((paper) => !project.excluded.includes(paper.id));
        if (!candidates.length) throw new Error('请在检索阶段保留至少一篇候选文献。');
        const candidateIds = new Set(candidates.map((paper) => paper.id));
        const existingOrder = project.screening.filter((entry) => candidateIds.has(entry.paperId));
        const savedRows = new Map(existingOrder.map((entry) => [entry.paperId, entry]));
        const screened = new Set(
          existingOrder
            .filter((entry) => !forced || entry.userOverride)
            .map((entry) => entry.paperId),
        );
        const unscreened = candidates.filter((paper) => !screened.has(paper.id));
        const batchList = batches(unscreened, 8);
        for (const [bIndex, batch] of batchList.entries()) {
          const liveSteering = currentSteering();
          await announce(`正在通过 ${backend} 评估相关性（第 ${bIndex + 1}/${batchList.length} 批，共 ${batch.length} 篇）…`);
          const ranking = await retryModelOutput(signal, () =>
            rankBatch(config, project.topic, batch, signal, { prompts: options?.prompts, steering: liveSteering }),
          );
          for (const entry of ranking) {
            const existing = savedRows.get(entry.paperId);
            // Never overwrite user-edited / manually overridden rows.
            if (existing?.userOverride) continue;
            savedRows.set(entry.paperId, entry);
          }
          await commit({ screening: [...savedRows.values()], progress: `${savedRows.size}/${candidates.length} 篇` });
        }
        signal.throwIfAborted();
        const hasManualOverride = [...savedRows.values()].some((entry) => entry.userOverride) || Boolean(ov.screening);
        if (hasManualOverride) {
          // Keep user's exact ordering & selections for overridden entries; append new AI-scored rows by score.
          const overridden = existingOrder
            .filter((entry) => savedRows.get(entry.paperId)?.userOverride)
            .map((entry) => savedRows.get(entry.paperId)!);
          const overriddenIds = new Set(overridden.map((entry) => entry.paperId));
          const autoRows = [...savedRows.values()]
            .filter((entry) => !overriddenIds.has(entry.paperId))
            .sort((a, b) => b.score - a.score);
          const usedSlots = overridden.filter((entry) => entry.selected).length;
          let remainingSlots = Math.max(0, SELECT_LIMIT - usedSlots);
          const merged = [
            ...overridden,
            ...autoRows.map((entry) => {
              const autoSelect = entry.score >= 65 && remainingSlots > 0;
              if (autoSelect) remainingSlots -= 1;
              return { ...entry, selected: entry.selected || autoSelect };
            }),
          ];
          await commit({ screening: merged, activeAction: '' });
        } else {
          const ranked = [...savedRows.values()].sort((a, b) => b.score - a.score);
          await commit({
            screening: ranked.map((entry, index) => ({
              ...entry,
              selected: entry.score >= 65 && index < SELECT_LIMIT,
            })),
            activeAction: '',
          });
        }
        break;
      }
      case 3: {
        const selected = screenedPapers(project);
        if (!selected.length) throw new Error('没有选中的文献。请在筛选结果中勾选适合课题的文献。');
        if (selected.length > SELECT_LIMIT) throw new Error(`请最多纳入 ${SELECT_LIMIT} 篇文献后继续。`);
        const remaining = selected.filter((paper) => {
          const userEdited = Boolean(ov.summaries?.[paper.id]);
          if (userEdited) return false; // Never silently overwrite user-edited summaries!
          return forced || !Object.hasOwn(project.summaries, paper.id);
        });
        if (!remaining.length) {
          await commit({ progress: `${selected.length}/${selected.length} 篇（已保留手动编辑）`, activeAction: '' });
          break;
        }
        const batchSize = config.provider === 'bridge' ? 1 : 2;
        const chunks = batches(remaining, 4);
        let processedBatches = 0;
        for (const pair of batches(chunks, batchSize)) {
          signal.throwIfAborted();
          const liveSteering = currentSteering();
          processedBatches += pair.length;
          await announce(`正在通过 ${backend} 提炼结构化总结（进度 ${Math.min(processedBatches, chunks.length)}/${chunks.length} 批）…`);
          const outcomes = await Promise.allSettled(
            pair.map((batch) =>
              retryModelOutput(signal, () =>
                summarizeBatch(config, project.topic, batch, signal, { prompts: options?.prompts, steering: liveSteering }),
              ),
            ),
          );
          const summaries = { ...project.summaries };
          const completed = outcomes.filter((outcome) => outcome.status === 'fulfilled');
          if (completed.length) {
            for (const outcome of completed) {
              for (const [paperId, summary] of Object.entries(outcome.value)) {
                if (!ov.summaries?.[paperId]) summaries[paperId] = summary;
              }
            }
            const done = selected.filter((paper) => Object.hasOwn(summaries, paper.id)).length;
            await commit({ summaries, progress: `${done}/${selected.length} 篇` });
          }
          const error = outcomes.find((outcome) => outcome.status === 'rejected');
          if (error?.status === 'rejected') throw error.reason;
        }
        await commit({ activeAction: '' });
        break;
      }
      case 4: {
        const selected = screenedPapers(project);
        if (!selected.length) throw new Error('请先筛选并纳入至少一篇文献。');
        if (selected.length > SELECT_LIMIT) throw new Error(`请最多纳入 ${SELECT_LIMIT} 篇文献后继续。`);
        // Preserve user-edited review unless stage 4 was explicitly forced.
        if (project.review?.text.trim() && (!forced || ov.review)) {
          const checked = verifyReview(project.review.text, selected);
          await commit({
            review: {
              ...checked,
              text: project.review.text,
              invalidNumbers: [...new Set([...project.review.invalidNumbers, ...checked.invalidNumbers])],
              unknownDois: [...new Set([...project.review.unknownDois, ...checked.unknownDois])],
            },
            progress: ov.review ? '已保留你编辑的综述并完成引文核验' : '初稿已生成，引用已核验',
            activeAction: '',
          });
          break;
        }
        await announce(`正在通过 ${backend} 撰写文献综述初稿并执行引文证据门控…`);
        const review = await retryModelOutput(signal, () =>
          draftReview(config, project.topic, selected, project.summaries, signal, aiOptions),
        );
        await commit({
          review,
          overrides: forced ? { ...ov, review: false, reviewSections: {} } : ov,
          progress: '初稿已生成，引用已核验',
          activeAction: '',
        });
        break;
      }
      case 5: {
        if (!isEmail(email)) {
          await commit({ progress: '联系邮箱未填写或格式无效，已跳过 Unpaywall', activeAction: '' });
          break;
        }
        const selected = screenedPapers(project);
        const pending = selected.filter((paper) => !Object.hasOwn(project.oa, paper.id) || project.oa[paper.id]?.failed);
        const oaBatches = batches(pending, 3);
        for (const [bIndex, batch] of oaBatches.entries()) {
          signal.throwIfAborted();
          await announce(`正在查询 Unpaywall 合法开放获取链接（第 ${bIndex + 1}/${oaBatches.length} 批）…`);
          const results = await Promise.allSettled(
            batch.map(async (paper) => {
              if (!paper.doi) return { paper, status: { message: '无 DOI' } };
              try {
                const found = await findOpenAccess(paper.doi, email, signal);
                if (!found?.isOpenAccess) return { paper, status: { message: 'Unpaywall 未找到开放版本' } };
                return {
                  paper: {
                    ...paper,
                    isOpenAccess: true,
                    oaUrl: found.landingUrl ?? paper.oaUrl,
                    pdfUrl: found.pdfUrl ?? paper.pdfUrl,
                  },
                  status: { message: found.pdfUrl ? '已找到开放 PDF' : '已找到开放版本页面' },
                };
              } catch (error) {
                signal.throwIfAborted();
                return { paper, status: { message: error instanceof Error ? error.message : '查询失败', failed: true } };
              }
            }),
          );
          const oa = { ...project.oa };
          const updates = new Map<string, Paper>();
          for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { paper, status } = result.value;
            oa[paper.id] = status;
            updates.set(paper.id, paper);
          }
          if (updates.size) {
            const done = selected.filter((paper) => Object.hasOwn(oa, paper.id) && !oa[paper.id]?.failed).length;
            await commit({
              oa,
              papers: project.papers.map((paper) => updates.get(paper.id) ?? paper),
              progress: `${done}/${selected.length} 篇`,
            });
          }
          signal.throwIfAborted();
        }
        const failed = selected.filter((paper) => project.oa[paper.id]?.failed);
        if (failed.length) {
          throw new Error(`${failed.length} 篇文献的开放获取查询失败。继续时将重试这些文献。${project.oa[failed[0]!.id]?.message ?? ''}`);
        }
        await commit({ activeAction: '' });
        break;
      }
      case 6: {
        if (!project.review?.text.trim()) throw new Error('请在综述阶段填写正文。');
        await announce('正在整理最终参考文献编号与导出资料包…');
        const checked = verifyReview(project.review.text, screenedPapers(project));
        await commit({
          review: {
            ...checked,
            invalidNumbers: [...new Set([...project.review.invalidNumbers, ...checked.invalidNumbers])],
            unknownDois: [...new Set([...project.review.unknownDois, ...checked.unknownDois])],
          },
          progress: '可下载综述与文献资料包',
          activeAction: '',
        });
        break;
      }
    }
  }

  try {
    while (project.stage < STAGES.length) {
      signal.throwIfAborted();
      await commit({ status: 'running', error: '', progress: STAGES[project.stage] ?? '' });
      signal.throwIfAborted();
      await runStage(project.stage);
      const next = project.stage + 1;
      const done = next === STAGES.length;
      const pauseRequested = Boolean(options?.shouldPauseAfterStage?.());
      await commit({
        stage: next,
        status: done ? 'done' : signal.aborted ? 'cancelled' : 'ready',
        activeAction: '',
        ...(pauseRequested && !done ? { progress: '已在本阶段完成后暂停，可编辑或审阅后继续' } : {}),
      });
      if (done || project.mode === 'step' || options?.singleStageOnly || pauseRequested || signal.aborted) break;
    }
  } catch (error) {
    if (error instanceof CheckpointError) throw error;
    await commit({
      status: signal.aborted ? 'cancelled' : 'failed',
      activeAction: '',
      error: signal.aborted ? '' : `${STAGES[project.stage]}：${error instanceof Error ? error.message : '执行失败，请重试。'}`,
    });
  }
}
