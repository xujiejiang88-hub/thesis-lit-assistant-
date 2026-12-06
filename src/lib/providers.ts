export const PROVIDERS = {
  grok: { label: 'Grok（xAI）', baseUrl: 'https://api.x.ai/v1', model: 'grok-4.7', vision: true },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', vision: false },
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

export function backendUrl(provider: Provider, baseUrl: string): URL {
  const value = provider === 'custom' || provider === 'bridge' ? baseUrl.trim() : PROVIDERS[provider].baseUrl;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('请在设置中填写有效的接口地址。');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
    (provider === 'bridge' ? !loopback || !['http:', 'https:'].includes(url.protocol) :
      url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error(provider === 'bridge' ? '桥接地址必须使用本机回环地址。' : '接口地址必须使用 HTTPS（本机回环可用 HTTP），且不能包含凭据、参数或片段。');
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  url.pathname = provider === 'bridge' && !path ? '/v1' : path || '/';
  return url;
}
