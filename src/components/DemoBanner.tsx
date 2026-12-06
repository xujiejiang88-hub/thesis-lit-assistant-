import { useI18n } from '../i18n';
import { Button } from './Button';

interface DemoBannerProps {
  onExit: () => void;
  onOpenSettings: () => void;
}

export function DemoBanner({ onExit, onOpenSettings }: DemoBannerProps) {
  const { t } = useI18n();

  return (
    <aside className="demo-banner" role="status" aria-live="polite" data-testid="demo-banner">
      <div className="demo-banner-copy">
        <p className="demo-banner-title">
          <span className="demo-dot" aria-hidden="true" />
          {t('demoBannerTitle')}
        </p>
        <p className="demo-banner-body">{t('demoBannerBody')}</p>
        <p className="help">{t('demoBannerHint')}</p>
      </div>
      <div className="demo-banner-actions">
        <Button onClick={onOpenSettings}>{t('demoBtnConfigureLocal')}</Button>
        <Button variant="primary" onClick={onExit} data-testid="exit-demo-btn">
          {t('btnExitDemo')}
        </Button>
      </div>
    </aside>
  );
}
