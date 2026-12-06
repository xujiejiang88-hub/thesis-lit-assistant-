import { useI18n } from '../i18n';
import { useTheme, type ThemePreference } from '../theme';

const OPTIONS: readonly {
  id: ThemePreference;
  labelKey: 'themeLightShort' | 'themeDarkShort' | 'themeSystemShort';
  ariaKey: 'themeSelectLight' | 'themeSelectDark' | 'themeSelectSystem';
  testId: string;
}[] = [
  { id: 'light', labelKey: 'themeLightShort', ariaKey: 'themeSelectLight', testId: 'theme-light' },
  { id: 'dark', labelKey: 'themeDarkShort', ariaKey: 'themeSelectDark', testId: 'theme-dark' },
  { id: 'system', labelKey: 'themeSystemShort', ariaKey: 'themeSelectSystem', testId: 'theme-system' },
];

export function ThemeToggle() {
  const { preference, setPreference } = useTheme();
  const { t } = useI18n();

  return (
    <div className="theme-switch" role="group" aria-label={t('themeGroupLabel')} data-testid="theme-toggle">
      {OPTIONS.map((option) => {
        const active = preference === option.id;
        return (
          <button
            key={option.id}
            type="button"
            className="theme-option"
            aria-pressed={active}
            aria-label={t(option.ariaKey)}
            title={t(option.ariaKey)}
            data-testid={option.testId}
            onClick={() => setPreference(option.id)}
          >
            <span className="toggle-icon" aria-hidden="true">
              {option.id === 'light' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <circle cx="12" cy="12" r="4.5" />
                  <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
                </svg>
              ) : option.id === 'dark' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <path d="M20.2 14.6A8.5 8.5 0 0 1 9.4 3.8a8.5 8.5 0 1 0 10.8 10.8Z" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="3" y="4" width="18" height="12" rx="2.5" />
                  <path d="M8 20h8M12 16v4" />
                </svg>
              )}
            </span>
            <span className="theme-option-label">{t(option.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}
