import { mergePapers } from '../lib/search';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  exportReadingList,
  loadReadingList,
  parseReadingList,
  saveReadingList,
  type ParsedReadingList,
  type ReadingItem,
} from '../lib/readingList';
import type { LlmConfig, Provider } from '../lib/providers';
import { credentialScope, loadCredentials, loadSettings, saveSettings, type Settings } from '../lib/settings';
import type { Paper, PaperSummary } from '../types';

const CLOUD_FALLBACK_ORDER: readonly Exclude<Provider, 'bridge'>[] = ['deepseek', 'kimi', 'grok', 'custom'];

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [credentials, setCredentials] = useState(() => loadCredentials(settings));
  const { provider } = settings;
  const scope = credentialScope(settings);
  const stored = credentials?.[provider];
  const apiKey = stored && stored.scope === scope && typeof stored.key === 'string' ? stored.key : '';

  const bridgeScope = credentialScope(settings, 'bridge');
  const bridgeStored = credentials?.bridge;
  const bridgeKey = bridgeStored && bridgeStored.scope === bridgeScope && typeof bridgeStored.key === 'string'
    ? bridgeStored.key
    : '';
  const bridgeConfig: LlmConfig = useMemo(
    () => ({ ...settings.backends.bridge, provider: 'bridge', apiKey: bridgeKey }),
    [settings.backends.bridge, bridgeKey],
  );

  const cloudFallbackConfig: LlmConfig | null = useMemo(() => {
    const candidates: Exclude<Provider, 'bridge'>[] = provider !== 'bridge'
      ? [provider, ...CLOUD_FALLBACK_ORDER.filter((p) => p !== provider)]
      : [...CLOUD_FALLBACK_ORDER];
    for (const candidate of candidates) {
      const candidateScope = credentialScope(settings, candidate);
      const entry = credentials?.[candidate];
      if (entry && entry.scope === candidateScope && typeof entry.key === 'string' && entry.key.trim()) {
        return { ...settings.backends[candidate], provider: candidate, apiKey: entry.key };
      }
    }
    return null;
  }, [credentials, provider, settings]);

  const config: LlmConfig = useMemo(
    () => ({
      ...settings.backends[provider],
      provider,
      apiKey,
      fallbackConfig: provider === 'bridge' ? cloudFallbackConfig : null,
    }),
    [settings.backends, provider, apiKey, cloudFallbackConfig],
  );

  useEffect(() => {
    saveSettings(settings, credentials);
  }, [settings, credentials]);

  const updateSettings = (patch: Partial<Settings>) => setSettings((prev) => ({ ...prev, ...patch }));
  const setApiKey = (key: string) => setCredentials((prev) => ({ ...prev, [provider]: { scope, key } }));

  return { settings, updateSettings, apiKey, config, bridgeConfig, cloudFallbackConfig, setApiKey };
}

export function useReadingList() {
  const [items, setItems] = useState<ReadingItem[]>(() => loadReadingList());
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    setStorageError(saveReadingList(items));
  }, [items]);

  const addPapers = useCallback((papers: Paper[], summary?: PaperSummary | null) => {
    setItems((prev) => {
      const map = new Map(prev.map((item) => [item.id, item]));
      for (const paper of papers) {
        const existing = map.get(paper.id);
        if (existing) {
          map.set(paper.id, { ...existing, paper: mergePapers(existing.paper, paper), summary: summary ?? existing.summary });
          continue;
        }
        map.set(paper.id, {
          id: paper.id,
          paper,
          notes: '',
          tags: [],
          addedAt: new Date().toISOString(),
          summary: summary ?? null,
        });
      }
      return [...map.values()];
    });
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updateItem = useCallback((id: string, patch: Partial<Pick<ReadingItem, 'notes' | 'tags' | 'summary'>>) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, ...patch, notes: patch.notes !== undefined ? patch.notes.slice(0, 4000) : item.notes }
          : item,
      ),
    );
  }, []);

  const importJson = useCallback((raw: unknown): ParsedReadingList => {
    const parsed = parseReadingList(raw);
    setItems((prev) => {
      const map = new Map(prev.map((item) => [item.id, item]));
      for (const item of parsed.items) map.set(item.id, item);
      return [...map.values()];
    });
    return parsed;
  }, []);

  const exportJson = useCallback(() => exportReadingList(items), [items]);

  return { items, storageError, addPapers, removeItem, updateItem, importJson, exportJson };
}
