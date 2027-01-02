/** What the site knows about an indicator. The same for those that come with the chart and for those of other authors. */
export interface Indicator {
  /** In the address of its page and in saved layouts, so it must never change. */
  id: string;
  author: { name: string };
  /** Goes up with each change of its source. */
  version: number;
  /** As the chart calls it. */
  name: string;
  /** The full name with its abbreviation, for a page about it. */
  title?: string;
  group: 'Trend' | 'Momentum' | 'Volatility' | 'Volume';
  /** What it shows, in one or two sentences. */
  shows: string;
  /** How people read it. */
  reading: string;
  /** In TealScript. It runs in a worker that reaches neither the page nor a server. */
  source: string;
}

/** A setting, as the source of the indicator declares it. */
export interface Setting {
  name: string;
  /** What it is until somebody changes it. */
  value: string;
  /** Such as "1 or more". */
  range?: string;
}
