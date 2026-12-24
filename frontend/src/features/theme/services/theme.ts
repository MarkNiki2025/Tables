export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'gridly.theme';
const listeners = new Set<() => void>();

const systemPrefersDark = () => window.matchMedia('(prefers-color-scheme: dark)');

function readChosenTheme(): Theme | null {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : null;
}

export function currentTheme(): Theme {
  return readChosenTheme() ?? (systemPrefersDark().matches ? 'dark' : 'light');
}

export function applyTheme(): void {
  const theme = readChosenTheme();
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

export function chooseTheme(theme: Theme): void {
  localStorage.setItem(STORAGE_KEY, theme);
  applyTheme();
  for (const listener of listeners) listener();
}

export function subscribeToTheme(listener: () => void): () => void {
  const system = systemPrefersDark();
  listeners.add(listener);
  system.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    system.removeEventListener('change', listener);
  };
}
