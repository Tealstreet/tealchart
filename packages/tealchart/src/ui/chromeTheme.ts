import type { RenderOptions } from '../types';

import { resolveChromeThemeVars } from '../chromeTheme';

export {
  isDarkChromeColor as isDarkColor,
  resolveChartChromeTheme,
  resolveChromeThemeVars,
  withChromeAlpha as withAlpha,
} from '../chromeTheme';

export function applyChromeThemeVars(
  el: HTMLElement,
  renderOptions: Partial<RenderOptions> | undefined,
): void {
  // Scopes the chart's own stylesheet rules (dom.ts), in portaled menus and dialogs too.
  el.classList.add('tealchart-chrome');
  const vars = resolveChromeThemeVars(renderOptions);
  for (const [name, value] of Object.entries(vars)) {
    el.style.setProperty(name, value);
  }
}
