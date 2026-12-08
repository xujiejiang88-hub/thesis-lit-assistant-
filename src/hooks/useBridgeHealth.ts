import { useCallback, useEffect, useState } from 'react';
import { checkBridgeHealth } from '../lib/llm';
import type { LlmConfig } from '../lib/providers';

export type BridgeStatus = 'disconnected' | 'checking' | 'connected';

interface CheckResult {
  key: string;
  status: 'connected' | 'disconnected';
  engine: string | null;
}

export function useBridgeHealth(bridgeConfig: LlmConfig, demoMode: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<CheckResult | null>(null);
  const trimmedKey = bridgeConfig.apiKey.trim();
  const trimmedUrl = bridgeConfig.baseUrl.trim();
  const canCheck = !demoMode && Boolean(trimmedKey) && Boolean(trimmedUrl);
  const checkKey = `${trimmedUrl}|${trimmedKey}|${attempt}`;

  useEffect(() => {
    if (!canCheck) return;
    const controller = new AbortController();
    void checkBridgeHealth(bridgeConfig, controller.signal)
      .then((info) => {
        if (!controller.signal.aborted) {
          setResult({ key: checkKey, status: 'connected', engine: info.engines?.join(' + ') || info.engine });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key: checkKey, status: 'disconnected', engine: null });
        }
      });
    return () => controller.abort();
  }, [canCheck, bridgeConfig, checkKey]);

  const status: BridgeStatus = !canCheck
    ? 'disconnected'
    : result?.key === checkKey
      ? result.status
      : 'checking';

  const engine = status === 'connected' && result?.key === checkKey ? result.engine : null;

  const recheck = useCallback(() => {
    setAttempt((prev) => prev + 1);
  }, []);

  const syncStatus = useCallback(
    (next: 'connected' | 'disconnected', nextEngine: string | null = null) => {
      setResult({ key: checkKey, status: next, engine: next === 'connected' ? nextEngine : null });
    },
    [checkKey],
  );

  return { status, engine, hasToken: Boolean(trimmedKey), recheck, syncStatus };
}
