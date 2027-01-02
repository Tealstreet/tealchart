import type { ISaveLoadAdapter } from '../chart';

/** Returns the content of a saved layout with another interval. What cannot be read stays as it is. */
export function withResolution(content: string, resolution: string): string {
  try {
    const layout = JSON.parse(content);
    const main = layout.sources.find((source: { type: string }) => source.type === 'MainSeries');
    main.state.interval = resolution;
    return JSON.stringify(layout);
  } catch {
    return content;
  }
}

/**
 * The layouts as one chart sees them. The first one it reads is that of the last visit, and the page's interval counts for it.
 * All charts share `layouts` itself, which does one change after the other.
 */
export function layoutsForChart(layouts: ISaveLoadAdapter, firstResolution: string): ISaveLoadAdapter {
  let isFirst = true;
  return {
    saveChart: (data) => layouts.saveChart(data),
    updateChart: layouts.updateChart && ((id, build) => layouts.updateChart!(id, build)),
    getAllCharts: () => layouts.getAllCharts(),
    removeChart: (id) => layouts.removeChart(id),
    async getChartContent(id) {
      const wasFirst = isFirst;
      isFirst = false;
      const content = await layouts.getChartContent(id);
      return wasFirst ? withResolution(content, firstResolution) : content;
    },
  };
}
