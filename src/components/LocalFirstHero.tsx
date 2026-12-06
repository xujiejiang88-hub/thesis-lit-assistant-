import type { BridgeStatus } from '../hooks/useBridgeHealth';
import { useI18n } from '../i18n';
import { Button } from './Button';

interface LocalFirstHeroProps {
  bridgeStatus: BridgeStatus;
  bridgeEngine?: string | null;
  bridgeHasToken: boolean;
  onRecheckBridge: () => void;
  onStartDemo: () => void;
  onOpenSettings: () => void;
}

export function LocalFirstHero({
  bridgeStatus,
  bridgeEngine = null,
  bridgeHasToken,
  onRecheckBridge,
  onStartDemo,
  onOpenSettings,
}: LocalFirstHeroProps) {
  const { t } = useI18n();

  const statusText =
    bridgeStatus === 'connected'
      ? bridgeEngine
        ? `${t('bridgeChipConnected')} · ${bridgeEngine}`
        : t('bridgeChipConnected')
      : bridgeStatus === 'checking'
        ? t('bridgeChipChecking')
        : t('bridgeChipDisconnected');

  const chipHint = bridgeHasToken ? t('bridgeChipRecheckHint') : t('bridgeChipSetupHint');

  return (
    <section className="hero-card" aria-labelledby="local-hero-title">
      <div className="hero-main">
        <div className="hero-top">
          <p className="panel-kicker">{t('heroKicker')}</p>
          <button
            type="button"
            className="bridge-chip"
            data-status={bridgeStatus}
            data-testid="bridge-status-chip"
            title={chipHint}
            aria-label={`${t('bridgeChipLabel')}：${statusText}`}
            onClick={bridgeHasToken ? onRecheckBridge : onOpenSettings}
          >
            <span className="bridge-dot" aria-hidden="true" />
            <span className="bridge-chip-label">{t('bridgeChipLabel')}</span>
            <span className="bridge-chip-state">{statusText}</span>
          </button>
        </div>
        <h2 id="local-hero-title" className="hero-title">
          {t('heroTitle')}
        </h2>
        <p className="hero-body">{t('heroBody')}</p>
        <div className="actions">
          <Button variant="primary" onClick={onStartDemo} data-testid="try-demo-btn">
            {t('btnTryDemo')}
          </Button>
          <Button onClick={onOpenSettings} data-testid="hero-settings-btn">
            {t('btnConfigureBridge')}
          </Button>
          <a
            className="btn ghost link-btn"
            href="https://github.com/xujiejiang88-hub/thesis-lit-assistant-/blob/main/docs/bridge.md"
            target="_blank"
            rel="noreferrer"
          >
            {t('heroBridgeLink')}
          </a>
        </div>
        <p className="hero-privacy-bar" data-testid="hero-privacy-note">
          <svg
            className="privacy-icon"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            aria-hidden="true"
          >
            <rect x="5" y="11" width="14" height="10" rx="2.5" />
            <path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" />
          </svg>
          <span>{t('heroPrivacyNote')}</span>
        </p>
      </div>
    </section>
  );
}
