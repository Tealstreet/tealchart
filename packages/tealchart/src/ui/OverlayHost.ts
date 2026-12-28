export interface WebOverlayEnvironment {
  document: Document;
  window: Window;
  sourceWindow: Window;
  portalRoot: HTMLElement;
  surfaceId?: string;
  sourcePoint(point: { clientX: number; clientY: number }): { x: number; y: number };
  targetPoint(point: { x: number; y: number }): { x: number; y: number };
  getZoom(): number;
}

export interface WebOverlayInput {
  type: 'pointerdown' | 'keydown' | 'keyup';
  event: MouseEvent | PointerEvent | KeyboardEvent;
  sourceId?: string;
  inside: boolean;
}

export interface WebOverlayHost {
  surfaceId: string;
  ready: Promise<WebOverlayEnvironment>;
  sourcePoint(point: { clientX: number; clientY: number }): { x: number; y: number };
  sourceRect(): { x: number; y: number; width: number; height: number };
  setContent(element: HTMLElement | null): void;
  setActive(active: boolean): void;
  subscribeInput(listener: (input: WebOverlayInput) => void): () => void;
  dispose(): void;
}

export type WebOverlayHostFactory = (options: {
  kind: 'floating' | 'modal';
  source: HTMLElement;
  onError: (message: string) => void;
}) => WebOverlayHost;

/** Keeps a panel in the overlay host's document over the top right of the chart. Returns the cleanup. */
export function followChartCorner(
  el: HTMLElement,
  host: WebOverlayHost,
  environment: WebOverlayEnvironment,
  source: HTMLElement,
  size: { width: number; maxHeight?: number },
): () => void {
  const position = () => {
    const rect = host.sourceRect();
    const width = Math.min(size.width, Math.max(0, rect.width - 32));
    const maxHeight = Math.min(size.maxHeight ?? Infinity, Math.max(0, rect.height - 72));
    const point = environment.targetPoint({ x: rect.x + rect.width - width - 16, y: rect.y + 56 });
    Object.assign(el.style, { position: 'fixed', left: `${point.x}px`, top: `${point.y}px`, right: 'auto',
      width: `${width}px`, maxWidth: `${width}px`, maxHeight: `${maxHeight}px` });
  };
  position();
  const owner = environment.sourceWindow;
  owner.addEventListener('resize', position);
  owner.addEventListener('scroll', position, true);
  const Resize = (owner as Window & typeof globalThis).ResizeObserver;
  const resize = Resize ? new Resize(position) : undefined;
  resize?.observe(source);
  return () => {
    owner.removeEventListener('resize', position);
    owner.removeEventListener('scroll', position, true);
    resize?.disconnect();
  };
}

export function showWebOverlayError(source: HTMLElement, error: string): HTMLElement {
  const alert = source.ownerDocument.createElement('div');
  alert.setAttribute('role', 'alert');
  alert.textContent = `Chart overlay failed: ${error}`;
  source.append(alert);
  console.error(alert.textContent);
  return alert;
}
