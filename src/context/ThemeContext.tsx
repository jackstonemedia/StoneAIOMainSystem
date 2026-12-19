import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';

// Exactly three themes (Jack, 2026-12-18): Graphite Silver dark + light
// (slate/graphite variant 2) and the unchanged Inbox Dark.
export type ThemeName = 'graphite-dark' | 'graphite-light' | 'inbox-dark';

interface ThemeContextType {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  themes: { id: ThemeName; name: string; preview: { bg: string; surface: string; primary: string; accent: string } }[];
}

export const THEMES: ThemeContextType['themes'] = [
  { id: 'graphite-dark',  name: 'Graphite Silver Dark',  preview: { bg: '#191B1F', surface: '#22252A', primary: '#E8EAED', accent: '#383D45' } },
  { id: 'graphite-light', name: 'Graphite Silver Light', preview: { bg: '#F1F2F4', surface: '#FFFFFF', primary: '#2B2F36', accent: '#D8DCE1' } },
  { id: 'inbox-dark',     name: 'Inbox Dark',            preview: { bg: '#1B1D22', surface: '#16191D', primary: '#28364D', accent: '#2C3036' } },
];

const THEME_KEY = 'stone-aio-theme';
export const DEFAULT_THEME: ThemeName = 'graphite-dark';

// Migrate pre-2026-12-18 stored values: light/default -> graphite light,
// navy dark -> graphite dark, inbox-dark unchanged, anything else -> default.
export function migrateTheme(value: string | null): ThemeName {
  switch (value) {
    case 'graphite-dark':
    case 'graphite-light':
    case 'inbox-dark':
      return value;
    case 'light':
    case 'default':
      return 'graphite-light';
    case 'dark':
      return 'graphite-dark';
    default:
      return DEFAULT_THEME;
  }
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(() => {
    try {
      return migrateTheme(localStorage.getItem(THEME_KEY));
    } catch {
      return DEFAULT_THEME;
    }
  });

  const setTheme = (newTheme: ThemeName) => {
    setThemeState(newTheme);
    try { localStorage.setItem(THEME_KEY, newTheme); } catch { /* ignore — best-effort */ }
  };

  // Persist migrations so stored value always names a current theme.
  useEffect(() => {
    try {
      if (localStorage.getItem(THEME_KEY) !== theme) localStorage.setItem(THEME_KEY, theme);
    } catch { /* ignore — best-effort */ }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    THEMES.forEach(t => root.classList.remove(`theme-${t.id}`));
    root.classList.remove('theme-light', 'theme-dark', 'theme-default', 'dark');
    root.classList.add(`theme-${theme}`);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, themes: THEMES }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
