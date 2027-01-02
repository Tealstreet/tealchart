/** A chart with drawings and indicators as a shared session sees it, without a renderer or scripts. */
import type { SharedSessionEvent, SharedSessionOptions } from '../collab/SharedDrawingSession';
import type { UserDrawing } from '../drawings/types';
import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { IndicatorInstance } from '../state/chartState';
import type { FakeConnection } from './fakeSharedRoom';

import { SharedDrawingSession } from '../collab/SharedDrawingSession';
import { DEFAULT_USER_DRAWING_STYLE } from '../drawings/types';
import { getIndicatorById } from '../indicators/builtinIndicators';

export const lineOn = (id: string, paneId = 'main', price = 100): UserDrawing => ({
  id,
  kind: 'horizontalLine',
  paneId,
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: DEFAULT_USER_DRAWING_STYLE,
  price,
});

export const indicatorOf = (builtinId: string, id: string, extra: Partial<IndicatorInstance> = {}): IndicatorInstance => ({
  id,
  name: builtinId.toUpperCase(),
  builtinId,
  inputs: {},
  isVisible: true,
  createdAt: 1,
  ...(getIndicatorById(builtinId)?.overlay ? {} : { paneId: `pane:${id}` }),
  ...extra,
});

export class IndicatorChart {
  drawings: readonly UserDrawing[];
  indicators: readonly IndicatorInstance[];
  ownChanges = 0;
  /** Drawings under the user's hand. */
  held: string[] = [];
  readonly events: SharedSessionEvent[] = [];
  readonly session: SharedDrawingSession;

  constructor(
    readonly connection: FakeConnection,
    own: {
      drawings?: UserDrawing[];
      indicators?: IndicatorInstance[];
      custom?: BuiltinIndicator[];
      copies?: boolean;
      /** Built-in ones this chart cannot draw. */
      lacks?: string[];
    } = {},
    options: Partial<SharedSessionOptions> = {},
  ) {
    this.drawings = own.drawings ?? [];
    this.indicators = own.indicators ?? [];
    this.session = new SharedDrawingSession(
      {
        getMarket: () => 'TEST:BTCUSDT',
        getDrawings: () => this.drawings,
        getHeldDrawingIds: () => this.held,
        getSelectedDrawingIds: () => [],
        showDrawings: (drawings) => {
          this.drawings = drawings;
          this.session.handleChartChange();
        },
        onActiveChange: () => {},
        onOwnDrawingsChange: () => {},
        onViewOnlyChange: () => {},
        onUndoChange: () => {},
        getUnfinishedDrawing: () => null,
        showUnfinishedDrawings: () => {},
        indicators: {
          // The native chart makes new objects each time it is asked.
          getIndicators: () => (own.copies ? structuredClone(this.indicators) : this.indicators),
          showIndicators: (indicators) => {
            this.indicators = indicators;
            // A chart reports in a later task what it was given too.
            queueMicrotask(() => this.session.handleIndicatorChange());
          },
          findIndicator: (id) =>
            own.lacks?.includes(id)
              ? undefined
              : (getIndicatorById(id) ?? own.custom?.find((indicator) => indicator.id === id)),
          onOwnIndicatorsChange: () => this.ownChanges++,
        },
      },
      { transport: connection, onEvent: (event) => this.events.push(event), indicators: {}, ...options },
    ).connect();
  }

  draw(drawings: readonly UserDrawing[]): void {
    this.drawings = drawings;
    this.session.handleChartChange();
  }
  setIndicators(indicators: readonly IndicatorInstance[]): void {
    this.indicators = indicators;
    this.session.handleIndicatorChange();
  }
  add(indicator: IndicatorInstance): void {
    this.setIndicators([...this.indicators, indicator]);
  }
  edit(id: string, edit: Partial<IndicatorInstance>): void {
    this.setIndicators(this.indicators.map((indicator) => (indicator.id === id ? { ...indicator, ...edit } : indicator)));
  }
  remove(id: string): void {
    this.setIndicators(this.indicators.filter((indicator) => indicator.id !== id));
  }
  get(id: string): IndicatorInstance | undefined {
    return this.indicators.find((indicator) => indicator.id === id);
  }
  get ids(): string[] {
    return this.indicators.map(({ id }) => id);
  }
  get drawingIds(): string[] {
    return this.drawings.map(({ id }) => id);
  }
}
