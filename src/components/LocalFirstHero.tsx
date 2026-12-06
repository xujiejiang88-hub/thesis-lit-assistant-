import { useI18n } from '../i18n';
import { Button } from './Button';

interface LocalFirstHeroProps {
  onStartDemo: () => void;
  onOpenSettings: () => void;
}

export function LocalFirstHero({ onStartDemo, onOpenSettings }: LocalFirstHeroProps) {
  const { t } = useI18n();

  return (
    <section className="hero-card" aria-labelledby="local-hero-title">
      <div className="hero-main">
        <p className="panel-kicker">{t('heroKicker')}</p>
        <h2 id="local-hero-title" className="hero-title">
          {t('heroTitle')}
        </h2>
        <p className="hero-body">{t('heroBody')}</p>
        <div className="actions">
          <Button variant="primary" onClick={onStartDemo} data-testid="try-demo-btn">
            {t('btnTryDemo')}
          </Button>
          <Button onClick={onOpenSettings}>{t('btnSettings')}</Button>
          <a
            className="btn ghost link-btn"
            href="https://github.com/xujiejiang88-hub/thesis-lit-assistant-/blob/main/docs/bridge.md"
            target="_blank"
            rel="noreferrer"
          >
            {t('heroBridgeLink')}
          </a>
        </div>
        <p className="help hero-privacy">{t('heroPrivacyNote')}</p>
      </div>
    </section>
  );
}
