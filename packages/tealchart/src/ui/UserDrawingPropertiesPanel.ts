import type {
  UserDrawingPropertiesSurface,
  UserDrawingPropertiesSurfaceCommand,
  UserDrawingPropertiesSurfaceControl,
} from '../drawings';
import type { RenderOptions } from '../types';

import { getUserDrawingToolDescriptor } from '../drawings';
import { Component } from './Component';
import { applyChromeThemeVars } from './chromeTheme';
import { button, div, span } from './dom';
import { followChartCorner, showWebOverlayError, type WebOverlayHost, type WebOverlayHostFactory } from './OverlayHost';

export interface UserDrawingPropertiesPanelOptions {
  surface: UserDrawingPropertiesSurface;
  onDispatch: (command: UserDrawingPropertiesSurfaceCommand) => boolean;
  onClose?: () => void;
  renderOptions?: Partial<RenderOptions>;
  overlayHost?: WebOverlayHostFactory;
  /** The chart's overlay layer. */
  parent: HTMLElement;
}

interface UserDrawingPropertiesPanelState {
  surface: UserDrawingPropertiesSurface;
}

const PANEL_WIDTH = 336;
const PANEL_MAX_HEIGHT = 620;

const styles = {
  panel: {
    // Chart-contained, like the object tree: placed by the page, it covered the host's own controls.
    position: 'absolute',
    top: '56px',
    right: '16px',
    width: `${PANEL_WIDTH}px`,
    maxWidth: 'calc(100% - 32px)',
    maxHeight: `min(${PANEL_MAX_HEIGHT}px, calc(100% - 72px))`,
    pointerEvents: 'auto',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'var(--tc-popover-bg, rgba(17, 19, 26, 0.96))',
    border: '1px solid var(--tc-border, rgba(120, 123, 134, 0.28))',
    borderRadius: '6px',
    boxShadow: '0 16px 44px rgba(0, 0, 0, 0.42)',
    color: 'var(--tc-text, #d1d4dc)',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: '12px',
    overflow: 'hidden',
    zIndex: '10020',
  } as Partial<CSSStyleDeclaration>,
  header: {
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 10px 0 12px',
    borderBottom: '1px solid var(--tc-border, rgba(120, 123, 134, 0.18))',
    backgroundColor: 'var(--tc-menu-bg, rgba(30, 34, 45, 0.86))',
  } as Partial<CSSStyleDeclaration>,
  title: {
    minWidth: '0',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: '13px',
    fontWeight: '600',
  } as Partial<CSSStyleDeclaration>,
  closeButton: {
    width: '28px',
    height: '28px',
    border: '0',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    color: 'var(--tc-text2, #9ca3af)',
    cursor: 'pointer',
    fontSize: '18px',
    lineHeight: '28px',
  } as Partial<CSSStyleDeclaration>,
  body: {
    overflowY: 'auto',
    padding: '8px',
  } as Partial<CSSStyleDeclaration>,
  empty: {
    padding: '28px 12px',
    color: 'var(--tc-text2, #787b86)',
    textAlign: 'center',
  } as Partial<CSSStyleDeclaration>,
  group: {
    padding: '6px 0 10px',
    borderBottom: '1px solid var(--tc-border, rgba(120, 123, 134, 0.14))',
  } as Partial<CSSStyleDeclaration>,
  groupLabel: {
    padding: '0 2px 8px',
    color: 'var(--tc-text2, #787b86)',
    fontSize: '11px',
    fontWeight: '600',
    letterSpacing: '0',
    textTransform: 'uppercase',
  } as Partial<CSSStyleDeclaration>,
  controls: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  } as Partial<CSSStyleDeclaration>,
  controlButton: {
    minWidth: '32px',
    height: '30px',
    padding: '0 9px',
    border: '1px solid var(--tc-border, rgba(120, 123, 134, 0.22))',
    borderRadius: '4px',
    backgroundColor: 'var(--tc-hover-bg, rgba(255, 255, 255, 0.03))',
    color: 'var(--tc-text, #d1d4dc)',
    cursor: 'pointer',
    fontSize: '12px',
  } as Partial<CSSStyleDeclaration>,
  controlButtonSelected: {
    borderColor: 'var(--tc-accent, rgba(41, 98, 255, 0.72))',
    backgroundColor: 'var(--tc-accent-bg, rgba(41, 98, 255, 0.2))',
  } as Partial<CSSStyleDeclaration>,
  controlButtonDisabled: {
    opacity: '0.38',
    cursor: 'default',
  } as Partial<CSSStyleDeclaration>,
  swatch: {
    width: '18px',
    height: '18px',
    display: 'inline-block',
    borderRadius: '50%',
    border: '1px solid rgba(255, 255, 255, 0.42)',
    verticalAlign: 'middle',
  } as Partial<CSSStyleDeclaration>,
};

export class UserDrawingPropertiesPanel extends Component<UserDrawingPropertiesPanelState> {
  private readonly options: UserDrawingPropertiesPanelOptions;
  private host?: WebOverlayHost;
  private hostCleanup: Array<() => void> = [];
  private closed = false;

  constructor(options: UserDrawingPropertiesPanelOptions) {
    super('div', { surface: options.surface }, { style: styles.panel });
    this.options = options;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Drawing properties');
    this.el.setAttribute('data-tealchart-user-drawing-properties-panel', 'true');
    applyChromeThemeVars(this.el, options.renderOptions);
    this.el.addEventListener('mousedown', (event) => event.stopPropagation());
    this.el.addEventListener('mouseup', (event) => event.stopPropagation());
    this.el.addEventListener('click', (event) => event.stopPropagation());
    this.el.addEventListener('contextmenu', (event) => event.stopPropagation());
    if (options.overlayHost) this.mountHosted();
    else this.mount(options.parent);
  }

  updateSurface(surface: UserDrawingPropertiesSurface): void {
    this.setState({ surface });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unmount();
    this.options.onClose?.();
  }

  unmount(): void {
    this.closed = true;
    this.hostCleanup.forEach((cleanup) => cleanup());
    this.hostCleanup = [];
    this.host?.dispose();
    this.host = undefined;
    super.unmount();
  }

  private mountHosted(): void {
    const source = this.options.parent;
    const failed = (error: string) => queueMicrotask(() => { if (!this.closed) { showWebOverlayError(source, error); this.close(); } });
    try {
      const host = this.options.overlayHost!({ kind: 'floating', source, onError: failed });
      this.host = host;
      void host.ready.then((environment) => {
        if (this.closed || this.host !== host) return;
        this.mount(environment.portalRoot);
        this.hostCleanup.push(
          followChartCorner(this.el, host, environment, source, { width: PANEL_WIDTH, maxHeight: PANEL_MAX_HEIGHT }),
        );
        host.setContent(this.el);
        this.hostCleanup.push(host.subscribeInput((input) => {
          if (input.type === 'keydown' && input.inside && (!input.sourceId || input.sourceId === host.surfaceId) && (input.event as KeyboardEvent).key === 'Escape') {
            input.event.preventDefault();
            this.close();
          }
        }));
      }).catch((error: unknown) => failed(error instanceof Error ? error.message : String(error)));
    } catch (error) { failed(error instanceof Error ? error.message : String(error)); }
  }

  protected render(): void {
    const { surface } = this.state;
    this.el.replaceChildren();
    this.el.appendChild(this.createHeader());
    const body = div({ style: styles.body });
    if (!surface.drawing || surface.groups.length === 0) {
      body.appendChild(div({ style: styles.empty, text: 'No editable drawing' }));
    } else {
      for (const group of surface.groups) {
        const controls = div({
          style: styles.controls,
          attrs: { 'data-tealchart-user-drawing-properties-controls': group.id },
        });
        for (const control of group.controls) {
          controls.appendChild(this.createControl(control));
        }
        body.appendChild(
          div({
            style: styles.group,
            children: [div({ style: styles.groupLabel, text: group.label }), controls],
          }),
        );
      }
    }
    this.el.appendChild(body);
  }

  private createHeader(): HTMLDivElement {
    const { surface } = this.state;
    const title = surface.drawing
      ? `${getUserDrawingToolDescriptor(surface.drawing.kind).label} properties`
      : 'Drawing properties';
    const closeButton = button({
      style: styles.closeButton,
      text: 'x',
      attrs: { type: 'button', 'aria-label': 'Close drawing properties' },
      onClick: () => this.close(),
    });
    return div({
      style: styles.header,
      children: [span({ style: styles.title, text: title }), closeButton],
    });
  }

  private createControl(control: UserDrawingPropertiesSurfaceControl): HTMLButtonElement {
    const style = {
      ...styles.controlButton,
      ...(control.selected ? styles.controlButtonSelected : null),
      ...(!control.enabled ? styles.controlButtonDisabled : null),
    };
    const content =
      control.type === 'swatch'
        ? span({ style: { ...styles.swatch, backgroundColor: control.value }, attrs: { 'aria-hidden': 'true' } })
        : span({ text: control.text ?? control.icon ?? String(control.value) });
    return button({
      style,
      attrs: {
        type: 'button',
        title: control.label,
        'aria-label': control.label,
        'aria-pressed': String(control.selected),
        'aria-disabled': String(!control.enabled),
      },
      children: [content],
      onClick: () => {
        if (!control.enabled) return;
        this.options.onDispatch(control.command);
      },
    });
  }
}
