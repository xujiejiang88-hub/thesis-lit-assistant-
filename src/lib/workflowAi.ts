import { checkBridgeHealth } from './llm';
import type { LlmConfig } from './providers';
import type { WorkflowStageId } from './workflowModel';

export const WORKFLOW_AI_STAGES = ['ingest', 'search', 'typeset', 'visuals', 'quality'] as const;
type WorkflowAiStage = (typeof WORKFLOW_AI_STAGES)[number];
export const WORKFLOW_AI_ENGINES = { codex: 'Codex', agy: 'Antigravity' } as const;
type WorkflowAiEngine = keyof typeof WORKFLOW_AI_ENGINES;
export type WorkflowAiRoutes = Partial<Record<WorkflowAiStage, WorkflowAiEngine>>;

export interface WorkflowAiRouting {
  routes: WorkflowAiRoutes;
  bridgeConfig: LlmConfig;
}

export const WRITER_REVIEWER_ROUTES: WorkflowAiRoutes = {
  ingest: 'agy',
  search: 'agy',
  typeset: 'codex',
  visuals: 'codex',
  quality: 'agy',
};

export function normalizeWorkflowAiRoutes(value: unknown): WorkflowAiRoutes {
  if (!value || typeof value !== 'object') return {};
  const input = value as Record<string, unknown>;
  const routes: WorkflowAiRoutes = {};
  for (const stage of WORKFLOW_AI_STAGES) {
    const engine = input[stage];
    if (engine === 'codex' || engine === 'agy') routes[stage] = engine;
  }
  return routes;
}

export async function resolveWorkflowAi(
  stage: WorkflowStageId,
  routing: WorkflowAiRouting | undefined,
  signal: AbortSignal,
): Promise<{ config: LlmConfig; label: string } | null> {
  if (!routing || stage === 'export') return null;
  const engine = routing.routes[stage];
  if (!engine) return null;
  const label = WORKFLOW_AI_ENGINES[engine];
  const config = { ...routing.bridgeConfig, model: `thesis-cli/${engine}`, fallbackConfig: null };
  if (!config.apiKey.trim()) throw new Error(`请在设置中填写本地桥接令牌，才能运行 ${label}。`);
  const health = await checkBridgeHealth(config, signal);
  if (!health.engines?.includes(engine)) {
    throw new Error(`当前本地桥接未声明支持 ${label}。请使用新版桥接并以 npm run bridge -- --engine multi 启动。`);
  }
  return { config, label };
}
