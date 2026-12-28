// @vitest-environment jsdom

import type { Bar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache, getChartStore } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

const canvasContext = new Proxy({ canvas: { width: 800, height: 600 } } as Record<string, unknown>, {
  get: (target, key: string) => {
    if (key in target) return target[key];
    if (key === 'measureText') return (text: string) => ({ width: text.length * 7 });
    if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
    if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
    if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    return () => {};
  },
});

const bars: Bar[] = Array.from({ length: 120 }, (_, i) => {
  const mid = 50_000 + Math.sin(i / 4) * 400;
  return { time: 1_700_000_000_000 + i * 3_600_000, open: mid, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
});

const symbolInfo = (name: string) =>
  ({
    name,
    ticker: name,
    type: 'crypto',
    session: '24x7',
    timezone: 'Etc/UTC',
    exchange: 'TEST',
    minmov: 1,
    pricescale: 100,
    has_intraday: true,
    supported_resolutions: ['60'],
  }) as unknown as LibrarySymbolInfo;

/** The real widget, UI and input handling: how an edit ends depends on which events reach which of them. */
describe('web text drawing placement', () => {
  let frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  let widget: TealchartWidget;
  let container: HTMLElement;

  function flushFrames(): void {
    for (let i = 0; i < 20 && frames.size > 0; i++) {
      const pending = frames;
      frames = new Map();
      pending.forEach((callback) => callback(performance.now()));
    }
  }

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext as never);
    frames = new Map();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(nextFrameId, callback);
      return nextFrameId++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    container = document.createElement('div');
    document.body.append(container);
    widget = new TealchartWidget(container, {
      container,
      chartKey: 'text-placement',
      symbol: 'BTCUSDT',
      interval: '60' as ResolutionString,
      datafeed: {
        onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['60'] }),
        searchSymbols: () => {},
        resolveSymbol: (name: string, onResolve: (info: LibrarySymbolInfo) => void) => onResolve(symbolInfo(name)),
        getBars: (_info: unknown, _resolution: unknown, _params: unknown, onResult: (result: Bar[], meta: object) => void) =>
          onResult(bars, {}),
        subscribeBars: () => {},
        unsubscribeBars: () => {},
      } as unknown as IBasicDataFeed,
      gapDetection: { enabled: false },
      disableDebugOverlay: true,
      disable_default_layout_persistence: true,
    });
    flushFrames();
  });

  afterEach(() => {
    widget.remove();
    clearChartStoreCache();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const editor = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit drawing text"]');
  const texts = () =>
    widget.getUserDrawingState().drawings.map((drawing) => ('text' in drawing ? drawing.text : drawing.kind));
  const plot = () =>
    (widget as unknown as { _ui: { chartCore: { chartContainer: HTMLElement } } })._ui.chartCore.chartContainer;

  /** A press that, like a browser's, takes focus from the editor unless its default is prevented. */
  function press(target: Element, x = 0, y = 0): void {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: 1 });
    if (target.dispatchEvent(event)) (document.activeElement as HTMLElement | null)?.blur();
  }
  function release(target: Element, x = 0, y = 0): void {
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }
  async function settle(): Promise<void> {
    flushFrames();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushFrames();
  }
  async function click(x: number, y: number, { sameFrame = false } = {}): Promise<void> {
    press(plot(), x, y);
    if (!sameFrame) flushFrames();
    release(plot(), x, y);
    await settle();
  }
  async function tap(x: number, y: number): Promise<void> {
    const touch = { identifier: 1, target: plot(), clientX: x, clientY: y } as unknown as Touch;
    const send = (type: string, touches: Touch[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      plot().dispatchEvent(Object.assign(event, { touches, targetTouches: touches, changedTouches: [touch] }));
    };
    send('touchstart', [touch]);
    flushFrames();
    send('touchend', []);
    await settle();
  }
  function type(text: string): void {
    expect(document.activeElement).toBe(editor());
    editor()!.value = text;
    editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    flushFrames();
  }
  function pickLabelTool(stayInDrawingMode = false): void {
    widget.setUserDrawingStayInDrawingMode(stayInDrawingMode);
    widget.setActiveUserDrawingTool('textLabel');
    flushFrames();
  }

  describe.each([
    ['mouse', click],
    ['touch', tap],
  ])('by %s', (_name, act) => {
    it('types into the new label and saves it on the next press', async () => {
      pickLabelTool();
      await act(300, 200);
      type('Range high');
      await act(500, 350);
      expect(texts()).toEqual(['Range high']);
      expect(editor()).toBeNull();
    });

    it('drops a label left without text', async () => {
      pickLabelTool();
      await act(300, 200);
      expect(editor()).not.toBeNull();
      await act(500, 350);
      expect(texts()).toEqual([]);
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
    });

    it('keeps what was typed when drawing mode stays on and the next label is placed', async () => {
      pickLabelTool(true);
      await act(300, 200);
      type('First');
      await act(500, 350);
      type('Second');
      widget.commitUserDrawingTextEdit();
      expect(texts()).toEqual(['First', 'Second']);
    });
  });

  it.each(['Range high', ''])('settles the label "%s" when another drawing is pressed', async (text) => {
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    pickLabelTool();
    await click(300, 150);
    if (text) type(text);
    await click(500, 350);
    expect(texts()).toEqual(text ? ['horizontalLine', text] : ['horizontalLine']);
  });

  it('focuses the next label when it is placed before a frame is drawn', async () => {
    pickLabelTool(true);
    await click(300, 200);
    type('First');
    await click(500, 350, { sameFrame: true });
    type('Second');
    widget.commitUserDrawingTextEdit();
    expect(texts()).toEqual(['First', 'Second']);
  });

  it.each(['Undo drawing command', 'Keep drawing'])('keeps the pressed "%s" button through a click', async (label) => {
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    pickLabelTool();
    await click(300, 150);
    const button = Array.from(container.querySelectorAll('button')).find((candidate) =>
      candidate.getAttribute('aria-label')?.startsWith(label),
    )!;
    press(button);
    flushFrames();
    expect(button.isConnected).toBe(true);
    release(button);
    button.click();
    await settle();
    expect(texts()).toEqual(['horizontalLine']);
  });

  it.each(['Range high', ''])('settles the label "%s" on the market it was placed on', async (text) => {
    pickLabelTool();
    await click(300, 200);
    if (text) type(text);
    widget.setSymbol('ETHUSDT');
    await settle();
    expect(texts()).toEqual([]);
    widget.setSymbol('BTCUSDT');
    await settle();
    expect(texts()).toEqual(text ? [text] : []);
  });

  it('never saves a label that is still waiting for its text', async () => {
    pickLabelTool();
    await click(300, 200);
    expect(widget.exportUserDrawingStateForLayout()?.drawings ?? []).toEqual([]);
    widget.remove();
    expect(getChartStore('text-placement').settings.get().userDrawingState?.drawings ?? []).toEqual([]);
  });
});
