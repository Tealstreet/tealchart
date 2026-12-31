# Plot input layers

This is the one place that defines input order on the plot. Every tap or click on the plot goes to
exactly one target, chosen by one ordered layer stack, on web and on native. The stack matches what
is painted: whatever you see on top takes the input, and nothing below it hears that input.

The stack and its resolver, `resolvePlotTap(hits, tradeLinesInFront)`, live in
`src/interaction/plotInputLayers.ts`. Each platform supplies only its own geometry, and dispatches
the one target the resolver returns.

## The stack, top first

| Rank | Layer | Tap / click | Drag | Long-press, double-tap | What a claim does |
|---|---|---|---|---|---|
| — | **Chrome**: DOM and React Native controls, reserved control zones, the price- and time-axis bands (an axis tag still claims as a label), pane dividers, the crosshair "+" | its own handler | its own handler | its own handler | Resolved before the plot. The plot resolver never sees the press. |
| 1 | **Armed drawing tool** (any tool except select, or the web ruler's measure mode) | claims | claims | — | Places a point, draws or measures. Trade labels are inert while a tool is armed: Konva stops listening on web, and native suspends chart interaction. |
| 2 | **Trade labels and tags** (order, position and TP/SL labels, their controls, axis tags, "+N") | claims | claims (order body, TP/SL chip) | claims (order menu) | If the labels are behind and nothing else is hit, the tap raises them and does nothing else. Otherwise the label acts or selects. |
| 3 | **Drawings**, select tool only | claims if a drawing is under the point, or one is selected | claims | — | Selects the drawing, or dismisses the selection (`userDrawingsClaimTapAtPoint`). |
| 4 | **Candles** (column from high to low, `isPointOnCandle`: body width, or the whole slot for a web mouse, see Geometry) | claims | — | — | A lone candle raises the candle layer. The tap is consumed: no crosshair and no canvas click. |
| — | **Line bodies** (order, position and TP/SL dashes) | — | TP/SL band only | — | A line body is never a tap target. Only an editable TP/SL band takes a drag, just below the labels. |
| 5 | **Canvas** | claims | claims (pan) | claims (crosshair) | The crosshair and the host canvas click. On native, a canvas tap in the reset reveal strip shows the reset button instead of the crosshair; the reset gesture itself takes only presses on the visible button. The strip's part inside the time-axis band is chrome and reveals nothing. |

**Layer selection** (`tradeLinesInFront`) moves the candles above the labels and the drawings. That
is where both platforms paint raised candles: web on the series canvas, which sits above Konva and
the main canvas, and native in its raised candle layer. Raised candles paint only where a tap on them
hits: the main pane, before the price axis (`createNativeRaisedSeriesClip`).

**Overlap rule (#1644).** A tap whose target is a label or a candle changes the layer order only when
the other of the two is not also under the point. An overlapping tap still goes to the top layer,
and it never reaches the canvas.

## Rules

- **One resolver, one target.** Each tap is resolved exactly once, by `resolvePlotTap`. Only that
  target's handler runs. No handler checks another's result afterwards, and nothing falls through
  after a claim.
- **The layer order changes in one place only:** the result of that one resolution. Hover and hit
  tests never re-order anything. (Selection or hover promoting one trade line is a draw order
  inside the label layer, not a layer change.)
- **Web entry points:**
  - `ChartCore.handleLayerPress` resolves a press that Konva owns on a label, before Konva's own
    handlers act. The label's handlers then read `labelPressTap.labelActs`.
  - `EventManager.dispatchPlotTap` sends every other click or tap to `ChartCore.handlePlotTap`.
  - Only a `canvas` target toggles the touch crosshair.
- **Native entry points:**
  - When a label is under the finger, `resolveNativeCanvasTap` resolves the tap on the UI thread.
    Labels outrank drawings in both orders, so the drawing hit, which is known only on JS, cannot
    change the result. The label's action also has to retire a live TP/SL drag before the pan's
    own `onEnd`.
  - Any other plot tap goes to JS whole (`onPlotTap` in `nativeCanvasTapCallbacks.ts`), where
    drawings are hit-tested, and is resolved there.
- **Geometry per platform:**
  - Labels: web uses Konva painted pieces and the gaps between one label's pieces
    (`PriceLineManager.isTradeLayerTargetAtPoint`); native
    uses rows, zones and tags (`isNativeTradeLineTarget` with `purpose: 'tap'`).
  - Candles: `isPointOnCandle` on both. The column is the body width on native and for a web touch: a
    tap beside a candle must still bring up the crosshair on a phone. For a web mouse, from
    `CANDLE_TARGET_MIN_SPACING` (5 px a bar) up, it is the whole slot, for click and hover, so the gaps
    between neighbours are no edge. A label or drawing under the point keeps it at the body width: what
    is seen between raised candles stays clickable.
  - Drawings: `userDrawingsClaimTapAtPoint` on both. A finger's tap reaches 10 px on both
    (`USER_DRAWING_FINGER_REACH`), but on web only where nothing is hit at the mouse's 6 px, so the wide
    reach never beats the drawing right under it. Web drags still start at 6 px: a drawing claims the
    whole touch, and a wider band would take swipes and pinches from the page and the chart. A web tap
    on a selected drawing keeps it selected, as a click does: the press has already selected it for a
    drag, so toggling there undid every tap (TEAL-1436). A finger's or pen's press on a drawing stays with the
    drawing. `EventManager` sends `onMouseUp` only for a press it sent `onMouseDown` for.
- **Parity:** `src/interaction/plotInputLayers.parity.test.ts` runs one fixture table through both
  entry points: a label in front and behind, a line body over a candle and over the canvas, a lone
  candle, both overlaps, a drawing body, a selected drawing's handle, an armed tool, and empty
  canvas. It spies on the resolver, so each tap must be resolved exactly once, through it. It
  asserts the same target, layer order, label action, drawing call and canvas effect on both.

## Hover cursor (web, TEAL-752)

The cursor shows where a click at the pointer goes, from the same hits the click resolves with.
`ChartCore.resolvePlotHoverAt` builds them with `plotTapHitsAt`, the click's own hit builder, from
one Konva read (`konvaListeningNodeAt`), and resolves them through `resolvePlotTap` and
`resolvePlotDragStart`. `plotHoverShowsPointer` maps the result:

- **Pointer:** a label or its controls (Konva's `tealchartCursor`, else `pointer`), a drawing under
  the point, a candle its click can re-order (below), and an editable TP/SL band, which takes no tap
  but holds the press for its drag.
- **Crosshair:** the canvas and an armed drawing tool.
- **Candles (TEAL-1393)** show the pointer raised or behind, and also where raised candles cover a
  label, because they take its click. The exception is a chart with nothing to move them past
  (`ChartCore.candlesAreTargets`): no order or position line, and no visible drawing in the main
  pane. Those are the two layers `plotTapLayerOrder` moves the candles past. A candle keeps the
  crosshair there, or a plain chart would lose it over every candle. A press on a candle still pans.
  Under 5 px a bar candles keep the crosshair too: nobody aims at one there, and the hover would switch
  on almost every pixel. Their click still re-orders. A fill arrow keeps its tooltip over a candle,
  drawn by the overlay without the crosshair, from the one arrow test a frame it always ran.
- **Chrome** keeps its own cursor and never reaches the resolver: `ns-resize` over the price axis
  (trade tags included) and a pane divider, `pointer` over the crosshair "+". DOM chrome (legend
  buttons, the reset button) carries its own CSS cursor.

The drawing hit is additive, the drawing under the point only: dismissing a selection is the
canvas's click, so it shows the crosshair. Over a candle the pointer shows with a drawing selected
too, though a click there with the candles behind dismisses the selection first.

`EventManager` asks once per animation frame (`resolvePlotHover`) and uses the answer twice: the
cursor, and whether the crosshair and its tooltip stand down. They stand down exactly where the
pointer shows. A label counts edge to edge in that hit, the gaps beside its TP/SL chips included, so
the click, the cursor and the crosshair change together at its drawn edge. `ChartCore.applyResolvedCursor` writes `style.cursor` only when it changes. Konva nodes set
no cursor on enter or leave; a Konva drag, a button press or a mouse gesture that ends without a move
re-resolves the cursor at the pointer, chrome first (`EventManager.getHoverCursor`). The per-layer cursors are a column of the parity table, and
`ChartCore.tradeLayering.test.ts` pins ChartCore's one Konva read and one candle test per hover
frame (Konva's own stage listener reads its hit canvas per native event, as it always has).

**Study values stay on the hovered candle.** A hidden crosshair sends the study readouts in the legends
and the Data Window back to the latest bar, as over a label. Over a candle `EventManager` calls
`onCandleReadout` each hover frame instead, and ends it with `onCrossHairVisibilityChange(false)` on a
label, on chrome and on leaving the chart. The web legend's O H L C always shows the latest bar,
crosshair or not. The host's `crossHairMoved` event stays quiet over a candle, as it does over a label.

## Why drawings rank between labels and candles

Drawings paint above the candles and below the trade lines on both platforms, so ranking them
anywhere else would let an invisible layer take a tap. Labels stay above drawings so a trend line
drawn across an order never covers its controls. When candles are raised they cover drawings in the
paint as well, so they claim the tap there too. An armed tool is a mode rather than a layer: while
you are drawing, every plot press is part of the drawing.

## Drags and long-presses

A drag start is resolved once too, by `resolvePlotDragStart`. The drag stack, top first, is: an armed
drawing tool, then trade labels and tags, then the editable TP/SL line band, then drawings. Nothing
claimed means the chart pans. Candles claim no drag, so a label they cover still drags. The band is
the one line body in this stack, because it is the one line body that drags.

- **Native:** the drawing-edit drag fails its touch-down unless the resolver returns `drawing`. A
  selected drawing under an order label or a TP/SL band yields, so one touch never edits the drawing
  and drags the order or bracket at once (`nativeGestureActivation.test.ts`).
- **Web:** `ChartCore.holdsPlotPress` asks the resolver. A label that Konva does not drag (no
  `onMove`, or a passive piece) and a TP/SL band hold the press: `EventManager` starts no pan from
  it, and runs its release as a plot tap only if it never travelled 3 px. A held press that travelled
  is not half of a pane double click either. A press on a label is never reported to the host as the
  chart's (`mouse_down`, `mouse_up`), whether Konva or `EventManager` holds it (TEAL-1434); one on the
  bare line or the band is. `handlePointerDown` asks too, or a drawing under the label takes a finger's or
  pen's press. A held label touch keeps its long-press menu, and a second
  finger joining it pinches; a finger joining a TP/SL band drag does not. Konva ownership lasts
  until all fingers lift, even if the original finger moves away from its label.
- **Chrome is DOM:** the reset button carries `CHART_CHROME_ATTR` (`interaction/chartChrome.ts`), and
  `EventManager` ignores a press that starts on it. It is revealed by hover geometry
  (`RESET_BUTTON_REVEAL_RADIUS`) or a canvas touch tap there, and hidden on leave. The former
  hover-zone element took presses meant for the labels and candles under it (`ChartCore.plotDrags.test.ts`).

Native reset reveal geometry ends before `timeAxisTop`; the time axis never reveals the button.
A press on the visible reset button keeps ownership through lift even if dismissal hides it.
A band tap records the preview identity present at touch-down. Only a new drag of that touch owns
its lift; a refused touch leaves an earlier released edit's commit lease and preview handoff intact.

Long-presses keep their own geometry, which already matches the table: the order menu opens from a
label or axis tag only, and never from a candle or a bare line.

Web plot menus open at the pointer, clamped to the viewport. Drawing hits use the raw chart point,
while menu actions receive the snapped time and price.
Web right-clicks use the chart's rendered bounds to hit-test scaled charts. An order tag with a
menu takes priority, then a hit on the price axis opens settings for the pane under the pointer.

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
  - Buttons (cancel, close, reverse) take the press and act when it is released on them, as native's do;
    `ChartCore` then gates them on `tradeLinesInFront`.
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
