import { useEffect, useRef, useState } from 'react';
import type { BridgeStatus } from '../hooks/useBridgeHealth';
import { useI18n, type MessageKey } from '../i18n';
import { clampDeepReadLimits } from '../lib/deepReadPlan';
import { copyText } from '../lib/download';
import { checkBridgeHealth, testConnection } from '../lib/llm';
import {
  cloneDefaultPrompts,
  DEFAULT_PROMPTS,
  isPromptCustomized,
  type PromptSettings,
  type StagePromptKey,
} from '../lib/prompts';
import { PROVIDERS, type Backend, type LlmConfig, type Provider } from '../lib/providers';
import type { Settings } from '../lib/settings';
import { normalizeWorkflowAiRoutes, WORKFLOW_AI_ENGINES, WORKFLOW_AI_STAGES, WRITER_REVIEWER_ROUTES } from '../lib/workflowAi';
import { Button } from './Button';
import { Dialog } from './Dialog';

const PROVIDER_ORDER: readonly Provider[] = ['bridge', 'grok', 'deepseek', 'kimi', 'custom'];

const BRIDGE_PRESETS: readonly { id: string; labelKey: MessageKey; command: string }[] = [
  { id: 'codex', labelKey: 'settingsBridgePresetCodex', command: 'npm run bridge -- --engine codex' },
  { id: 'agy', labelKey: 'settingsBridgePresetAgy', command: 'npm run bridge -- --engine agy' },
  { id: 'multi', labelKey: 'settingsBridgePresetMulti', command: 'npm run bridge -- --engine multi' },
  { id: 'custom', labelKey: 'settingsBridgePresetCustom', command: 'npm run bridge -- --engine custom --cmd <cli>' },
];

const STAGE_AI_LABELS: Record<(typeof WORKFLOW_AI_STAGES)[number], MessageKey> = {
  ingest: 'wfStageIngest',
  search: 'wfStageSearch',
  typeset: 'wfStageTypeset',
  visuals: 'wfStageVisuals',
  quality: 'wfStageQuality',
};

const STAGE_PROMPT_FIELDS: readonly [StagePromptKey, MessageKey][] = [
  ['ingest', 'settingsStagePromptIngest'],
  ['search', 'settingsStagePromptSearch'],
  ['typeset', 'settingsStagePromptTypeset'],
  ['visuals', 'settingsStagePromptVisuals'],
  ['quality', 'settingsStagePromptQuality'],
  ['keywords', 'settingsStagePromptKeywords'],
  ['screening', 'settingsStagePromptScreening'],
  ['summary', 'settingsStagePromptSummary'],
  ['review', 'settingsStagePromptReview'],
  ['deepen', 'settingsStagePromptDeepen'],
];

interface Props {
  settings: Settings;
  config: LlmConfig;
  demoMode: boolean;
  bridgeStatus: BridgeStatus;
  bridgeEngine?: string | null;
  onBridgeStatusChange: (status: 'connected' | 'disconnected', engine?: string | null) => void;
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
  bridgeEngine = null,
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
  const [presetId, setPresetId] = useState<string>('codex');
  const [cmdCopied, setCmdCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  const { provider, apiKey } = config;
  const spec = PROVIDERS[provider];
  const local = provider === 'bridge';
  const canEditUrl = local || provider === 'custom';
  const activeCommand = BRIDGE_PRESETS.find((preset) => preset.id === presetId)?.command ?? BRIDGE_PRESETS[0]!.command;
  const promptsCustomized = isPromptCustomized(settings.prompts);

  useEffect(() => () => request.current?.abort(), []);

  function updateBackend(patch: Partial<Backend>) {
    setNotice('');
    onSettings({ backends: { ...settings.backends, [provider]: { ...settings.backends[provider], ...patch } } });
  }

  function updatePrompts(patch: Partial<PromptSettings>) {
    onSettings({ prompts: { ...settings.prompts, ...patch } });
  }

  function updateStagePrompt(stage: StagePromptKey, value: string) {
    onSettings({
      prompts: {
        ...settings.prompts,
        stages: { ...settings.prompts.stages, [stage]: value },
      },
    });
  }

  async function copyBridgeCommand() {
    try {
      await copyText(activeCommand);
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
      if (local) {
        const info = await checkBridgeHealth(config, controller.signal);
        if (!controller.signal.aborted) {
          const engines = info.engines?.join(' + ') || info.engine;
          onBridgeStatusChange('connected', engines);
          setNoticeTone('ok');
          setNotice(`${t('settingsBridgeReady')} (${engines})`);
        }
      } else {
        await testConnection(config, controller.signal);
        if (!controller.signal.aborted) {
          setNoticeTone('ok');
          setNotice(t('settingsModelReady'));
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (local) onBridgeStatusChange('disconnected', null);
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
      ? bridgeEngine
        ? `${t('bridgeChipConnected')} · ${bridgeEngine}`
        : t('bridgeChipConnected')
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
        <div className="bridge-presets" role="group" aria-label={t('settingsBridgeCmdLabel')}>
          {BRIDGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={presetId === preset.id ? 'chip active' : 'chip'}
              onClick={() => {
                setPresetId(preset.id);
                setCmdCopied(false);
              }}
            >
              {t(preset.labelKey)}
            </button>
          ))}
        </div>
        <div className="cmd-row">
          <code className="cmd-code" aria-label={t('settingsBridgeCmdLabel')}>
            {activeCommand}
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
        <details>
          <summary>{t('settingsWorkflowAiTitle')}</summary>
          <p className="help">{t('settingsWorkflowAiHelp')}</p>
          <Button onClick={() => {
            setPresetId('multi');
            setCmdCopied(false);
            onSettings({ workflowAiRoutes: WRITER_REVIEWER_ROUTES });
          }}>
            {t('settingsWorkflowAiPreset')}
          </Button>
          <div className="form-grid">
            {WORKFLOW_AI_STAGES.map((stage) => (
              <label className="field" key={stage}>
                {t(STAGE_AI_LABELS[stage])}
                <select
                  data-testid={`settings-workflow-ai-${stage}`}
                  value={settings.workflowAiRoutes[stage] ?? ''}
                  onChange={(event) => onSettings({
                    workflowAiRoutes: normalizeWorkflowAiRoutes({
                      ...settings.workflowAiRoutes,
                      [stage]: event.target.value,
                    }),
                  })}
                >
                  <option value="">{t('settingsWorkflowAiDefault')}</option>
                  {Object.entries(WORKFLOW_AI_ENGINES).map(([engine, label]) => (
                    <option key={engine} value={engine}>{label}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      </section>

      <fieldset disabled={testing} className="bare-fields">
        <label className="check">
          <input
            type="checkbox"
            checked={settings.preferBridgeWhenConnected}
            onChange={(event) => onSettings({ preferBridgeWhenConnected: event.target.checked })}
          />
          {t('settingsPreferBridge')}
        </label>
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
        <div className="badges provider-badges">
          <span className={spec.isLocal ? 'badge oa' : 'badge'}>
            {spec.isLocal ? t('settingsProviderBadgeLocal') : t('settingsProviderBadgeCloud')}
          </span>
          {spec.openaiCompatible ? <span className="badge">{t('settingsProviderBadgeOpenAi')}</span> : null}
          {config.vision && !spec.isLocal ? <span className="badge zh">{t('settingsProviderBadgeVision')}</span> : null}
        </div>
        {local && <p className="help">{t('settingsBridgeHelp', { command: activeCommand })}</p>}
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
              if (local) onBridgeStatusChange('disconnected', null);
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
        <label className="field">
          {t('settingsDeepReadPages')}
          <input
            type="number"
            min={1}
            max={80}
            value={settings.deepReadMaxPages}
            data-testid="settings-deep-read-pages"
            onChange={(event) => {
              const next = clampDeepReadLimits({ maxPages: event.target.value, maxImages: settings.deepReadMaxImages });
              onSettings({ deepReadMaxPages: next.maxPages, deepReadMaxImages: next.maxImages });
            }}
          />
        </label>
        <label className="field">
          {t('settingsDeepReadImages')}
          <input
            type="number"
            min={0}
            max={8}
            value={settings.deepReadMaxImages}
            data-testid="settings-deep-read-images"
            onChange={(event) => {
              const next = clampDeepReadLimits({ maxPages: settings.deepReadMaxPages, maxImages: event.target.value });
              onSettings({ deepReadMaxPages: next.maxPages, deepReadMaxImages: next.maxImages });
            }}
          />
        </label>
        <p className="help">{t('settingsDeepReadHelp')}</p>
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

      <section className="settings-prompts-card" aria-labelledby="settings-prompts-heading" data-testid="settings-prompts-card">
        <div className="keyword-head">
          <div className="keyword-title-row">
            <h3 id="settings-prompts-heading">{t('settingsPromptsTitle')}</h3>
            {promptsCustomized ? <span className="badge zh">{t('settingsPromptsCustomizedBadge')}</span> : null}
          </div>
          <Button
            onClick={() => onSettings({ prompts: cloneDefaultPrompts() })}
            disabled={!promptsCustomized}
            data-testid="reset-prompts-btn"
          >
            {t('settingsPromptsResetAll')}
          </Button>
        </div>
        <p className="help">{t('settingsPromptsHelp')}</p>
        <label className="field">
          {t('settingsSystemPromptLabel')}
          <textarea
            rows={3}
            value={settings.prompts.systemPrompt}
            data-testid="settings-system-prompt"
            onChange={(event) => updatePrompts({ systemPrompt: event.target.value })}
          />
        </label>
        <label className="field">
          {t('settingsUserPromptLabel')}
          <textarea
            rows={3}
            value={settings.prompts.userPrompt}
            data-testid="settings-user-prompt"
            onChange={(event) => updatePrompts({ userPrompt: event.target.value })}
          />
        </label>
        <details className="stage-prompts-details">
          <summary>{t('settingsStagePromptsToggle')}</summary>
          <div className="stage-prompts-list">
            {STAGE_PROMPT_FIELDS.map(([key, labelKey]) => (
              <div className="field" key={key}>
                <div className="keyword-head">
                  <label htmlFor={`stage-prompt-${key}`}>{t(labelKey)}</label>
                  {settings.prompts.stages[key].trim() !== DEFAULT_PROMPTS.stages[key].trim() ? (
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => updateStagePrompt(key, DEFAULT_PROMPTS.stages[key])}
                    >
                      {t('settingsPromptsResetOne')}
                    </button>
                  ) : null}
                </div>
                <textarea
                  id={`stage-prompt-${key}`}
                  rows={2}
                  value={settings.prompts.stages[key]}
                  data-testid={`settings-stage-prompt-${key}`}
                  onChange={(event) => updateStagePrompt(key, event.target.value)}
                />
              </div>
            ))}
          </div>
        </details>
      </section>

      <p className="hero-privacy-bar settings-privacy-bar">{t('settingsPrivacyNote')}</p>
    </Dialog>
  );
}
