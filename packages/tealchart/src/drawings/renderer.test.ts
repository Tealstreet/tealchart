import type { CanvasContext } from '../rendering/CanvasContext';
import type { DrawingCoordinateSpace } from './coordinates';
import type { UserDrawing, UserDrawingState, UserDrawingStyle } from './types';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import {
  clearUserDrawingImageCache,
  primeUserDrawingImageCacheForTest,
  renderUserDrawing,
  renderUserDrawingLayer,
  renderUserDrawings,
} from './renderer';

class RecordingCanvasContext implements CanvasContext {
  fillStyle: string | CanvasGradient | CanvasPattern = '#000';
  strokeStyle: string | CanvasGradient | CanvasPattern = '#000';
  lineWidth = 1;
  font = '12px sans-serif';
  textAlign: CanvasTextAlign = 'left';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  globalAlpha = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  readonly calls: string[] = [];
  private lineDash: number[] = [];
  private _lineDashOffset = 0;
  private readonly stateStack: { globalAlpha: number; lineDash: number[]; lineDashOffset: number }[] = [];

  get lineDashOffset(): number {
    return this._lineDashOffset;
  }

  set lineDashOffset(value: number) {
    this._lineDashOffset = value;
    this.calls.push(`lineDashOffset:${value}`);
  }

  beginPath(): void {
    this.calls.push('beginPath');
  }
  moveTo(x: number, y: number): void {
    this.calls.push(`moveTo:${x},${y}`);
  }
  lineTo(x: number, y: number): void {
    this.calls.push(`lineTo:${x},${y}`);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.calls.push(`quadraticCurveTo:${cpx},${cpy},${x},${y}`);
  }
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void {
    this.calls.push(`bezierCurveTo:${cp1x},${cp1y},${cp2x},${cp2y},${x},${y}`);
  }
  arc(x: number, y: number, radius: number): void {
    this.calls.push(`arc:${x},${y},${radius}:${this.globalAlpha}`);
  }
  rect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`rect:${x},${y},${width},${height}`);
  }
  roundRect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`roundRect:${x},${y},${width},${height}`);
  }
  closePath(): void {
    this.calls.push('closePath');
  }
  fill(): void {
    this.calls.push('fill');
    this.calls.push(`fill:${this.fillStyle}:${this.globalAlpha}`);
  }
  stroke(): void {
    this.calls.push(`stroke:${this.strokeStyle}:${this.lineWidth}:${this.lineDash.join(',')}:${this.globalAlpha}`);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`fillRect:${x},${y},${width},${height}:${this.fillStyle}:${this.globalAlpha}`);
  }
  strokeRect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`strokeRect:${x},${y},${width},${height}:${this.strokeStyle}:${this.globalAlpha}`);
  }
  fillText(text: string, x: number, y: number): void {
    this.calls.push(`fillText:${text}:${x},${y}:${this.fillStyle}:${this.textAlign}:${this.globalAlpha}:${this.font}`);
  }
  drawImage(image: CanvasImageSource, x: number, y: number, width: number, height: number): void {
    const source = (image as { src?: string }).src ?? 'image';
    this.calls.push(`drawImage:${source}:${x},${y},${width},${height}:${this.globalAlpha}`);
  }
  save(): void {
    this.stateStack.push({
      globalAlpha: this.globalAlpha,
      lineDash: [...this.lineDash],
      lineDashOffset: this.lineDashOffset,
    });
    this.calls.push('save');
  }
  restore(): void {
    const previous = this.stateStack.pop();
    if (previous) {
      this.globalAlpha = previous.globalAlpha;
      this.lineDash = previous.lineDash;
      this._lineDashOffset = previous.lineDashOffset;
    }
    this.calls.push('restore');
  }
  clip(): void {
    this.calls.push('clip');
  }
  scale(x: number, y: number): void {
    this.calls.push(`scale:${x},${y}`);
  }
  translate(x: number, y: number): void {
    this.calls.push(`translate:${x},${y}`);
  }
  setLineDash(segments: number[]): void {
    this.lineDash = segments;
    this.calls.push(`setLineDash:${segments.join(',')}`);
  }
  getLineDash(): number[] {
    return this.lineDash;
  }
  measureText(text: string): TextMetrics {
    return { width: text.length * 6 } as TextMetrics;
  }
}

const style: UserDrawingStyle = {
  lineColor: '#f5c542',
  lineWidth: 2,
  lineStyle: 'dashed',
  fillColor: 'rgba(245, 197, 66, 0.12)',
  textColor: '#111',
  fontSize: 12,
};

const space: DrawingCoordinateSpace = {
  viewport: {
    startTime: 0,
    endTime: 100,
    priceMin: 0,
    priceMax: 100,
  },
  pane: {
    id: 'main',
    top: 0,
    height: 100,
    bottom: 100,
    yMin: 0,
    yMax: 100,
  },
  chartLeft: 0,
  chartRight: 100,
};

const base = {
  paneId: 'main',
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style,
};

describe('user drawing renderer', () => {
  afterEach(() => {
    clearChartStoreCache();
    clearUserDrawingImageCache();
    vi.unstubAllGlobals();
  });

  it('renders line drawings through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'line',
      kind: 'trendLine',
      points: [
        { time: 0, price: 50 },
        { time: 100, price: 50 },
      ],
      extend: 'none',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,50');
    expect(ctx.calls).toContain('lineTo:100,50');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders trend angle line and label through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'angle',
      kind: 'trendAngle',
      points: [
        { time: 0, price: 50 },
        { time: 100, price: 100 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,50');
    expect(ctx.calls).toContain('lineTo:100,0');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:26.6°:50,21:#111:center:1:12px sans-serif');
  });

  it('renders arrow line heads through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'arrow',
      kind: 'arrowLine',
      style: { ...style, lineStyle: 'solid' },
      points: [
        { time: 0, price: 50 },
        { time: 100, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,50');
    expect(ctx.calls).toContain('lineTo:100,50');
    expect(ctx.calls.filter((call) => call === 'lineTo:100,50')).toHaveLength(2);
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
  });

  it('renders arrow markers as filled CanvasContext polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'marker',
      kind: 'arrowMarker',
      style: { ...style, fillColor: '#22c55e', lineStyle: 'solid' },
      points: [
        { time: 0, price: 50 },
        { time: 100, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:100,50');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.fillStyle).toBe('#22c55e');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
  });

  it('renders arrow marks as filled CanvasContext polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'mark-up',
      kind: 'arrowMarkUp',
      style: { ...style, fillColor: '#22c55e', lineStyle: 'solid' },
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:50,50');
    expect(ctx.calls).toContain('lineTo:59,60.8');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.fillStyle).toBe('#22c55e');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
  });

  it('renders horizontal arrow marks as filled CanvasContext polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'mark-left',
      kind: 'arrowMarkLeft',
      style: { ...style, fillColor: '#22c55e', lineStyle: 'solid' },
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:50,50');
    expect(ctx.calls).toContain('lineTo:60.8,59');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.fillStyle).toBe('#22c55e');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
  });

  it('renders horizontal rays from their anchor to the chart right edge', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'horizontal-ray',
      kind: 'horizontalRay',
      point: { time: 30, price: 70 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:30,30');
    expect(ctx.calls).toContain('lineTo:100,30');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders rays extended from the first anchor through the second anchor', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'ray',
      kind: 'ray',
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:100,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders vertical lines across pane bounds', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'vertical-line',
      kind: 'verticalLine',
      time: 30,
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:30,0');
    expect(ctx.calls).toContain('lineTo:30,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders cross lines through the anchor across chart and pane bounds', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'cross-line',
      kind: 'crossLine',
      point: { time: 30, price: 70 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,30');
    expect(ctx.calls).toContain('lineTo:100,30');
    expect(ctx.calls).toContain('moveTo:30,0');
    expect(ctx.calls).toContain('lineTo:30,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders circles through CanvasContext arcs', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'circle',
      kind: 'circle',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('arc:50,50,40:1');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders ellipses through CanvasContext transforms', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'ellipse',
      kind: 'ellipse',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 30 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('save');
    expect(ctx.calls).toContain('translate:50,40');
    expect(ctx.calls).toContain('scale:40,30');
    expect(ctx.calls).toContain('arc:0,0,1:1');
    expect(ctx.calls).toContain('restore');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders extended lines to chart bounds through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'extended',
      kind: 'extendedLine',
      points: [
        { time: 25, price: 50 },
        { time: 75, price: 25 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,37.5');
    expect(ctx.calls).toContain('lineTo:100,87.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders info lines with shared measurement labels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'info',
      kind: 'infoLine',
      points: [
        { time: 10_000, price: 50 },
        { time: 70_000, price: 75 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 50, high: 55, low: 45, close: 52, volume: 100 },
        { time: 40_000, open: 60, high: 65, low: 55, close: 62, volume: 100 },
        { time: 70_000, open: 75, high: 80, low: 70, close: 77, volume: 100 },
        { time: 90_000, open: 80, high: 85, low: 75, close: 82, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:70,25');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:+25.00 (+50.00%) / 3 bars, 1 minute:40,33.5:#111:center:1:12px sans-serif');
  });

  it('signs an info line drawn right to left, bar count included (TEAL-855)', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'info-back',
      kind: 'infoLine',
      points: [
        { time: 70_000, price: 75 },
        { time: 10_000, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 50, high: 55, low: 45, close: 52, volume: 100 },
        { time: 40_000, open: 60, high: 65, low: 55, close: 62, volume: 100 },
        { time: 70_000, open: 75, high: 80, low: 70, close: 77, volume: 100 },
        { time: 90_000, open: 80, high: 85, low: 75, close: 82, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:-25.00 (-33.33%) / -3 bars, 1 minute:40,33.5:#111:center:1:12px sans-serif');
  });

  it('renders vertical extended lines to pane bounds through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'extended',
      kind: 'extendedLine',
      points: [
        { time: 50, price: 25 },
        { time: 50, price: 75 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:50,0');
    expect(ctx.calls).toContain('lineTo:50,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('clips drawings to the pane chart area', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'ray',
      kind: 'ray',
      points: [
        { time: 50, price: 50 },
        { time: 100, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.slice(0, 4)).toEqual(['save', 'beginPath', 'rect:0,0,100,100', 'clip']);
  });

  it('renders filled rectangles', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'rect',
      kind: 'rectangle',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,80:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,80,80:#f5c542:1');
  });

  it('renders image annotations as placeholder frames', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'image',
      kind: 'image',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
      src: 'https://example.test/chart.png',
      alt: 'Chart snapshot',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,80:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,80,80:#f5c542:1');
    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:90,90');
    expect(ctx.calls).toContain('moveTo:90,10');
    expect(ctx.calls).toContain('lineTo:10,90');
    expect(ctx.calls).toContain('fillText:Chart snapshot:50,50:#111:center:1:12px sans-serif');
  });

  it('renders loaded image annotations through CanvasContext drawImage', () => {
    const ctx = new RecordingCanvasContext();
    const src = 'https://example.test/chart.png';
    const drawing: UserDrawing = {
      ...base,
      id: 'image',
      kind: 'image',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
      src,
      alt: 'Chart snapshot',
    };
    primeUserDrawingImageCacheForTest(src, { src } as unknown as CanvasImageSource);

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('drawImage:https://example.test/chart.png:10,10,80,80:1');
    expect(ctx.calls).toContain('strokeRect:10,10,80,80:#f5c542:1');
    expect(ctx.calls).not.toContain('fillText:Chart snapshot:50,50:#111:center:1:12px sans-serif');
  });

  it('requests a redraw when a pending image annotation finishes loading', () => {
    const ctx = new RecordingCanvasContext();
    const src = 'https://example.test/chart.png';
    const createdImages: Array<{ src: string; onload: (() => void) | null; onerror: (() => void) | null }> = [];
    const onImageLoad = vi.fn();
    const drawing: UserDrawing = {
      ...base,
      id: 'image',
      kind: 'image',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
      src,
      alt: 'Chart snapshot',
    };

    vi.stubGlobal(
      'Image',
      class {
        src = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        constructor() {
          createdImages.push(this);
        }
      },
    );

    renderUserDrawing(ctx, drawing, space, { onImageLoad });
    createdImages[0]?.onload?.();

    expect(ctx.calls).toContain('fillText:Chart snapshot:50,50:#111:center:1:12px sans-serif');
    expect(onImageLoad).toHaveBeenCalledOnce();
  });

  it('renders price ranges with a centered delta label', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'range',
      kind: 'priceRange',
      points: [
        { time: 10, price: 70 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,80,20:#f5c542:1');
    expect(ctx.calls).toContain('fillText:+20.00 (+28.57%):50,20:#111:center:1:12px sans-serif');
  });

  it.each([
    ['priceRange', 2, ['+0.00005 (+50.00%)']],
    ['datePriceRange', 2, ['+0.00005 (+50.00%)']],
    ['infoLine', 2, ['+0.00005 (+50.00%) /']],
    ['forecast', 2, ['Source 0.00010', 'Target 0.00015', '+0.00005 (+50.00%) /']],
    ['projection', 3, ['Start 0.00010', 'Pivot 0.00015', 'Target 0.00012', '-0.00003 (-20.00%) /']],
    ['fibRetracement', 2, ['0.5 0.00013', '1 0.00010']],
    ['fibExtension', 2, ['0.00010', '0.00015']],
    ['trendBasedFibExtension', 3, ['0.00012', '0.00017']],
  ] as const)("shows a %s's prices with the market's decimals", (kind, count, labels) => {
    const drawing = {
      ...base,
      id: 'small',
      kind,
      points: [
        { time: 10, price: 0.0001 },
        { time: 50, price: 0.00015 },
        { time: 90, price: 0.00012 },
      ].slice(0, count),
    } as unknown as UserDrawing;
    const texts = (pricePrecision?: number) => {
      const ctx = new RecordingCanvasContext();
      const small = { ...space, pricePrecision, pane: { ...space.pane, yMin: 0, yMax: 0.0002 } };
      renderUserDrawing(ctx, drawing, small);
      return ctx.calls.filter((call) => call.startsWith('fillText:')).join('\n');
    };
    for (const label of labels) expect(texts(0.00001)).toContain(label);
    expect(texts()).not.toContain('0.0001');
  });

  it('renders price range labels at the configured vertical position', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'range',
      kind: 'priceRange',
      style: { ...base.style, measurementLabelPosition: 'top' },
      points: [
        { time: 10, price: 10 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,80:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:+80.00 (+800.00%):50,22:#111:center:1:12px sans-serif');
  });

  it('renders price range labels at the configured horizontal alignment', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'range',
      kind: 'priceRange',
      style: { ...base.style, measurementLabelAlignment: 'right' },
      points: [
        { time: 10, price: 10 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:+80.00 (+800.00%):78,50:#111:right:1:12px sans-serif');
  });

  it('keeps price range geometry visible when generated labels are hidden', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'range',
      kind: 'priceRange',
      style: { ...base.style, labelsVisible: false },
      points: [
        { time: 10, price: 70 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,80,20:#f5c542:1');
    expect(ctx.calls.some((call) => call.startsWith('fillText:+20.00'))).toBe(false);
  });

  it('signs price range labels from the first anchor when anchors run downward', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'range',
      kind: 'priceRange',
      points: [
        { time: 90, price: 90 },
        { time: 10, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:-20.00 (-22.22%):50,20:#111:center:1:12px sans-serif');
  });

  it('renders date ranges with a centered duration label', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-range',
      kind: 'dateRange',
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,0,60,100:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,0,60,100:#f5c542:1');
    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:40,50:#111:center:1:12px sans-serif');
  });

  it('counts a date range drawn right to left back (TEAL-855)', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-range-back',
      kind: 'dateRange',
      points: [
        { time: 70_000, price: 10 },
        { time: 10_000, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:-3 bars, 1 minute:40,50:#111:center:1:12px sans-serif');
  });

  it('renders date range labels at the configured vertical position', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-range',
      kind: 'dateRange',
      style: { ...base.style, measurementLabelPosition: 'bottom' },
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:40,88:#111:center:1:12px sans-serif');
  });

  it('renders date range labels at the configured horizontal alignment', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-range',
      kind: 'dateRange',
      style: { ...base.style, measurementLabelAlignment: 'left' },
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:22,50:#111:left:1:12px sans-serif');
  });

  it('renders date and price ranges with price and duration labels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-price-range',
      kind: 'datePriceRange',
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,10,60,80:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,60,80:#f5c542:1');
    expect(ctx.calls).toContain('fillText:-80.00 (-88.89%):40,50:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:40,78:#111:center:1:12px sans-serif');
  });

  it('renders date and price range labels at the configured vertical position', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-price-range',
      kind: 'datePriceRange',
      style: { ...base.style, measurementLabelPosition: 'bottom' },
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:-80.00 (-88.89%):40,66:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:40,78:#111:center:1:12px sans-serif');
  });

  it('renders date and price range labels at the configured horizontal alignment', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'date-price-range',
      kind: 'datePriceRange',
      style: { ...base.style, measurementLabelAlignment: 'left' },
      points: [
        { time: 10_000, price: 90 },
        { time: 70_000, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 90, high: 95, low: 85, close: 92, volume: 100 },
        { time: 40_000, open: 70, high: 75, low: 65, close: 72, volume: 100 },
        { time: 70_000, open: 10, high: 15, low: 5, close: 12, volume: 100 },
        { time: 90_000, open: 20, high: 25, low: 15, close: 22, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('fillText:-80.00 (-88.89%):22,50:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:3 bars, 1 minute:22,78:#111:left:1:12px sans-serif');
  });

  it('renders long position risk and reward boxes through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'long',
      kind: 'longPosition',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 80 },
        { time: 90, price: 40 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,20,80,30:rgba(34, 197, 94, 0.18):1');
    expect(ctx.calls).toContain('fillRect:10,50,80,10:rgba(244, 63, 94, 0.18):1');
    expect(ctx.calls).toContain('strokeRect:10,20,80,30:#22c55e:1');
    expect(ctx.calls).toContain('strokeRect:10,50,80,10:#f43f5e:1');
    expect(ctx.calls).toContain('fillText:Reward +30.00 (+60.00%):50,35:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Risk -10.00 (-20.00%):50,55:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:R:R 3.00:50,38:#111:center:1:12px sans-serif');
  });

  it('paints a position box green only for a gain', () => {
    const paint = (kind: 'longPosition' | 'shortPosition', first: number, second: number) => {
      const ctx = new RecordingCanvasContext();
      renderUserDrawing(ctx, {
        ...base,
        id: 'position',
        kind,
        points: [{ time: 10, price: 50 }, { time: 90, price: first }, { time: 90, price: second }],
      }, space);
      return ctx.calls.filter((call) => /^(fillRect|strokeRect):/.test(call));
    };
    const green = (calls: string[]) => calls.filter((call) => /34, 197, 94|#22c55e/.test(call));

    // Clicked stop first: the same boxes as target first.
    expect(paint('longPosition', 40, 80)).toEqual(paint('longPosition', 80, 40));
    expect(paint('shortPosition', 80, 40)).toEqual(paint('shortPosition', 40, 80));
    // Both levels lose: no green at all.
    expect(green(paint('longPosition', 40, 30))).toEqual([]);
    expect(green(paint('shortPosition', 70, 80))).toEqual([]);
    expect(green(paint('longPosition', 80, 40))).toHaveLength(2);
  });

  it('renders compact risk reward position stats through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'long',
      kind: 'longPosition',
      style: { ...style, riskRewardStatsMode: 'compact' },
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 80 },
        { time: 90, price: 40 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:+30.00 (+60.00%):50,35:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:-10.00 (-20.00%):50,55:#111:center:1:12px sans-serif');
    expect(ctx.calls).not.toContain('fillText:Reward +30.00 (+60.00%):50,35:#111:center:1:12px sans-serif');
    expect(ctx.calls).not.toContain('fillText:Risk -10.00 (-20.00%):50,55:#111:center:1:12px sans-serif');
  });

  it('renders risk reward position labels at the configured horizontal alignment', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'long',
      kind: 'longPosition',
      style: { ...style, riskRewardLabelAlignment: 'right' },
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 80 },
        { time: 90, price: 40 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:Reward +30.00 (+60.00%):78,35:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Risk -10.00 (-20.00%):78,55:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:R:R 3.00:78,38:#111:right:1:12px sans-serif');
  });

  it('renders forecast projection lines and labels through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'forecast',
      kind: 'forecast',
      points: [
        { time: 10_000, price: 50 },
        { time: 70_000, price: 75 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 50, high: 55, low: 45, close: 52, volume: 100 },
        { time: 40_000, open: 60, high: 65, low: 55, close: 62, volume: 100 },
        { time: 70_000, open: 75, high: 80, low: 70, close: 77, volume: 100 },
        { time: 90_000, open: 80, high: 85, low: 75, close: 82, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:70,25');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:Source 50.00:14,46:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Target 75.00:66,21:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:+25.00 (+50.00%) / 3 bars, 1 minute:40,33.5:#111:center:1:12px sans-serif');
  });

  it('renders projection paths and labels through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'projection',
      kind: 'projection',
      points: [
        { time: 10_000, price: 50 },
        { time: 40_000, price: 60 },
        { time: 70_000, price: 75 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      viewport: { ...space.viewport, startTime: 0, endTime: 100_000 },
      bars: [
        { time: 10_000, open: 50, high: 55, low: 45, close: 52, volume: 100 },
        { time: 40_000, open: 60, high: 65, low: 55, close: 62, volume: 100 },
        { time: 70_000, open: 75, high: 80, low: 70, close: 77, volume: 100 },
        { time: 90_000, open: 80, high: 85, low: 75, close: 82, volume: 100 },
      ],
    });

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:40,40');
    expect(ctx.calls).toContain('lineTo:70,25');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls.indexOf('fill:rgba(245, 197, 66, 0.12):1')).toBeLessThan(
      ctx.calls.indexOf('stroke:#f5c542:2:6,4:1'),
    );
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.fillStyle).toBe('#111');
    expect(ctx.calls).toContain('fillText:Start 50.00:14,46:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Pivot 60.00:44,36:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Target 75.00:66,21:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:+15.00 (+25.00%) / 2 bars, 30 seconds:55,28.5:#111:center:1:12px sans-serif');
  });

  it('renders sectors as filled projection wedges through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'sector',
      kind: 'sector',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 90, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('arc:10,50,80:1');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('lineTo:84.90633420552356,21.910124672928667');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders bars pattern candles through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'bars',
      kind: 'barsPattern',
      style: { ...base.style, barsPatternUpColor: '#38bdf8', barsPatternDownColor: '#f97316' },
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 50 },
        { time: 40, price: 50 },
      ],
      bars: [
        { time: 10, open: 50, high: 60, low: 49, close: 52 },
        { time: 20, open: 53, high: 58, low: 51, close: 52 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:40,42');
    expect(ctx.calls).toContain('lineTo:40,53');
    expect(ctx.calls).toContain('fillRect:36.5,50,7,2:#38bdf8:1');
    expect(ctx.calls).toContain('strokeRect:36.5,50,7,2:#f5c542:1');
    expect(ctx.calls).toContain('fillRect:46.5,49,7,1:#f97316:1');
  });

  it('renders bars pattern line mode through CanvasContext', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'bars',
      kind: 'barsPattern',
      style: { ...base.style, barsPatternDisplayMode: 'line', lineStyle: 'dashed' },
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 50 },
        { time: 40, price: 50 },
      ],
      bars: [
        { time: 10, open: 50, high: 60, low: 49, close: 52 },
        { time: 20, open: 52, high: 58, low: 51, close: 53 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:40,50');
    expect(ctx.calls).toContain('lineTo:50,49');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls.some((call) => call.startsWith('fillRect:'))).toBe(false);
  });

  it('renders Fibonacci retracement levels with labels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib',
      kind: 'fibRetracement',
      points: [
        { time: 10, price: 20 },
        { time: 90, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,80');
    expect(ctx.calls).toContain('lineTo:90,80');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('moveTo:10,20');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls.filter((call) => call === 'stroke:#f5c542:2:6,4:1')).toHaveLength(9);
    // 0 is the end of the move, 1 its start.
    expect(ctx.calls).toContain('fillText:0 80.00:14,18:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:0.5 50.00:14,48:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1 20.00:14,78:#111:left:1:12px sans-serif');
    expect(ctx.calls.some((call) => call.startsWith('fillText:0.618 42.92:'))).toBe(true);
  });

  it('renders Fibonacci extension levels with labels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-ext',
      kind: 'fibExtension',
      points: [
        { time: 10, price: 20 },
        { time: 90, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,80');
    expect(ctx.calls).toContain('lineTo:90,80');
    expect(ctx.calls).toContain('moveTo:10,20');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls.filter((call) => call === 'stroke:#f5c542:2:6,4:1')).toHaveLength(9);
    expect(ctx.calls.some((call) => call.startsWith('fillText:1.272 96.32:14,1.'))).toBe(true);
    expect(ctx.calls).toContain('fillText:2.000 140.00:14,-42:#111:left:1:12px sans-serif');
  });

  it('renders trend-based Fibonacci extension levels with labels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'trend-fib-ext',
      kind: 'trendBasedFibExtension',
      points: [
        { time: 10, price: 20 },
        { time: 50, price: 80 },
        { time: 90, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('moveTo:10,-10');
    expect(ctx.calls).toContain('lineTo:90,-10');
    expect(ctx.calls.filter((call) => call === 'stroke:#f5c542:2:6,4:1')).toHaveLength(9);
    expect(ctx.calls).toContain('fillText:0 50.00:14,48:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1 110.00:14,-12:#111:left:1:12px sans-serif');
  });

  it('renders path drawings as stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'path',
      kind: 'path',
      points: [
        { time: 10, price: 90 },
        { time: 50, price: 50 },
        { time: 90, price: 90 },
        { time: 95, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('lineTo:95,20');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders pressure-aware path drawings as variable-width stroke segments', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'path',
      kind: 'path',
      style: { ...base.style, lineWidth: 8, lineStyle: 'solid' },
      points: [
        { time: 10, price: 90, pressure: 0 },
        { time: 50, price: 50, pressure: 0 },
        { time: 90, price: 90, pressure: 1 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('moveTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
    expect(ctx.calls).toContain('stroke:#f5c542:5::1');
    expect(ctx.calls).not.toContain('stroke:#f5c542:8::1');
  });

  it('renders dashed pressure-aware path drawings with continuous dash phase offsets', () => {
    const ctx = new RecordingCanvasContext();
    ctx.lineDashOffset = 3;
    const drawing: UserDrawing = {
      ...base,
      id: 'path',
      kind: 'path',
      style: { ...base.style, lineWidth: 8, lineStyle: 'dashed' },
      points: [
        { time: 10, price: 90, pressure: 0 },
        { time: 50, price: 50, pressure: 0 },
        { time: 90, price: 90, pressure: 1 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('moveTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('lineDashOffset:0');
    expect(ctx.calls).toContain(`lineDashOffset:${Math.hypot(40, -40)}`);
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('stroke:#f5c542:5:6,4:1');
    expect(ctx.lineDashOffset).toBe(3);
  });

  it('renders highlighter drawings as stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'highlighter',
      kind: 'highlighter',
      points: [
        { time: 10, price: 90 },
        { time: 50, price: 50 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders polyline drawings as stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'polyline',
      kind: 'polyline',
      points: [
        { time: 10, price: 90 },
        { time: 50, price: 50 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).not.toContain('closePath');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders XABCD pattern drawings as labeled stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'xabcd',
      kind: 'xabcdPattern',
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
        { time: 50, price: 90 },
        { time: 70, price: 70 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:30,30');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).not.toContain('closePath');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:X:10,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:A:30,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:50,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:70,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:D:90,4:#111:center:1:12px sans-serif');
  });

  it('renders cypher pattern drawings as labeled stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'cypher',
      kind: 'cypherPattern',
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
        { time: 50, price: 90 },
        { time: 70, price: 70 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:X:10,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:D:90,4:#111:center:1:12px sans-serif');
  });

  it('renders three drives pattern drawings as labeled stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'three-drives',
      kind: 'threeDrivesPattern',
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
        { time: 50, price: 90 },
        { time: 70, price: 70 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:30,30');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).not.toContain('closePath');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:1:10,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:A:30,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:2:50,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:70,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:3:90,4:#111:center:1:12px sans-serif');
  });

  it('renders head and shoulders pattern drawings as labeled paths with necklines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'head-shoulders',
      kind: 'headShouldersPattern',
      points: [
        { time: 10, price: 70 },
        { time: 30, price: 30 },
        { time: 50, price: 90 },
        { time: 70, price: 30 },
        { time: 90, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,30');
    expect(ctx.calls).toContain('lineTo:30,70');
    expect(ctx.calls).toContain('lineTo:50,10');
    expect(ctx.calls).toContain('lineTo:70,70');
    expect(ctx.calls).toContain('lineTo:90,30');
    expect(ctx.calls).toContain('moveTo:30,70');
    expect(ctx.calls).toContain('lineTo:70,70');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:LS:10,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:N1:30,64:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:H:50,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:N2:70,64:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:RS:90,24:#111:center:1:12px sans-serif');
  });

  it('renders Elliott impulse wave drawings as labeled paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'elliott-impulse',
      kind: 'elliottImpulseWave',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 30 },
        { time: 50, price: 70 },
        { time: 70, price: 40 },
        { time: 90, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:30,70');
    expect(ctx.calls).toContain('lineTo:50,30');
    expect(ctx.calls).toContain('lineTo:70,60');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:1:10,44:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:2:30,64:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:3:50,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:4:70,54:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:5:90,14:#111:center:1:12px sans-serif');
  });

  it('renders Elliott corrective wave drawings as labeled paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'elliott-corrective',
      kind: 'elliottCorrectiveWave',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 30 },
        { time: 50, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:30,70');
    expect(ctx.calls).toContain('lineTo:50,30');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:A:10,44:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:30,64:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:50,24:#111:center:1:12px sans-serif');
  });

  it('renders Elliott double combo wave drawings as labeled paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'elliott-double-combo',
      kind: 'elliottDoubleComboWave',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 30 },
        { time: 50, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:30,70');
    expect(ctx.calls).toContain('lineTo:50,30');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:W:10,44:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:X:30,64:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Y:50,24:#111:center:1:12px sans-serif');
  });

  it('renders Elliott triangle wave drawings as labeled paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'elliott-triangle',
      kind: 'elliottTriangleWave',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 70 },
        { time: 50, price: 40 },
        { time: 70, price: 60 },
        { time: 90, price: 45 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:30,30');
    expect(ctx.calls).toContain('lineTo:50,60');
    expect(ctx.calls).toContain('lineTo:70,40');
    expect(ctx.calls).toContain('lineTo:90,55.00000000000001');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:A:10,44:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:30,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:50,54:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:D:70,34:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:E:90,49.00000000000001:#111:center:1:12px sans-serif');
  });

  it('renders Elliott triple combo wave drawings as labeled paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'elliott-triple-combo',
      kind: 'elliottTripleComboWave',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 70 },
        { time: 50, price: 40 },
        { time: 70, price: 60 },
        { time: 90, price: 45 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,55.00000000000001');
    expect(ctx.calls).toContain('fillText:W:10,44:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:Z:90,49.00000000000001:#111:center:1:12px sans-serif');
  });

  it('renders ABCD pattern drawings as labeled stroked polylines', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'abcd',
      kind: 'abcdPattern',
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
        { time: 50, price: 90 },
        { time: 70, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:30,30');
    expect(ctx.calls).toContain('lineTo:70,30');
    expect(ctx.calls).not.toContain('closePath');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:A:10,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:30,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:50,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:D:70,24:#111:center:1:12px sans-serif');
  });

  it('keeps ABCD pattern geometry visible when generated labels are hidden', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'abcd',
      kind: 'abcdPattern',
      style: { ...base.style, labelsVisible: false },
      points: [
        { time: 10, price: 90 },
        { time: 30, price: 70 },
        { time: 50, price: 90 },
        { time: 70, price: 70 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:30,30');
    expect(ctx.calls).toContain('lineTo:70,30');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls.some((call) => call.startsWith('fillText:A'))).toBe(false);
    expect(ctx.calls.some((call) => call.startsWith('fillText:D'))).toBe(false);
  });

  it('renders triangle pattern drawings as filled labeled AC/BD boundaries', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'triangle-pattern',
      kind: 'trianglePattern',
      points: [
        { time: 10, price: 90 },
        { time: 20, price: 20 },
        { time: 50, price: 70 },
        { time: 70, price: 35 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,30');
    expect(ctx.calls).toContain('lineTo:70,65');
    expect(ctx.calls).toContain('lineTo:20,80');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,30');
    expect(ctx.calls).toContain('moveTo:20,80');
    expect(ctx.calls).toContain('lineTo:70,65');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:A:10,4:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:20,74:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:C:50,24:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:D:70,59:#111:center:1:12px sans-serif');
  });

  it('renders curve drawings as stroked quadratic curves', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'curve',
      kind: 'curve',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 80 },
        { time: 90, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('quadraticCurveTo:50,20,90,50');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders double curve drawings as stroked cubic Bezier curves', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'double-curve',
      kind: 'doubleCurve',
      points: [
        { time: 10, price: 50 },
        { time: 30, price: 80 },
        { time: 70, price: 20 },
        { time: 90, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('bezierCurveTo:30,20,70,80,90,50');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders arc drawings as stroked circular arcs', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'arc',
      kind: 'arc',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 80 },
        { time: 90, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.some((call) => call.startsWith('arc:50,61.666'))).toBe(true);
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders triangle drawings as filled closed polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'triangle',
      kind: 'triangle',
      points: [
        { time: 10, price: 90 },
        { time: 50, price: 50 },
        { time: 90, price: 90 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,10');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:90,10');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders parallel channels as filled closed polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'channel',
      kind: 'parallelChannel',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 10, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('lineTo:10,20');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('moveTo:10,35');
    expect(ctx.calls).toContain('lineTo:90,35');
  });

  it('renders pitchforks with filled bands and extra parallel rays', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'pitchfork',
      kind: 'pitchfork',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:100,50');
    expect(ctx.calls).toContain('moveTo:50,20');
    expect(ctx.calls).toContain('lineTo:100,20');
    expect(ctx.calls).toContain('moveTo:50,80');
    expect(ctx.calls).toContain('lineTo:100,80');
    expect(ctx.calls).toContain('moveTo:50,35');
    expect(ctx.calls).toContain('lineTo:100,35');
    expect(ctx.calls).toContain('moveTo:50,65');
    expect(ctx.calls).toContain('lineTo:100,65');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders pitchfork variants with their adjusted median geometry', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'schiff',
      kind: 'schiffPitchfork',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,35');
    expect(ctx.calls).toContain('lineTo:100,68.75');
    expect(ctx.calls).toContain('moveTo:50,20');
    expect(ctx.calls).toContain('lineTo:100,38.75');
    expect(ctx.calls).toContain('moveTo:50,80');
    expect(ctx.calls).toContain('lineTo:100,98.75');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders pitchfans as filled Fibonacci fan bands and rays', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'pitchfan',
      kind: 'pitchfan',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:100,-17.5');
    expect(ctx.calls).toContain('lineTo:100,50');
    expect(ctx.calls).toContain('lineTo:100,117.5');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders fib fans as two-anchor Fibonacci fan rays', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-fan',
      kind: 'fibFan',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:100,50');
    expect(ctx.calls).toContain('lineTo:100,83.75');
    expect(ctx.calls).toContain('lineTo:100,117.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0:96,46:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:0.5:96,79.75:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1:96,113.5:#111:right:1:12px sans-serif');
  });

  it('renders fib speed resistance fans as one-third fan rays', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-speed-fan',
      kind: 'fibSpeedResistanceFan',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:100,72.5');
    expect(ctx.calls).toContain('lineTo:100,95');
    expect(ctx.calls).toContain('fillText:0.333:96,68.5:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:0.667:96,91:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1:96,113.5:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('lineTo:100,117.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders fib speed resistance arcs as one-third arc levels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-speed-arcs',
      kind: 'fibSpeedResistanceArcs',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('arc:10,50,16.666666666666664:1');
    expect(ctx.calls).toContain('arc:10,50,33.33333333333333:1');
    expect(ctx.calls).toContain('arc:10,50,50:1');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls.some((call) => call.startsWith('fillText:0.333:25.'))).toBe(true);
    expect(ctx.calls.some((call) => call.startsWith('fillText:1:57.'))).toBe(true);
  });

  it('renders fib arcs as Fibonacci arc levels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-arcs',
      kind: 'fibArcs',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('arc:10,50,11.799999999999999:1');
    expect(ctx.calls).toContain('arc:10,50,50:1');
    expect(ctx.calls).toContain('arc:10,50,130.9:1');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0.236:10,57.8:#111:center:1:12px sans-serif');
    expect(ctx.calls.some((call) => call.startsWith('fillText:1:10.000000000000004,96:'))).toBe(true);
  });

  it('renders fib circles as concentric Fibonacci rings', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-circles',
      kind: 'fibCircles',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:60,50');
    expect(ctx.calls).toContain('arc:10,50,50:1');
    expect(ctx.calls).toContain('arc:10,50,130.9:1');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:1:60,46:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:2.618:140.9,46:#111:center:1:12px sans-serif');
  });

  it('renders fib wedges as filled Fibonacci arc wedges', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-wedge',
      kind: 'fibWedge',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:60,50');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:50,80');
    expect(ctx.calls).toContain('arc:10,50,50:1');
    expect(ctx.calls).toContain('arc:10,50,130.9:1');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls.some((call) => call.startsWith('fillText:0.236:21.'))).toBe(true);
    expect(ctx.calls.some((call) => call.startsWith('fillText:1:57.'))).toBe(true);
  });

  it('renders fib spirals as Fibonacci growth paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-spiral',
      kind: 'fibSpiral',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:50,50');
    expect(ctx.calls.some((call) => call.startsWith('lineTo:') && call.includes('114.721'))).toBe(true);
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:1:54,46:#111:left:1:12px sans-serif');
  });

  it('renders gann fans as ratio fan rays', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'gann-fan',
      kind: 'gannFan',
      points: [
        { time: 10, price: 50 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:100,58.4375');
    expect(ctx.calls).toContain('lineTo:100,117.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:1/8:96,54.4375:#111:right:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1/1:96,113.5:#111:right:1:12px sans-serif');
  });

  it('renders gann boxes as filled grid and angle boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'gann-box',
      kind: 'gannBox',
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,20,80,60:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('moveTo:50,20');
    expect(ctx.calls).toContain('lineTo:50,80');
    expect(ctx.calls).toContain('lineTo:90,80');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0.5:14,46:#111:left:1:12px sans-serif');
  });

  it('renders gann squares as filled square grid and angle boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'gann-square',
      kind: 'gannSquare',
      points: [
        { time: 10, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,20,60,60:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:70,50');
    expect(ctx.calls).toContain('moveTo:40,20');
    expect(ctx.calls).toContain('lineTo:40,80');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0.5:14,46:#111:left:1:12px sans-serif');
  });

  it('renders fixed gann squares as filled square grid and angle boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'gann-square-fixed',
      kind: 'gannSquareFixed',
      points: [
        { time: 10, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,20,60,60:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:70,50');
    expect(ctx.calls).toContain('moveTo:40,20');
    expect(ctx.calls).toContain('lineTo:40,80');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0.5:14,46:#111:left:1:12px sans-serif');
  });

  it('renders fib channels as filled Fibonacci level channels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-channel',
      kind: 'fibChannel',
      style: { ...base.style, fillColor: 'rgba(245, 197, 66, 0.2)' },
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 10, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0.5:94,31:#111:left:1:12px sans-serif');
  });

  it('renders fib time zones as vertical Fibonacci time levels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'fib-time-zone',
      kind: 'fibTimeZone',
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,0');
    expect(ctx.calls).toContain('lineTo:10,100');
    expect(ctx.calls).toContain('moveTo:20,0');
    expect(ctx.calls).toContain('lineTo:20,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0:10,96:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1:20,96:#111:center:1:12px sans-serif');
  });

  it('renders trend-based fib time as projected vertical Fibonacci time levels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'trend-fib-time',
      kind: 'trendBasedFibTime',
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 50 },
        { time: 30, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:30,0');
    expect(ctx.calls).toContain('lineTo:30,100');
    expect(ctx.calls).toContain('moveTo:40,0');
    expect(ctx.calls).toContain('lineTo:40,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0:30,96:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1:40,96:#111:center:1:12px sans-serif');
  });

  it('renders cyclic lines as repeated vertical time levels', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'cyclic-lines',
      kind: 'cyclicLines',
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 50 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:0,0');
    expect(ctx.calls).toContain('lineTo:0,100');
    expect(ctx.calls).toContain('moveTo:10,0');
    expect(ctx.calls).toContain('lineTo:10,100');
    expect(ctx.calls).toContain('moveTo:20,0');
    expect(ctx.calls).toContain('lineTo:20,100');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0:10,96:#111:center:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:1:20,96:#111:center:1:12px sans-serif');
  });

  it('renders time cycles as repeated vertical boundaries and sampled arcs', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'time-cycles',
      kind: 'timeCycles',
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,0');
    expect(ctx.calls).toContain('lineTo:10,100');
    expect(ctx.calls).toContain('moveTo:20,0');
    expect(ctx.calls).toContain('lineTo:20,100');
    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:15,20');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
    expect(ctx.calls).toContain('fillText:0:15,96:#111:center:1:12px sans-serif');
  });

  it('renders sine lines as sampled wave paths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'sine-line',
      kind: 'sineLine',
      points: [
        { time: 10, price: 50 },
        { time: 20, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('lineTo:10,50');
    expect(ctx.calls).toContain('lineTo:20,20');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders rotated rectangles as filled closed polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'rotated',
      kind: 'rotatedRectangle',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 10, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('lineTo:10,20');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders regression trends as filled closed channel polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'regression',
      kind: 'regressionTrend',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 10, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('lineTo:10,20');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders flat top and bottom drawings as filled closed polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'flat',
      kind: 'flatTopBottom',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 80 },
        { time: 50, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('lineTo:90,80');
    expect(ctx.calls).toContain('lineTo:10,80');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders disjoint channels as filled closed polygons', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'disjoint',
      kind: 'disjointChannel',
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 80 },
        { time: 10, price: 20 },
        { time: 90, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,50');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('lineTo:90,90');
    expect(ctx.calls).toContain('lineTo:10,80');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders anchored VWAP as a stroked cumulative volume-weighted path', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'vwap',
      kind: 'anchoredVwap',
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 98, high: 102, low: 96, close: 99, volume: 10 },
        { time: 50, open: 50, high: 54, low: 48, close: 51, volume: 20 },
        { time: 90, open: 56, high: 60, low: 54, close: 57, volume: 10 },
      ],
    });

    expect(ctx.calls).toContain('moveTo:50,49');
    expect(ctx.calls).toContain('lineTo:90,47');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders fixed range volume profiles as shared volume bins', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'volume-profile',
      kind: 'fixedRangeVolumeProfile',
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,20,80,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,40,40,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,70,20,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,20,80,60:#f5c542:1');
    expect(ctx.calls).toContain('moveTo:10,22.5');
    expect(ctx.calls).toContain('lineTo:90,22.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
    expect(ctx.calls).toContain('moveTo:10,20');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('moveTo:10,45');
    expect(ctx.calls).toContain('lineTo:90,45');
    expect(ctx.calls).toContain('stroke:#f5c542:2:4,3:1');
    expect(ctx.calls.filter((call) => call === 'stroke:#f5c542:2:4,3:1')).toHaveLength(2);
  });

  it('can hide fixed range volume profile guides while preserving bins and bounds', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'volume-profile',
      kind: 'fixedRangeVolumeProfile',
      style: { ...style, volumeProfileGuidesVisible: false },
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,20,80,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,20,80,60:#f5c542:1');
    expect(ctx.calls).not.toContain('moveTo:10,22.5');
    expect(ctx.calls).not.toContain('lineTo:90,22.5');
    expect(ctx.calls).not.toContain('stroke:#f5c542:2::1');
    expect(ctx.calls).not.toContain('stroke:#f5c542:2:4,3:1');
  });

  it('renders fixed range volume profiles with configured row counts', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'volume-profile',
      kind: 'fixedRangeVolumeProfile',
      style: { ...style, volumeProfileRowCount: 6 },
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,20,80,10:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,40,40,10:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,70,20,10:rgba(245, 197, 66, 0.12):1');
  });

  it('renders fixed range volume profile guides with configured value areas', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'volume-profile',
      kind: 'fixedRangeVolumeProfile',
      style: { ...style, volumeProfileValueAreaRatio: 0.5 },
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('moveTo:10,20');
    expect(ctx.calls).toContain('lineTo:90,20');
    expect(ctx.calls).toContain('moveTo:10,25');
    expect(ctx.calls).toContain('lineTo:90,25');
    expect(ctx.calls).not.toContain('lineTo:90,45');
  });

  it('renders fixed range volume profiles with configured profile widths', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'volume-profile',
      kind: 'fixedRangeVolumeProfile',
      style: { ...style, volumeProfileWidthRatio: 0.5 },
      points: [
        { time: 10, price: 80 },
        { time: 90, price: 20 },
      ],
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,20,40,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,40,20,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('lineTo:50,22.5');
    expect(ctx.calls).not.toContain('lineTo:90,22.5');
  });

  it('renders anchored volume profiles as shared volume bins', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'anchored-volume-profile',
      kind: 'anchoredVolumeProfile',
      point: { time: 10, price: 75 },
    };

    renderUserDrawing(ctx, drawing, {
      ...space,
      bars: [
        { time: 10, open: 70, high: 80, low: 70, close: 75, volume: 20 },
        { time: 50, open: 50, high: 60, low: 50, close: 55, volume: 10 },
        { time: 90, open: 20, high: 30, low: 20, close: 25, volume: 5 },
      ],
    });

    expect(ctx.calls).toContain('fillRect:10,20,90,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,40,45,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillRect:10,70,22.5,5:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,20,90,60:#f5c542:1');
    expect(ctx.calls).toContain('moveTo:10,22.5');
    expect(ctx.calls).toContain('lineTo:100,22.5');
    expect(ctx.calls).toContain('stroke:#f5c542:2::1');
    expect(ctx.calls).toContain('moveTo:10,20');
    expect(ctx.calls).toContain('lineTo:100,20');
    expect(ctx.calls).toContain('moveTo:10,45');
    expect(ctx.calls).toContain('lineTo:100,45');
    expect(ctx.calls).toContain('stroke:#f5c542:2:4,3:1');
    expect(ctx.calls.filter((call) => call === 'stroke:#f5c542:2:4,3:1')).toHaveLength(2);
  });

  it('requires explicit fill colors for parallel channel fills', () => {
    const ctx = new RecordingCanvasContext();
    const { fillColor: _fillColor, ...styleWithoutFillColor } = style;
    const drawing: UserDrawing = {
      ...base,
      id: 'channel',
      kind: 'parallelChannel',
      style: styleWithoutFillColor,
      points: [
        { time: 10, price: 50 },
        { time: 90, price: 50 },
        { time: 10, price: 80 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).not.toContain('fill');
    expect(ctx.calls).toContain('stroke:#f5c542:2:6,4:1');
  });

  it('renders text labels with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('renders note drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'note',
      kind: 'note',
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('renders emoji drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'emoji',
      kind: 'emoji',
      point: { time: 50, price: 50 },
      text: '🔥',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:38,40,24,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:🔥:44,50:#111:left:1:12px sans-serif');
  });

  it('renders sticker drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'sticker',
      kind: 'sticker',
      point: { time: 50, price: 50 },
      text: '★',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:41,40,18,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:★:47,50:#111:left:1:12px sans-serif');
  });

  it('renders comment drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'comment',
      kind: 'comment',
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('renders price label drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'price-label',
      kind: 'priceLabel',
      point: { time: 50, price: 50 },
      text: 'Price',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:29,40,42,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Price:35,50:#111:left:1:12px sans-serif');
  });

  it('renders signpost drawings with measured boxes', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'signpost',
      kind: 'signpost',
      point: { time: 50, price: 50 },
      text: 'Post',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Post:38,50:#111:left:1:12px sans-serif');
  });

  it('renders callout drawings with a pointer and measured text box', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'callout',
      kind: 'callout',
      points: [
        { time: 10, price: 10 },
        { time: 50, price: 50 },
      ],
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,90');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('renders price note drawings with a pointer and measured text box', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'price-note',
      kind: 'priceNote',
      points: [
        { time: 10, price: 10 },
        { time: 50, price: 50 },
      ],
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:10,90');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('fillRect:32,40,36,20:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('renders pin drawings with a marker and stem', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'pin',
      kind: 'pin',
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('arc:50,42.8,4:1');
    expect(ctx.calls).toContain('moveTo:50,46.8');
    expect(ctx.calls).toContain('lineTo:50,50');
  });

  it('suppresses pin marker fills from style visibility flags', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'pin',
      kind: 'pin',
      style: { ...style, fillVisible: false },
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.some((call) => call.startsWith('fill:'))).toBe(false);
    expect(ctx.calls.some((call) => call.startsWith('stroke:#f5c542:2:'))).toBe(true);
  });

  it('renders icon drawings with shared polygon geometry', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'icon',
      kind: 'icon',
      point: { time: 50, price: 50 },
      iconName: 'flag',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:41,41');
    expect(ctx.calls).toContain('lineTo:59,41');
    expect(ctx.calls).toContain('lineTo:53.15,50');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls.some((call) => call.startsWith('stroke:#f5c542:2:'))).toBe(true);
  });

  it('renders flag mark drawings with shared flag geometry', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'flag',
      kind: 'flagMark',
      point: { time: 50, price: 50 },
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('moveTo:41,41');
    expect(ctx.calls).toContain('lineTo:59,41');
    expect(ctx.calls).toContain('lineTo:53.15,50');
    expect(ctx.calls).toContain('closePath');
    expect(ctx.calls).toContain('fill');
    expect(ctx.calls.some((call) => call.startsWith('stroke:#f5c542:2:'))).toBe(true);
  });

  it('renders balloon drawings with a text box and tail', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'balloon',
      kind: 'balloon',
      point: { time: 50, price: 50 },
      text: 'Hi',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.some((call) => call.startsWith('fillRect:38,19.200000000000003,24,20'))).toBe(true);
    expect(ctx.calls).toContain('moveTo:43.7,39.2');
    expect(ctx.calls).toContain('lineTo:50,50');
    expect(ctx.calls).toContain('lineTo:56.3,39.2');
    expect(ctx.calls.some((call) => call.startsWith('fillText:Hi:44,29.200000000000003:#111:left:1'))).toBe(true);
  });

  it('renders multiline text labels with one canvas text draw per line', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      point: { time: 50, price: 50 },
      text: 'Longer\nB',
      textAlign: 'right',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:26,31,48,38:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Longer:32,41:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:B:62,59:#111:left:1:12px sans-serif');
  });

  it('renders text labels with configured font families', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      style: { ...style, fontFamily: 'monospace' },
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px monospace');
  });

  it('renders wrapped text labels inside the configured text box width', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      style: { ...style, textWrap: true, textMaxWidth: 60 },
      point: { time: 50, price: 50 },
      text: 'Alpha beta gamma',
      textAlign: 'left',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:20,22,60,56:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('fillText:Alpha:26,32:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:beta:26,50:#111:left:1:12px sans-serif');
    expect(ctx.calls).toContain('fillText:gamma:26,68:#111:left:1:12px sans-serif');
  });

  it('renders bold text labels with canvas font weight', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      style: { ...style, fontWeight: 'bold', fontStyle: 'italic', textUnderline: true, textLineThrough: true },
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:italic bold 12px sans-serif');
    expect(ctx.calls).toContain('lineTo:62,54.2');
    expect(ctx.calls).toContain('lineTo:62,46.4');
    expect(ctx.calls).toContain('stroke:#111:1::1');
  });

  it('normalizes unsupported text label font families', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'label',
      kind: 'textLabel',
      style: { ...style, fontFamily: 'fantasy' },
      point: { time: 50, price: 50 },
      text: 'Note',
      textAlign: 'center',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillText:Note:38,50:#111:left:1:12px sans-serif');
  });

  it('applies drawing and fill style opacity independently while restoring canvas alpha', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'rect',
      kind: 'rectangle',
      style: { ...style, opacity: 0.5, fillOpacity: 0.25 },
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,80,80:rgba(245, 197, 66, 0.12):0.125');
    expect(ctx.calls).toContain('strokeRect:10,10,80,80:#f5c542:0.5');
    expect(ctx.globalAlpha).toBe(1);
  });

  it('suppresses fill and stroke draw calls from style visibility flags', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'rect',
      kind: 'rectangle',
      style: { ...style, fillVisible: false, lineVisible: false },
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.some((call) => call.startsWith('fillRect:'))).toBe(false);
    expect(ctx.calls.some((call) => call.startsWith('strokeRect:'))).toBe(false);
  });

  it('suppresses line drawing strokes from style visibility flags', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'line',
      kind: 'trendLine',
      style: { ...style, lineVisible: false },
      points: [
        { time: 0, price: 50 },
        { time: 100, price: 50 },
      ],
      extend: 'none',
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls.some((call) => call.startsWith('stroke:'))).toBe(false);
  });

  it('skips invisible drawings and drawings without a pane space', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'line',
      kind: 'horizontalLine',
      price: 50,
      visible: false,
    };

    renderUserDrawing(ctx, drawing, space);
    renderUserDrawings(ctx, [{ ...drawing, visible: true, paneId: 'missing' }], new Map([[space.pane.id, space]]));

    expect(ctx.calls).toEqual([]);
  });

  it('renders committed state drawings in z-order before selection handles', () => {
    const ctx = new RecordingCanvasContext();
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'front' },
      drawings: [
        {
          ...base,
          id: 'back',
          kind: 'horizontalLine',
          style: { ...style, lineColor: '#111111', lineStyle: 'solid' },
          price: 25,
        },
        {
          ...base,
          id: 'front',
          kind: 'horizontalLine',
          style: { ...style, lineColor: '#eeeeee', lineStyle: 'solid' },
          price: 75,
        },
      ],
      draft: null,
      textEdit: null,
    };

    renderUserDrawingLayer(ctx, state, new Map([[space.pane.id, space]]));

    expect(ctx.calls.filter((call) => call.startsWith('stroke:'))).toEqual([
      'stroke:#111111:2::1',
      'stroke:#eeeeee:2::1',
      'stroke:#eeeeee:1::1',
      'stroke:#eeeeee:1::1',
    ]);
  });

  it('renders state layers with draft opacity and selection handles', () => {
    const ctx = new RecordingCanvasContext();
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'trendLine',
      selection: { drawingId: 'line' },
      drawings: [
        {
          ...base,
          id: 'line',
          kind: 'trendLine',
          points: [
            { time: 0, price: 50 },
            { time: 100, price: 50 },
          ],
          extend: 'none',
        },
      ],
      draft: {
        tool: 'trendLine',
        paneId: 'main',
        anchors: [{ time: 0, price: 20 }],
        style,
        startedAt: 2,
      },
      textEdit: null,
    };

    renderUserDrawingLayer(ctx, state, new Map([[space.pane.id, space]]), {
      draftPreviewAnchor: { time: 100, price: 20 },
      draftOpacity: 0.5,
    });

    expect(ctx.calls).toContain('lineTo:100,80');
    expect(ctx.calls).toContain('arc:0,50,4:1');
    expect(ctx.calls).toContain('arc:100,50,4:1');
    expect(ctx.globalAlpha).toBe(1);
  });

  it('renders table drawings with fill, grid cells, and cell text', () => {
    const ctx = new RecordingCanvasContext();
    const drawing: UserDrawing = {
      ...base,
      id: 'table',
      kind: 'table',
      point: { time: 10, price: 90 },
      textAlign: 'right',
      style: { ...base.style, fontWeight: 'bold', fontStyle: 'italic', textUnderline: true, textLineThrough: true },
      cells: [
        ['Metric', 'Value'],
        ['Price', '101.25'],
      ],
    };

    renderUserDrawing(ctx, drawing, space);

    expect(ctx.calls).toContain('fillRect:10,10,124,48:rgba(245, 197, 66, 0.12):1');
    expect(ctx.calls).toContain('strokeRect:10,10,62,24:#f5c542:1');
    expect(ctx.calls).toContain('strokeRect:72,34,62,24:#f5c542:1');
    expect(ctx.calls).toContain('fillText:Metric:62,22:#111:right:1:italic bold 12px sans-serif');
    expect(ctx.calls).toContain('fillText:101.25:124,46:#111:right:1:italic bold 12px sans-serif');
    expect(ctx.calls).toContain('lineTo:62,26.2');
    expect(ctx.calls).toContain('lineTo:62,18.4');
    expect(ctx.calls).toContain('stroke:#111:1::1');
  });

  it('does not render selection handles for invisible drawings', () => {
    const ctx = new RecordingCanvasContext();
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'hidden' },
      drawings: [
        {
          ...base,
          id: 'hidden',
          kind: 'trendLine',
          visible: false,
          points: [
            { time: 0, price: 50 },
            { time: 100, price: 50 },
          ],
          extend: 'none',
        },
      ],
      draft: null,
      textEdit: null,
    };

    renderUserDrawingLayer(ctx, state, new Map([[space.pane.id, space]]));

    expect(ctx.calls).toEqual([]);
  });
});
