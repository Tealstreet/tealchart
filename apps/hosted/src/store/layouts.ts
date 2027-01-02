import { StorageSaveLoadAdapter, type TealchartKeyValueStorage } from '../chart';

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

/** The chart's layouts. The first one it reads is that of the last visit, and the page's interval counts for it. */
export class ChartLayouts extends StorageSaveLoadAdapter {
  constructor(
    store: TealchartKeyValueStorage,
    private firstResolution?: string,
  ) {
    super(store);
  }

  override async getChartContent(id: string | number): Promise<string> {
    const resolution = this.firstResolution;
    this.firstResolution = undefined;
    const content = await super.getChartContent(id);
    return resolution ? withResolution(content, resolution) : content;
  }
}
