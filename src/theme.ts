import { useSyncExternalStore } from 'react';

/** Also read by the script in index.html, which sets the theme before the first paint */
const KEY = 'menetrendabra.theme';
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function chosen(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const isDark = () => document.documentElement.dataset.theme === 'dark';

/** The attribute comes first: the diagram and the map read their colours from the stylesheet. */
function apply(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  for (const listener of listeners) listener();
}

system.addEventListener('change', () => {
  if (!chosen()) apply(system.matches);
});

/** Going back to the system's own theme also follows it again. */
export function setDark(dark: boolean) {
  try {
    if (dark === system.matches) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, dark ? 'dark' : 'light');
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
  apply(dark);
}

export function useDark(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, isDark);
}
