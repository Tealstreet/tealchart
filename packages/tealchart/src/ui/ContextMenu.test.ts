// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { showContextMenu } from './ContextMenu';

describe('ContextMenu', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('opens left of its anchor using the measured width and still clamps to the viewport', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 260, height: 200 } as DOMRect);
    const menu = showContextMenu({ x: 700, y: 20, openDirection: 'left', items: [{ text: 'Menu', position: 'top', click: vi.fn() }] });
    expect(menu.getElement().style.left).toBe('440px');
    menu.close();
    const narrow = showContextMenu({ x: 100, y: 20, openDirection: 'left', items: [{ text: 'Menu', position: 'top', click: vi.fn() }] });
    expect(narrow.getElement().style.left).toBe('10px');
  });

  it('shows toggles as checkbox items with a check mark only when set', () => {
    const menu = showContextMenu({
      x: 20,
      y: 20,
      items: [
        { text: 'On', position: 'top', checked: true, click: vi.fn() },
        { text: 'Off', position: 'top', checked: false, click: vi.fn() },
        { text: 'Action', position: 'top', click: vi.fn() },
      ],
    });
    const [on, off, action] = Array.from(menu.getElement().querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    expect(on.getAttribute('role')).toBe('menuitemcheckbox');
    expect(on.getAttribute('aria-checked')).toBe('true');
    expect(on.querySelector('svg')).not.toBeNull();
    expect(off.getAttribute('aria-checked')).toBe('false');
    expect(off.querySelector('svg')).toBeNull();
    expect(action.getAttribute('role')).toBe('menuitem');
    expect(action.hasAttribute('aria-checked')).toBe(false);
    // The empty check column keeps every label aligned.
    expect(action.children).toHaveLength(2);
    menu.close();
  });

  it('keeps menu clicks from falling through to chart handlers', () => {
    const onChartClick = vi.fn();
    const onItemClick = vi.fn();
    document.body.addEventListener('click', onChartClick);

    const menu = showContextMenu({
      x: 20,
      y: 20,
      items: [{ text: 'Duplicate selected drawing', click: onItemClick, position: 'top' }],
    });
    const item = menu.getElement().querySelector<HTMLElement>('div');
    expect(item).not.toBeNull();

    menu.getElement().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    menu.getElement().dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    menu.getElement().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onChartClick).not.toHaveBeenCalled();
    document.body.removeEventListener('click', onChartClick);
  });

  it('renders and dispatches the drawing object-tree context action', () => {
    const onChartClick = vi.fn();
    const onObjectTree = vi.fn();
    document.body.addEventListener('click', onChartClick);

    const menu = showContextMenu({
      x: 20,
      y: 20,
      items: [
        { text: 'Open selected drawing properties', click: vi.fn(), position: 'top' },
        { text: 'Open drawing object tree', click: onObjectTree, position: 'top' },
      ],
    });

    const item = Array.from(menu.getElement().querySelectorAll<HTMLElement>('div')).find(
      (element) => element.textContent === 'Open drawing object tree',
    );
    expect(item).not.toBeNull();

    item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onObjectTree).toHaveBeenCalledTimes(1);
    expect(onChartClick).not.toHaveBeenCalled();
    expect(document.body.contains(menu.getElement())).toBe(false);
    document.body.removeEventListener('click', onChartClick);
  });

  it('does not attach delayed outside listeners after item-click close', () => {
    vi.useFakeTimers();
    const onItemClick = vi.fn();
    const onClose = vi.fn();
    const addDocumentListener = vi.spyOn(document, 'addEventListener');
    const removeDocumentListener = vi.spyOn(document, 'removeEventListener');
    const removeWindowListener = vi.spyOn(window, 'removeEventListener');

    const menu = showContextMenu({
      x: 20,
      y: 20,
      items: [{ text: 'Duplicate selected drawing', click: onItemClick, position: 'top' }],
      onClose,
    });
    const item = menu.getElement().querySelector<HTMLElement>('div');
    expect(item).not.toBeNull();

    item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    vi.runOnlyPendingTimers();
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(addDocumentListener).not.toHaveBeenCalledWith('click', expect.any(Function), { capture: true });
    expect(addDocumentListener).not.toHaveBeenCalledWith('contextmenu', expect.any(Function), { capture: true });
    expect(removeDocumentListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(removeWindowListener).toHaveBeenCalledWith('scroll', expect.any(Function), { capture: true });
  });

  describe('keyboard and accessibility', () => {
    function openKeyboardMenu(onChase = vi.fn(), onEdit = vi.fn()) {
      const trigger = document.createElement('button');
      document.body.appendChild(trigger);
      trigger.focus();
      const menu = showContextMenu({
        x: 20,
        y: 20,
        ariaLabel: 'Order actions',
        autoFocus: true,
        items: [
          { text: 'Chase this order', click: onChase, position: 'top' },
          { text: 'Not yet', click: vi.fn(), position: 'top', enabled: false },
          { text: 'Edit', click: onEdit, position: 'top' },
        ],
      });
      const items = Array.from(menu.getElement().querySelectorAll<HTMLElement>('[role="menuitem"]'));
      const press = (key: string) =>
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      return { items, menu, press, trigger };
    }

    it('names the menu and marks its items, including the disabled one', () => {
      const { items, menu } = openKeyboardMenu();
      expect(menu.getElement().getAttribute('role')).toBe('menu');
      expect(menu.getElement().getAttribute('aria-label')).toBe('Order actions');
      expect(items.map((item) => item.textContent)).toEqual(['Chase this order', 'Not yet', 'Edit']);
      expect(items[1].getAttribute('aria-disabled')).toBe('true');
      expect(items[0].hasAttribute('aria-disabled')).toBe(false);
    });

    it('focuses the first enabled item and moves with the arrows, Home and End, skipping disabled items', () => {
      const { items, press } = openKeyboardMenu();
      expect(document.activeElement).toBe(items[0]);
      press('ArrowDown');
      expect(document.activeElement).toBe(items[2]);
      press('ArrowDown');
      expect(document.activeElement).toBe(items[0]);
      press('ArrowUp');
      expect(document.activeElement).toBe(items[2]);
      press('Home');
      expect(document.activeElement).toBe(items[0]);
      press('End');
      expect(document.activeElement).toBe(items[2]);
    });

    it('chooses the focused item with Enter or Space, closes, and hands focus back', () => {
      const onEdit = vi.fn();
      const { menu, press, trigger } = openKeyboardMenu(vi.fn(), onEdit);
      press('End');
      press('Enter');
      expect(onEdit).toHaveBeenCalledTimes(1);
      expect(document.body.contains(menu.getElement())).toBe(false);
      expect(document.activeElement).toBe(trigger);

      const onChase = vi.fn();
      const second = openKeyboardMenu(onChase);
      second.press(' ');
      expect(onChase).toHaveBeenCalledTimes(1);
    });

    it('closes on Escape or Tab and hands focus back', () => {
      const first = openKeyboardMenu();
      first.press('Escape');
      expect(document.body.contains(first.menu.getElement())).toBe(false);
      expect(document.activeElement).toBe(first.trigger);

      const second = openKeyboardMenu();
      second.press('Tab');
      expect(document.body.contains(second.menu.getElement())).toBe(false);
      expect(document.activeElement).toBe(second.trigger);
    });

    it('leaves focus alone for a menu that did not ask for it', () => {
      const trigger = document.createElement('button');
      document.body.appendChild(trigger);
      trigger.focus();
      showContextMenu({ x: 20, y: 20, items: [{ text: 'Menu', position: 'top', click: vi.fn() }] });
      expect(document.activeElement).toBe(trigger);
    });
  });
});
