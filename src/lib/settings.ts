import { DEFAULT_MODEL } from './grok';

export const SETTINGS_KEY = 'tla.settings.v1';
export const API_KEY_STORAGE = 'tla.apikey.v1';

export interface Settings {
  model: string;
  mailto: string;
  rememberKey: boolean;
}

const FALLBACK: Settings = {
  model: DEFAULT_MODEL,
  mailto: '',
  rememberKey: false,
};

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const store = storage();
  if (!store) return { ...FALLBACK };
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) return { ...FALLBACK };
    const data = JSON.parse(raw) as Partial<Settings>;
    return {
      model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : DEFAULT_MODEL,
      mailto: typeof data.mailto === 'string' ? data.mailto.trim() : '',
      rememberKey: data.rememberKey === true,
    };
  } catch {
    return { ...FALLBACK };
  }
}

export function saveSettings(settings: Settings): void {
  const store = storage();
  if (!store) return;
  const payload = {
    model: settings.model.trim() || DEFAULT_MODEL,
    mailto: settings.mailto.trim(),
    rememberKey: settings.rememberKey,
  };
  store.setItem(SETTINGS_KEY, JSON.stringify(payload));
}

export function loadStoredApiKey(): string {
  const store = storage();
  if (!store) return '';
  return store.getItem(API_KEY_STORAGE) ?? '';
}

export function persistApiKey(apiKey: string, remember: boolean): void {
  const store = storage();
  if (!store) return;
  const value = apiKey.trim();
  if (!remember || !value) {
    store.removeItem(API_KEY_STORAGE);
    return;
  }
  store.setItem(API_KEY_STORAGE, value);
}

export function clearStoredApiKey(): void {
  storage()?.removeItem(API_KEY_STORAGE);
}
