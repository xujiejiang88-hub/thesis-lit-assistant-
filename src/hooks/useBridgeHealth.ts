import { useCallback, useEffect, useState } from 'react';
import { testConnection } from '../lib/llm';
import type { LlmConfig } from '../lib/providers';

export type BridgeStatus = 'disconnected' | 'checking' | 'connected';

interface CheckResult {
  key: string;
  status: 'connected' | 'disconnected';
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
    void testConnection(bridgeConfig, controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setResult({ key: checkKey, status: 'connected' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key: checkKey, status: 'disconnected' });
      });
    return () => controller.abort();
  }, [canCheck, bridgeConfig, checkKey]);

  const status: BridgeStatus = !canCheck
    ? 'disconnected'
    : result?.key === checkKey
      ? result.status
      : 'checking';

  const recheck = useCallback(() => {
    setAttempt((prev) => prev + 1);
  }, []);

  const syncStatus = useCallback(
    (next: 'connected' | 'disconnected') => {
      setResult({ key: checkKey, status: next });
    },
    [checkKey],
  );

  return { status, hasToken: Boolean(trimmedKey), recheck, syncStatus };
}
