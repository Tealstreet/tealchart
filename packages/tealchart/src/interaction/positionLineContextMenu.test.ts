import type { InternalPositionLineAdapter, PositionLineRenderData } from '../types';

import { describe, expect, it, vi } from 'vitest';

import { TealchartApi } from '../TealchartApi';
import {
  buildOrderLineContextMenuItems,
  getOrderLineContextMenuItems,
  hasOrderLineContextMenu,
} from './orderLineContextMenu';

async function createLine() {
  const api = new TealchartApi('BTCUSDT', '60');
  const line = (await api.createPositionLine()) as InternalPositionLineAdapter;
  return { api, line };
}

describe('position line context menu adapter API', () => {
  it('carries items and the click callback through render data', async () => {
    const { line } = await createLine();
    const onClick = vi.fn();
    line.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]).onContextMenuItemClick(onClick);

    const data = line._getRenderData();
    expect(data.contextMenuItems).toEqual([{ id: 'chase', text: 'Chase this order' }]);
    expect(data.callbacks?.onContextMenuItemClick).toBe(onClick);
    expect(line.getContextMenuItems()).toEqual([{ id: 'chase', text: 'Chase this order' }]);
  });

  it('copies the items, so a host mutating its array cannot change the menu', async () => {
    const { line } = await createLine();
    const items = [{ id: 'chase', text: 'Chase this order' }];
    line.setContextMenuItems(items);
    items[0].text = 'Something else';
    items.push({ id: 'other', text: 'Other' });

    expect(line.getContextMenuItems()).toEqual([{ id: 'chase', text: 'Chase this order' }]);
  });

  it('freezes the stored items, so a retained item cannot be re-labelled or re-keyed', async () => {
    const { line } = await createLine();
    line.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    const [item] = line.getContextMenuItems();
    expect(Object.isFrozen(item)).toBe(true);
  });

  it('keeps one items array across reads, so native snapshot reuse sees no change', async () => {
    const { line } = await createLine();
    line.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    expect(line._getRenderData().contextMenuItems).toBe(line._getRenderData().contextMenuItems);
  });

  it('notifies the chart when items or the callback change', async () => {
    const { api, line } = await createLine();
    const notify = vi.spyOn(api as unknown as { _notifyLinesChanged: () => void }, '_notifyLinesChanged');
    notify.mockImplementation(() => undefined);
    line.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    line.onContextMenuItemClick(vi.fn());
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('starts with no menu', async () => {
    const { line } = await createLine();
    expect(line.getContextMenuItems()).toEqual([]);
    expect(hasOrderLineContextMenu(line._getRenderData())).toBe(false);
  });
});

function makeLine(overrides: Partial<PositionLineRenderData> = {}): PositionLineRenderData {
  return {
    id: 'position_1',
    contextMenuItems: [
      { id: 'chase', text: 'Chase this order' },
      { id: 'later', text: 'Later', enabled: false },
    ],
    callbacks: { onContextMenuItemClick: vi.fn() },
    ...overrides,
  } as PositionLineRenderData;
}

describe('position line context menu items', () => {
  it('needs both items and a click callback', () => {
    expect(getOrderLineContextMenuItems(makeLine({ callbacks: {} }))).toEqual([]);
    expect(getOrderLineContextMenuItems(makeLine({ contextMenuItems: [] }))).toEqual([]);
    expect(getOrderLineContextMenuItems(makeLine({ contextMenuItems: undefined }))).toEqual([]);
    expect(getOrderLineContextMenuItems(null)).toEqual([]);
    expect(getOrderLineContextMenuItems(makeLine())).toHaveLength(2);
  });

  it('hides the menu while an OEMS action on the line is pending', () => {
    const pending = makeLine({
      actionState: { kind: 'cancel', isPending: true, isAwaitingCallback: true, isAwaitingConfirmation: false },
    });
    expect(hasOrderLineContextMenu(pending)).toBe(false);
  });

  it('builds generic menu rows and reports the clicked item with the anchor', () => {
    const line = makeLine();
    const rows = buildOrderLineContextMenuItems(line, { anchorX: 140, anchorY: 220 }, () => line);
    expect(rows.map(({ text, enabled }) => ({ text, enabled }))).toEqual([
      { text: 'Chase this order', enabled: true },
      { text: 'Later', enabled: false },
    ]);

    rows[0].click();
    expect(line.callbacks?.onContextMenuItemClick).toHaveBeenCalledWith({
      itemId: 'chase',
      anchorX: 140,
      anchorY: 220,
    });
  });

  it('does nothing when the line is gone, pending, or no longer offers the item at click time', () => {
    const line = makeLine();
    const onClick = line.callbacks!.onContextMenuItemClick!;
    const current: { value: PositionLineRenderData | undefined } = { value: line };
    const rows = buildOrderLineContextMenuItems(line, { anchorX: 0, anchorY: 0 }, () => current.value);

    current.value = undefined;
    rows[0].click();
    current.value = makeLine({
      callbacks: { onContextMenuItemClick: onClick },
      actionState: { kind: 'cancel', isPending: true, isAwaitingCallback: false, isAwaitingConfirmation: true },
    });
    rows[0].click();
    current.value = makeLine({ callbacks: { onContextMenuItemClick: onClick }, contextMenuItems: [] });
    rows[0].click();
    current.value = makeLine({
      callbacks: { onContextMenuItemClick: onClick },
      contextMenuItems: [{ id: 'chase', text: 'Chase this order', enabled: false }],
    });
    rows[0].click();

    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls the callback the line holds at click time, not the one it opened with', () => {
    const opened = makeLine();
    const replacement = vi.fn();
    const rows = buildOrderLineContextMenuItems(opened, { anchorX: 1, anchorY: 2 }, () =>
      makeLine({ callbacks: { onContextMenuItemClick: replacement } }),
    );
    rows[0].click();
    expect(replacement).toHaveBeenCalledWith({ itemId: 'chase', anchorX: 1, anchorY: 2 });
    expect(opened.callbacks?.onContextMenuItemClick).not.toHaveBeenCalled();
  });
});
