import type { ISaveLoadAdapter, TvChartData } from '../chart';
import type { DataStore } from './data-store';
import { pack, unpackStored } from './stored-form';
import { fingerprint, mergeDrawings, type StoredDrawing } from './merge-drawings';

/** The drawings of a layout by market. A market whose last drawing was deleted has an empty list. */
type Drawings = Map<string, StoredDrawing[]>;

const LAYOUTS = 'layout/';
const layoutKey = (id: string) => `${LAYOUTS}${id}`;
const drawingsPrefix = (id: string) => `${layoutKey(id)}/drawings/`;
/** A market such as `HYPE/USDC` has a slash of its own. */
const drawingsKey = (id: string, market: string) => drawingsPrefix(id) + encodeURIComponent(market);

/** Takes the drawings out of a layout, so that each market's can be stored on their own. */
export function splitLayout(layout: TvChartData): { rest: TvChartData; drawings: Drawings } {
  const content = JSON.parse(layout.content);
  const settings = content._tealstreetOriginalSettings ?? {};
  const drawings: Drawings = new Map(Object.entries(settings.marketDrawings ?? {}));
  const shown: StoredDrawing[] = settings.userDrawingState?.drawings ?? [];
  if (shown.length) drawings.set(layout.symbol, shown);
  if (settings.userDrawingState) settings.userDrawingState.drawings = [];
  settings.marketDrawings = {};
  return { rest: { ...layout, content: JSON.stringify(content) }, drawings };
}

/** Puts them back: those of the layout's market where the chart shows them, the others next to them. */
export function joinLayout(rest: TvChartData, drawings: Drawings): TvChartData {
  const content = JSON.parse(rest.content);
  const settings = (content._tealstreetOriginalSettings ??= {});
  const { [rest.symbol]: shown = [], ...others } = Object.fromEntries(drawings);
  settings.userDrawingState = { version: 1, ...settings.userDrawingState, drawings: shown };
  settings.marketDrawings = Object.fromEntries(Object.entries(others).filter(([, list]) => list.length));
  return { ...rest, content: JSON.stringify(content) };
}

/** Returns a layout's content with another interval. */
export function withResolution(content: string, resolution: string): string {
  const layout = JSON.parse(content);
  const main = layout.sources?.find((source: { type: string }) => source.type === 'MainSeries');
  if (main) main.state.interval = resolution;
  return JSON.stringify(layout);
}

/**
 * The saved layouts as one chart sees them. Each chart needs its own, because it remembers what this chart has of a
 * layout: only so can a save tell a drawing that was deleted here from one that was added elsewhere.
 */
export class ChartLayouts implements ISaveLoadAdapter {
  private known = new Map<string, Drawings>();
  private isFirstRead = true;
  private endFirstRead!: () => void;
  /** When the chart has got the layout of the last visit, if it had one. */
  readonly firstRead = new Promise<void>((resolve) => {
    this.endFirstRead = resolve;
  });

  /** The first layout that a chart reads is that of the last visit. The page's own interval counts for it. */
  constructor(
    private store: DataStore,
    private firstResolution: string,
  ) {}

  async saveChart(layout: TvChartData): Promise<string> {
    const id = layout.id ? String(layout.id) : crypto.randomUUID();
    await this.write(id, layout);
    return id;
  }

  async updateChart(chartId: string | number, build: (content: string) => TvChartData): Promise<string> {
    const id = String(chartId);
    const stored = await this.read(id);
    if (!stored) throw new Error('Saved layout no longer exists');
    await this.write(id, build(stored.layout.content));
    return id;
  }

  async getChartContent(chartId: string | number): Promise<string> {
    const id = String(chartId);
    const wasFirst = this.isFirstRead;
    this.isFirstRead = false;
    const stored = await this.read(id).finally(this.endFirstRead);
    if (!stored) return '';
    // The list of layouts reads them too, without giving them to the chart. So a second read says nothing.
    if (!this.known.has(id)) this.known.set(id, stored.drawings);
    return wasFirst ? withResolution(stored.layout.content, this.firstResolution) : stored.layout.content;
  }

  async getAllCharts(): Promise<{ id: string; name: string; symbol: string }[]> {
    const ids = (await this.store.keys(LAYOUTS))
      .map((key) => key.slice(LAYOUTS.length))
      .filter((id) => !id.includes('/'));
    const layouts = await Promise.all(ids.map(async (id) => ({ id, rest: await this.readRest(id) })));
    return layouts.flatMap(({ id, rest }) => (rest ? { id, name: rest.name, symbol: rest.symbol } : []));
  }

  async removeChart(chartId: string | number): Promise<void> {
    const id = String(chartId);
    await this.store.remove(layoutKey(id));
    for (const key of await this.store.keys(drawingsPrefix(id))) await this.store.remove(key);
    this.known.delete(id);
  }

  private async readRest(id: string): Promise<TvChartData | undefined> {
    return unpackStored(await this.store.get(layoutKey(id)));
  }

  private async read(id: string): Promise<{ layout: TvChartData; drawings: Drawings } | undefined> {
    const rest = await this.readRest(id);
    if (!rest) return undefined;
    const prefix = drawingsPrefix(id);
    const entries = (await this.store.keys(prefix)).map(
      async (key): Promise<[string, StoredDrawing[]]> => [
        decodeURIComponent(key.slice(prefix.length)),
        unpackStored<StoredDrawing[]>(await this.store.get(key)) ?? [],
      ],
    );
    const drawings = new Map(await Promise.all(entries));
    return { layout: joinLayout(rest, drawings), drawings };
  }

  /** Writes only what this chart has changed. Of two places that change panes or indicators, the later one wins. */
  private async write(id: string, layout: TvChartData): Promise<void> {
    const { rest, drawings } = splitLayout(layout);
    const known: Drawings = this.known.get(id) ?? new Map();
    this.known.set(id, known);
    await this.store.update(layoutKey(id), (current) => {
      // Fails for a later form, which must not be replaced.
      unpackStored(current);
      return pack({ ...rest, id });
    });
    for (const market of new Set([...known.keys(), ...drawings.keys()])) {
      const base = known.get(market) ?? [];
      const mine = drawings.get(market) ?? [];
      if (fingerprint(base) === fingerprint(mine)) continue;
      let isStored = false;
      await this.store.update(drawingsKey(id, market), (current) => {
        const theirs = unpackStored<StoredDrawing[]>(current) ?? [];
        isStored = fingerprint(theirs) === fingerprint(mine);
        return pack(mergeDrawings(base, mine, theirs));
      });
      // A new name for a layout writes back what is stored, which this chart may not have.
      if (!isStored) known.set(market, mine);
    }
  }
}
