// @vitest-environment node
import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { SharedSessionOptions } from './SharedDrawingSession';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSharedRoom } from '../test/fakeSharedRoom';
import { IndicatorChart, indicatorOf, lineOn } from '../test/sharedIndicatorChart';
import { createSharedSnapshot, listSharedIndicators } from './protocol';
import { splitSharedChart } from './SharedDrawingSession';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});
/** Runs microtasks too, where a chart reports what it was given. */
const settle = (ms = 1_000) => vi.advanceTimersByTimeAsync(ms);

const secret: BuiltinIndicator = {
  id: 'my-script',
  name: 'My secret edge',
  category: 'other',
  overlay: false,
  code: 'plot(close * 1.2345)',
  sourceKind: 'custom_tealchart_study',
  sourceId: 'internal-row-77',
  sourceHash: 'hash-99',
};
/** With the id a chart gives it. */
const MINE = 'private_mine';
const ownScript = indicatorOf('my-script', MINE, {
  name: 'My secret edge',
  sourceKind: 'custom_tealchart_study',
  sourceId: 'internal-row-77',
  sourceHash: 'hash-99',
  inputs: { input_Key: 'tell nobody' },
});

type Own = ConstructorParameters<typeof IndicatorChart>[1];
const join = async (room: FakeSharedRoom, name: string, own: Own = {}, options: Partial<SharedSessionOptions> = {}) => {
  const chart = new IndicatorChart(room.join(name, name === 'ann' ? 'owner' : 'editor'), own, options);
  chart.connection.open();
  await settle();
  return chart;
};
const startPair = async (annOwn: Own = {}, bobOwn: Own = {}, room = new FakeSharedRoom()) => {
  const ann = await join(room, 'ann', annOwn, { shareOwnDrawings: true });
  const bob = await join(room, 'bob', bobOwn);
  return { room, ann, bob };
};
const rejections = (chart: IndicatorChart) => chart.events.filter(({ type }) => type === 'rejected');

describe('indicators in a shared session', () => {
  it('gives everyone the owner’s indicators, panes and the drawings on them, and their own back at the end', async () => {
    const own = { indicators: [indicatorOf('ema', 'e', { inputs: { input_Length: 50 } }), indicatorOf('rsi', 'r')] };
    const guest = { indicators: [indicatorOf('macd', 'm')], drawings: [lineOn(MINE, 'pane:m')] };
    const { ann, bob } = await startPair({ ...own, drawings: [lineOn('a'), lineOn('b', 'pane:r')] }, guest);
    expect(bob.indicators).toMatchObject([
      { id: 'e', builtinId: 'ema', inputs: { input_Length: 50 }, paneId: undefined },
      { id: 'r', builtinId: 'rsi', paneId: 'pane:r' },
    ]);
    expect(bob.drawingIds).toEqual(['a', 'b']);
    expect(ann.indicators).toEqual(own.indicators);
    bob.session.leave();
    expect([bob.indicators, bob.drawings]).toEqual([guest.indicators, guest.drawings]);
    expect([ann.ownChanges, bob.ownChanges]).toEqual([0, 0]);
  });

  it('brings every change to the others, and keeps the objects of what did not change', async () => {
    const { ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e')] });
    const untouched = bob.get('e');
    ann.add(indicatorOf('rsi', 'r'));
    await settle();
    expect(bob.ids).toEqual(['e', 'r']);
    bob.edit('r', { inputs: { input_Length: 7 }, styleOverrides: [{ plotId: 'plot_RSI', color: '#ff0000' }] });
    await settle();
    expect(ann.get('r')).toMatchObject({ inputs: { input_Length: 7 }, styleOverrides: [{ plotId: 'plot_RSI', color: '#ff0000' }] });
    ann.edit('r', { isVisible: false });
    await settle();
    expect(bob.get('r')).toMatchObject({ isVisible: false, inputs: { input_Length: 7 } });
    ann.edit('r', { paneId: undefined });
    await settle();
    expect(bob.get('r')!.paneId).toBeUndefined();
    expect(bob.get('e')).toBe(untouched);
    bob.remove('r');
    await settle();
    expect(ann.ids).toEqual(['e']);
  });

  it('keeps the settings of a built-in one on a chart that cannot draw it, and lets that chart hide it', async () => {
    const settings = { inputs: { input_Length: 7 }, styleOverrides: [{ plotId: 'plot_RSI', color: '#ff0000' }] };
    const own = { indicators: [indicatorOf('rsi', 'r', settings), indicatorOf('ema', 'e')] };
    const { room, ann, bob } = await startPair(own, { lacks: ['rsi'] });
    expect(bob.get('r')).toMatchObject({ inputs: {}, sharedNotice: 'notAvailable' });
    bob.edit('e', { isVisible: false });
    await settle();
    expect(ann.get('e')!.isVisible).toBe(false);
    expect(ann.get('r')).toMatchObject(settings);
    bob.edit('r', { isVisible: false });
    await settle();
    expect(ann.get('r')).toMatchObject({ ...settings, isVisible: false });

    const viewer = new IndicatorChart(room.join('cat', 'viewer'), { lacks: ['rsi'] });
    viewer.connection.open();
    await settle();
    expect(viewer.get('r')).toMatchObject({ sharedNotice: 'notAvailable' });
    expect(rejections(viewer)).toEqual([]);
  });

  it('ends with the last change for everyone when two people change one indicator at once, as with a drawing', async () => {
    const { ann, bob } = await startPair({ indicators: [indicatorOf('macd', 'm')] });
    ann.edit('m', { inputs: { 'input_Fast Length': 5 } });
    await settle();
    ann.connection.break();
    ann.edit('m', { inputs: { 'input_Fast Length': 5, 'input_Slow Length': 30 } });
    bob.edit('m', { isVisible: false });
    await settle();
    ann.connection.open();
    await settle();
    expect(ann.get('m')).toMatchObject({ isVisible: true, inputs: { 'input_Fast Length': 5, 'input_Slow Length': 30 } });
    const { inputs, isVisible, paneId } = ann.get('m')!;
    expect(bob.get('m')).toMatchObject({ inputs, isVisible, paneId });
  });

  it('sends nothing of a private indicator but that it is there, and its owner still sees it', async () => {
    const { room, ann, bob } = await startPair({ indicators: [ownScript], custom: [secret] });
    ann.edit(MINE, { inputs: { input_Key: 'still nobody' } });
    await settle();
    ann.edit(MINE, { isVisible: false });
    await settle();
    const traffic = JSON.stringify([room.received, room.state.indicators.get(MINE)]);
    for (const text of ['secret', 'nobody', 'internal', 'hash-99', 'close', 'my-script']) expect(traffic).not.toContain(text);
    expect(bob.get(MINE)).toMatchObject({ name: '', builtinId: '', isVisible: false, paneId: `pane:${MINE}`, sharedNotice: 'private' });
    expect(ann.get(MINE)).toMatchObject({ ...ownScript, isVisible: false, inputs: { input_Key: 'still nobody' } });
    bob.edit(MINE, { isVisible: true });
    await settle();
    expect(ann.get(MINE)).toMatchObject({ builtinId: 'my-script', isVisible: true, inputs: { input_Key: 'still nobody' } });
  });

  it('hides an id that says where an indicator comes from, in panes too, and its owner knows it after a reload', async () => {
    const script = { ...ownScript, id: 'my-script_1700', paneId: 'pane:my-script_1700' };
    const guest = indicatorOf('rsi', 'r', { paneId: script.paneId });
    const own = { indicators: [script, guest], custom: [secret], drawings: [lineOn('d', script.paneId)] };
    const { room, ann, bob } = await startPair(own);
    expect(JSON.stringify(room.received)).not.toContain('my-script');
    const [hidden, rsi] = bob.indicators;
    expect(hidden!.id).toMatch(/^private_[0-9a-z]{1,7}$/);
    expect([hidden!.paneId, rsi!.paneId, bob.drawings[0]!.paneId]).toEqual(Array(3).fill(`pane:${hidden!.id}`));
    expect(ann.get(hidden!.id)).toMatchObject({ builtinId: 'my-script', inputs: script.inputs });
    ann.session.leave();
    expect([ann.indicators, ann.drawings]).toEqual([own.indicators, own.drawings]);
    const again = await join(room, 'ann', { ...own });
    expect(again.get(hidden!.id)).toMatchObject({ builtinId: 'my-script', inputs: script.inputs });
  });

  it('lets nothing out that says where an indicator comes from: messages, the stored room, errors, unsent edits', async () => {
    const script = { ...ownScript, id: 'my-script_1700', paneId: 'pane:my-script_1700' };
    const own = { indicators: [script], custom: [secret], drawings: [lineOn('d', script.paneId)] };
    const { room, ann, bob } = await startPair(own);
    const other = { ...script, id: 'my-script_1800', paneId: 'pane:my-script_1800' };
    // Added from a layout or template of the own chart, and drawings pasted from it, one of them mid-drag.
    ann.add(other);
    await settle();
    ann.draw([...ann.drawings, lineOn('pasted', script.paneId), lineOn('elsewhere', 'pane:my-script_9')]);
    ann.held = ['dragged'];
    ann.draw([...ann.drawings, lineOn('dragged', other.paneId, 5)]);
    await settle();
    ann.held = [];
    ann.draw([...ann.drawings]);
    await settle();
    expect(bob.drawings.find(({ id }) => id === 'pasted')!.paneId).toBe(bob.indicators[0]!.paneId);
    expect(bob.drawings.find(({ id }) => id === 'dragged')!.paneId).toBe(bob.indicators[1]!.paneId);

    // A refusal, and edits the room never got.
    for (let count = 0; count < 24; count++) ann.add({ ...script, id: `my-script_2${count}`, paneId: script.paneId });
    await settle();
    expect(rejections(ann)).not.toEqual([]);
    ann.connection.break();
    ann.edit(ann.ids[0]!, { isVisible: false });
    ann.draw([...ann.drawings, lineOn('offline', script.paneId)]);
    ann.session.leave();
    const ended = ann.events.at(-1);
    const unsent = ended?.type === 'ended' ? ended.unsent : undefined;
    expect(unsent?.changes.length).toBeGreaterThan(0);

    const out = { messages: room.received, stored: createSharedSnapshot(room.state), unsent, seen: bob.events };
    for (const [route, content] of Object.entries(out)) {
      for (const text of ['my-script', 'secret', 'nobody', 'internal', 'hash-99']) {
        expect(JSON.stringify(content), route).not.toContain(text);
      }
    }
    expect(JSON.stringify(rejections(ann))).not.toContain('my-script');
  });

  it('shows a listed one by its name, and to somebody who has it with its default settings', async () => {
    const indicators = { getListing: () => ({ ref: 'public-5', name: 'Squeeze Pro' }) };
    const room = new FakeSharedRoom();
    await join(room, 'ann', { indicators: [ownScript], custom: [secret] }, { shareOwnDrawings: true, indicators });
    const bob = await join(room, 'bob');
    const findListed = (ref: string) => (ref === 'public-5' ? 'bought' : null);
    const cat = await join(room, 'cat', { custom: [{ ...secret, id: 'bought' }] }, { indicators: { findListed } });
    expect(bob.get(MINE)).toMatchObject({ name: 'Squeeze Pro', sharedNotice: 'notAvailable' });
    expect(cat.get(MINE)).toMatchObject({ builtinId: 'bought', sharedNotice: 'defaultSettings', inputs: {} });
    expect(JSON.stringify(room.received)).not.toContain('tell nobody');
  });

  it('keeps the settings somebody gave a listed one on their chart, whatever the others and the host do', async () => {
    const indicators = { getListing: () => ({ ref: 'public-5', name: 'Squeeze Pro' }) };
    const room = new FakeSharedRoom();
    const ann = await join(room, 'ann', { indicators: [ownScript], custom: [secret] }, { shareOwnDrawings: true, indicators });
    const custom = [{ ...secret, id: 'bought' }];
    const cat = await join(room, 'cat', { custom }, { indicators: { findListed: () => 'bought' } });
    cat.edit(MINE, { inputs: { input_Key: 'cat’s own' } });
    await settle();
    cat.session.handleAvailableIndicators();
    await settle();
    expect(cat.get(MINE)).toMatchObject({ builtinId: 'bought', inputs: { input_Key: 'cat’s own' } });
    ann.edit(MINE, { isVisible: false });
    await settle();
    expect(cat.get(MINE)).toMatchObject({ builtinId: 'bought', isVisible: false, inputs: { input_Key: 'cat’s own' } });
    expect(JSON.stringify(room.received)).not.toContain('cat’s own');

    custom.length = 0;
    cat.session.handleAvailableIndicators();
    await settle();
    expect(cat.get(MINE)).toMatchObject({ name: 'Squeeze Pro', sharedNotice: 'notAvailable' });
  });

  it('keeps one that shows the account on its own chart, where its owner can still change it', async () => {
    const { room, ann, bob } = await startPair({ indicators: [indicatorOf('pnlCard', 'pnl'), indicatorOf('ema', 'e')] });
    expect([ann.ids, bob.ids]).toEqual([['e', 'pnl'], ['e']]);
    ann.edit('pnl', { isVisible: false });
    bob.add(indicatorOf('risk', 'risk'));
    await settle();
    expect([ann.ownChanges, bob.ownChanges]).toEqual([1, 1]);
    expect(ann.session.ownIndicators.find(({ id }) => id === 'pnl')!.isVisible).toBe(false);
    expect(JSON.stringify(room.received)).not.toMatch(/pnl|risk/);
    expect(bob.events).toContainEqual({ type: 'notShared', drawingId: 'risk', error: 'this indicator is not shared' });
    bob.session.leave();
    expect(bob.ids).toEqual(['risk']);
  });

  it('undoes only the own changes, drawings and indicators in the order they were made', async () => {
    const { ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e')] });
    ann.add(indicatorOf('rsi', 'r'));
    await settle();
    ann.draw([...ann.drawings, lineOn('onPane', 'pane:r')]);
    await settle();
    bob.edit('e', { isVisible: false });
    ann.remove('r');
    await settle();
    expect([bob.ids, bob.drawingIds]).toEqual([['e'], ['onPane']]);
    expect(ann.session.undo()).toBe(true);
    await settle();
    expect(bob.ids).toEqual(['e', 'r']);
    expect([ann.session.undo(), ann.session.undo(), ann.session.undo()]).toEqual([true, true, false]);
    await settle();
    expect([bob.ids, bob.drawingIds, ann.get('e')!.isVisible]).toEqual([['e'], [], false]);
    expect([ann.session.redo(), ann.session.redo(), ann.session.redo()]).toEqual([true, true, true]);
    await settle();
    expect([bob.ids, bob.drawingIds]).toEqual([['e'], ['onPane']]);
  });

  it('does not undo what somebody else changed since, and says so', async () => {
    const { ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e')] });
    ann.edit('e', { inputs: { input_Length: 9 } });
    await settle();
    bob.edit('e', { inputs: { input_Length: 99 } });
    await settle();
    expect(ann.session.undo()).toBe(false);
    const drawings = [{ id: 'e', kind: 'indicator', memberId: 'bob', name: 'bob' }];
    expect(ann.events.at(-1)).toEqual({ type: 'undoSkipped', action: 'undo', drawings });
    expect(ann.get('e')!.inputs).toEqual({ input_Length: 99 });
  });

  it('brings a removed private indicator back to its owner as it was', async () => {
    const { ann, bob } = await startPair({ indicators: [ownScript], custom: [secret] });
    ann.remove(MINE);
    await settle();
    expect(bob.ids).toEqual([]);
    ann.session.undo();
    await settle();
    expect(ann.get(MINE)).toMatchObject(ownScript);
    expect(bob.get(MINE)).toMatchObject({ sharedNotice: 'private' });
  });

  it('puts a viewer’s change back', async () => {
    const { room, ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e')] });
    room.setRole(bob.connection, 'viewer');
    await settle();
    bob.edit('e', { isVisible: false });
    bob.remove('e');
    await settle();
    expect(bob.get('e')).toMatchObject({ isVisible: true });
    expect(ann.get('e')!.isVisible).toBe(true);
    expect(rejections(bob)).toEqual(Array(2).fill({ type: 'rejected', reason: 'readOnly', drawingIds: ['e'] }));
  });

  it('keeps to the limit, and says so', async () => {
    const many = Array.from({ length: 30 }, (_, index) => indicatorOf('ema', `e${index}`));
    const { room, ann, bob } = await startPair({ indicators: many });
    expect([room.state.indicators.size, bob.ids.length]).toEqual([25, 25]);
    bob.add(indicatorOf('ema', 'more'));
    await settle();
    expect(rejections(bob)).toEqual([{ type: 'rejected', reason: 'tooManyIndicators', drawingIds: ['more'] }]);
    expect([bob.ids.length, ann.ids.length]).toEqual([25, 25]);
  });

  it('sends edits made while away with the next session, private ones too', async () => {
    const { room, ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e'), ownScript], custom: [secret] });
    ann.connection.break();
    ann.edit('e', { inputs: { input_Length: 33 } });
    ann.add(indicatorOf('rsi', 'r'));
    ann.session.leave();
    const ended = ann.events.at(-1);
    const unsentEdits = ended?.type === 'ended' ? JSON.parse(JSON.stringify(ended.unsent)) : undefined;
    const again = await join(room, 'ann', { indicators: [...ann.indicators], custom: [secret] }, { unsentEdits });
    expect(bob.get('e')!.inputs).toEqual({ input_Length: 33 });
    expect(bob.ids).toEqual(['e', MINE, 'r']);
    expect(again.get(MINE)).toMatchObject(ownScript);
  });

  it('gives an indicator another id, and its pane too, when the room has used it', async () => {
    const { room, ann, bob } = await startPair({ indicators: [indicatorOf('rsi', 'r')] });
    ann.remove('r');
    await settle();
    bob.add(indicatorOf('rsi', 'r'));
    await settle();
    const [record] = listSharedIndicators(room.state);
    expect(record!.indicator.id).not.toBe('r');
    expect(record!.indicator.paneId).toBe(`pane:${record!.indicator.id}`);
    expect([ann.ids, bob.ids]).toEqual([[record!.indicator.id], [record!.indicator.id]]);
  });

  it('takes a layout into the user’s own, never into the room', async () => {
    const { ann, bob } = await startPair({ indicators: [indicatorOf('ema', 'e')] });
    const layout = [indicatorOf('macd', 'm'), indicatorOf('pnlCard', 'pnl')];
    bob.session.replaceOwnIndicators(layout);
    await settle();
    expect([ann.ids, bob.ids]).toEqual([['e'], ['e', 'pnl']]);
    bob.session.leave();
    expect(bob.indicators).toEqual(layout);
  });

  describe('what the owner has when it is over', () => {
    const script = { ...ownScript, id: 'my-script_1700', paneId: 'pane:my-script_1700' };
    const own = {
      indicators: [indicatorOf('ema', 'e'), indicatorOf('rsi', 'r'), script, indicatorOf('pnlCard', 'pnl')],
      custom: [secret],
    };
    const end = ({ drawings, indicators, session }: IndicatorChart) =>
      splitSharedChart(drawings, indicators, session);

    it('keeps what they drew themselves where their chart has a place, and offers it after a reload', async () => {
      const { room, ann } = await startPair(own);
      const paneIds = ['main', 'pane:r', ann.indicators[2]!.paneId!];
      ann.draw(paneIds.map((paneId, index) => lineOn(`d${index}`, paneId)));
      await settle();
      const nothing = { drawings: [], indicators: [] };
      const places = ['main', 'pane:r', script.paneId];
      expect(end(ann).kept.map(({ paneId }) => paneId)).toEqual(places);
      expect(end(ann).offered).toEqual(nothing);
      ann.session.leave();
      const again = await join(room, 'ann', own);
      // The room says who changed a drawing last, not who made it.
      expect(end(again).kept).toEqual([]);
      expect(end(again).offered.indicators).toEqual([]);
      expect(end(again).offered.drawings.map(({ paneId }) => paneId)).toEqual(places);
    });

    it('offers new indicators with the drawings on them, and new settings of the own ones, which stay as they were', async () => {
      const { ann, bob } = await startPair(own);
      const [, , hidden] = ann.indicators;
      ann.edit('e', { inputs: { input_Length: 77 } });
      ann.edit(hidden!.id, { inputs: { input_Key: 'new' } });
      ann.edit('pnl', { isVisible: false });
      bob.add(indicatorOf('macd', 'm'));
      await settle();
      ann.draw([lineOn('a'), lineOn('onMacd', 'pane:m')]);
      await settle();
      const { kept, offered } = end(ann);
      expect(kept.map(({ id }) => id)).toEqual(['a']);
      expect(offered.indicators).toMatchObject([
        { builtinId: 'ema', inputs: { input_Length: 77 } },
        { builtinId: 'my-script', inputs: { input_Key: 'new' } },
        { builtinId: 'macd' },
      ]);
      expect(offered.drawings.map(({ paneId }) => paneId)).toEqual([offered.indicators[2]!.paneId]);
      ann.session.leave();
      const [ema, rsi, mine, pnl] = ann.indicators;
      expect([ema, rsi, mine]).toEqual(own.indicators.slice(0, 3));
      expect(pnl!.isVisible).toBe(false);
    });

    it('only offers what others drew, and what they drew themselves once somebody else changed it', async () => {
      const { room, ann, bob } = await startPair(own);
      ann.draw([lineOn('mine'), lineOn('mine, then bob’s')]);
      bob.draw([...bob.drawings, lineOn('bob’s'), lineOn('bob’s, then mine')]);
      await settle();
      const move = (chart: IndicatorChart, id: string) =>
        chart.draw(chart.drawings.map((drawing) => (drawing.id === id ? lineOn(id, 'main', 7) : drawing)));
      move(bob, 'mine, then bob’s');
      move(ann, 'bob’s, then mine');
      await settle();
      ann.connection.break();
      ann.draw([...ann.drawings, lineOn('not sent yet')]);
      const keptIds = () => end(ann).kept.map(({ id }) => id).sort();
      expect(keptIds()).toEqual(['mine', 'not sent yet']);
      expect(end(ann).offered.drawings).toHaveLength(3);
      ann.connection.open();
      await settle();
      bob.held = ['mine'];
      move(bob, 'mine');
      await settle();
      expect(room.received.some(({ type }) => type === 'preview')).toBe(true);
      expect(keptIds()).toEqual(['not sent yet']);
    });

    it('offers what somebody else changed even when the owner changed it again after that', async () => {
      const { ann, bob } = await startPair(own);
      ann.draw([lineOn('a'), lineOn('b')]);
      await settle();
      bob.draw([lineOn('a', 'main', 7), bob.drawings[1]!]);
      await settle();
      ann.draw([lineOn('a', 'main', 8), lineOn('b', 'main', 9)]);
      await settle();
      expect(end(ann).kept.map(({ id }) => id)).toEqual(['b']);
      expect(end(ann).offered.drawings).toMatchObject([{ price: 8 }]);
    });

    it('offers what somebody else changed while the owner was away, before their chart knew it had arrived', async () => {
      const late = { delay: () => 0, isDuplicated: () => false, isLateAfterBreak: () => true };
      const { room, ann, bob } = await startPair(own, {}, new FakeSharedRoom('TEST:BTCUSDT', late));
      ann.draw([lineOn('arrived'), lineOn('mine')]);
      ann.connection.break();
      ann.draw([...ann.drawings, lineOn('waiting')]);
      await settle();
      bob.draw(bob.drawings.map((drawing) => (drawing.id === 'arrived' ? lineOn('arrived', 'main', 7) : drawing)));
      await settle();
      ann.session.leave();
      const ended = ann.events.at(-1);
      const unsentEdits = ended?.type === 'ended' ? ended.unsent : undefined;
      const again = await join(room, 'ann', own, { unsentEdits });
      again.draw(again.drawings.map((drawing) => (drawing.id === 'arrived' ? lineOn('arrived', 'main', 8) : drawing)));
      await settle();
      expect(end(again).kept.map(({ id }) => id)).toEqual(['mine', 'waiting']);
      expect(end(again).offered.drawings).toMatchObject([{ price: 8 }]);
    });

    it('puts a copied indicator on the pane it was on, when that is one of the owner’s', async () => {
      const { ann, bob } = await startPair({ ...own, drawings: [lineOn('onRsi', 'pane:r')] });
      bob.add(indicatorOf('macd', 'm', { paneId: 'pane:r' }));
      bob.draw([lineOn('onRsi', 'pane:r', 40)]);
      await settle();
      const { indicators, drawings } = end(ann).offered;
      expect(indicators).toMatchObject([{ builtinId: 'macd', paneId: 'pane:r' }]);
      expect(drawings).toMatchObject([{ paneId: 'pane:r', price: 40 }]);
    });

    it('knows the pane of a script of their own in a layout whose numbered panes cannot be read yet', async () => {
      const numbered = { paneId: undefined };
      const unknown = { ...ownScript, ...numbered, id: 'other_1', builtinId: 'other-script', sourceId: 'internal-row-78' };
      const layout = { indicators: [{ ...script, ...numbered }, unknown], custom: [secret] };
      const { ann } = await startPair(layout);
      const { paneId } = ann.indicators[0]!;
      expect(paneId).toBeDefined();
      ann.draw([lineOn('onScript', paneId)]);
      await settle();
      expect(end(ann).kept).toMatchObject([{ id: 'onScript', paneId: script.paneId }]);
      expect(end(ann).offered).toEqual({ drawings: [], indicators: [] });
    });

    it('has the own drawings a guest deleted or moved back as they were, and offers what the guest made', async () => {
      const drawings = [
        lineOn('deleted'),
        lineOn('moved'),
        lineOn('hidden'),
        lineOn('same', script.paneId),
        lineOn('onScript', script.paneId),
        lineOn('onRsi', 'pane:r'),
        lineOn('unread', 'pane_9'),
      ];
      const { ann, bob } = await startPair({ ...own, drawings }, { drawings: [lineOn('guest')] });
      const [, , hidden, same, onScript] = bob.drawings;
      const moved = [lineOn('moved', 'main', 250), { ...onScript!, price: 7 } as typeof same, lineOn('onRsi', 'pane:r', 40)];
      bob.draw([...moved, { ...hidden!, visible: false }, same!, lineOn('new')] as typeof drawings);
      bob.edit('r', { isVisible: false });
      await settle();
      expect(ann.drawingIds).not.toContain('deleted');
      const { kept, offered } = end(ann);
      expect(kept).toEqual([]);
      expect(offered.indicators).toEqual([]);
      // Under ids of their own, and on the panes the owner's chart has.
      expect(offered.drawings).toMatchObject([
        { paneId: 'main', price: 250 },
        { paneId: script.paneId, price: 7 },
        { paneId: 'pane:r', price: 40 },
        { paneId: 'main', price: 100 },
      ]);
      const ids = new Set(drawings.map(({ id }) => id));
      expect(offered.drawings.filter(({ id }) => ids.has(id))).toEqual([]);
      ann.session.leave();
      bob.session.leave();
      expect(ann.drawings).toEqual(drawings);
      expect(ann.get('r')!.isVisible).toBe(true);
      expect(bob.drawingIds).toEqual(['guest']);
    });

    it('counts only what a copy can hold, not somebody else’s private indicator', async () => {
      const { ann, bob } = await startPair({ indicators: [] }, { custom: [secret] });
      bob.add(ownScript);
      await settle();
      bob.draw([lineOn('onPrivate', `pane:${MINE}`)]);
      await settle();
      expect(ann.drawings).toHaveLength(1);
      expect(end(ann)).toEqual({ kept: [], offered: { drawings: [], indicators: [] } });
    });
  });

  it('shares a layout with numbered panes, and one it does not know, without changing either', async () => {
    const numbered = { paneId: undefined };
    const own = [indicatorOf('rsi', 'r', numbered), { ...ownScript, ...numbered }, indicatorOf('ema', 'e')];
    const { ann, bob } = await startPair({ indicators: own, drawings: [lineOn('a', 'pane:r'), lineOn('b', 'pane_2')] });
    expect(bob.indicators.map(({ builtinId, paneId, sharedNotice }) => [builtinId, paneId, sharedNotice])).toEqual([
      ['rsi', 'pane:r', undefined],
      ['', undefined, 'private'],
      ['ema', undefined, undefined],
    ]);
    expect(bob.drawings.map(({ id }) => id)).toEqual(['a']);
    expect(ann.indicators[1]).toMatchObject({ name: ownScript.name, sharedNotice: 'notAvailable' });
    ann.draw([...ann.drawings, lineOn('new', 'pane:r')]);
    await settle();
    const { kept, offered } = splitSharedChart(ann.drawings, ann.indicators, ann.session);
    expect(kept.map(({ id, paneId }) => [id, paneId])).toEqual([['new', 'pane:r']]);
    expect(offered).toEqual({ drawings: [], indicators: [] });
    ann.session.leave();
    expect(ann.indicators).toEqual(own);
  });

  it.each([
    ['the host did not ask for it', {}, { indicators: undefined }],
    ['the room cannot', { sharesIndicators: false }, {}],
  ])('shares drawings only when %s', async (_why, server, options) => {
    const room = Object.assign(new FakeSharedRoom(), server);
    const own = { indicators: [indicatorOf('rsi', 'r')], drawings: [lineOn('a'), lineOn('b', 'pane:r')] };
    const ann = await join(room, 'ann', own, { shareOwnDrawings: true, ...options });
    ann.edit('r', { isVisible: false });
    await settle();
    expect([room.drawings.map(({ id }) => id), room.state.indicators.size]).toEqual([['a'], 0]);
    expect([ann.ids, ann.drawingIds, ann.session.sharesIndicators]).toEqual([['r'], ['a', 'b'], false]);
  });

  it('settles: a chart that is given indicators sends nothing back', async () => {
    const own = { indicators: [indicatorOf('cci', 'old'), indicatorOf('rsi', 'r'), ownScript], custom: [secret], copies: true };
    const { room } = await startPair(own, { copies: true });
    const sent = room.received.filter(({ type }) => type === 'change').length;
    await settle(20_000);
    expect(sent).toBe(1);
    expect(room.received.filter(({ type }) => type === 'change')).toHaveLength(1);
  });

  it.each([1, 2, 3, 4])('ends the same on every chart after random work on a bad network (%i)', async (seed) => {
    let state = seed * 7_919;
    const random = (limit: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state % limit;
    };
    const network = {
      delay: () => random(80),
      isDuplicated: () => random(10) === 0,
      isLateAfterBreak: () => random(3) === 0,
    };
    const room = new FakeSharedRoom('TEST:BTCUSDT', network);
    const charts = [
      await join(room, 'ann', { indicators: [indicatorOf('ema', 'e'), ownScript], custom: [secret] }, { shareOwnDrawings: true }),
      await join(room, 'bob', { copies: true }),
      await join(room, 'cat'),
    ];
    let made = 0;
    for (let round = 0; round < 250; round++) {
      const chart = charts[random(charts.length)]!;
      const shared = chart.indicators.filter(({ id }) => id !== 'pnl');
      const pick = shared[random(shared.length || 1)];
      const action = random(9);
      if (action === 0 && shared.length < 12) chart.add(indicatorOf(random(2) ? 'rsi' : 'macd', `i${made++}`));
      else if (action === 1 && pick) chart.remove(pick.id);
      else if (action === 2 && pick) chart.edit(pick.id, { isVisible: !pick.isVisible });
      else if (action === 3 && pick?.builtinId === 'rsi') chart.edit(pick.id, { inputs: { input_Length: 2 + random(50) } });
      else if (action === 4) chart.draw([...chart.drawings, lineOn(`d${made++}`, pick?.paneId, random(500))]);
      else if (action === 5) chart.draw(chart.drawings.slice(1));
      else if (action === 6) chart.session.undo();
      else if (action === 7) chart.session.redo();
      else if (random(4) === 0) {
        chart.connection.break();
        await settle(random(60));
        chart.connection.open();
      }
      if (random(2)) await settle(random(120));
    }
    await settle(60_000);
    const expected = listSharedIndicators(room.state).map(({ indicator }) => indicator);
    for (const chart of charts) {
      expect(chart.events.filter(({ type }) => type === 'ended')).toEqual([]);
      expect(chart.session.isSynced).toBe(true);
      expect(chart.ids).toEqual(expected.map(({ id }) => id));
      expect(chart.indicators.map(({ isVisible }) => isVisible)).toEqual(expected.map(({ visible }) => visible));
      expect(chart.drawings).toEqual(room.drawings);
    }
  });
});
