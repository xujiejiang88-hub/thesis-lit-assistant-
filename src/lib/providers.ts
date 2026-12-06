export const PROVIDERS = {
  grok: { label: 'Grok（xAI）', baseUrl: 'https://api.x.ai/v1', model: 'grok-4.7', vision: true },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', vision: true },
  kimi: { label: 'Kimi（Moonshot）', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro', vision: true },
  custom: { label: '自定义 OpenAI 兼容接口', baseUrl: '', model: '', vision: false },
  bridge: { label: '本地桥接（Codex / Antigravity / Grok CLI）', baseUrl: 'http://127.0.0.1:8765/v1', model: 'local-cli', vision: false },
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
}

export function backendModel(config: Pick<LlmConfig, 'provider' | 'model'>): string {
  const configured = config.model.trim();
  if (config.provider === 'deepseek' && ['deepseek-chat', 'deepseek-reasoner'].includes(configured)) {
    return PROVIDERS.deepseek.model;
  }
  return configured || PROVIDERS[config.provider].model;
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
