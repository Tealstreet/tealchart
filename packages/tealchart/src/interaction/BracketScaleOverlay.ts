import type { PositionLineRenderData } from '../types';

import Konva from 'konva';

import {
  buildBracketScaleLadder,
  getBracketScaleCountRefusal,
  getOfferedBracketScale,
  resolveBracketScaleGrabbers,
} from './bracketScale';
import { isDragRelease, isLonePress } from './lonePress';

/** A TP/SL released on Scale: a held line at the first price, waiting for a grabber drag. */
export interface PendingBracketScale {
  side: 'tp' | 'sl';
  lineId: string;
  firstPrice: number;
  /** Where the release put the grabbers. */
  anchorX: number;
  symbol: string;
  isLong: boolean;
  /** Set only while a grabber is being dragged. */
  drag: { count: number; price: number; x: number; inPlot: boolean } | null;
}

export interface BracketScalePlotArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface BracketScaleOverlayOptions {
  layer: Konva.Layer;
  container: HTMLElement;
  /** The line's current data; undefined once the position is gone. */
  getPosition: (lineId: string) => PositionLineRenderData | undefined;
  getSymbol: () => string;
  /** The newest bar's close; null before any bar. */
  getMarketPrice: () => number | null;
  /** Null while the main pane is collapsed. */
  getPlotArea: () => BracketScalePlotArea | null;
  priceToY: (price: number) => number;
  yToPrice: (y: number) => number;
  onChange: () => void;
  onCommit: (pending: PendingBracketScale, count: number, secondPrice: number) => void;
  onCursorChange?: (cursor: string) => void;
}

export const BRACKET_SCALE_GRABBER_SPACING = 40;
const GRABBER_HIT_HEIGHT = 44;
const DRAG_THRESHOLD = 5;

/** Web's held Scale line: its grabbers' hit areas and every way it ends. The drawing is `drawBracketScalePreview`. */
export class BracketScaleOverlay {
  private pending: PendingBracketScale | null = null;
  private readonly group = new Konva.Group();
  private readonly hits = new Map<number, Konva.Rect>();
  private dragStart: { x: number; y: number } | null = null;

  constructor(private readonly options: BracketScaleOverlayOptions) {
    options.layer.add(this.group);
    const doc = options.container.ownerDocument;
    doc.addEventListener('keydown', this.handleKeyDown, true);
    doc.addEventListener('pointerdown', this.handleOutsidePress, true);
    for (const type of ['mousedown', 'touchstart']) window.addEventListener(type, this.handleSecondPress, true);
  }

  getPending(): PendingBracketScale | null {
    return this.pending;
  }

  isDragging(): boolean {
    return this.pending?.drag != null;
  }

  isGrabberAt(x: number, y: number): boolean {
    for (const hit of this.hits.values()) {
      if (x >= hit.x() && x <= hit.x() + hit.width() && y >= hit.y() && y <= hit.y() + hit.height()) return true;
    }
    return false;
  }

  start(side: 'tp' | 'sl', lineId: string, price: number, anchorX: number): void {
    this.cancel();
    const position = this.options.getPosition(lineId);
    if (!getOfferedBracketScale(position) || !position?.positionData) return;
    this.pending = {
      side,
      lineId,
      firstPrice: price,
      anchorX,
      symbol: this.options.getSymbol(),
      isLong: position.positionData.isLong,
      drag: null,
    };
    this.options.onChange();
  }

  /** Drops the held line. Never sends anything. */
  cancel(): void {
    if (!this.pending) return;
    // Cleared first: stopDrag fires dragend synchronously, which must find nothing to commit.
    this.pending = null;
    this.clearHits();
    this.options.onCursorChange?.('crosshair');
    this.options.onChange();
  }

  /** Ends a grabber's drag, or its press, unsent. The line stays held. */
  endGrab(): void {
    for (const hit of [...this.hits.values()]) hit.stopDrag();
  }

  /** Re-checks the held line against the current position and moves its grabbers with the chart. */
  sync(): void {
    const pending = this.pending;
    if (!pending) return;
    const position = this.options.getPosition(pending.lineId);
    const config = getOfferedBracketScale(position);
    const area = this.options.getPlotArea();
    if (
      !config ||
      !area ||
      position?.positionData?.isLong !== pending.isLong ||
      this.options.getSymbol() !== pending.symbol
    ) {
      this.cancel();
      return;
    }

    const y = this.options.priceToY(pending.firstPrice);
    const visible = Number.isFinite(y) && y >= area.top && y <= area.bottom;
    for (const { count, centerX } of resolveBracketScaleGrabbers(
      pending.anchorX,
      area.left,
      area.right,
      BRACKET_SCALE_GRABBER_SPACING,
    )) {
      const hit = this.hits.get(count) ?? this.createHit(count);
      if (hit.isDragging()) continue;
      const enabled = getBracketScaleCountRefusal(config, count) === null;
      hit.setAttrs({
        x: centerX - BRACKET_SCALE_GRABBER_SPACING / 2,
        y: y - GRABBER_HIT_HEIGHT / 2,
        visible,
        draggable: enabled,
        tealchartCursor: enabled ? 'grab' : 'not-allowed',
      });
    }
    this.group.moveToTop();
    this.options.layer.batchDraw();
  }

  dispose(): void {
    const doc = this.options.container.ownerDocument;
    doc.removeEventListener('keydown', this.handleKeyDown, true);
    doc.removeEventListener('pointerdown', this.handleOutsidePress, true);
    for (const type of ['mousedown', 'touchstart']) window.removeEventListener(type, this.handleSecondPress, true);
    this.pending = null;
    this.clearHits();
    this.group.destroy();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.cancel();
  };

  private readonly handleOutsidePress = (event: Event): void => {
    if (this.pending && !event.composedPath().includes(this.options.container)) this.cancel();
  };

  /**
   * Capture hears a press before Konva arms its drag, so a grabber armed or dragging here is another
   * press's: it ends unsent and the line stays held.
   */
  private readonly handleSecondPress = (): void => this.endGrab();

  private clearHits(): void {
    for (const hit of this.hits.values()) {
      if (hit.isDragging()) hit.stopDrag();
      hit.destroy();
    }
    this.hits.clear();
    this.dragStart = null;
    this.options.layer.batchDraw();
  }

  private createHit(count: number): Konva.Rect {
    const hit = new Konva.Rect({
      width: BRACKET_SCALE_GRABBER_SPACING,
      height: GRABBER_HIT_HEIGHT,
      fill: 'rgba(0, 0, 0, 0.01)',
    });
    hit.dragDistance(0);
    hit.on('dragstart', ({ evt }) => {
      if (!isLonePress(evt)) {
        hit.stopDrag();
        return;
      }
      const event = hit.getStage()?.getPointerPosition();
      this.dragStart = event ? { ...event } : null;
      this.options.onCursorChange?.('grabbing');
    });
    hit.on('dragmove', () => this.updateDrag(hit, count));
    hit.on('dragend', (event) => this.endDrag(hit, count, event.evt));
    this.hits.set(count, hit);
    this.group.add(hit);
    return hit;
  }

  private updateDrag(hit: Konva.Rect, count: number): void {
    const pending = this.pending;
    const area = this.options.getPlotArea();
    const pointer = hit.getStage()?.getPointerPosition();
    if (!pending || !area || !pointer || !this.dragStart) return;
    if (!pending.drag && Math.hypot(pointer.x - this.dragStart.x, pointer.y - this.dragStart.y) <= DRAG_THRESHOLD) {
      return;
    }
    pending.drag = {
      count,
      price: this.options.yToPrice(pointer.y),
      x: pointer.x,
      inPlot: pointer.y >= area.top && pointer.y <= area.bottom && pointer.x >= area.left && pointer.x <= area.right,
    };
    this.options.onChange();
  }

  private endDrag(hit: Konva.Rect, count: number, event: Event | undefined): void {
    const pending = this.pending;
    if (!pending) return;
    const pointer = hit.getStage()?.getPointerPosition();
    // Dragged back to where it was picked up: the user put it back.
    const returned =
      !isDragRelease(event) ||
      !pointer ||
      !this.dragStart ||
      Math.hypot(pointer.x - this.dragStart.x, pointer.y - this.dragStart.y) <= DRAG_THRESHOLD;
    const drag = returned ? null : pending.drag;
    pending.drag = null;
    this.dragStart = null;
    this.options.onCursorChange?.('crosshair');

    const position = this.options.getPosition(pending.lineId);
    const config = getOfferedBracketScale(position);
    // The price is the one last drawn, so the axis moving under a still pointer changes only its height.
    const area = this.options.getPlotArea();
    const y = drag ? this.options.priceToY(drag.price) : NaN;
    // A press, a release off the plot or a refused range sends nothing and keeps the line for another try.
    if (
      drag?.inPlot &&
      area &&
      y >= area.top &&
      y <= area.bottom &&
      config &&
      !position?.actionState?.isAwaitingCallback &&
      !buildBracketScaleLadder(config, count, pending.firstPrice, drag.price, {
        side: pending.side,
        isLong: pending.isLong,
        price: this.options.getMarketPrice(),
      }).refusal
    ) {
      this.cancel();
      this.options.onCommit(pending, count, drag.price);
      return;
    }
    this.options.onChange();
  }
}
