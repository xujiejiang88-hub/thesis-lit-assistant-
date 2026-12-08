import { clampDeepReadLimits } from './deepReadPlan';
import { backendModel, backendUrl, PROVIDERS, type Backend, type Provider } from './providers';
import { cloneDefaultPrompts, normalizePrompts, type PromptSettings } from './prompts';
import { normalizeWorkflowAiRoutes, type WorkflowAiRoutes } from './workflowAi';

const SETTINGS_KEY = 'tla.settings.v1';
const API_KEY_STORAGE = 'tla.apikey.v1';

export interface Settings {
  provider: Provider;
  backends: Record<Provider, Backend>;
  mailto: string;
  rememberKey: boolean;
  preferBridgeWhenConnected: boolean;
  deepReadMaxPages: number;
  deepReadMaxImages: number;
  prompts: PromptSettings;
  workflowAiRoutes: WorkflowAiRoutes;
}

export type Credentials = Partial<Record<Provider, { scope: string; key: string }>>;

function defaults(): Settings {
  return {
    provider: 'grok',
    mailto: '',
    rememberKey: false,
    preferBridgeWhenConnected: true,
    deepReadMaxPages: 40,
    deepReadMaxImages: 6,
    prompts: cloneDefaultPrompts(),
    workflowAiRoutes: {},
    backends: {
      grok: { ...PROVIDERS.grok }, deepseek: { ...PROVIDERS.deepseek }, kimi: { ...PROVIDERS.kimi },
      custom: { ...PROVIDERS.custom }, bridge: { ...PROVIDERS.bridge },
    },
  };
}

export function loadSettings(): Settings {
  const settings = defaults();
  try {
    const data = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings> & { model?: string };
    if (data.provider && Object.hasOwn(PROVIDERS, data.provider)) settings.provider = data.provider;
    settings.mailto = typeof data.mailto === 'string' ? data.mailto : '';
    settings.rememberKey = data.rememberKey === true;
    settings.preferBridgeWhenConnected = data.preferBridgeWhenConnected !== false;
    const limits = clampDeepReadLimits({ maxPages: data.deepReadMaxPages, maxImages: data.deepReadMaxImages });
    settings.deepReadMaxPages = limits.maxPages;
    settings.deepReadMaxImages = limits.maxImages;
    settings.prompts = normalizePrompts(data.prompts);
    settings.workflowAiRoutes = normalizeWorkflowAiRoutes(data.workflowAiRoutes);
    if (typeof data.model === 'string' && data.model.trim()) settings.backends.grok.model = data.model;
    for (const provider of Object.keys(PROVIDERS) as Provider[]) {
      const stored = data.backends?.[provider];
      if (!stored) continue;
      const backend = settings.backends[provider];
      if (typeof stored.model === 'string') {
        backend.model = provider === 'deepseek' && stored.model.trim() === 'deepseek-chat'
          ? backendModel({ provider, model: stored.model }) : stored.model;
      }
      if (typeof stored.baseUrl === 'string') backend.baseUrl = stored.baseUrl;
      if (typeof stored.vision === 'boolean') backend.vision = stored.vision;
    }
  } catch {
    // Storage can be disabled or contain an earlier invalid value.
  }
  return settings;
}

export function credentialScope(settings: Settings, provider = settings.provider): string {
  try {
    return backendUrl(provider, settings.backends[provider].baseUrl).toString();
  } catch {
    return '';
  }
}

export function loadCredentials(settings: Settings): Credentials {
  if (!settings.rememberKey) return {};
  try {
    const raw = localStorage.getItem(API_KEY_STORAGE) ?? '';
    if (!raw.startsWith('{')) return { grok: { scope: credentialScope(settings, 'grok'), key: raw } };
    return JSON.parse(raw) as Credentials;
  } catch {
    return {};
  }
}

export function saveSettings(settings: Settings, credentials: Credentials): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    if (!settings.rememberKey) localStorage.removeItem(API_KEY_STORAGE);
    else localStorage.setItem(API_KEY_STORAGE, JSON.stringify(credentials));
  } catch {
    // The current tab can still use settings and keys in memory.
  }
}
