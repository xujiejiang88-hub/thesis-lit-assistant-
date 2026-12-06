import { useCallback, useEffect, useState } from 'react';
import {
  exportReadingList,
  loadReadingList,
  parseReadingList,
  saveReadingList,
  type ParsedReadingList,
  type ReadingItem,
} from '../lib/readingList';
import { loadSettings, loadStoredApiKey, persistApiKey, saveSettings, type Settings } from '../lib/settings';
import type { Paper, PaperSummary } from '../types';

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [apiKey, setApiKey] = useState(() => {
    const initial = loadSettings();
    return initial.rememberKey ? loadStoredApiKey() : '';
  });

  useEffect(() => {
    saveSettings(settings);
    persistApiKey(apiKey, settings.rememberKey);
  }, [settings, apiKey]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const clearKey = useCallback(() => setApiKey(''), []);

  return { settings, updateSettings, apiKey, setApiKey, clearKey };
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
          map.set(paper.id, { ...existing, paper, summary: summary ?? existing.summary });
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
