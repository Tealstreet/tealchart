/**
 * Marks a DOM control inside the chart container. It takes its own events, so a press that starts on
 * it is never the plot's (the hit-testing rule in the package CLAUDE.md).
 */
export const CHART_CHROME_ATTR = 'data-tealchart-chrome';

export function isChartChromeTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${CHART_CHROME_ATTR}]`) !== null;
}
