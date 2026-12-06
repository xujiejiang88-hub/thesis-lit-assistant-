import { useEffect, useMemo, useState } from 'react';
import { testConnection } from '../lib/llm';
import { PROVIDERS, type LlmConfig } from '../lib/providers';

const POLL_INTERVAL = 10_000;

interface Check {
  config: LlmConfig;
}

interface Result {
  config: LlmConfig;
  check: Check | null;
  connected: boolean;
  error: string;
}

export function useBridgeHealth(baseUrl: string, bridgeKey: string) {
  const apiKey = bridgeKey.trim();
  const config = useMemo<LlmConfig>(() => ({
    ...PROVIDERS.bridge, provider: 'bridge', baseUrl, apiKey,
  }), [baseUrl, apiKey]);
  const [check, setCheck] = useState<Check | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const manual = check?.config === config ? check : null;
  const current = result?.config === config ? result : null;

  useEffect(() => {
    if (!config.apiKey) return;
    const controller = new AbortController();
    let timer: number;

    async function poll() {
      let error = '';
      try {
        await testConnection(config, controller.signal);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : '连接失败。';
      }
      if (controller.signal.aborted) return;
      setResult({ config, check: manual, connected: !error, error });
      timer = window.setTimeout(poll, POLL_INTERVAL);
    }

    // Let typing or a paste settle before checking a new address or token.
    timer = window.setTimeout(poll, manual ? 0 : 400);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [config, manual]);

  return {
    connected: current?.connected ?? false,
    hasToken: Boolean(apiKey),
    testing: manual !== null && current?.check !== manual,
    notice: manual && current?.check === manual
      ? (current.error || '已验证桥接服务和令牌。首次生成时调用本机工具。')
      : '',
    test: () => setCheck({ config }),
  };
}
