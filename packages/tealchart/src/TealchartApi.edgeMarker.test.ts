import { describe, expect, it, vi } from 'vitest';

import { getTealchartApiLineRenderSnapshot, TealchartApi } from './TealchartApi';

describe('stop indicators on trade-line adapters (TEAL-632)', () => {
  async function fixture() {
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine({ price: 93414 });
    const position = await api.createPositionLine();
    const read = () => getTealchartApiLineRenderSnapshot(api);
    const cleanup = () => {
      api.dispose();
      frame.mockRestore();
    };
    return { order, position, read, cleanup };
  }

  it('carries an order edge marker into a new render snapshot, and clears it on null or empty', async () => {
    const { order, read, cleanup } = await fixture();
    try {
      const before = read().orderLines[0];
      expect(order.setEdgeMarkerText('Auto SL 93,414.0')).toBe(order);
      const marked = read().orderLines[0];
      expect(marked).not.toBe(before);
      expect(marked?.edgeMarkerText).toBe('Auto SL 93,414.0');

      order.setEdgeMarkerText('Auto SL 93,414.0');
      expect(read().orderLines[0]).toBe(marked);

      order.setEdgeMarkerText(null);
      expect(read().orderLines[0]?.edgeMarkerText).toBeUndefined();
      order.setEdgeMarkerText('x');
      order.setEdgeMarkerText('');
      expect(read().orderLines[0]?.edgeMarkerText).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it('carries a position stop chip into a new render snapshot, and clears it on null', async () => {
    const { position, read, cleanup } = await fixture();
    try {
      expect(position.setStopLossText('SL 93,414')).toBe(position);
      const chipped = read().positionLines[0];
      expect(chipped?.stopLossText).toBe('SL 93,414');
      position.setStopLossText('SL 93,414');
      expect(read().positionLines[0]).toBe(chipped);
      position.setStopLossText(null);
      expect(read().positionLines[0]?.stopLossText).toBeUndefined();
    } finally {
      cleanup();
    }
  });
});
