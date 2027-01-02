import { DEFAULT_LAYOUT_NAME, type ISaveLoadAdapter, type TvChartData } from '../chart';
import type { DataStore } from './data-store';
import { fingerprint, mergeDrawings, type StoredDrawing } from './merge-drawings';
import { pack, UnreadableError, unpackStored } from './stored-form';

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

const mainSourceOf = (content: { sources?: { type: string; state: Record<string, unknown> }[] }) =>
  content.sources?.find(({ type }) => type === 'MainSeries');

/** Returns a layout's content with another interval. */
export function withResolution(content: string, resolution: string): string {
  const layout = JSON.parse(content);
  const main = mainSourceOf(layout);
  if (main) main.state.interval = resolution;
  return JSON.stringify(layout);
}

/** A layout's indicators, panes and colors. Not its market, interval and zoom, in which two tabs always differ. */
function lookOf({ name, content }: TvChartData): string {
  const layout = JSON.parse(content);
  const main = mainSourceOf(layout);
  if (main) main.state = { ...main.state, symbol: undefined, interval: undefined };
  const settings = layout._tealstreetOriginalSettings;
  if (settings) for (const field of ['viewport', 'symbol', 'interval']) delete settings[field];
  return fingerprint([name, layout]);
}

/**
 * Each content that a chart gets has a number of its own. The chart keeps properties that it does not know, and so a save
 * brings the number back. Only that tells which content the chart took: the list of layouts reads them too, without
 * giving them to the chart.
 */
const READING = 'hostedReading';
let readings = 0;

function stamp(content: string): { content: string; reading: string } {
  const layout = JSON.parse(content);
  const reading = String(++readings);
  layout.chartProperties = { ...layout.chartProperties, [READING]: reading };
  return { content: JSON.stringify(layout), reading };
}

/** What is stored must not have it: in another tab, the same number is that of something else. */
function takeStamp(layout: TvChartData): { layout: TvChartData; reading: string } {
  const content = JSON.parse(layout.content);
  const reading = content.chartProperties?.[READING] ?? '';
  const settings = content._tealstreetOriginalSettings;
  const preserved = settings?.preservedTvProperties;
  for (const owner of [content, preserved]) {
    if (!owner?.chartProperties) continue;
    delete owner.chartProperties[READING];
    if (!Object.keys(owner.chartProperties).length) delete owner.chartProperties;
  }
  if (preserved && !Object.keys(preserved).length) delete settings.preservedTvProperties;
  return { layout: { ...layout, content: JSON.stringify(content) }, reading };
}

/** What a chart had of a layout when it last read or saved it. */
interface Base {
  look?: string;
  drawings: Drawings;
}

export interface ChartLayoutsOptions {
  /** The name of the chart's place on the page. Its first layout has this as its id, so that two tabs make the same one. */
  place: string;
  /** The first layout that a chart reads is that of the last visit. The page's own interval counts for it. */
  firstResolution: string;
  onNotice?: (notice: string) => void;
}

interface Save {
  id: string;
  rest: TvChartData;
  drawings: Drawings;
  base: Base;
  order: number;
}

/** The saved layouts as one chart sees them. */
export class ChartLayouts implements ISaveLoadAdapter {
  private isFirstRead = true;
  private endFirstRead!: () => void;
  /** When the chart has got the layout of the last visit, if it had one. */
  readonly firstRead = new Promise<void>((resolve) => {
    this.endFirstRead = resolve;
  });
  private hadFirstLayout: boolean | undefined;
  private removed = new Set<string>();
  /** The newest save of each layout, which an older one that takes longer must not undo. */
  private newest = new Map<string, number>();
  private saves = 0;
  /** The id of a layout that is being stored for the first time. */
  private creating?: string;
  /** By the layout and the reading. */
  private bases = new Map<string, Base>();

  constructor(
    private store: DataStore,
    private options: ChartLayoutsOptions,
  ) {
    store.get(layoutKey(options.place)).then(
      (stored) => (this.hadFirstLayout = stored !== null),
      () => (this.hadFirstLayout = true),
    );
  }

  /** The chart is about to take the id of a layout that it has just created. */
  get isCreating(): boolean {
    return this.creating !== undefined;
  }

  async saveChart(layout: TvChartData): Promise<string> {
    const id = layout.id ? String(layout.id) : this.createId(layout.name);
    this.creating = id;
    try {
      await this.write(id, layout);
      this.hadFirstLayout ||= id === this.options.place;
    } finally {
      this.creating = undefined;
    }
    return id;
  }

  async updateChart(chartId: string | number, build: (content: string) => TvChartData): Promise<string> {
    const id = String(chartId);
    const stored = await this.read(id);
    if (!stored && this.removed.has(id)) throw new Error('Saved layout no longer exists');
    await this.write(id, build(stored ? this.give(id, stored) : ''), !stored);
    return id;
  }

  /** For a page or a chart that goes away: what it has is stored when this returns. Returns the id of its layout. */
  saveNow(chartId: string | number | null, layout: TvChartData): string {
    const id = chartId === null ? (this.creating ?? this.createId(layout.name)) : String(chartId);
    const save = this.plan(id, layout);
    for (const { key, change, confirm } of this.changesOf(save)) {
      try {
        this.store.updateNow(key, change);
        confirm();
      } catch {
        // Nobody can be told any more, and the rest has to be stored all the same.
      }
    }
    this.hadFirstLayout ||= id === this.options.place;
    return id;
  }

  async getChartContent(chartId: string | number): Promise<string> {
    const id = String(chartId);
    const wasFirst = this.isFirstRead;
    this.isFirstRead = false;
    try {
      const stored = await this.read(id);
      if (!stored) return '';
      const content = this.give(id, stored);
      return wasFirst ? withResolution(content, this.options.firstResolution) : content;
    } catch (error) {
      if (!(error instanceof UnreadableError)) throw error;
      this.options.onNotice?.(`A saved layout could not be read. It is still stored. ${error.message}`);
      return '';
    } finally {
      this.endFirstRead();
    }
  }

  async getAllCharts(): Promise<{ id: string; name: string; symbol: string }[]> {
    const ids = (await this.store.keys(LAYOUTS))
      .map((key) => key.slice(LAYOUTS.length))
      .filter((id) => !id.includes('/'));
    const layouts = await Promise.all(
      // One that this page cannot read must not hide the others.
      ids.map(async (id) => ({ id, rest: await this.readRest(id).catch(() => undefined) })),
    );
    return layouts.flatMap(({ id, rest }) => (rest ? { id, name: rest.name, symbol: rest.symbol } : []));
  }

  async removeChart(chartId: string | number): Promise<void> {
    const id = String(chartId);
    this.removed.add(id);
    this.newest.delete(id);
    await this.store.remove(layoutKey(id));
    for (const key of await this.store.keys(drawingsPrefix(id))) await this.store.remove(key);
    this.forget(id);
  }

  /**
   * The first layout of a place has the same id in every tab. Otherwise two tabs of a first visit would make two of the
   * same name, and the drawings of one would seem lost. A later one, next to it, gets an id of its own.
   */
  private createId(name: string): string {
    const isFirst = name === DEFAULT_LAYOUT_NAME && this.hadFirstLayout === false;
    return isFirst ? this.options.place : crypto.randomUUID();
  }

  private give(id: string, { layout, drawings }: { layout: TvChartData; drawings: Drawings }): string {
    const { content, reading } = stamp(layout.content);
    this.bases.set(`${id} ${reading}`, { look: lookOf(splitLayout(layout).rest), drawings: new Map(drawings) });
    return content;
  }

  private forget(id: string): void {
    for (const key of this.bases.keys()) if (key.startsWith(`${id} `)) this.bases.delete(key);
  }

  private async readRest(id: string): Promise<TvChartData | undefined> {
    return unpackStored(await this.store.get(layoutKey(id)));
  }

  private async read(id: string): Promise<{ layout: TvChartData; drawings: Drawings } | undefined> {
    const rest = await this.readRest(id);
    if (!rest) return undefined;
    const prefix = drawingsPrefix(id);
    const drawings: Drawings = new Map();
    for (const key of await this.store.keys(prefix)) {
      const market = decodeURIComponent(key.slice(prefix.length));
      try {
        drawings.set(market, unpackStored<StoredDrawing[]>(await this.store.get(key)) ?? []);
      } catch (error) {
        if (!(error instanceof UnreadableError)) throw error;
        this.noticeUnreadable(market, error);
      }
    }
    return { layout: joinLayout(rest, drawings), drawings };
  }

  private noticeUnreadable(market: string, error: UnreadableError): void {
    const name = market.slice(market.indexOf(':') + 1);
    this.options.onNotice?.(`The drawings on ${name} could not be read. They are still stored. ${error.message}`);
  }

  private plan(id: string, layout: TvChartData): Save {
    const { layout: unstamped, reading } = takeStamp(layout);
    const key = `${id} ${reading}`;
    const base = this.bases.get(key) ?? { drawings: new Map() };
    this.bases.set(key, base);
    const order = ++this.saves;
    this.newest.set(id, order);
    return { id, ...splitLayout(unstamped), base, order };
  }

  /** Only what this chart has changed. Of two tabs that both change panes or indicators, the later one wins. */
  private changesOf({ id, rest, drawings, base, order }: Save, onGone?: () => void) {
    const isOld = () => this.newest.get(id) !== order;
    const look = lookOf(rest);
    const layoutChange = {
      key: layoutKey(id),
      change(current: string | null): string {
        // Fails for what this page cannot read, which must not be replaced.
        const theirs = unpackStored<TvChartData>(current);
        if (current === null || !theirs) onGone?.();
        else if (isOld() || (look === base.look && look !== lookOf(theirs))) return current;
        return pack({ ...rest, id });
      },
      confirm() {
        if (!isOld()) base.look = look;
      },
    };
    const markets = [...new Set([...base.drawings.keys(), ...drawings.keys()])];
    const drawingChanges = markets.flatMap((market) => {
      const before = base.drawings.get(market) ?? [];
      const mine = drawings.get(market) ?? [];
      if (fingerprint(before) === fingerprint(mine)) return [];
      return {
        key: drawingsKey(id, market),
        change(current: string | null): string {
          const theirs = unpackStored<StoredDrawing[]>(current) ?? [];
          return current !== null && isOld() ? current : pack(mergeDrawings(before, mine, theirs));
        },
        confirm() {
          if (!isOld()) base.drawings.set(market, mine);
        },
      };
    });
    return [layoutChange, ...drawingChanges];
  }

  /**
   * A part that fails must not stop the others, and comes again with the next save. If the layout was deleted in another
   * tab, all of it is stored once more: what somebody draws here counts more than that.
   */
  private async write(id: string, layout: TvChartData, isGone = false): Promise<void> {
    this.removed.delete(id);
    const save = this.plan(id, layout);
    if (isGone) save.base.drawings.clear();
    let isNews = isGone;
    const isNew = this.creating === id;
    const onGone = () => {
      if (isNew) return;
      isNews = true;
      save.base.drawings.clear();
    };
    let failure: unknown;
    const apply = async ({ key, change, confirm }: ReturnType<ChartLayouts['changesOf']>[number]) => {
      try {
        await this.store.update(key, change);
        confirm();
      } catch (error) {
        failure ??= error;
      }
    };
    await apply(this.changesOf(save, onGone)[0]);
    // Planned anew, because the layout could turn out to be gone.
    for (const change of this.changesOf(save).slice(1)) await apply(change);
    if (isNews)
      this.options.onNotice?.(`"${layout.name}" was deleted in another tab. What is on this chart is saved again.`);
    if (failure) throw failure;
  }
}
