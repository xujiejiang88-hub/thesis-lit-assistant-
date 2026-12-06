import { useEffect, useRef, useState } from 'react';
import type { BridgeStatus } from '../hooks/useBridgeHealth';
import { useI18n } from '../i18n';
import { copyText } from '../lib/download';
import { testConnection } from '../lib/llm';
import { PROVIDERS, type Backend, type LlmConfig, type Provider } from '../lib/providers';
import type { Settings } from '../lib/settings';
import { Button } from './Button';
import { Dialog } from './Dialog';

const PROVIDER_ORDER: readonly Provider[] = ['bridge', 'grok', 'deepseek', 'kimi', 'custom'];
const BRIDGE_COMMAND = 'npm run bridge -- --engine codex';

interface Props {
  settings: Settings;
  config: LlmConfig;
  demoMode: boolean;
  bridgeStatus: BridgeStatus;
  onBridgeStatusChange: (status: 'connected' | 'disconnected') => void;
  onSettings: (patch: Partial<Settings>) => void;
  onApiKey: (value: string) => void;
  onClearKey: () => void;
  onClose: () => void;
}

export function SettingsDialog({
  settings,
  config,
  demoMode,
  bridgeStatus,
  onBridgeStatusChange,
  onSettings,
  onApiKey,
  onClearKey,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'info' | 'ok' | 'bad'>('info');
  const [cmdCopied, setCmdCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  const { provider, apiKey } = config;
  const local = provider === 'bridge';
  const canEditUrl = local || provider === 'custom';

  useEffect(() => () => request.current?.abort(), []);

  function updateBackend(patch: Partial<Backend>) {
    setNotice('');
    onSettings({ backends: { ...settings.backends, [provider]: { ...settings.backends[provider], ...patch } } });
  }

  async function copyBridgeCommand() {
    try {
      await copyText(BRIDGE_COMMAND);
      setCmdCopied(true);
      window.setTimeout(() => setCmdCopied(false), 1800);
    } catch {
      setNoticeTone('bad');
      setNotice(t('errCopyFailed'));
    }
  }

  async function check() {
    if (demoMode || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setTesting(true);
    setNotice('');
    try {
      await testConnection(config, controller.signal);
      if (!controller.signal.aborted) {
        if (local) onBridgeStatusChange('connected');
        setNoticeTone('ok');
        setNotice(t(local ? 'settingsBridgeReady' : 'settingsModelReady'));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (local) onBridgeStatusChange('disconnected');
        setNoticeTone('bad');
        setNotice(error instanceof Error ? error.message : t('settingsConnectionFailed'));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setTesting(false);
    }
  }

  const bridgeStatusText =
    bridgeStatus === 'connected'
      ? t('bridgeChipConnected')
      : bridgeStatus === 'checking'
        ? t('bridgeChipChecking')
        : t('bridgeChipDisconnected');

  return (
    <Dialog title={t('btnSettings')} onClose={onClose}>
      <section className="settings-local-card" aria-label={t('settingsLocalFirstTitle')} data-testid="settings-local-card">
        <div className="hero-top">
          <p className="panel-kicker">{t('settingsLocalFirstKicker')}</p>
          <span className="bridge-chip is-static" data-status={bridgeStatus} data-testid="settings-bridge-status">
            <span className="bridge-dot" aria-hidden="true" />
            <span className="bridge-chip-label">{t('bridgeChipLabel')}</span>
            <span className="bridge-chip-state">{bridgeStatusText}</span>
          </span>
        </div>
        <h3 className="settings-local-title">{t('settingsLocalFirstTitle')}</h3>
        <p className="help">{t('settingsLocalFirstBody')}</p>
        <div className="cmd-row">
          <code className="cmd-code" aria-label={t('settingsBridgeCmdLabel')}>
            {BRIDGE_COMMAND}
          </code>
          <Button onClick={() => void copyBridgeCommand()}>
            {cmdCopied ? t('settingsCmdCopied') : t('settingsCopyCmd')}
          </Button>
        </div>
        <div className="actions">
          {local ? (
            <span className="badge oa">{t('settingsLocalActiveBadge')}</span>
          ) : (
            <Button
              variant="primary"
              data-testid="switch-to-bridge-btn"
              onClick={() => {
                setNotice('');
                setVisible(false);
                onSettings({ provider: 'bridge' });
              }}
            >
              {t('settingsUseLocalBridge')}
            </Button>
          )}
        </div>
      </section>

      <fieldset disabled={testing} className="bare-fields">
        <label className="field">
          {t('settingsProvider')}
          <select
            value={provider}
            data-testid="settings-provider-select"
            onChange={(event) => {
              setNotice('');
              setVisible(false);
              onSettings({ provider: event.target.value as Provider });
            }}
          >
            {PROVIDER_ORDER.map((id) => {
              const item = PROVIDERS[id];
              return (
                <option key={id} value={id}>
                  {id === 'bridge' ? t('settingsBridge') : id === 'custom' ? t('settingsCustom') : item.label}
                </option>
              );
            })}
          </select>
        </label>
        {local && <p className="help">{t('settingsBridgeHelp', { command: BRIDGE_COMMAND })}</p>}
        {canEditUrl ? (
          <label className="field">
            {t('settingsBaseUrl')}
            <input
              value={config.baseUrl}
              placeholder={local ? PROVIDERS.bridge.baseUrl : 'https://api.example.org/v1'}
              onChange={(event) => updateBackend({ baseUrl: event.target.value })}
              spellCheck={false}
            />
          </label>
        ) : (
          <p className="help">{PROVIDERS[provider].baseUrl}</p>
        )}
        {!local && (
          <label className="field">
            {t('settingsModel')}
            <input
              value={config.model}
              placeholder={PROVIDERS[provider].model}
              onChange={(event) => updateBackend({ model: event.target.value })}
              spellCheck={false}
            />
          </label>
        )}
        <label className="field">
          {t(local ? 'settingsBridgeToken' : 'settingsApiKey')}
          <input
            type={visible ? 'text' : 'password'}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={apiKey}
            data-testid="settings-credential-input"
            onChange={(event) => {
              setNotice('');
              onApiKey(event.target.value);
            }}
          />
        </label>
        <p className="help">{t('settingsCredentialsHelp')}</p>
        <div className="actions">
          <label className="check">
            <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
            {t('settingsShowKey')}
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.rememberKey}
              onChange={(event) => onSettings({ rememberKey: event.target.checked })}
            />
            {t('settingsRememberKey')}
          </label>
          <Button
            onClick={() => {
              setNotice('');
              if (local) onBridgeStatusChange('disconnected');
              onClearKey();
            }}
            disabled={!apiKey}
          >
            {t('settingsClearKey')}
          </Button>
          <Button
            variant="primary"
            data-testid="settings-test-btn"
            onClick={() => void check()}
            disabled={demoMode || !apiKey.trim()}
          >
            {t(testing ? 'settingsConnecting' : 'settingsConnect')}
          </Button>
        </div>
        {demoMode && <p className="help">{t('demoNoAiCallNotice')}</p>}
        {!local && (
          <label className="check">
            <input
              type="checkbox"
              checked={config.vision}
              onChange={(event) => updateBackend({ vision: event.target.checked })}
            />
            {t('settingsVision')}
          </label>
        )}
        <label className="field">
          {t('settingsEmail')}
          <input
            type="email"
            autoComplete="email"
            value={settings.mailto}
            onChange={(event) => onSettings({ mailto: event.target.value })}
          />
        </label>
        <p className="help">{t('settingsEmailHelp')}</p>
      </fieldset>
      {notice && (
        <p
          className={noticeTone === 'bad' ? 'callout bad' : noticeTone === 'ok' ? 'callout ok' : 'callout'}
          role={noticeTone === 'bad' ? 'alert' : 'status'}
          data-testid="settings-notice"
        >
          {notice}
        </p>
      )}
      <p className="hero-privacy-bar settings-privacy-bar">{t('settingsPrivacyNote')}</p>
    </Dialog>
  );
}
