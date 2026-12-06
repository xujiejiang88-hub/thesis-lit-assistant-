import { useI18n } from '../i18n';
import { useTheme } from '../theme';

export function ThemeToggle() {
  const { resolved, toggleTheme } = useTheme();
  const { t } = useI18n();
  const isDark = resolved === 'dark';

  return (
    <button
      type="button"
      className="btn ghost icon-toggle"
      onClick={toggleTheme}
      aria-label={isDark ? t('themeToggleToLight') : t('themeToggleToDark')}
      aria-pressed={isDark}
      title={isDark ? t('themeToggleToLight') : t('themeToggleToDark')}
      data-testid="theme-toggle"
    >
      <span className="toggle-icon" aria-hidden="true">
        {isDark ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M20.2 14.6A8.5 8.5 0 0 1 9.4 3.8a8.5 8.5 0 1 0 10.8 10.8Z" />
          </svg>
        )}
      </span>
      <span>{isDark ? t('themeLightShort') : t('themeDarkShort')}</span>
    </button>
  );
}
