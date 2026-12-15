# Plot input layers

Every press on the plot, whether a tap, a click, a drag start or a long-press, goes to exactly one
target. One ordered layer stack decides that target, on web and on native. The stack matches what
is painted: whatever you see on top takes the input, and nothing below it hears that input.
`interaction/plotInputLayers.ts` holds the stack and the resolver. Web (`ChartCore`, `EventManager`)
and native (`nativeCanvasTapResolver`, the tap gesture) call it and dispatch the one target it returns.

## The stack, top first

| Rank | Layer | Tap / click | Drag | Long-press, double-tap | What a claim does |
|---|---|---|---|---|---|
| — | **Chrome**: DOM and React Native controls, reserved control zones, the reset button, the crosshair "+" | its own handler | its own handler | its own handler | Resolved before the plot. The plot resolver never sees the press. |
| 1 | **Armed drawing tool** (any tool except select) | claims | claims | — | Places a point or draws. Trade labels are inert while a tool is armed. |
| 2 | **Trade labels and tags** (order, position and TP/SL labels, their controls, axis tags, "+N") | claims | claims (order body, TP/SL chip) | claims (order menu) | If the labels are behind and nothing else is hit, the tap raises them and does nothing else. Otherwise the label acts or selects. |
| 3 | **Drawings**, select tool only (the selected drawing first, handles before body, then topmost first) | claims | claims | — | Selects, or edits the drawing. |
| 4 | **Candles** (body-width column from high to low) | claims | — | — | A lone candle raises the candle layer. The tap is consumed. |
| — | **Line bodies** (order, position and TP/SL dashes) | — | TP/SL band only | — | A line body is never a tap target. Only an editable TP/SL band takes a drag, ranking just below the labels. |
| 5 | **Canvas** | claims | claims (pan) | claims (crosshair) | Crosshair and the host canvas click. If a drawing is selected, the tap only deselects it. |

**Layer selection** (`tradeLinesInFront`) moves the candles to rank 1.5, above the labels and the
drawings. Both platforms already paint raised candles over trade lines and drawings: web through the
series canvas, which sits above Konva and the main canvas, and native through its raised candle
layer.

**Overlap rule (#1644).** A tap whose target is a label or a candle changes the layer order only when
the other of the two is not also under the point. An overlapping tap still goes to the top layer,
and it never reaches the canvas.

## Rules

- **One resolver, one target.** `resolvePlotInput(kind, hits, tradeLinesInFront)` walks the stack top
  down and returns the first layer that is hit and claims that kind of input. Only that target's
  handler runs. No handler checks another handler's result afterwards, and nothing falls through
  after a claim.
- **The layer order changes in one place only:** the target's rule inside the resolver. Hover, hit
  tests and selection never re-order layers. (Selection promotes a trade line within the label
  layer. That is a draw order inside one layer, not a layer change.)
- **Each platform supplies only its geometry.** Web answers "label here?" from Konva painted pieces
  (`PriceLineManager.isTradeLayerTargetAtPoint`), native from rows, zones and tags
  (`isNativeTradeLineTarget` with `purpose: 'tap'`). Candles come from `isPointOnCandle` on both.
  Drawings come from the shared `hitTestUserDrawings`.
- **Parity.** `plotInputLayers.parity.test.ts` runs one fixture table through the web entry point
  (ChartCore with a real EventManager and Konva) and the native one (the real tap gesture), and
  asserts the same target, layer order, label action and canvas effect for each fixture.

## Why drawings rank between labels and candles

Drawings paint above the candles and below the trade lines on both platforms. Ranking them anywhere
else would let an invisible layer take a tap. Labels stay above drawings so an order's controls are
never covered by a trend line drawn across them. When candles are raised, they cover drawings in the
paint too, so they claim the tap there. An armed tool is a mode rather than a layer: while you are
drawing, every plot press is part of the drawing.

## Out of scope for this cutover

Drags and long-presses already follow the table: candles claim neither, so a covered label still
drags and opens its menu, and a TP/SL band only drags. Three gaps are known and tracked separately:

- On native, a drawing edit drag and an order drag can both start on one touch.
- On web, a press on a non-editable label's body falls through to pan.
- The reset button's hover zone takes presses meant for the chart beneath it.

## Inventory before the cutover (2026-12-16)

This is what decided plot input before the engine existed, at master 753684e7 with #1645 on top.
Paths are under `src/`. Each entry says what the item hits and the special case it adds.

### Shared

- **`interaction/seriesLayerTap.ts`** (#1639, #1644): `resolveSeriesLayerTap(onTradeTarget, onCandle, inFront)`
  decides label versus candle only. #1639 also counted bare lines as trade targets; #1645 removed
  that. Drawings and the canvas were not in it, so each platform decided those on its own.
- **`isPointOnCandle`**: the candle column. Web calls it through `TealchartRenderer.isCandleAtPoint`
  and repeats the margin and axis bounds in `ChartCore.isCandleAtPoint`. Native calls it through
  `isNativeCandleAt`, bounded at `priceAxisLeft`, while raised candles paint up to `priceAxisRight`.
- **`drawings/hitTesting.ts` `hitTestUserDrawings`**: topmost drawing first, handles before the body,
  and handles hit on every drawing. Bounds include the price-axis column.

### Web

- **Konva trade layer** (`interaction/PriceLineManager.ts`). Every listening node claims at mousedown
  or touchstart, before any layer rule runs.
  - The order drag rect selects on press.
  - Buttons act on press (cancel, close, reverse); `ChartCore` then gates them on `tradeLinesInFront`.
  - TP/SL chips: drag, or click on release.
  - Axis tags and "+N" tags select, or open the picker.
  - Passive hover rows are tagged `tealchartPassiveCrosshairHit`.
  - The TP/SL band (#1645) is tagged `tealchartDragOnly`.
  - Label bodies listen only through the drag rect, so a position's body falls through to pan.
- **`ChartCore`**:
  - `isOverInteractiveElement` decides whether the press is Konva's. It also calls `updateHoverAt`,
    so a hit test re-orders the layers as a side effect.
  - `handleLayerPress` and `handleLayerRelease` apply the layer rule a second time on a Konva label
    release, and consume the release when trades are behind.
  - `onChartSurfaceClick` applies the rule a third time for non-Konva clicks.
  - The "+" button has its own bubble `click` listener.
  - `handleOrderLineContextMenu` and `handleContextMenu` handle the two menus.
- **`EventManager`**:
  - `resolveCrosshairHitState` (chrome, interactive, unlocked drawing) gates the crosshair.
  - `handleMouseDown`: Konva-interactive returns; then `dragOnlyPress` (#1645); then axis-tag
    pending; then divider; then drawing pending or start; then pan or axis zoom.
  - The window mouseup click path runs `onDrawingInput`, then a double-click on the pane, then
    `onChartSurfaceClick`.
  - Touch: `handleTouchStart` has the interactive gate and `dragOnlyTouchStart` (#1645), plus a
    500 ms long-press that opens the chart menu. `handleTap` runs `onDrawingInput`, then a
    double-tap, then the surface click, then the crosshair lock toggle.
  - The wheel zooms everywhere.
- **Drawings**: `handleUserDrawingInput` places a drawing or selects one (select tool), and
  `handleUserDrawingDragPending` / `Start` begin a draw or an edit. Konva beats drawings because
  the EventManager gate runs first, even while a drawing tool is armed. Drawings paint on the main
  canvas, below Konva and below the raised series canvas.
- **Paint, bottom to top:** main canvas (candles, drawings), Konva at z 2, raised series canvas at
  z 3, crosshair at z 4, then DOM chrome.

### Native

- **Composition** (`mobile/interaction/nativeChartGestures.ts`): 16 gestures in one
  `Gesture.Simultaneous`. The only real precedence is `Exclusive(drawingEditDrag, crosshairPan,
  chartPan)`. Everything else is arbitrated by `fail()` in `onTouchesDown`, the viewport owner,
  and shared flags (`menuTapClaim`, `tradeLineTapTarget`, `tradeLineTapBand`, `touchLineDragKey`,
  bracket `active`).
- **Canvas tap** (`nativeTapGestures.ts`, `nativeCanvasTapResolver.ts`):
  - The order of checks is chrome, settling, bracket lift, the series layer rule, action zone,
    crosshair "+", reset reveal, tag, row, drawings, then crosshair.
  - Drawings are offered last, through `offerToDrawings` (`nativeCanvasTapCallbacks.ts`). That is a
    deferred `setTimeout(0)` that selects a drawing, or falls back to the crosshair, the series raise
    and the host click.
  - `drawingTapEnabled` is always true, so the resolver's own crosshair branch never runs.
- **Trade lines** (`nativeTradeLineHitTest.ts`): rows in draw order, action zones (owner only; bands
  skipped for taps since #1645), order drag zones, axis tags.
  - The order drag selects at touch-down when no zone is hit.
  - The bracket drag claims a chip at touch-down and a band when the pan activates (#1645).
  - The long-press and double-tap menus have their own hit rules (label only, or the line span).
- **Drawings**: `nativeUserDrawingEditGestures.ts` drag zones cover selected drawings only, while
  the JS start check tests the topmost drawing. The selected-drawing toolbar gesture duplicates
  real `Pressable`s. Drawings paint below trade lines and below raised candles.
- **Viewport and chrome**: chart pan, pinch, price and time scale, pane divider, the pane-maximize
  double-tap (which runs the tap resolver with a different context), reset-view tap, crosshair
  long-press and pan, and the rail toggle (a re-derived rect).
