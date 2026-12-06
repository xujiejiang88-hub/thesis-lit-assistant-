import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { testConnection } from '../lib/llm';
import { PROVIDERS, type Backend, type LlmConfig, type Provider } from '../lib/providers';
import type { Settings } from '../lib/settings';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface Props {
  settings: Settings;
  config: LlmConfig;
  demoMode: boolean;
  onSettings: (patch: Partial<Settings>) => void;
  onApiKey: (value: string) => void;
  onClearKey: () => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, config, demoMode, onSettings, onApiKey, onClearKey, onClose }: Props) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef<AbortController | null>(null);
  const { provider, apiKey } = config;
  const local = provider === 'bridge';
  const canEditUrl = local || provider === 'custom';

  useEffect(() => () => request.current?.abort(), []);

  function updateBackend(patch: Partial<Backend>) {
    setNotice('');
    onSettings({ backends: { ...settings.backends, [provider]: { ...settings.backends[provider], ...patch } } });
  }

  async function check() {
    if (demoMode || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setTesting(true);
    setNotice('');
    try {
      await testConnection(config, controller.signal);
      if (!controller.signal.aborted) setNotice(t(local ? 'settingsBridgeReady' : 'settingsModelReady'));
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : t('settingsConnectionFailed'));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setTesting(false);
    }
  }

  return (
    <Dialog title={t('btnSettings')} onClose={onClose}>
      <fieldset disabled={testing} className="bare-fields">
        <label className="field">{t('settingsProvider')}
          <select value={provider} onChange={(event) => {
            setNotice('');
            setVisible(false);
            onSettings({ provider: event.target.value as Provider });
          }}>
            {Object.entries(PROVIDERS).map(([id, item]) => (
              <option key={id} value={id}>
                {id === 'bridge' ? t('settingsBridge') : id === 'custom' ? t('settingsCustom') : item.label}
              </option>
            ))}
          </select>
        </label>
        {local && <p className="help">{t('settingsBridgeHelp', { command: 'npm run bridge -- --engine codex' })}</p>}
        {canEditUrl ? <label className="field">{t('settingsBaseUrl')}
          <input value={config.baseUrl} placeholder={local ? PROVIDERS.bridge.baseUrl : 'https://api.example.org/v1'}
            onChange={(event) => updateBackend({ baseUrl: event.target.value })} spellCheck={false} />
        </label> : <p className="help">{PROVIDERS[provider].baseUrl}</p>}
        {!local && <label className="field">{t('settingsModel')}
          <input value={config.model} placeholder={PROVIDERS[provider].model}
            onChange={(event) => updateBackend({ model: event.target.value })} spellCheck={false} />
        </label>}
        <label className="field">{t(local ? 'settingsBridgeToken' : 'settingsApiKey')}
          <input type={visible ? 'text' : 'password'} autoComplete="off" autoCapitalize="off" spellCheck={false}
            value={apiKey} onChange={(event) => { setNotice(''); onApiKey(event.target.value); }} />
        </label>
        <p className="help">{t('settingsCredentialsHelp')}</p>
        <div className="actions">
          <label className="check"><input type="checkbox" checked={visible}
            onChange={(event) => setVisible(event.target.checked)} />{t('settingsShowKey')}</label>
          <label className="check"><input type="checkbox" checked={settings.rememberKey}
            onChange={(event) => onSettings({ rememberKey: event.target.checked })} />{t('settingsRememberKey')}</label>
          <Button onClick={() => { setNotice(''); onClearKey(); }} disabled={!apiKey}>{t('settingsClearKey')}</Button>
          <Button onClick={() => void check()} disabled={demoMode || !apiKey.trim()}>{t(testing ? 'settingsConnecting' : 'settingsConnect')}</Button>
        </div>
        {demoMode && <p className="help">{t('demoNoAiCallNotice')}</p>}
        {!local && <label className="check"><input type="checkbox" checked={config.vision}
          onChange={(event) => updateBackend({ vision: event.target.checked })} />{t('settingsVision')}</label>}
        <label className="field">{t('settingsEmail')}
          <input type="email" autoComplete="email" value={settings.mailto}
            onChange={(event) => onSettings({ mailto: event.target.value })} />
        </label>
        <p className="help">{t('settingsEmailHelp')}</p>
      </fieldset>
      {notice && <p className="callout" role="status">{notice}</p>}
    </Dialog>
  );
}
