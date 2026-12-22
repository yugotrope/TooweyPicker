import type { ThemeMode } from './cspBridge';

export function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  // Set in the HTML so the window is never white before the stylesheet loads.
  document.documentElement.style.removeProperty('background');
}
