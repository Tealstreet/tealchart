/** The colors of the whole site. They belong to the device, not to an account. */
import { pack } from '../store/stored-form';

export type Theme = 'dark' | 'light';

const button = document.getElementById('theme')!;
const listeners = new Set<(theme: Theme) => void>();

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

export function onTheme(listener: (theme: Theme) => void): void {
  listeners.add(listener);
}

function show(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  button.textContent = theme === 'dark' ? 'Light' : 'Dark';
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', theme === 'dark' ? '#16171a' : '#ffffff');
}

show(currentTheme());
button.onclick = () => {
  const theme = currentTheme() === 'dark' ? 'light' : 'dark';
  show(theme);
  for (const listener of listeners) listener(theme);
  try {
    localStorage.setItem('tealchart:theme', pack(theme));
  } catch {
    // The colors then last until the page closes. The chart page tells about a browser that keeps nothing.
  }
};
