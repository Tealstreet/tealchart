/**
 * LayoutSelector - Button + Modal for managing saved chart layouts
 *
 * Button sits in the top bar showing current layout name.
 * Click opens a Modal (using our standardized Modal base class) with:
 * - List of saved layouts
 * - Save / Save As actions
 * - Per-layout rename / delete on hover
 */

import type { LayoutMetadata } from '../transformer/saveLoadIntegration';
import type { WebOverlayHostFactory } from './OverlayHost';

import { DEFAULT_LAYOUT_NAME } from '../layoutDefaults';
import { Modal } from './Modal';
import { TextInputDialog } from './TextInputDialog';

// ============================================================================
// Types
// ============================================================================

export interface LayoutSelectorCallbacks {
  /** Fetch all saved layouts */
  getAllLayouts: () => Promise<LayoutMetadata[]>;
  /** Save current layout (update existing) */
  onSave: () => void;
  /** Save as a new layout (prompts for name) */
  onSaveAs: (name: string) => void;
  /** Load a layout by ID */
  onLoad: (id: string | number) => void;
  /** Delete a layout by ID */
  onDelete: (id: string | number) => void;
  /** Rename a layout */
  onRename: (id: string | number, newName: string) => void;
  /** Hosts may provide their own naming dialog; otherwise the chart-contained one is used. */
  requestName?: (kind: 'save' | 'rename', layout?: LayoutMetadata) => Promise<string | null>;
  /** Hosts provide their existing confirmation dialog. Browser callers retain confirm. */
  confirmDelete?: (layout: LayoutMetadata) => Promise<boolean>;
  /** Called by the original modal's close button, overlay and Escape handling. */
  onClose?: () => void;
}

// ============================================================================
// Styles
// ============================================================================

const selectorStyles = {
  button: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px 10px',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    color: 'var(--tc-text2, #787b86)',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: '500',
    transition: 'background-color 0.15s, color 0.15s',
    whiteSpace: 'nowrap',
    flexShrink: '0',
    maxWidth: '160px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  } as Partial<CSSStyleDeclaration>,

  buttonChevron: {
    width: '0',
    height: '0',
    marginLeft: '5px',
    borderLeft: '4px solid transparent',
    borderRight: '4px solid transparent',
    borderTop: '5px solid var(--tc-text2, #787b86)',
    pointerEvents: 'none',
    flexShrink: '0',
  } as Partial<CSSStyleDeclaration>,

  listItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '8px 12px',
    cursor: 'pointer',
    fontSize: '13px',
    color: 'var(--tc-text, #d1d4dc)',
    transition: 'background-color 0.1s',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  } as Partial<CSSStyleDeclaration>,

  listItemActive: {
    backgroundColor: 'var(--tc-accent-bg, rgba(41, 98, 255, 0.15))',
    color: 'var(--tc-accent, #2962ff)',
  } as Partial<CSSStyleDeclaration>,

  listItemName: {
    flex: '1',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } as Partial<CSSStyleDeclaration>,

  listItemActions: {
    display: 'flex',
    gap: '4px',
    marginLeft: '8px',
    flexShrink: '0',
    opacity: '0',
    transition: 'opacity 0.1s',
  } as Partial<CSSStyleDeclaration>,

  iconButton: {
    background: 'transparent',
    border: 'none',
    color: 'var(--tc-text2, #787b86)',
    cursor: 'pointer',
    padding: '2px 4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '3px',
    fontSize: '12px',
    transition: 'color 0.1s, background-color 0.1s',
  } as Partial<CSSStyleDeclaration>,

  actionsContainer: {
    padding: '4px 0',
    borderTop: '1px solid var(--tc-border, #363a45)',
  } as Partial<CSSStyleDeclaration>,

  actionItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    cursor: 'pointer',
    fontSize: '13px',
    color: 'var(--tc-text2, #787b86)',
    transition: 'background-color 0.1s, color 0.1s',
    whiteSpace: 'nowrap',
    border: 'none',
    background: 'transparent',
    width: '100%',
    textAlign: 'left',
  } as Partial<CSSStyleDeclaration>,

  emptyState: {
    padding: '20px 12px',
    fontSize: '12px',
    color: 'var(--tc-text2, #787b86)',
    textAlign: 'center',
  } as Partial<CSSStyleDeclaration>,
};

/** Shared with the indicator-template selector, which reuses this list chrome. */
export { selectorStyles as layoutSelectorStyles };

// ============================================================================
// LayoutModal - extends Modal base class
// ============================================================================

type LayoutModalCallbacks = LayoutSelectorCallbacks & Required<Pick<LayoutSelectorCallbacks, 'requestName'>>;

class LayoutModal extends Modal {
  private callbacks: LayoutModalCallbacks;
  private currentLayoutId: string | number | null = null;
  private layouts: LayoutMetadata[] = [];

  constructor(callbacks: LayoutModalCallbacks) {
    super({
      title: 'Layouts',
      width: 320,
      maxHeight: 'min(80vh, calc(100% - 40px))',
      position: 'absolute',
      onClose: callbacks.onClose,
    });
    this.callbacks = callbacks;
  }

  setCurrentLayoutId(id: string | number | null): void {
    this.currentLayoutId = id;
  }

  protected onOpen(): void {
    this.contentEl.innerHTML = '';
    const loadingEl = document.createElement('div');
    Object.assign(loadingEl.style, selectorStyles.emptyState);
    loadingEl.textContent = 'Loading...';
    this.contentEl.appendChild(loadingEl);
    this.contentEl.style.padding = '0';

    // Fetch layouts
    this.callbacks
      .getAllLayouts()
      .then((layouts) => {
        this.layouts = layouts;
        this.renderContent();
      })
      .catch(() => {
        this.layouts = [];
        this.renderContent();
      });
  }

  private renderContent(): void {
    this.contentEl.innerHTML = '';

    // Layout list — show all layouts (TV and tealchart are compatible)
    const allLayouts = this.layouts;

    if (allLayouts.length === 0) {
      const emptyEl = document.createElement('div');
      Object.assign(emptyEl.style, selectorStyles.emptyState);
      emptyEl.textContent = 'No saved layouts';
      this.contentEl.appendChild(emptyEl);
    } else {
      for (const layout of allLayouts) {
        this.contentEl.appendChild(this.createListItem(layout));
      }
    }

    // Actions section
    const actionsContainer = document.createElement('div');
    Object.assign(actionsContainer.style, selectorStyles.actionsContainer);

    // Save — only if a layout is loaded
    if (this.currentLayoutId != null) {
      actionsContainer.appendChild(
        this.createActionItem('Save', () => {
          this.callbacks.onSave();
          this.close();
        }),
      );
    }

    // Save As
    actionsContainer.appendChild(
      this.createActionItem('Save As...', () => {
        this.close();
        void this.callbacks.requestName('save').then((name) => {
          if (this.isMounted() && name?.trim()) this.callbacks.onSaveAs(name.trim());
        });
      }),
    );

    this.contentEl.appendChild(actionsContainer);
  }

  private createListItem(layout: LayoutMetadata): HTMLDivElement {
    const isActive = layout.id === this.currentLayoutId;
    const item = document.createElement('div');
    Object.assign(item.style, selectorStyles.listItem);
    if (isActive) {
      Object.assign(item.style, selectorStyles.listItemActive);
    }

    // Name
    const nameEl = document.createElement('span');
    Object.assign(nameEl.style, selectorStyles.listItemName);
    nameEl.textContent = layout.name;
    item.appendChild(nameEl);

    // Actions (rename, delete) — visible on hover
    const actionsEl = document.createElement('div');
    Object.assign(actionsEl.style, selectorStyles.listItemActions);

    // Rename button
    const renameBtn = document.createElement('button');
    Object.assign(renameBtn.style, selectorStyles.iconButton);
    renameBtn.title = 'Rename';
    renameBtn.textContent = '\u270E';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
      void this.callbacks.requestName('rename', layout).then((name) => {
        if (this.isMounted() && name?.trim() && name.trim() !== layout.name)
          this.callbacks.onRename(layout.id, name.trim());
      });
    });
    renameBtn.addEventListener('mouseenter', () => {
      renameBtn.style.color = 'var(--tc-text, #d1d4dc)';
      renameBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
    });
    renameBtn.addEventListener('mouseleave', () => {
      renameBtn.style.color = 'var(--tc-text2, #787b86)';
      renameBtn.style.backgroundColor = 'transparent';
    });
    actionsEl.appendChild(renameBtn);

    // Delete button
    const deleteBtn = document.createElement('button');
    Object.assign(deleteBtn.style, selectorStyles.iconButton);
    deleteBtn.title = 'Delete';
    deleteBtn.textContent = '\u2715';
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.callbacks.confirmDelete) {
        this.close();
        void this.callbacks.confirmDelete(layout).then((confirmed) => {
          if (this.isMounted() && confirmed) this.callbacks.onDelete(layout.id);
        });
        return;
      }
      if (confirm(`Delete layout "${layout.name}"?`)) {
        this.callbacks.onDelete(layout.id);
        this.close();
      }
    });
    deleteBtn.addEventListener('mouseenter', () => {
      deleteBtn.style.color = '#f44336';
      deleteBtn.style.backgroundColor = 'rgba(244, 67, 54, 0.1)';
    });
    deleteBtn.addEventListener('mouseleave', () => {
      deleteBtn.style.color = 'var(--tc-text2, #787b86)';
      deleteBtn.style.backgroundColor = 'transparent';
    });
    actionsEl.appendChild(deleteBtn);

    item.appendChild(actionsEl);

    // Hover: show actions
    item.addEventListener('mouseenter', () => {
      if (!isActive) item.style.backgroundColor = 'var(--tc-hover-bg, rgba(255, 255, 255, 0.05))';
      actionsEl.style.opacity = '1';
    });
    item.addEventListener('mouseleave', () => {
      item.style.backgroundColor = isActive ? 'var(--tc-accent-bg, rgba(41, 98, 255, 0.15))' : 'transparent';
      actionsEl.style.opacity = '0';
    });

    // Click to load
    item.addEventListener('click', () => {
      this.callbacks.onLoad(layout.id);
      this.close();
    });

    return item;
  }

  private createActionItem(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    Object.assign(btn.style, selectorStyles.actionItem);
    btn.textContent = label;

    btn.addEventListener('click', onClick);
    btn.addEventListener('mouseenter', () => {
      btn.style.backgroundColor = 'var(--tc-hover-bg, rgba(255, 255, 255, 0.05))';
      btn.style.color = 'var(--tc-text, #d1d4dc)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.backgroundColor = 'transparent';
      btn.style.color = 'var(--tc-text2, #787b86)';
    });

    return btn;
  }
}

// ============================================================================
// LayoutSelector - Button + Modal
// ============================================================================

export class LayoutSelector {
  private buttonEl: HTMLButtonElement;
  private buttonLabelEl: HTMLSpanElement;
  private modal: LayoutModal;
  private nameDialog = new TextInputDialog();
  private currentLayoutId: string | number | null = null;

  constructor(callbacks: LayoutSelectorCallbacks) {
    // Create button
    this.buttonEl = document.createElement('button');
    Object.assign(this.buttonEl.style, selectorStyles.button);

    this.buttonLabelEl = document.createElement('span');
    this.buttonLabelEl.style.overflow = 'hidden';
    this.buttonLabelEl.style.textOverflow = 'ellipsis';
    this.buttonLabelEl.style.minWidth = '0';
    this.buttonLabelEl.textContent = DEFAULT_LAYOUT_NAME;
    this.buttonEl.appendChild(this.buttonLabelEl);

    const chevron = document.createElement('span');
    Object.assign(chevron.style, selectorStyles.buttonChevron);
    this.buttonEl.appendChild(chevron);

    this.buttonEl.addEventListener('mouseenter', () => {
      this.buttonEl.style.backgroundColor = 'var(--tc-hover-bg, rgba(255, 255, 255, 0.05))';
      this.buttonEl.style.color = 'var(--tc-text, #d1d4dc)';
    });
    this.buttonEl.addEventListener('mouseleave', () => {
      this.buttonEl.style.backgroundColor = 'transparent';
      this.buttonEl.style.color = 'var(--tc-text2, #787b86)';
    });

    // Create modal
    this.modal = new LayoutModal({
      ...callbacks,
      requestName:
        callbacks.requestName ??
        ((kind, layout) =>
          this.nameDialog.request(
            kind === 'rename'
              ? { title: 'Rename layout', defaultValue: layout?.name, submitLabel: 'Rename' }
              : { title: 'Save layout as', placeholder: 'Layout name', submitLabel: 'Save' },
          )),
    });

    // Button opens modal
    this.buttonEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.modal.toggle();
    });
  }

  /**
   * Mount the modal overlay to a container element (e.g., chart root).
   * Call this after construction so the modal renders inside the chart.
   */
  mount(container: HTMLElement): void {
    this.modal.mount(container);
    this.nameDialog.mount(container);
  }

  setOverlayHost(factory?: WebOverlayHostFactory): void {
    this.modal.setOverlayHost(factory);
    this.nameDialog.setOverlayHost(factory);
  }

  getElement(): HTMLButtonElement {
    return this.buttonEl;
  }

  /** Native/header hosts can open the same chart-contained modal without a duplicate button. */
  open(): void {
    this.modal.open();
    this.modal.getContentElement().parentElement?.querySelector<HTMLButtonElement>('button')?.focus();
  }

  close(): void {
    this.modal.close();
  }

  setCurrentLayout(layoutId: string | number | null, layoutName: string | null): void {
    this.currentLayoutId = layoutId;
    this.buttonLabelEl.textContent = layoutName || 'Unsaved';
    this.modal.setCurrentLayoutId(layoutId);
  }

  dispose(): void {
    this.modal.close();
    this.buttonEl.remove();
    this.modal.unmount();
    this.nameDialog.unmount();
  }
}
