import { describe, expect, it, vi } from 'vitest';

import { getTealchartApiLineRenderSnapshot, TealchartApi } from './TealchartApi';

// TEAL-453: a line's render data is one frozen object per change, so an unchanged line keeps
// its identity through every snapshot and the per-line memos downstream hold.
describe('trade-line render data identity', () => {
  async function fixture() {
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine({ price: 100 });
    const other = await api.createOrderLine({ price: 90 });
    const position = await api.createPositionLine();
    position.setPrice(95).setPnl('+$1.00');
    const read = () => getTealchartApiLineRenderSnapshot(api);
    const cleanup = () => {
      api.dispose();
      frame.mockRestore();
    };
    return { api, order, other, position, read, cleanup };
  }

  it('hands back the same frozen object until the line changes', async () => {
    const { order, position, read, cleanup } = await fixture();
    try {
      const before = read();
      expect(Object.isFrozen(before.orderLines[0])).toBe(true);
      expect(read().orderLines[0]).toBe(before.orderLines[0]);
      expect(read().positionLines[0]).toBe(before.positionLines[0]);

      // Re-applying an unchanged value keeps the object.
      order.setPrice(100).setText('');
      expect(read().orderLines[0]).toBe(before.orderLines[0]);

      order.setPrice(101);
      position.setPnl('+$2.00');
      const after = read();
      expect(after.orderLines[0]).not.toBe(before.orderLines[0]);
      expect(after.orderLines[0]!.price).toBe(101);
      expect(after.orderLines[1]).toBe(before.orderLines[1]);
      expect(after.positionLines[0]!.pnl).toBe('+$2.00');
    } finally {
      cleanup();
    }
  });

  it('says when a line was added or dropped, and only then', async () => {
    const frames: FrameRequestCallback[] = [];
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    const api = new TealchartApi('BTCUSDT', '60');
    try {
      const changed = vi.fn();
      api.setOnLinesChanged(changed);
      const line = await api.createOrderLine({ price: 100 });
      await api.createPositionLine();
      expect(changed.mock.calls).toEqual([[true], [true]]);

      changed.mockClear();
      frames.splice(0);
      line.setPrice(101);
      frames.splice(0).forEach((callback) => callback(0));
      expect(changed.mock.calls).toEqual([[]]);

      changed.mockClear();
      api.clearAllOrderLines();
      expect(changed.mock.calls).toEqual([[true]]);
    } finally {
      api.dispose();
      frame.mockRestore();
    }
  });

  it('reads a newly registered callback, and editable follows onMove', async () => {
    const { order, position, read, cleanup } = await fixture();
    try {
      expect(read().orderLines[0]!.editable).toBe(false);
      const move = vi.fn();
      order.onMove(move);
      const line = read().orderLines[0]!;
      expect(line.editable).toBe(true);
      line.callbacks?.onMove?.(105);
      expect(move.mock.calls[0]?.[0]).toBe(105);

      const close = vi.fn();
      position.onClose(close);
      expect(read().positionLines[0]!.callbacks?.onClose).toBeDefined();
    } finally {
      cleanup();
    }
  });
});
