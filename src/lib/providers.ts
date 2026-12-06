export const PROVIDERS = {
  grok: {
    label: 'Grok（xAI）',
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-4.7',
    vision: true,
    isLocal: false,
    supportsJsonMode: true,
    supportsReasoningEffort: true,
    supportsThinking: false,
    openaiCompatible: true,
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    vision: true,
    isLocal: false,
    supportsJsonMode: true,
    supportsReasoningEffort: false,
    supportsThinking: true,
    openaiCompatible: true,
  },
  kimi: {
    label: 'Kimi（Moonshot）',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k3.1-pro',
    vision: true,
    isLocal: false,
    supportsJsonMode: true,
    supportsReasoningEffort: true,
    supportsThinking: false,
    openaiCompatible: true,
  },
  custom: {
    label: '自定义 OpenAI 兼容接口',
    baseUrl: '',
    model: '',
    vision: false,
    isLocal: false,
    supportsJsonMode: true,
    supportsReasoningEffort: false,
    supportsThinking: false,
    openaiCompatible: true,
  },
  bridge: {
    label: '本地桥接（Codex / Antigravity / Grok CLI）',
    baseUrl: 'http://127.0.0.1:8765/v1',
    model: 'local-cli',
    vision: false,
    isLocal: true,
    supportsJsonMode: false,
    supportsReasoningEffort: false,
    supportsThinking: false,
    openaiCompatible: true,
  },
} as const;

export type Provider = keyof typeof PROVIDERS;

export interface Backend {
  model: string;
  baseUrl: string;
  vision: boolean;
}

export interface LlmConfig extends Backend {
  provider: Provider;
  apiKey: string;
  /** Optional cloud fallback used automatically if local bridge fails mid-run without dropping edits. */
  fallbackConfig?: LlmConfig | null;
  /** Optional plain-language callback fired when local bridge falls back to cloud. */
  onFallback?: (info: { from: Provider; to: Provider; reason: string }) => void;
}

const PROVIDER_MODEL_PREFIXES: Record<Provider, readonly string[]> = {
  grok: ['xai/', 'grok/'],
  deepseek: ['deepseek/'],
  kimi: ['moonshot/', 'kimi/'],
  custom: ['openai/', 'ollama/'],
  bridge: ['bridge/', 'local/'],
};

/**
 * LiteLLM-inspired model route normalization: strips redundant `provider/` prefixes
 * (e.g. `xai/grok-4.7` -> `grok-4.7`, `deepseek/deepseek-flash` -> `deepseek-flash`,
 * `ollama/qwen2.5` -> `qwen2.5`) while preserving unknown org/model IDs for routers.
 */
export function resolveModelRoute(config: Pick<LlmConfig, 'provider' | 'model'>): {
  provider: Provider;
  model: string;
  strippedPrefix: string | null;
} {
  const raw = config.model.trim();
  let model = raw;
  let strippedPrefix: string | null = null;
  for (const prefix of PROVIDER_MODEL_PREFIXES[config.provider]) {
    if (raw.toLowerCase().startsWith(prefix)) {
      model = raw.slice(prefix.length).trim();
      strippedPrefix = prefix.slice(0, -1);
      break;
    }
  }
  if (config.provider === 'deepseek' && ['deepseek-chat', 'deepseek-reasoner'].includes(model)) {
    model = PROVIDERS.deepseek.model;
  }
  return {
    provider: config.provider,
    model: model || PROVIDERS[config.provider].model,
    strippedPrefix,
  };
}

export function backendModel(config: Pick<LlmConfig, 'provider' | 'model'>): string {
  return resolveModelRoute(config).model;
}

export function supportsVision(config: Pick<LlmConfig, 'provider' | 'model' | 'vision'>): boolean {
  if (!config.vision || config.provider === 'bridge') return false;
  return config.provider !== 'deepseek' ||
    ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(backendModel(config));
}

export function backendUrl(provider: Provider, baseUrl: string): URL {
  const value = provider === 'custom' || provider === 'bridge'
    ? baseUrl.trim() || PROVIDERS[provider].baseUrl : PROVIDERS[provider].baseUrl;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('请在设置中填写有效的接口地址。');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const path = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (url.username || url.password || url.search || url.hash ||
    (provider === 'bridge' ? !['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol !== 'http:' ||
      !['', '/v1', '/health'].includes(path) :
      url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error(provider === 'bridge' ? '请使用终端打印的本机桥接地址，例如 http://127.0.0.1:8765/v1。' : '接口地址必须使用 HTTPS（本机回环可用 HTTP），且不能包含凭据、参数或片段。');
  }
  url.pathname = provider === 'bridge' ? '/v1' : path || '/';
  return url;
}
