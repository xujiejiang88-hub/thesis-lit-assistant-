import { dedupePapers } from './dedupe';
import { suggestKeywords } from './literatureAi';
import { batches, delay } from './network';
import { draftReview, rankBatch, summarizeBatch } from './pipelineAi';
import { screenedPapers, SELECT_LIMIT, STAGES, type Project } from './pipelineModel';
import type { LlmConfig } from './providers';
import { verifyReview } from './review';
import { mergePapers, searchPapers } from './search';
import { isEmail } from './text';
import { findOpenAccess } from './unpaywall';
import type { Paper } from '../types';

export function projectSearch(query: string, project: Pick<Project, 'useS2'>, email: string, count = 10) {
  return {
    query, yearFrom: 1900, yearTo: new Date().getFullYear(), minCitations: 0, oaOnly: false,
    page: 1, perPage: count, sort: 'relevance' as const, mailto: isEmail(email) ? email.trim() : '',
    sources: { openalex: true, crossref: true, semanticscholar: project.useS2 },
  };
}

export async function runPipeline(
  initial: Project, config: LlmConfig, email: string, signal: AbortSignal, save: (project: Project) => Promise<Project>,
) {
  let project = initial;
  const commit = async (patch: Partial<Project>) => {
    project = await save({ ...project, ...patch });
  };

  async function runStage(stage: number) {
    switch (stage) {
      case 0: {
        const keywords = await suggestKeywords({ config, topic: project.topic, signal });
        const queries = [...new Set([
          keywords.suggestedQuery, keywords.chineseKeywords.slice(0, 4).join(' ') || keywords.booleanQueryZh,
        ].filter(Boolean))];
        await commit({ keywords, queries, progress: `${queries.length} 条检索式` });
        break;
      }
      case 1: {
        const queries = [...new Set(project.queries.map((query) => query.trim()).filter(Boolean))].slice(0, 6);
        const imported = project.includeImports ? project.imports : [];
        if (!queries.length && !imported.length) throw new Error('请填写至少一条检索式，或添加项目导入文献。');
        for (const query of queries) {
          signal.throwIfAborted();
          if (project.searchedQueries.includes(query)) continue;
          const report = await searchPapers(projectSearch(query, project, email), signal);
          const succeeded = Object.values(report.fetched).some((count) => count !== null);
          const warnings = [...new Set([...project.searchWarnings, ...report.warnings.map((item) => `${query} · ${item}`)])];
          const papers = dedupePapers([...project.papers, ...report.papers, ...imported], mergePapers);
          const searchedQueries = succeeded ? [...project.searchedQueries, query] : project.searchedQueries;
          await commit({ papers, searchedQueries, searchWarnings: warnings,
            progress: `${searchedQueries.length}/${queries.length} 条检索式 · ${papers.length} 篇` });
          if (query !== queries.at(-1)) await delay(1000, signal);
        }
        if (!queries.length) await commit({ papers: dedupePapers(imported, mergePapers), progress: `${imported.length} 篇导入题录` });
        if (!project.papers.length) {
          throw new Error(project.searchWarnings.at(-1) ?? '没有搜到题录。请调整检索词或导入已有文献。');
        }
        break;
      }
      case 2: {
        const candidates = project.papers.filter((paper) => !project.excluded.includes(paper.id));
        if (!candidates.length) throw new Error('请在检索阶段保留至少一篇候选文献。');
        const screened = new Set(project.screening.map((entry) => entry.paperId));
        for (const batch of batches(candidates.filter((paper) => !screened.has(paper.id)), 8)) {
          const ranking = await rankBatch(config, project.topic, batch, signal);
          const screening = [...project.screening, ...ranking];
          await commit({ screening, progress: `${screening.length}/${candidates.length} 篇` });
        }
        const ranked = [...project.screening].sort((a, b) => b.score - a.score);
        await commit({ screening: ranked.map((entry, index) => ({
          ...entry, selected: entry.score >= 65 && index < SELECT_LIMIT,
        })) });
        break;
      }
      case 3: {
        const selected = screenedPapers(project);
        if (!selected.length) throw new Error('没有选中的文献。请在筛选结果中勾选适合课题的文献。');
        const remaining = selected.filter((paper) => !Object.hasOwn(project.summaries, paper.id));
        // Two batches in parallel. Retain a successful batch even if its companion fails.
        const batchSize = config.provider === 'bridge' ? 1 : 2;
        for (const pair of batches(batches(remaining, 4), batchSize)) {
          signal.throwIfAborted();
          const outcomes = await Promise.allSettled(pair.map((batch) => summarizeBatch(config, project.topic, batch, signal)));
          const summaries = { ...project.summaries };
          for (const outcome of outcomes) {
            if (outcome.status === 'fulfilled') Object.assign(summaries, outcome.value);
          }
          await commit({ summaries, progress: `${Object.keys(summaries).length}/${selected.length} 篇` });
          const error = outcomes.find((outcome) => outcome.status === 'rejected');
          if (error?.status === 'rejected') throw error.reason;
        }
        break;
      }
      case 4: {
        const selected = screenedPapers(project);
        if (!project.review) {
          const review = await draftReview(config, project.topic, selected, project.summaries, signal);
          await commit({ review, progress: '初稿已生成，引用已核验' });
        }
        break;
      }
      case 5: {
        if (!isEmail(email)) {
          await commit({ progress: '联系邮箱未填写或格式无效，已跳过 Unpaywall' });
          break;
        }
        const selected = screenedPapers(project);
        for (const batch of batches(selected.filter((paper) => !Object.hasOwn(project.oa, paper.id)), 3)) {
          const results = await Promise.all(batch.map(async (paper) => {
            if (!paper.doi) return { paper, status: { message: '无 DOI' } };
            try {
              const found = await findOpenAccess(paper.doi, email, signal);
              if (!found?.isOpenAccess) return { paper, status: { message: 'Unpaywall 未找到开放版本' } };
              return {
                paper: { ...paper, isOpenAccess: true, oaUrl: found.landingUrl ?? paper.oaUrl, pdfUrl: found.pdfUrl ?? paper.pdfUrl },
                status: { message: found.pdfUrl ? '已找到开放 PDF' : '已找到开放版本页面' },
              };
            } catch (error) {
              signal.throwIfAborted();
              return { paper, status: { message: error instanceof Error ? error.message : '查询失败', failed: true } };
            }
          }));
          const oa = { ...project.oa };
          const updates = new Map<string, Paper>();
          for (const result of results) {
            oa[result.paper.id] = result.status;
            updates.set(result.paper.id, result.paper);
          }
          await commit({ oa, papers: project.papers.map((paper) => updates.get(paper.id) ?? paper),
            progress: `${Object.keys(oa).length}/${selected.length} 篇` });
        }
        break;
      }
      case 6: {
        if (!project.review?.text.trim()) throw new Error('请在综述阶段填写正文。');
        const checked = verifyReview(project.review.text, screenedPapers(project));
        await commit({
          review: { ...checked,
            invalidNumbers: [...new Set([...project.review.invalidNumbers, ...checked.invalidNumbers])],
            unknownDois: [...new Set([...project.review.unknownDois, ...checked.unknownDois])],
          },
          progress: '可下载综述与文献资料包',
        });
        break;
      }
    }
  }

  try {
    while (project.stage < STAGES.length) {
      signal.throwIfAborted();
      await commit({ status: 'running', error: '', progress: STAGES[project.stage] ?? '' });
      await runStage(project.stage);
      const next = project.stage + 1;
      const done = next === STAGES.length;
      await commit({ stage: next, status: done ? 'done' : signal.aborted ? 'cancelled' : 'ready' });
      if (done || project.mode === 'step' || signal.aborted) break;
    }
  } catch (error) {
    await commit({
      status: signal.aborted ? 'cancelled' : 'failed',
      error: signal.aborted ? '' : error instanceof Error ? error.message : '阶段执行失败，请重试。',
    });
  }
}
