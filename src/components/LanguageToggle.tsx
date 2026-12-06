import { useI18n } from '../i18n';

export function LanguageToggle() {
  const { locale, toggleLocale, t } = useI18n();

  return (
    <button
      type="button"
      className="btn ghost icon-toggle"
      onClick={toggleLocale}
      aria-label={t('langToggleLabel')}
      title={t('langToggleLabel')}
      data-testid="lang-toggle"
      data-locale={locale}
    >
      <span>{t('langToggleShort')}</span>
    </button>
  );
}
