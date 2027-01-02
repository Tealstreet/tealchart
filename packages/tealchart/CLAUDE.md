V104 plain stepline v5/v6 turns at adjacent source points’ projected-X midpoint in
both painters, including gapped bars; regular and index-projected slots retain
their preceding half-slot turn.
Each phase8/phase24 turn is tied to its own raw CSV row, directed arms and native
PNG/ruler certificate. Break/diamond step variants are unchanged and uncredited.

V103 v6 box-text captures now isolate finite complete-word wrapping versus nowrap,
right/bottom alignment versus left/top controls, and none/bold/italic/both setters.
Unchanged-source CSV replay and original PNG/map-bound web/native painter locks cover
these eight frozen alternatives. V5 layout stopped before Save and earns zero credit;
resolved fonts, exact glyph metrics, frame identity and universal composition stay held.
Local box-text replay derives maximal whole-word lines from the canvas font's
measurements at the frozen source width. Keep native PNG line observations fixed,
and retain per-position literal/font/alignment checks across host font fallbacks.
Raster fixture helpers register generic sans-serif/monospace aliases from
installed host families before measuring and painting; do not rely on platform
font fallback or relax glyph-ink assertions when an alias is missing.

Native v93 z-order captures require default fills below plots and hlines above
both; explicit_plot_zorder keeps plots/hlines/fills in call order. Web price/time
passes must keep each script together, and native plots share the same ordering.
Background stripes remain beneath fills. Shared drawing paint puts lines after
linefills and boxes after lines, then labels. Those v93 captures show tables covering
intersected fill only; table-vs-label/box/line/linefill intersections were unobserved there.
V102 additionally pins polylines above lines and below boxes in both creation
directions. V102's polyline-label and table-intersection maps retain UNDECIDED.
Screenshot/region bindings certify these bounded precedence checks, not pixel parity.

V103 independently witnesses labels above polylines in both creation orders in
v5/v6, and v6 tables above isolated line/polyline/box/label/linefill subjects with
visible outside controls. These seven plates close their own pairs only; v102's
occluded evidence, v5 table precedence and universal raster/font metrics stay held.

Pine Style controls on web retain coded plots separately from display overrides.
Reselecting a plot sets all display locations; Defaults resets coded inputs and
clears Style overrides. Omitted percent precision uses two decimal places in the
shared output formatter; explicit script precision still wins.
The native Defaults select uses the modal's theme colors and padding, retaining
native keyboard focus and reset behavior when adopted into a desktop overlay.

# CLAUDE.md — @tealstreet/tealchart

Web widget hosts may inject `TealchartWidgetOptions.overlayHost`, a package-neutral
`WebOverlayHostFactory`. Modal subclasses, saved layouts, context menus, interval
pickers and drawing properties/object-tree panels adopt their original DOM into
the admitted document; callbacks, drafts and widget owners remain unchanged.
`Modal.setOverlayHost` and `LayoutSelector.setOverlayHost` must run before opening.
Host input ancestry includes descendants for outside-pointer dismissal, while
Escape targets the exact surface so a nested popup does not close its parent.
The web app adapter uses the shared desktop registry and copies chart theme vars;
the package never imports Electron or creates another React root or state store.
Raw anchors first pass through the host's `sourcePoint`, then clamp in the source
app viewport and pass through the admitted document's `targetPoint`. Retained
interval menus observe source/target layout changes and release those listeners.
Constructor-time host failures retire through a guarded microtask, after caller
ownership is assigned. Retained modal focus runs after subclass form rebuilding.

Both drawing panels (properties and object tree) are mounted in the chart's overlay
layer, never on the page, and `followChartCorner` keeps the hosted ones over the
chart. The properties surface's `text` is what a control shows and its `label` is the
tooltip; do not show a raw value or a single letter.

The web tool-rail flyout and the selected drawing's popover call `preventDefault()` on the Escape that
closes them, so a host popup can tell that the key was used. Not under an open chart `Modal`: it ignores
a key already used, so it would stay open.

On web, placing a text drawing that starts empty opens its text editor
(`TealchartWidget._handleUserDrawingInput`). Until that first edit ends, everything done
shares the placement's undo step, and ending it without text removes the drawing. Later edits may leave a
label empty. Do not rely on the editor's `blur` to end an edit: touch, presses on a
drawing, symbol or venue changes, a layout load and `remove()` never send one, so the
widget settles the open edit itself (`_settleUserDrawingText`). Do that before the
current market or its drawings are replaced. Opening an edit renders and focuses the
editor in the same call, never a frame or microtask later: iOS Safari shows the keyboard
only for focus taken inside the tap's own event. Native has no text editor, so it only
places the drawing.

**A low chart's tool rail, web + native (`layout/drawingRailFit.ts`).** The tools move closer together first, then the dividers go. When that is
not enough they scroll by whole tools, never showing part of one, with an arrow and a fade at each end that hides some. On
web the lower group stays in place while five categories fit beside it, which is as far as the brushes; below that
everything scrolls together. A touch screen keeps the web spacing, as the 44 px touch areas would cover each other. The web
rail is built again with every change of the drawings, so `drawingRailScrollTop` keeps its place. The last tool of a group
is kept by the group's id, so the order of the groups is free to change.

A user's interval pick in the web top bar marks the layout dirty, as native does. An
interval from the host or from a layout load does not.

The native canvas mounts the Pine drawing worklet only while drawing outputs
exist. Empty charts never capture their bar history for an empty picture;
removing the last drawing unmounts its derived-value mapper.

Canvas tap JS fallbacks belong to `useNativeCanvasTapCallbacks`. Gesture rebuilds
must reuse its lifecycle-bound bridges: local `runOnJS` helpers retain each old
frame and its shared values through Worklets' native callback cache.

Native zero-offset plots share their original output and visible-bar objects.
Nonzero offsets share memoized source windows by offset, invalidated by the
history, visible bars, outputs or viewport bounds.

Native background stripes are recorded in one picture per plot, with a single
live geometry mapper and plot-level clipping. Rectangle order, colors and
minimum pixel widths are retained, including overlapping translucent stripes.

Time-anchored labels are culled before searching history. Price labels need no
candle lookup; above/below-bar labels use a lower-bound binary timestamp search
on sorted bars, preserving the first match when timestamps repeat.

**The vertical crosshair snaps to a candle's body centre (AGT-417).** Web and
native both snap through `snapTimeToBarSlot` in `interaction/crosshairSnap.ts`,
whose `BarSlotGrid` is anchored on a loaded bar: weekly bars open on Mondays and
month bars on the 1st, so rounding to epoch multiples of the interval misses
them. The snapped time is projected by the candle's own function
(`TealchartRenderer.barCentreX`, native `sharedTimeToNativeX`). On web the time
axis spans `width - margins.left`, under the price axis; projecting the
crosshair over the narrower plot drifted it left of the candles towards the
right edge. `ChartCore.test.ts` and `nativeCrosshairCandleCentre.test.ts` pin
both across bar spacings, devicePixelRatios and fractional scroll.

A selected brush or highlighter stroke has handles on its two ends only (`userDrawingPointHasHandle`): it has a
point every few pixels, and a handle on each hid the stroke and made every drag bend one point. Painting on web and
native and hit testing all ask that function; a drag anywhere between the ends moves the whole stroke.

**Web user drawings project through the candles' pane geometry (TEAL-413).**
Anchors are stored as time + price. `ChartCore` builds drawing spaces and
resolves drawing input with `RENDERED_PANE_TOP_OFFSET` (0), the origin of the
renderer's `computePanesLayout`, never `margins.top`. The top bar's margin had
squeezed drawings into a shorter pane, so they slid off their candles whenever
zoom, pan, axis drag, auto scale or resize changed the price range.
`ChartCore.drawingAnchors.test.ts` pins painted drawings to painted candles.
Tealchart has no log or percent price scale. Native drawings already share
`sharedPriceToNativeY` and the frame with the candles.

A Long or Short position label shows price differences in the main pane's `pricePrecision`, passed
as `DrawingCoordinateSpace.pricePrecision`; other panes, and hosts without a precision, keep two decimals.

**Web pointer input under the top bar uses the same origin (TEAL-415, TEAL-417).**
`ChartCore.getPaneAtY` and the crosshair snap's pane lookup use
`RENDERED_PANE_TOP_OFFSET` too. `EventManager` converts vertical-pan pixels to
prices with the pane height `getPaneAtY` reports, and a select-tool click needs a
pane there. With `margins.top` the pane came out shorter than the painted one, so
candles outran the pointer on a vertical pan, and a click on a drawing under the
top bar found no pane and was dropped. `ChartCore.topBarPointer.test.ts` drives
the real `EventManager` for both, with and without the top bar and with an
indicator pane.
**Web time-axis drag scales bars (TEAL-849).** A press on the time axis (below the
panes, left of the price axis) starts `EventManager`'s `timeAxisZoom`, mouse or one
finger, with an `ew-resize` cursor. Bars scale about `endTime`, which the time axis
projects to the container's right edge, and the time under the press stays under the
pointer. So dragging RIGHT compresses and LEFT stretches, as in TradingView,
lightweight-charts' `scaleTo` and native's `scaleViewportTime`. A double-click there
resets the view, as on the price axis. `ChartCore.timeAxisScale.test.ts` pins it.
The analysis selection frame ends at the painted main-pane bottom and the
price-line visibility gate uses the same origin (TEAL-419); with `margins.top`
the highlight overshot the divider and a chart under 62 px tall hid its price
lines. The frame TOP stays at `max(margins.top, pane top)`: the selection
surface stacks above the opaque web top bar, so starting it at 0 made every
top-bar press begin a pattern drag instead of reaching the control.

Explicit Pine `format.price` output labels inherit chart precision when script
precision is omitted, including in an indicator pane. The shared web/native
formatter uses supplied chart `pricePrecision` for this format before pane-range
heuristics. Explicit script precision wins; unspecified-format pane labels and
volume formatting retain their existing policies.

Canvas-based OHLCV charting library with a TradingView-compatible widget API.

Web OHLC legend values and the bar's change use `RenderOptions.pricePrecision` on
creation and updates, including live ticks and symbol precision changes. Missing or invalid precision
retains magnitude formatting; formatting never rounds the stored bar values.

Pine tables display the newest object per creation site and per location within
each script. Select replacements before excluding empty tables so an empty
replacement does not expose an older table. Merged dimensions use neighboring
unmerged cells; merged and covered cells do not influence column/row sizing.

Serialized native worklet tests must materialize the closure shape emitted by
the installed mobile Babel plugin: Worklets 0.13 uses arrays, while older
versions used objects. Preserve array captures recursively instead of forcing
object closures, so these gates execute the actual serialized UI function body.
Both serialized loaders use `src/test/transformNativeWorklet.ts`. Babel 7 core
emits legacy type-argument fields that the Babel 8 TypeScript plugin no longer
erases; remove them before Worklets serializes bodies. JSX uses its own plugin.

## Web order drag completion

Web trade-axis tags keep their click selection, overflow picker and order context
menu. A left mouse drag past 5 CSS pixels vertically scales the price axis from
the original pointer anchor, including over a tag; clicks leave auto scale alone.
Scaling consumes the release so Konva cannot open a picker after a drag.
Chart-area order and bracket amend handles retain their existing drag ownership.
Pending tag clicks accept incoming order/position snapshots. Tag movement uses
client displacement, so moving the chart alone cannot activate or change scaling.
Escape balances the host press/release callbacks just as blur does.

**A label button acts on release, and a drop off the price scale moves nothing.** Web cancel, close
and reverse act when the press is released on the button it began on. Rebuilds wait while a button
is held, as for a pressed TP/SL band: a new PnL width would slide the ✕ out from under the click.
The release reads the newest lines, so a line that left, or went pending, does nothing. Sliding off,
Escape, a second press or finger, a menu, a window blur and `cancelDrag()` all back out. On web a
second press or finger also ends an order, TP/SL or Scale grabber drag, begun or only pressed, and
no touch drag starts under a resting finger: Konva reports the first finger down, which could price
the drop. Konva hands `dragstart` the press's own old event, so each new press drops the drag the
last one armed. A native TP/SL drag goes on when a second finger joins. An order, a TP/SL chip or
line, or a Scale hold dropped above or below the main pane's visible rows (the top bar, the time
axis, an indicator pane, the page) cancels the drag on web and native: its price would be one the
trader never saw. Only height counts, so a drop past the price axis at a visible price still
commits. The check reads the very price that would commit, never a second reading of the pointer. A
native chip drag starts from the existing TP/SL price, so one that is off the scale must be dragged
onto it. Web hosts that build their own `PriceLineManager` pass `getPriceScaleBounds`; without it
every height commits, as before.
Only letting go drops a web drag (`isDragRelease`: a mouse or touch end). Konva also fires `dragend`
for `touchcancel`, for `stopDrag` and when the dragged shape is destroyed; those put the line back and
send nothing. A new chart width or height, and disposal, cancel the drag, a Scale grabber's included; a
resize also ends the press on a handle that has not moved yet.
Any other rebuild waits for its end, as for a held button: a price axis that grew wider mid-drag moves
no price, so the drag goes on. `ChartCore` asks for the frame that draws a held-back rebuild; a host with
its own manager calls `update()` once the drag ends. A release that `acceptPointerEvent` refuses cancels.
`ChartCore.tradeLabelSafety.test.ts` and `nativeGestureActivation.test.ts` pin both.

**The newest candle and the price axis (web).** Candles are drawn under the axis, so the usual gap of 15% of the
bars' span hides the newest one on a phone-width chart. `keepNewestCandleClearOfPriceAxis` (default false: every
placement is exactly the usual one) makes a view the chart places itself keep it clear. The first load widens the
gap; a reload keeps the saved zoom and shifts instead, or each reload would zoom out a little more. An axis that grows
after the first paint, or a resize, shifts a view the user has not placed. Native has `liveEdgeRightMargin`.

**A web release sends the price last drawn, never a fresh reading of the pointer.** The axis can move
under a still pointer, by a refit or a new pane for one, and the same height is then another price.
`activeDrag.drawnPrice` (a Scale grabber's `drag.price`) is set where the price is shown, and only it
commits; a drag that never showed one sends nothing. `redrawDrag()` puts a held order back on that price
when the axis moves. The live-edge follow and its auto-scale refit wait while a trade line is held
(`isTradeLineDragging`) and catch up on `onTradeLineDragEnd`. Native draws and commits one shared
`activePrice`, so it never read the pointer again.
Line updates are taken in during a web drag or pan, since a host sends each change once. A drag's end draws
them. Until then `PriceLineManager.followHeldRebuild` moves only what nobody can hold: the last-price tag
follows the market, countdown and all, and the other axis tags make room for it. A tag that the new price
folds into `+N` stays where it is, so it can touch it until the drag ends. The held line's own tag, the one a
TP/SL preview paints included, steps to its line's side of the last-price tag, or to the other at the edge of the scale (`placeHeldAxisTag`). It does not
step off other tags: a tag under the pointer that jumped past every neighbour would be hard to read.
The drag ends and nothing is sent when an update removes the held line's own order or position, or changes
what the release would mean (`ChartCore.getDragTerms`): the dragged bracket line, whether the line or its
brackets may be edited, the position's side, or its partial sizes. A new size, PnL or price does not.

`onMoveEnd?(committed)` is an optional order-adapter notification (TEAL-270).
Web `PriceLineManager` reports every order drag end, including in-place,
out-and-back and cancelled drags. A moved drag invokes `onMove` first, then
`onMoveEnd(true)`; the boolean describes geometry, not the async amend result.
Hosts retain their first `onMoving` capture until commit/end and must not renew
it when a held drag resumes after a pause. Native's immediate pre-commit
`onMoving` contract is unchanged.

## Architecture

Live gap repair does not supersede an in-flight history reset. Ticks still publish;
the reset owns completion and subscription replacement so the datafeed's one-shot
cache-reset callback is re-armed on both success and failure.

Web resets, interval changes, and cached previews preserve the exchange prefix
from the requested symbol (TEAL-859). Web listener GUIDs include the widget ID
and subscription generation so rapid replacements and widgets sharing a feed
keep their listeners distinct.
Web layouts save the active qualified market and keep other markets' drawings in
`marketDrawings`; markets without drawings store nothing. Drawing preferences are not
per market: the layout has one copy, in `userDrawingState`. Indicators and preserved
TradingView studies belong to the layout: a symbol or account change never removes
them. The feed's source identity qualifies a bare ticker before cache lookup and takes
precedence over resolved metadata.
Venue changes retire the old bars and restore the new market's content. A bare
request stays bare when sent to `resolveSymbol`. Without a source identity a bare
symbol previews its cache at once; a feed that reports its source previews only that
market. The first matching market claims drawings saved or made without a venue, and
adds them to its own.
Autosave waits for a pending startup layout, which keeps drawings made before it loads.
Resolve, history, and subscription callbacks keep the market and source captured
at dispatch. A source change restarts the current load before stale history can
seed a resampled bucket or a stale resolve can select layout content.
Startup layout retries retain the original market for matching legacy content.
Picked layouts apply only while their captured market request is current.
A pick retires a pending startup restore, survives its bare market gaining a venue,
and hands back to the startup layout if it never applies. A layout with missing or
unreadable content (`contentUnavailable`) never replaces what the chart holds.
Where autosave is on, a pick first writes the edits it would replace, on web and native: it waits
for a running save, saves, then reads the picked layout. If the chart was edited meanwhile it does so
again, up to `LAYOUT_PICK_PASSES` times, and then asks before it drops what is left. On native a live candle
counts as an edit, so a change of the viewport alone is dropped without asking there. The autosave timer
leaves the writing to a pick that is under way, so then each save and each read request has
`LAYOUT_ANSWER_LIMIT_MS` to answer; a pick reads the list and one layout, never every layout.
When the save fails or gives no answer, the chart asks before it loads anyway, so a layout deleted
elsewhere never traps the user. What a deleted layout left on the chart is not saved again by a pick. On
native that covers any edit made before autosave starts a new layout: a live candle counts as one there.
On native a pick ends when the chart's store or adapter changes, or it unmounts: the settings may be
another market's by then, so it writes, asks and loads nothing more. Without autosave a pick drops
unsaved edits, as before.
A layout is read once the writes to it have been answered, those begun during the wait included, for a pick
and at startup alike (`readAfterLayoutWrites`). It is read again when a write began or ended during the read,
since the copy read may be the older one. Each write is waited for until `LAYOUT_ANSWER_LIMIT_MS` after it was
asked for. Then the stored copy opens, and a later save from it can still replace what that write lands.
Only writes through the same adapter object are seen, not those of another tab, device or adapter: a chart
without `save_load_adapter` makes its own. What replaces an owed startup layout on native is a pick, a finished Save As or
a delete, never a rename (`markStartupLayoutSettled`): marking it settled any earlier would let a save write
over a layout the chart never showed. A startup layout waits for a Save As still running, on web and native, for
`LAYOUT_ANSWER_LIMIT_MS` at most: applied first, it would take the chart from the new layout. Native applies one
layout at a time (`applyLayoutInTurn`): adding the indicators takes several steps, and two at once would leave both
sets on the chart. One that had to wait its turn is read again, as it may have been written meanwhile.
Updates and renames of one layout go through `layoutWriteOrder.ts`, one after another for every chart that shares
the adapter object. Only that layout waits: new layouts, other layouts and deletes do not, and a delete drops the
writes still waiting. One already sent can bring the layout back in a store without `updateChart`. A write without
an answer for `LAYOUT_ANSWER_LIMIT_MS` lets the next go, and an update that was gone past ends with the outcome of
the newer write. A rename ends with that of a newer rename only, and one that goes past an unanswered write sends
the newest update first, as it may have read older content. The late write can still land on top, so once it is
answered, also with an error, the newest write is sent again. The chart tracks that repeat like a save (`onRepeat`):
while the layout is on the chart, its edits are unsaved until it is answered, and only that answer counts for the
save it repeats, also when that save is answered while its repeat still waits, or in the same task as the late one.
The costs: a repeat can replace what another tab or device stored meanwhile, a write that lands
without ever being answered cannot be noticed, a repeat that fails once the layout has left the chart is only
logged, and in a store without `updateChart` a rename can still read older content when several writes hang at once.
A delete holds the repeats back and sends them if the layout stays; of two at once, only when both fail. Autosave holds off for a write to the layout on
the chart that may still be answered in time, for a Save As as long, and for the creation of the first layout until
it ends; if that never does, nothing is autosaved until the page reloads. A finished update counts only while its
layout is still on the chart, and edits newer than a new layout leave the chart dirty, to be saved into it.
A save that ends after its chart was removed or unmounted leaves the store to the chart that took over; with
none, web still records the layout. Its edits stay marked unsaved until that save has landed.
Rule for every layout write: when it is not certain what is stored, or who owns it, do
not write. A rename, and an update without `marketDrawings`, reject on unreadable content.
An update with the map does not need the old content. `StorageSaveLoadAdapter` rejects both
for a deleted id. A chart whose startup layout is unreadable lets go of its id, so
the next save makes a new layout. A save that finishes after another layout was picked,
saved as, or deleted never changes the current layout, and clears only the edits it wrote.
Settings without `marketDrawings` come from a host that does not track markets, so an
update keeps the stored drawings of every other market, including the layout's own.
`ISaveLoadAdapter.updateChart` makes that read and write one step; `StorageSaveLoadAdapter`
has it. An adapter without it leaves a gap between the two. Two devices saving the same
layout are still last-write-wins.
Native keeps markets apart only for a layout that has `marketDrawings`
(`useNativeMarketDrawings`). Layouts saved only by native never recorded an owner and stay
chart-wide.
A client that tracks markets always sends the `marketDrawings` key, `{}` when no other market
has drawings. A store may read a missing key as "keep the stored map", so leaving it out would
bring deleted drawings back. Only a chart-wide layout leaves it out, because `{}` would claim
that `symbol` owns its drawings. Map entries carry no schema version and are read as version 1,
the only one; a schema bump must version them.
**Rollout and rollback of `marketDrawings`:** builds from before TEAL-859 can open these
layouts, but show only the top-level drawings and drop `marketDrawings` when they save.
An open tab on an old build, or a rollback, can therefore delete other markets' drawings
from a shared layout store. `SkiaTealchart` writes to a shared store only when its host passes
`save_load_adapter`; otherwise layouts stay in the device's `uiPreferencesStorage`.
Before a host with a shared store ships this, its store must do two things when a write omits
`marketDrawings`: keep the stored map, and, when the layout's market changed, add the previous
top-level drawings to the map under their own market. The store does nothing else;
`readLayoutDrawings` does the reconciling, and every reader of a stored layout must use it.
A chart never files the owner's own market. An owner entry means that an old build saved over the
layout, or that a host that does not track markets did and had not seen those drawings
(`keepStoredMarketDrawings`). The next save from a chart writes the clean form. The rules:
1. A bare symbol is the same market as that ticker on any venue. Two symbols with different
   venues are always two markets, so a bare owner never joins two venues' entries: each
   venue keeps its own, and the first matching market claims the rest.
2. For the layout's own market the top level is the newest save: it wins per drawing over any
   entry, and drawings only in an entry are kept. A venue's entry wins over a bare one.
   `updatedAt` never decides here: an undo brings back an older one, and device clocks differ.
3. An `id` is unique across the whole layout, because stores merge by it. New ids are random
   (`createUserDrawingId`), but builds from before TEAL-859 number drawings per chart. So when one
   `id` turns up twice, `createdAt` decides:
   - The same, or missing on either: one drawing. If the owner's market has an entry for it, it
     stays there and rule 2 decides its content. Otherwise it stays on the market it is filed
     under, with the content edited last (`updatedAt`; the top level on a tie). If that is several
     markets, the copy edited last keeps it, then a venue before a bare symbol, the entry with
     fewer drawings, and the symbol.
   - Different: two drawings. Both are kept, and the one in the top level, or not on the owner's
     market, gets a fresh id built from `createdAt`, so every read agrees.
   A drawing made before the layout loaded follows the same rule. Nothing else compares
   `createdAt` or changes a stored id.
A store may leave one drawing under several markets and may reorder the map, so entry order means
nothing. Only the reader stops a drawing showing twice. Two limits are accepted: an old build's
save does not record deletions, so a deleted drawing comes back if the map still has a copy; and
a store that merges by `id` can drop one of two different drawings before the reader sees them.
Back up the layouts before a rollback. Reverting the code or upgrading again does not restore
overwritten drawings.
Repeating the current symbol retries a settled load failure as a reset.
A failed reset can re-arm only a subscription resolved against the current source.

`PriceLineManager` accepts an optional host pointer-event predicate before
financial down/drag handlers mutate state. Hosted frames require the original
trusted DOM event; omitted predicates retain ordinary Tealchart behavior.
Programmatic drag cancellation restores geometry without submitting callbacks.

Trading adapter body/quantity fonts flow into shared label segments; PnL uses
the body font. Bounded pixel-font parsing drives both text measurement and Konva
rendering. The largest visible font sets pill/control height with an 18px minimum;
axis typography remains independent. Segment fonts participate in the retained
node signature, so updates rebuild text and hit geometry together.

Web and native share the bounded trade-axis packer in `utils/priceAxisTagLayout.ts`.
Web's `rendering/tradeAxisTagLayout.ts` maps its bounds to that packer: readouts
cede space first, then trade tags pack to their own height and overflow into one
`+N` per edge. Hidden tags remain in the model, but neither paint nor hit.
`interaction/tradeAxisTagPicker.ts` builds both platforms' picker rows; selecting
a TP/SL promotes its owner, while liquidation is listed as disabled. Web uses
its themed, hosted `ContextMenu` and each visible tag's exact Konva rectangle.
Chart labels keep their original price throughout packing and selection.
Web overflow IDs include the resolved pane ID, including fallback-to-main lines.
If no gap can fit an overflow tag, fixed readouts move or yield to reserve a
whole slot. When only one side of the last-trade tag is too short for its orders' slot,
that tag moves just far enough to give them one; orders cross it only in a pane too
short for a slot on each side that needs one. The stack orders tags by source position, never by
stacked centre, so tags cannot swap prices (TEAL-1008). Clipped indicator readouts do not paint. Direct canvas-only
`render` / `renderWithLayout` calls retain the non-collapsing stack and each
price label: without the DOM picker, a `+N` tag cannot expose its prices.
Dense canvas-only stacks retain the existing overflow behavior.


**Hybrid rendering model:**

Web and native OHLC legends wrap between intact label/value pairs at narrow
chart widths. Keep the web legend right-bounded and its main row content-sized;
native wrapping stays within the existing plot-width bound. Preserve price
formatting, field order, cached web text nodes and pointer/gesture behavior.
The web legend is a DOM layer above the canvases, so `ChartLegend.setTradeLabels` cuts the places
where resting order and position labels are painted out of it (`onTradeLabelsPainted`): they stay
readable and pressable. The label that follows a TP/SL drag is not cut out.

- **Canvas 2D API**: Candlesticks, volume, grid, time/price axes, crosshair (high-frequency updates)
- **Konva.js**: Interactive trading geometry on web — order/position lines with draggable labels and controls
- **DOM / React Native overlays**: Menus, buttons, chrome controls, and toolbars that do not require per-frame chart projection

`WebCanvasContext.font` reads and deduplicates against the actual native context
state. A private font cache becomes stale after save/restore or canvas resizing,
making repeated Hosted axis-tag paints fall back to the default 10px font.

`ui/LayoutSelector` is the shared saved-layout list and action modal. Hosts can
open/close it through a native header without adding a second menu. Optional
`requestName`, `confirmDelete` and `onClose` callbacks connect Electron's
existing app-origin dialogs; without `requestName` names are typed in the chart's
own `ui/TextInputDialog`, and without `confirmDelete` browser `confirm()` remains.
**Never call `prompt()`**: Electron throws "prompt() is not supported." (it shipped
in the custom-interval and layout-naming paths), so every text request goes through
`TextInputDialog`, which resolves null on cancel or empty input as a dismissed prompt
did (a request with `validate` also checks empty input). `src/noBrowserPrompt.test.ts` scans the source and fails on any call.
Hosted calls mount the original modal in the chart root and use its existing
Escape, overlay and close-button behavior. Pending hosted naming results are
retired when that selector is unmounted.
The shared web `ui/Modal` overlay declares `role="dialog"`, including its default
absolute chart-contained form. Native Electron chart hosts use this semantic
surface to hide their view while app-owned picker/settings/layout dialogs cover
it; closed overlays retain `display:none` and do not occlude the chart.

**Overlay UI rule:** Use real DOM nodes on web and real React Native nodes on mobile for controls, menus, buttons, popovers, context menus, floating action buttons, and toolbars whenever their size/value is not a high-frequency function of chart data. Canvas/Skia should own plot primitives and chart-derived labels that must stay inside the draw pass: candles, volume, grid, axes, crosshair, price/time labels, and projected drawing or trading geometry. The left drawing tool rail, reset-view affordance, context menus, price-axis plus menus, and similar chrome belong in overlay UI, not canvas/Skia.

**Native chrome and system text size (AGT-154):** React Native text scales with
iOS Larger Text / Android font size; Skia text does not. Text inside geometry
computed from Skia measurements (the top bar's symbol and buttons) passes
`allowFontScaling={false}`, or it clips at the accessibility sizes. Flex-laid-out
chrome over the plot (the legend) passes `NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER`
from `mobile/render/nativeTextScaling.ts`, and re-mounts on `useNativeFontScale()`:
React Native keeps an unchanged text's old measurement after a size change, so
the legend stayed stretched until a relaunch.

**Hit-testing rule:** What draws a control decides what receives its taps.

- **Drawn into the canvas** — candles, axes, crosshair, trade and price lines,
  user drawings, axis tags. These have no element to attach a handler to, so the
  chart's hit-test system owns them: `hitTestUserDrawings` and `EventManager` on
  web, the gesture runtime under `mobile/interaction/` on native.
- **Not drawn into the canvas** — every DOM node on web and every React Native
  node on mobile. These take their own events: `addEventListener` / `onclick` on
  web, `onPress` on native. That is true whether the element sits in a reserved
  chrome band (top bar, left tool rail) or floats over the plot (legend, gear,
  selection toolbar, context menus).

Never re-derive a rect for an element that already has a callback. `onPress`
arrives in the element's own coordinate space and stays correct when the element
moves, scrolls, or re-lays out. A rect measured with `onLayout` and re-projected
into canvas space is the same information, worse: it is a copy that has to be
kept in sync, and it will drift. A native top bar built that way had to have its
horizontal scrolling disabled to hide the drift, and nobody noticed until the
controls past the right edge became unreachable.

Long web legend symbol/exchange captions wrap, including unbroken symbol tokens,
inside the chart width. Native symbols shrink and tail-ellipsize beside their
interval. Preserve full source strings, ordinary wide typography and existing
pointer/gesture ownership; this is display layout, not symbol normalization.

The genuine problem is different and has a different fix. React Native touches
and gesture-handler gestures do compete over the same area, so a React Native
control that floats over the canvas must also report its box into
`nativeGestureControlZones`, which makes pan/crosshair/drawing gestures fail
their start underneath it. Measure that box with `onLayout` — suppression zones
should come from measured layout, never from recomputed geometry. Controls in a
reserved band get one coarse zone for the whole band instead.

So: `onPress` for the tap, a control zone for the suppression, and no hit target
in between. The left tool rail is the reference implementation on native, and
web chrome has always worked this way.

Grow small targets inward with hit slop only. Slop pushed past the canvas edge
buys nothing, because the gesture layer never sees touches outside it.
Web chrome does the same on a coarse pointer through `ui/touchHitArea.ts`: an
invisible 44 px child, never a larger drawn control (GLYDE-484).

**Web touch intent:** `EventManager` leaves a single-finger plot touch unclaimed
until movement exceeds the tap threshold. Horizontal-dominant movement claims
chart pan; vertical/diagonal movement stays with page scrolling for that gesture.
Pinch and explicitly hit-tested drawing/axis gestures retain chart ownership,
including cancellation of extra fingers when drawing deliberately blocks pinch.
Keep `touchmove` non-passive and cancel claimed moves synchronously before RAF.

**Native gesture release rule:** Mobile Skia gestures must not clear preview,
override, or ownership state directly on gesture finalize when that state masks a
React/Skia propagation seam. Commit the target first, then release the visual
hold through `mobile/interaction/nativeReleaseHold.ts` after the committed frame
reports that the target is visible. **A commit is not a paint.** If clearing the
hold can expose the commit's all-old frame, the hold has to outlive the repaint
as well, and that is decided inside the canvas rather than here - see **One
commit, two channels**. React render and layout-effect passes are not
presentation frames, and neither is an animation frame counted from one. This is
the single owner for release-hold timing across
viewport ownership, pane divider resize snapshots, pane maximize legend freezes,
and pane-range overrides. Do not add ad hoc `requestAnimationFrame`, timeout, or
effect-based release gates as the normal release path for new mobile visual
holds; add a named hold kind, a caught-up predicate, and if needed a centralized
presentation release instead. A timeout may exist only as a documented ceiling
for a hold that would otherwise be able to freeze forever if the target
disappears.

**Native viewport gesture ownership rule:** `Gesture.Simultaneous` is event
composition, not ownership. Any native gesture that mutates the shared viewport,
pane divider bands, or indicator pane range must claim the shared
`NativeViewportGestureOwnerState` before it begins mutating, and must clear that
owner on finalize or forced reset. Two-finger pinch may take over from a
one-finger viewport pan/axis scale by clearing that active flag first; divider
and indicator-pane owners are exclusive. Do not rely on callback order between
pan, pinch, price-axis scale, and time-axis scale to decide who wins.

**Icon rule:** There is exactly one icon language, and it is already defined. Never
use emoji, system glyphs, font icons, or a bespoke inline SVG for chrome.

- **Native:** `<NativeDrawingIcon name="..." />`, whose paths come from
  `src/drawings/icons.ts` (`DRAWING_ICONS`). This is what the left tool rail,
  selection toolbar, and layout selector already use.
- **Web:** the `icons` helpers in `src/ui/dom.ts`.

The two registries are intentionally the same Feather-style 24x24 stroke set, so a
given concept looks identical on both platforms — `gear` exists in both, for
example. If an icon you need is missing, **add it to both registries** and use it
from there; do not inline a one-off path at the call site, and do not reach for a
character like ⚙ because it is quicker. A stray emoji renders at the system font's
weight and colour and immediately looks foreign next to the real chrome.

**Key classes:**

| Class                 | File                                  | Purpose                                                            |
| --------------------- | ------------------------------------- | ------------------------------------------------------------------ |
| `TealchartWidget`     | `src/TealchartWidget.ts`              | TradingView-compatible widget (factory: `createTealchartWidget()`) |
| `TealchartApi`        | `src/TealchartApi.ts`                 | Per-chart API: symbol, interval, trading lines, studies            |
| `TealchartRenderer`   | `src/TealchartRenderer.ts`            | Pure canvas rendering (~1500 lines, no React state)                |
| `PaneManager`         | `src/rendering/PaneManager.ts`        | Unified pane layout — main chart and indicator panes               |
| `TealscriptManager`   | `src/tealscript/TealscriptManager.ts` | Web Worker lifecycle for tealscript indicators                     |
| `GapDetectionManager` | `src/GapDetectionManager.ts`          | Detects bar data gaps, auto-recovery with backoff                  |

**Indicator output axis labels:** Missing Pine `indicator(precision=...)` means
"unspecified", not a fixed decimal count. Indicator readouts in every pane inherit
the instrument tick precision from `RenderOptions.pricePrecision`; the range-based
magnitude ladder is a fallback when that context is unavailable. Apply this only
while formatting text. Never round or clamp stored plot values to make labels tidy.

**Pine numeric display surfaces:** `plot`, `plotshape`, `plotchar`, `plotarrow`,
`plotbar`, and `plotcandle` independently consume pane (1), Data Window (2),
status line (4), and price scale (8) bits. Pine `display.all` is 31. The web
legends and opt-in expandable Data Window show values at the hovered source bar (latest
on mouse leave). `show_last` masks earlier values as na; drawing offsets do not
rewrite the underlying readout series. Candle/bar
readouts contain four OHLC values. Plot-level format/precision override declaration
defaults; `format.volume` intentionally ignores precision. Numeric marker readouts
use `displayValues` so false/zero remain visible as 0 even when no marker is drawn.
Price tags use all six numeric types, with `force_overlay` routed to the main axis.
Color, level, and fill outputs support only `display.all`/`display.none`, not
numeric readouts. Native legends consume the same numeric readout helper for status lines and
the per-study Data Window. The legend owns its selected source index: a UI
reaction changes it only when the crosshair moves to another loaded bar, and
resets to latest when hidden. This updates the React Native overlay without
putting crosshair state in the chart owner. Data Window controls report measured
layout into the legend's gesture suppression zones; the window uses the shared
native floating Modal. Titles label its rows and accessible status values. Native price tags also consume
`scalesProperties.showStudyPlotLabels` through the shared render option; the
default is false, and enabled titles participate in tag width measurement.

Native legend live bars and plot results feed value-only external-store selectors
(TEAL-284). Ticks never put raw bars/plots into the legend runtime's React state;
only changed formatted OHLC/readout text or colors render their value groups.
The latest raw publication remains available when the crosshair moves or the
Data Window opens. A new committed plot array retires its previous live results;
metadata, action controls and layout still follow committed props. Keep the
full-legend render-count and displayed-output parity tests when changing this path.

**Pine title labels (web):** The Scales setting “Indicator Name Label” persists
as the canonical boolean `scalesProperties.showStudyPlotLabels`. It prepends
authored output titles to numeric price tags and participates in normal axis
width measurement. The default is false; layout loads must explicitly forward
that false when the next layout omits the setting, because renderer option
updates merge. Unchecked tags remain numeric; display.price_scale is still
required. Preserve the boolean in imported/exported layouts.

**External Pine plot sources (web):** Settings Source dropdowns show authored
`plot()` titles from other managed scripts, including display.none and hidden
providers. Persist the stable script/plot binding string, not its title or
sample array. The manager sends a `plot-source` sample descriptor through the
existing inputs payload, waits for provider results, recalculates dependents
when providers change, and cascades removal through the widget’s persisted
indicator cleanup (including its study/instance maps). Cycles are refused. `addScript` on an existing id only swaps the worker: it
must not call `removeScript`, whose cascade and `onScriptRemoved` delete the
indicator and its dependents from the saved layout on every source edit. Source inputs
read unshifted source samples, including na and history. Other numeric plot
families are not offered without explicit authority for their source eligibility.
Source refreshes retain the last plots and drawings only while a replacement
result is pending. A completed provider missing the selected plot or a fatal
consumer/provider error clears visuals through all descendants and retires blocked
descendants' workers; valid provider results or builtin-source edits recover them.
Only direct dependents refresh; each consumer has one refresh in flight
and coalesces intervening provider results into one follow-up full recalculation.
Input edits during a source refresh join that queue and retain consumer visuals.
Mobile removal callbacks also clean dependent indicator entries, panes and caches.
Replacing a mobile script swaps its worker in place while preserving visibility,
inputs, styles and pane placement; replacement must not cascade-remove dependents.

**What only the host knows.** `clockOffsetMs` (web option and native prop) says how far the host's time is
ahead of the device's clock; `buildLastTradePriceLine` moves the bar countdown's targets by it, so every
renderer keeps counting by `Date.now()`. Native asks for it every second (`useNativeClockOffset`), because a
live tick skips React; web asks with each new price. `setDataLive` on the web widget and `dataLive` on
native say whether the data is live: a filled or hollow dot in the legend, with a label for screen readers. Untold, web
keeps its plain green dot and native has none.

**Indicator dialogs.** Every indicator search, web and native, goes through `indicatorMatchesQuery`: name,
description, and the title the script gives itself (`indicator("RSI")`), usually the short name traders know.
The settings dialog keeps a typed number within the input's `minval` and `maxval`, and shows the number it
kept, so a built-in's `input.int` needs a `minval`.

**Built-in indicators, saved and new.** A change to a built-in's defaults must not change a chart
already saved. `newInputs` are written into every new instance and `savedInputDefaults` say what a
saved one means by leaving an input out: CCI reads `hlc3`, but one saved before it had a Source
(GLYDE-1346) reads the close. A new oscillator has its own pane and is saved with `ownPane`; an
instance without it was saved while indicators of one fixed range shared a pane, and reopens
sharing (`assignIndicatorPanes`, GLYDE-1345). Built-in signal markers use `display` to stay off the status
line and the price scale (GLYDE-1347); the shared readout code still shows every zero, as Pine does.
`getIndicatorInstanceName` names an instance when it is added and when a layout reopens it, so the
legend reads the same after a reload (GLYDE-1349). An `input.source` default arrives as its price,
so the legends leave it out.

**Pane ids (`indicators/indicatorPanes.ts`).** A pane is `main` or `pane:<id of the indicator that opened
it>`. Each indicator in it saves that as `paneId`, so the pane keeps its id through a rebuild, a reload, on another device
and when its opener is removed. `PaneManager` opens or joins the pane it is told to and decides nothing about sharing.
Panes used to be numbered, and layouts hold drawings on `pane_2`. `nameLayoutPanes` gives a layout's indicators their panes
and moves those drawings to the pane that had the number; every path that loads a layout must go through it. They move once:
only while an indicator has no `paneId` yet, and only when this chart knows every indicator, as an unknown one may have had
a number. Until then the layout is saved as it came, and where its indicators run is a guess nobody saves. On web they move when
the host brings the missing one (`_readPaneNumbers`), by the layout as it was loaded. Native never learns of one, so it saves
such a layout for a chart that does (`MobileIndicatorManager.setLoadedLayout`): an indicator it cannot open goes back as it
came, and the others without a pane. Until the numbers are read, `ChartSettings.unreadPanes` keeps the indicators they stand
for, also those removed since; a build from before that drops it with its next save. On web a removed one that is still
unknown is passed over only when the host says its list is complete (`customTealscriptIndicatorsComplete`, or `isComplete` of a
later `setCustomTealscriptIndicators`). Without that word nothing is guessed. Every read finds a script by `sourceId` too
(`_createPlaceLookup`), as a catalog can give it another id. The numbers go by the order the indicators were saved in, which `fromTvFormat` keeps. A drawing on a pane that is not there
is kept and not drawn. A host that stores drawings outside layouts has to store the indicators' ids and `paneId`s too, as
an indicator added again gets new ones; its drawings on numbered panes are not moved. An indicator's saved id is random (`generateIndicatorId`) and survives a
native reload too (`ActiveIndicator.layoutId`); a study id (`study_3`) is only good until the next load. On web a study
claims its pane before its script loads, or the order of the panes would be that of the loading. Builds from before this
do not know the new ids: they show no drawings on those panes, but keep them when they save.

**Indicator changes.** `TealchartApi.indicatorsChanged()` reports `added`, `settings`, `visibility`, `moved`
and `removed`, and `getIndicators()` reads the list. One `IndicatorChangeReporter` compares what the layout would save
before and after, once per task, so a new way to edit an indicator needs no event of its own: on web it has to write the
chart store, on native to go through `MobileIndicatorManager._advanceIndicators`. Native loads a layout in several steps,
inside `runAsOne`.

**Volume scale:** web and native scale volume to the bars on screen (`utils/visibleVolume.ts`),
never to all loaded bars: an indicator's warm-up history must not resize them (GLYDE-1348).

**Host indicator catalogs:** Tealchart's picker owns the built-in categories, but
hosts may pass `customTealscriptIndicators` plus `additionalIndicatorCategories`
for user-authored or host-specific catalogs. Keep those categories neutral:
Tealchart renders them only when matching indicators are available and must not
hardcode Tealstreet-only buckets into `builtinIndicators.ts`.
Hosts can register New Indicator and custom-source Edit actions through
`setCustomIndicatorEditor`. The shared picker closes before invoking those
callbacks; editing does not also add an indicator. Source storage and the
editor remain host-owned, and hosts must clear callbacks on unmount.
Custom-source catalog edits recompile existing study IDs in place, retaining
inputs, styles, visibility and panes. Explicit overlay changes move the existing
indicator; delayed adds and restores reconcile with the newest source only
while their widget and layout generation still own the pending study.

**TealScript drawing outputs on native:** `SkiaTealchart` reads
`MobileIndicatorManager.getDrawings()` on the plot revision (drawing updates
advance that revision too) and passes them through `NativeChartCanvasLayers` to
`NativeTealScriptDrawingLayer`. All six families (line, label, box, table,
polyline, linefill) use the same pure `paintTealScriptDrawings` function,
coordinate helpers and pane routing as web. The native adapter lives in
`mobile/render/nativeTealScriptDrawings.ts` and `nativeDrawingContext.ts`.
The picture is derived on the UI thread from the live viewport and pane range
overrides; it recomputes pixel geometry, so stroke widths and arrowheads do not
stretch during pan/zoom. Static projection holds use the held viewport.
Labels use shared font normalization with native font host objects prepared on
JS, including numeric sizes, monospace, bold/italic and multiline layout.
`TealScriptDrawingText` distinguishes label sizes from box/table sizes, and
native font preparation must include that family in its cache key. The shared
worklet painter also owns zero-as-auto table dimensions, interpolating closed
curves, arrow label shafts and outlined text. Native `strokeText` uses the same
font metrics and glyph origin as `fillText`, with Skia stroke paint before fill;
outlined labels do not need offset text copies. Web tooltip targets are collected
through an optional painter callback owned by the JS renderer; native omits it
so mutable web hover state never enters a UI worklet closure.
Boxes reuse web border/extension and wrapped-text alignment/padding rules.
Tables share all nine anchors, auto and percent sizing, merged-cell skipping
and cell/frame paints with web. Polylines share straight/curved paths,
closure/fill, point coordinate resolution and arrowhead/stroke styles.
Linefills resolve their two handles inside the routed pane and paint beneath
lines, polylines, boxes, labels and tables, in web order. The inherited
trace-undetermined label clamping/table sizing rules remain in
`pineVisualNormalizationRegister.ts`; native support does not resolve those TV
raster questions. `nativeDrawingWorklet.test.ts` exercises serialized mobile
Babel worklets as well as ordinary Skia draw-call tests. Interactive user
drawings remain in `NativeUserDrawingLayer`.
Native fib retracement, extension (TEAL-414) and trend-based extension
(TEAL-418) do not have their own geometry. Each one is a UI-thread picture
built by the web painter (`drawings/fibLevelPaint.ts`), using the web level
math in `coordinates.ts` through `nativeDrawingContext`. Its drawing space is the live shared viewport
over the main pane, so its levels, labels, colours and dashes match web, and a
hidden fib paints nothing, as on web. `style.opacity` is not applied on native
yet, so a fib below full opacity paints opaque on mobile. Fib, Price range, Date and price
range, Info line, Forecast and Projection labels take the decimals of the market's price step
(`resolveUserDrawingPriceDecimals`), or two without one; percentages keep two. The precision is
resolved on JS and captured by the picture. Fib is the only one of these labels native paints. Those shared helpers
carry `'worklet'`; `nativeDrawingWorklet.test.ts` runs them serialized, for
all three kinds.
Serialized-worklet test `onUI` turns any plain function reached from a worklet
into a stub that throws when called, as the UI runtime does on device, so a
missing `'worklet'` directive on the UI path fails the test instead of quietly
running on the JS thread. Skia's namespace is passed through intact.
Serialized-worklet test loaders must preserve the plugin's `__closure` container
shape (named object or indexed array) while recursively materializing imports.
Turning an array closure into an object fails before the UI body can paint.
Native TealScript indicator colors are passed to Skia as strings; the installed
Skia CSS color parser supports `#rrggbbaa`, and
`NativeWebIndicatorRendererDifferential.test.tsx` guards eight-digit alpha
preservation across plot, fill, bgcolor, barcolor, plotshape, plotchar,
plotarrow, plotbar, and plotcandle.
`src/mobile/generatedTealscriptWebViewRuntimeHtml.ts` is a checked-in generated
bundle of the TealScript worker runtime. Regenerate it with
`yarn workspace @tealstreet/tealchart build:mobile-tealscript-runtime` after
TealScript runtime/codegen changes that must reach mobile. The mobile runtime test
uses the same production builder, checks its transitive-source/generator fingerprint
on every toolchain, and requires byte-identical output with the recorded esbuild
version. It also executes the committed worker's omitted-anchor VWAP hole case;
no freshness assertion is skipped because the mirror pins a different esbuild.

**Pine plot widths:** Histogram `linewidth` is its width in pixels, even when
wider than a bar slot; columns ignore `linewidth`. Cross/circle marker sizes
remain relative to `linewidth`, but `join=true` uses a one-pixel joining line
on both web canvas and native Skia.

**Native study styles:** The native legend offers a Style sheet when a study has
editable outputs. The sheet labels rows by plot title, omits `editable=false`
outputs, and saves only user changes. Native manager style views preserve raw
worker arrays so Reset to script restores dynamic colors, and style changes
advance the plot revision as well as the indicator revision. Barcolor overrides
retain the aligned color array and its na slots, which the candle painter
requires. Locked outputs ignore incoming overrides and are excluded from newly saved overrides. The
sheet uses the shared floating Modal, while its measured legend gear suppresses
canvas gestures. Hex color edits retain incomplete local text without sending
invalid Skia colors; palette choices and valid hex values update the draft.

**Pine OHLC drawing adapters:** Keep supplied `openValues`, `highValues`,
`lowValues`, and `closeValues` available to numeric readouts. The shared web
OHLC painter derives its upper/lower stem from the maximum/minimum of all four
finite samples; open/close still define body or ticks. If any sample is missing
or nonfinite, suppress the whole glyph. Projection must not rewrite the packet
arrays. Legacy and unified routes use the same painter. This preserves the
previous on-screen geometry as engine output moves to raw, individually supplied
OHLC fields. Pane scaling also excludes incomplete quartets so suppressed bars
cannot stretch the visible range. This is a status-quo preservation adapter;
`MobileIndicatorManager` uses shared `getPlotOhlcGeometry` to scan only complete
quartets within `show_last`, retaining raw fields for readouts and the existing
native glyph adapter.
TradingView-specific geometry remains unsettled pending v4 screenshots. Numeric
CSV evidence alone does not establish glyph geometry.

**Pine locked styles:** Outputs with `editable=false` are omitted from the
indicator Style controls, including fills, levels and color outputs. The modal
also filters locked plots out of saved/default style overrides, so opening and
applying settings cannot introduce an override for a locked output.

**Pine bar offsets on web:** Plot points and axis-guide source times resolve
`sourceIndex + offset` against loaded bars, including session gaps. Only targets
outside loaded history extrapolate from the nearest end's interval. Fills sample
each boundary at `destinationIndex - boundary.offset`, including hidden
boundary plots; they must follow the plotted geometry rather than source time.

**Pine plotchar glyphs:** An explicitly empty `char` hides the glyph while
leaving any `text` visible. Only an omitted `char` selects the default glyph.

**Pine tracking lines on web:** `trackprice` uses the latest finite source
value, independent of shifted plot position and viewport time. Its residual
one-pixel dotted line survives `show_last=1, offset=-99999`. Price tags come
through the ordinary `display.price_scale` consumer, never through `trackprice`.

**Pine hline colors:** An omitted color defaults to gray; explicit `color=na`
is an empty color output and paints no horizontal line on web or native. Hidden
levels remain available as fill boundaries.

**Pine gradient fills:** `PlotOutput.gradient` carries per-bar stop
values/colors. Canvas creates a vertical gradient at those stop values and uses
the two boundary plots/hlines as its polygon mask. `fillgaps` defaults to false;
true bridges missing boundary values. Gradient stops do not contribute to the
mask geometry. TradingView native capture CF011 (v2 batch8 visual PNG)
confirms gradient fills between hline handles: use each hline `price` as the
mask boundary even when its values array is empty or its own display is hidden.
Keep stop100/red above stop0/blue and clip the paint to the handle mask; the
web behavior suite covers both legacy and unified indicator-pane routes.
`WebCanvasContext` exposes gradients; adapters without that API
omit gradient painting. Native Skia uses the same stop values/colors and polygon sampling, with a vertical
`LinearGradient` shader inside the boundary path. Equal stop values paint
transparently, matching Canvas degenerate gradients.

**Pine visual normalization register:** Renderer-side Pine normalizations whose
TradingView behavior is not documented live in
`src/rendering/pineVisualNormalizationRegister.ts`. Keep unresolved visual
questions there rather than only in audit prose. The current trace-undetermined
entries cover label price-coordinate clamping, area fill alpha normalization,
plotarrow height flooring/reordering, table explicit width/height invalid-input
normalization, and `plotshape`/`plotchar` `textcolor=na` fallback. Do not turn
these into behavior fixes or quiet assumptions without a TradingView trace.

**Pine drawing text sizes:** `TealScriptDrawingRenderer` uses distinct documented
font maps: labels tiny/small/normal/large/huge are approximately 7/10/12/18/24px;
box and table text use 8/10/14/20/36px. Positive integer strings are pixel sizes.
Do not share the label map with table measurement or box wrapping; their font
and line-height calculations must agree with the font used to paint text.

Native v93 v5/v6 box-text controls continue oversized wrapped words across
lines and clip wrapped text at its own box boundary. The shared painter uses
host text measurements for character breaks and a box-local clip; unwrapped
sentinels retain pane clipping. Local constructor/setter agreement does not
certify complete clipped strings, resolved OS fonts or native pixel spacing.

**Table dimensions:** A cell width or height of zero selects automatic text
measurement, just like omission. Positive dimensions are percentages of the
pane's drawable space; explicit columns/rows still take precedence over auto
measurements in other cells. Invalid-input normalization remains in the visual
normalization register.

**Curved polylines:** Supplied points are interpolation points, not quadratic
control points. Each cubic segment ends at the next supplied point; closed
curves include a curved last-to-first segment with periodic tangents. The local
Catmull-Rom kernel satisfies point passage but is not a certified TradingView
spline match; its exact kernel remains in the visual normalization register.

**Script drawing tooltips:** Label bodies/text and table cells record their
painted rectangles during the drawing pass. Hit targets are clipped to the pane
and chart area; merged cells expose only the leading cell's tooltip over the
whole merged span. `ChartCore` paints the hovered tooltip on the crosshair
canvas, so cursor movement does not repaint plots. The renderer replaces targets
on each content draw, clears absent/removed/collapsed panes, and retains targets
through axis-only passes. Runtime tooltip setter updates follow the normal
drawing invalidation path.
Hosted content passes use the same pane retirement and replace visible tooltip
targets on every redraw, including empty drawing output. Removed or collapsed
hosted panes cannot retain hover targets.

**Arrow label styles:** Arrow labels have both a head and shaft; they must
not share the triangle-label branch. Shaft proportions are local approximations,
not a TradingView raster-dimension certification.

**Horizontal label pointers:** `label_left` places its body to the right of the
anchor, while `label_right` places it to the left. A gap separates the anchor
from the body, and the triangle base attaches to the nearest body edge. Web and
native share this layout and path; exact spacing and glyph pixels remain unpinned.

Native v93 v5/v6 `label_center` captures place the complete body above the
referenced candle high for abovebar and below its low for belowbar. Offset the
center by half the measured body height in the shared painter; price mode stays
centered on the supplied price. This pins placement topology, not native pixel
spacing, pane-edge clamping or other label styles.

**Corner label pointers:** `label_lower_left` and `label_lower_right` place the
body above the tip; `label_upper_left` and `label_upper_right` place it below.
Left/right controls which side the body extends toward, and the pointer base
attaches to the body edge nearest the tip. This topology follows the official
Text and shapes illustrations and is shared by web and native; exact glyph
dimensions and boundary clamping remain unpinned.

**Outlined label text:** `text_outline` is anchored text without a rounded
label body: paint a stroke in the label's `color`, then fill the glyphs in
`textColor`. Web uses `strokeText`; canvas adapters without it use a one-pixel
text halo. Outline thickness is a local approximation, not a TradingView raster
dimension certification.

Order drag handlers read the cached group's current projected line Y when a
gesture starts. Scale/pan updates translate cached groups without rebuilding
listeners, so their creation-time Y must never seed a new drag. Cancellation
restores the saved node-local Y; a zero-distance drag never submits an amend.

## Directory Structure

```
src/
├── TealchartWidget.ts          # TradingView-compatible widget class (entry)
├── TealchartVanilla.ts         # Vanilla JS entry point (non-React)
├── TealchartApi.ts             # Per-chart API (symbol, interval, lines, studies)
├── TealchartRenderer.ts        # Pure canvas rendering (no React state)
├── GapDetectionManager.ts      # Gap detection + auto-recovery
├── constants.ts
├── index.ts / index.native.ts  # Package entries (web / React Native)
├── collab/
│   ├── roomMemory.ts           # What a room remembers of past changes and deletes
│   ├── protocol.ts             # Shared chart sessions: messages, validators, room rules
│   ├── SharedDrawingSession.ts # One chart in a session, web and native
│   └── sharedDrawingOrder.ts   # A chart's drawing order as order keys
├── core/
│   └── ChartWidgetCore.ts      # Shared widget core used by both platforms
├── react/
│   └── VanillaChartReact.tsx   # React wrapper for the vanilla widget
├── mobile/                     # React Native / Skia implementation
│   ├── MobileIndicatorManager.ts
│   ├── render/                 # Passive native frame/projection helpers
│   └── utils/                  # Passive native coordinate/trade-line helpers
├── ui/                         # Plain-JS/DOM UI layer (NOT React)
│   ├── ChartCore.ts            # Canvas + Konva interactive lines
│   ├── ChartTopBar.ts          # Timeframe selector + indicators + layouts
│   ├── ChartLegend.ts          # Indicator legend + visibility toggles
│   ├── ChartSettingsModal.ts       # Chart settings gear modal (registry-driven)
│   ├── ContextMenu.ts
│   ├── IndicatorsModal.ts
│   ├── IndicatorSettingsModal.ts
│   ├── LayoutSelector.ts
│   ├── Modal.ts                # Modal primitive
│   ├── DomManager.ts
│   ├── Component.ts            # Base UI component
│   └── dom.ts
├── rendering/
│   ├── PaneManager.ts          # Unified pane system (main + indicator panes)
│   ├── CanvasContext.ts        # Web canvas adapter
│   ├── SkiaCanvasContext.ts    # Mobile Skia adapter
│   ├── WebCanvasContext.ts
│   └── RenderScheduler.ts
├── settings/                   # Declarative chart settings control registry
│   └── chartSettingsControls.ts # Shared by the web modal + native overlay
├── state/                      # Nanostores chart state
│   ├── chartState.ts           # Per-chart stores + persistent UI preferences
│   ├── ChartApiContext.tsx     # Context provider for TealchartApi
│   ├── indicatorActions.ts     # Indicator CRUD helpers
│   └── safeDeepMerge.ts        # Handles corrupted localStorage
├── interaction/                # Drag/click state machines, event manager,
│   │                           # price line manager (shared web+mobile)
├── viewport/                   # ViewportController + viewScale + AutoScaleManager
├── indicators/
│   └── builtinIndicators.ts    # Registry of tealscript-based indicators
├── jailbreak/                  # Tealscript runtime bridge (computeCandleCoordinates etc.)
├── tealscript/                 # Tealscript integration
│   ├── TealscriptManager.ts    # Web Worker lifecycle management
│   └── useTealscript.ts        # React hook
├── transformer/                # TradingView layout interop (bidirectional)
│   ├── chartProperties.ts      # Canonical TV chart-property placement
│   ├── toTvFormat.ts           # CustomChart → TradingView layout
│   ├── fromTvFormat.ts         # TradingView → CustomChart
│   ├── indicatorMapping.ts     # Study ID mappings
│   └── README.md               # Detailed transformer docs
├── events/EventEmitter.ts      # Pub-sub + Subscription class
├── debug/TealchartLogger.ts    # Ring buffer logger with categories
├── hooks/                      # React hooks (useMobileTapHover)
├── utils/                      # labelCollision, safeNumber, syncPromise
└── i18n/                       # Internationalization context provider
```

> **Note:** there is no `components/` directory at `src/` root. Web UI
> lives in `ui/` (plain JS/DOM, NOT React), and the native chart currently
> uses root `SkiaTealchart.tsx` plus passive helpers under `mobile/`. The
> only React-adjacent code is `react/VanillaChartReact.tsx`,
> `SkiaTealchart.tsx`, and `state/ChartApiContext.tsx`.

## Native Skia Runtime Rules

The native chart is React Native at the shell, but the chart runtime is not a
React lifecycle control loop. Treat Skia/Reanimated gesture, viewport, pane,
crosshair, and axis state like web's imperative canvas runtime:

- React lifecycle hooks may mount/unmount resources, subscribe/unsubscribe,
  push host props into shared values, and perform non-correctness cleanup.
- React lifecycle hooks must not decide when an active chart interaction
  preview is released. Gesture preview release is chart correctness state and
  belongs in explicit runtime state machines keyed by the interaction that
  produced the preview.
- Gesture handlers follow this protocol: hit-test/accept on touch-down, mutate
  shared preview on update, record a committed target on end, and make finalize
  cleanup-only after a commit. Android may report `finalize(success=false)`
  after a committed end; that must never roll shared values back to the
  gesture-start state.
- Secondary-pane range drags and pane divider drags are not special cases. They
  need the same begin/update/commit/observe/release semantics as the primary
  viewport. Do not patch them with `requestAnimationFrame`, `setTimeout`, or
  layout-effect timing guesses.
- Shared values are the transport for live preview state. React state/frame
  updates are the committed model catching up. Render helpers must be able to
  bridge that handoff deterministically from current frame data rather than by
  waiting “a frame or two.”

`src/mobile/interaction/nativeLifecycleBoundary.test.ts` enforces the strictest
part of this rule for the core gesture/preview modules. If a future change needs
a lifecycle hook in one of those files, the architecture is probably drifting;
move the policy into a runtime helper instead.

The pane divider's release preview is the one sanctioned exception, and it is
sanctioned because it was earned rather than assumed: four release-timing
attempts failed before it, and the reason no state machine can decide this one
is written up under **One commit, two channels**. Its fence is a presented-frame
count read inside the draw pass, not a lifecycle hook, and the `setTimeout`s
beside it are a disposal delay and a freeze ceiling - neither is the release
path. Do not read it as licence for the next one.

## State Management

Uses Nanostores-backed, chart-keyed stores for chart state and UI preference persistence:

```typescript
// Per-chart stores created via factory
getChartStore(chartKey).settings → chart settings store
getChartStore(chartKey).uiPreferences → shared UI preference store
```

- Schema versioning via `CHART_SETTINGS_VERSION` with migration system
- `safeDeepMerge` handles corrupted localStorage gracefully
- Legacy helpers such as `createChartFocusAtoms` and `getChartSettingsAtom` remain compatibility wrappers; new code should use `getChartStore`.
- UI chrome preferences must use `getChartStore(chartKey).uiPreferences` and the `TealchartKeyValueStorage` contract. Web defaults to `createLocalStorageKeyValueStorage()`, while native hosts pass `createAsyncStorageKeyValueStorage(AsyncStorage)` through `SkiaTealchart.uiPreferencesStorage`.
- Do not read or write `localStorage`, `AsyncStorage`, or cwd-scoped memory directly for Tealchart UI settings. Add preferences to `ChartUiPreferences`, normalize them in `chartState.ts`, and test both sync and async storage hydration.
- `rightSidebarCollapsed` defaults to false and stores the linked TradingView website rail visibility independently from `leftToolRailCollapsed`. Unsupported hosts retain the preference without creating a rail; old or invalid saved values normalize to the default, and asynchronous hydration uses the existing shared store subscription.

## Tealscript Integration

**Planned convergence — read [`MOBILE_RUNTIME_v1.md`](MOBILE_RUNTIME_v1.md)
before changing backend selection, `MobileIndicatorManager` execution, or the
worker message protocol.** Tealchart is converging on a single execution
backend (`compiled`), with mobile hosting it in a hidden WebView instead of
executing inline on the React Native JS thread. That doc records why, the
loading contract (candles never block on the runtime), the `na`/`NaN`-across-
JSON bridge hazard, and the one unproven step.

1. User selects indicator → `TealchartWidget.createStudy()`
2. `TealscriptManager` creates a Web Worker with the indicator code
3. Bar data pushed to worker → plots returned
4. Overlay indicators render on main pane; non-overlay get dedicated panes
5. Requires factory function `createTealscriptWorker()` from the consuming app

TealScript worker imports and request data are host-owned seams. Pass
`getTealscriptLibraries` for deterministic Pine library ASTs and
`resolveTealscriptRequestData` for serializable `request.*` cache misses; the
manager must answer every `requestData` worker message, including a typed
`missing-provider` result when no resolver is configured, so scripts do not hang
waiting for data that cannot cross structured clone.
TealScript backend selection is host-configurable. Web/worker paths default to
compiled. Native must not run TealScript inline after the compiled-only cutover;
it should host the compiled worker model in a hidden WebView. Keep
`RuntimeProfile.selectedBackend` visible alongside the actual `executionMode`
because runtime routing can make those differ.
Tealscript user-facing diagnostics carry a structural taxonomy: true parse,
semantic, worker, and `runtime.error` failures use `severity: 'error'`;
provider-data absence uses `severity: 'warning'` with stable code
`request-data-unavailable`. Compiled realtime unsupported constructs are fatal:
the worker reports `severity: 'error'`, preserves `RuntimeProfile.fallbackReason`
and `fallbackDiagnostics`, and clears script output. UI should branch on `type`,
`code`, profile fields, and `severity`, never on message wording.
Tealscript execution observability is host-owned but Tealchart is the
per-execution summary boundary. `TealscriptManager.onExecution` fires only for
accepted worker results and runtime halts after stale responses have been
discarded. Keep that
summary compact: backend selected, backend actually run, timing/profile counts,
request kind, output counts, and closed unsupported family. Do not add source text,
script code, traded symbols, line/column, or raw unsupported diagnostics to the
execution summary; web Sentry telemetry must be able to report runtime health
without receiving private Pine or instrument identifiers.
Native TealScript execution uses the hidden-WebView compiled host. The runtime
is a self-contained bundled HTML asset in this package; do not replace it with
a hosted URL or make consumers host TealScript code. `react-native-webview` is
an optional peer/dev-only dependency, never a runtime dependency for web
consumers. If a native caller constructs `MobileIndicatorManager` without a
worker factory, TealScript studies must fail loudly instead of executing inline.
The measured native TealScript capability baseline lives in
`src/mobile/mobileTealscriptCapabilityBaseline.ts` and is pinned by
`src/mobile/MobileIndicatorManager.test.ts`: custom source save, plot/drawing
handoff, pane metadata, parse/runtime diagnostics, imported Pine libraries, and
request-backed scripts are supported when the native host supplies the relevant
seams (`getTealscriptLibraries` and `getTealscriptRequestDatafeed`). Request
scripts without a native provider still emit a visible
`request-data-unavailable` warning. On realtime ticks `ChartWidgetCore` calls
`MobileIndicatorManager.updateBar`, which only posts the bar to the hidden
WebView that owns compiled execution off the React Native JS thread; the chart
hears nothing until the worker's result arrives.

Tealscript render routing carries `indicator()` declaration `format`,
`precision`, and `scale` into the pane-info map. Plot-level format/precision
override declaration defaults for output-axis labels, while `scale.none`
suppresses those labels.

Tealscript visual rendering covers both web canvas and native Skia for
`plot`, `plotbar`, `plotcandle`, `plotarrow`, `hline`, `fill`, and `bgcolor`.
`plotbar`/`plotcandle` skip a bar when any OHLC value is `na`, and native
Skia batches those OHLC and arrow primitives by resolved per-bar color instead
of allocating one path per bar.
OHLC output arrays retain the supplied raw values. The native draw adapter
uses the maximum/minimum of all four finite fields for the spine/wick, preserving
the geometry formerly normalized by the producer without rewriting readouts.
This preserves existing rendering; inconsistent-OHLC TV geometry still requires
visual capture evidence.
Native `plot` paths close every area island using the shared baseline geometry,
break joined point-marker lines at `na`, retain color alpha without additional
histogram opacity, and use rounded line caps/joins. `trackprice` adds a one-pixel
dotted residual line at the latest finite value in the full history (subject to
`show_last` and the latest color), including historical views; axis readouts are
handled separately. Live and static plot paths follow the same rules.
Native `hline` defaults to gray dashed paint, preserves invisible colors, skips
out-of-range levels, and clips to its routed pane; the clip follows the same
live or static channel as the path.
Native base-candle `barcolor` evaluates `show_last` against the full source bar
count supplied by the canvas owner, rather than the currently visible slice.
The native host preserves declaration format/precision/scale and
`explicit_plot_zorder` in its pane-info handoff. Native paints default fills
beneath each script's plots/levels; explicit plot order sorts that script's
plots, fills and levels by their recorded call order.
Native fills share pure boundary sampling and quadrilateral geometry with web.
Each boundary is sampled at destination index minus its own offset, including
hidden levels/plots and each boundary's `show_last`; the fill independently owns
its `show_last` and pane route. Color transitions retain the connecting quad,
`fillgaps` defaults false, and invisible/invalid gradient stops break islands.
Native batches identical paints and derives live paths, clips and gradient stops
on the UI thread; static holds use their frozen projection for all three.
Native `bgcolor` uses its own `force_overlay`/study-pane route and `show_last`
window. Live rectangles derive their coordinates and pane geometry on the UI
thread, while snapshot rectangles retain the frozen projection.
Native numeric plot offsets select source bars before culling and use the shared
bar-index time resolver, so loaded gaps and endpoint extrapolation match web. Bars shifted
past either loaded end are kept up to the overscanned window, candles in view or not.
Projected marker bars retain their source index/OHLC and carry the shifted time;
the painter receives offset zero to avoid applying it twice.
Web and native marker glyphs share `plotMarkerGeometry.ts`: vertices, rounded
label bounds, and separate fill/stroke parts. Native flags retain their stems,
crosses use two-pixel strokes, and text is centered with font metrics, per-size
fonts, and shared multiline offsets. Marker text follows pane clipping and UI
viewport visibility even when the marker body color is `na`.
Native `plotchar` prepares a separate body font at `max(10, size*2)` and keeps
that centered glyph on the middle baseline; its optional marker text uses the
shared text font/line layout. An explicit empty `char` suppresses only the body.
Native `plotarrow` uses the shared web glyph, excludes `na` body colors from both
painting and magnitude normalization, and derives the visible maximum on the UI
thread so arrow heights update during gestures.
`src/rendering/tealscriptRenderingBehavior.test.ts` is the named web-canvas
render-command matrix for TealScript output behavior: plot styles, per-bar
colors, transparency, fills, OHLC/arrow skip rules, overlay-vs-pane routing,
axis label scale/precision, and drawing command order/styles. Keep broad pixel
snapshots for regression smoke coverage, but add new user-visible TealScript
render semantics to that matrix so failures name the broken behavior directly.
New rendering parity checks must reuse the shared TealScript output comparator
rather than introducing a second definition of equivalent output.
Visual snapshot tests may write `__visual_snapshots__/*.diff.png` actual-output
comparison artifacts when PNG bytes differ; those files are generated diagnostics
only and are ignored locally. Do not promote a `.diff.png` into a baseline or
refresh a tracked `.png` without deciding whether the old or new rendering is
correct.
The visual snapshot harness currently allows up to 8% differing pixels before
failing. That is intentionally unchanged here, but it is a loose smoke-test
threshold: after the T54 render differential work, existing tolerated drift was
measured at 3.63% for `composite-macd` and 4.87% for `histogram-basic`, so a
new 5% render regression could still pass. Tighten that harness only after
accounting for the existing drift; do not refresh baselines just to make the
number smaller.
`src/rendering/visualSnapshotDriftBaseline.ts` turns tolerated drift into
committed data for the renderer platform that produced it. Exact pixel drift is
not stable across every `@napi-rs/canvas` platform: macOS and Linux can render
different under-threshold PNG bytes from the same draw commands. The snapshot
tests still use the global 8% failure threshold on every platform, so CI catches
gross visual regressions everywhere. The per-snapshot drift ratchet is enforced
only on platforms that have committed baseline entries; on platforms without a
recorded renderer baseline, under-threshold drift is tolerated because exact
pixel counts would be platform noise rather than a reviewable semantic signal.
The committed baseline includes `darwin` entries from local macOS rendering and
`linux` entries measured on CI, so the ratchet now enforces both on developer
Macs and on the platform that gates merges. If Linux drift moves, raise the
Linux entries from a Linux measurement (Docker or CI), not by widening the
threshold, deleting the ratchet, or regenerating whichever platform happens to
be local.
**The `linux` entries are a CEILING across TWO CI hosts, and
`assertVisualSnapshotDriftMatchesBaseline` compares `differingPixels` with `>`
for exactly that reason.** This monorepo gates on `runs-on: [self-hosted,
tealstreet]`; the `Tealstreet/tealchart` mirror gates the same source on
`ubuntu-latest`. Their font stacks rasterise glyphs differently, so the same
five text-bearing snapshots measure different pixel counts on each, while
`process.platform` says `linux` on both and cannot tell them apart. An exact
ratchet is therefore unsatisfiable: on 2026-09-17 the mirror's numbers were
committed there, Copybara carried them here on 2026-09-20, and master went red
for a day on five tests that had been green — the same trade in reverse had
reddened the mirror three days earlier. Under a ceiling one entry satisfies
both hosts, holding the higher of the two measurements. Never regenerate the
`linux` entries wholesale from one host's run: that lowers the ceiling to that
host and re-breaks the other. Raise a single entry by hand when a host measures
above it, and say which host measured it.
Regenerate platform drift deliberately with
`yarn workspace @tealstreet/tealchart visual:snapshot:drift` only after running
the snapshot tests that produce `.diff.png` diagnostics; if the numbers move,
the commit message must explain why the drift is accepted. This is a ratchet for
visibility, not permission to refresh PNG baselines or loosen the threshold.
A `.diff.png` with `0` differing pixels after channel tolerance still means the
PNG bytes changed on that renderer platform, so it belongs in that platform's
committed drift baseline rather than being silently ignored.
Use `yarn workspace @tealstreet/tealchart test-ci` as the pre-push visual
snapshot gate. It currently delegates to `test-unit`, but CI runs `test-ci`, and
that name is the contract to preserve if the package scripts diverge again.

The indicator picker is capability-aware: Tealscript indicators are only offered
when `createTealscriptWorker` is supplied, and jailbreak indicators are only
offered when that indicator's `jailbreakIndicatorFactories[id]` factory is
supplied. This keeps runtimes like v2 from showing indicators they cannot
execute.

Built-in indicators defined in `builtinIndicators.ts`: SMA, EMA, RSI, MACD, Bollinger Bands, etc.

## `_loadBars` must re-subscribe on FAILURE too

The datafeed's `onResetCacheNeededCallback` is **one-shot per subscription**, and
honouring it is what ends that subscription's lifecycle: a fresh `subscribeBars`
registers a fresh, re-armable reset. Our reset callback is `_loadBars()`, so if a
failed history load returns without reaching `_subscribeToBars()`, the old
`listenerGuid` is stranded with its reset already spent — the host's
`forceResetCacheCallbacks()` becomes a permanent no-op for that chart, and its
kline listener stays bound to whatever exchange object the account reload
disposed. The symptom is a chart that looks fine and never ticks again, only on
the second reconnect, only after a venue hiccup.

So the error callback re-subscribes — **only for the reset callers**, via
`_loadBars(resubscribeOnError)`. There are TWO of them, and missing the second
made the first useless: the host's reconnect calls `forceResetCacheCallbacks()`
_and then_ `resetData()`, so `resetData` -> `_handleResetData` ->
`_startDataLoad({reason:'reset'})` begins a second transition behind the reset
callback's own load. `_startDataLoad` therefore passes the flag for
`reason === 'reset'` too — and it is that request which actually survives a
reconnect.

**The superseding is on the RESOLVE generation, not on `_loadBarsRequestId`
alone**, and the distinction is load-bearing rather than pedantic.
`_startDataLoad` bumps `_resolveSymbolRequestId`; the only bump of
`_loadBarsRequestId` is inside `_loadBars` itself, reached after an async
`resolveSymbol`. So for as long as that resolve is in flight the earlier
request's `_loadBarsRequestId` still matches, and if getBars settles first — which
`cachedFetchOhlcv` makes ordinary, since the cache can answer while resolveSymbol
is still polling a cold exchange for markets — the superseded request writes its
bars, calls `_setReady()` and re-subscribes behind the transition. `_loadBars`
therefore captures `_resolveSymbolRequestId` as well and checks both. This
paragraph previously credited `_loadBarsRequestId` with the whole job; it did not
do it, and the outcome was benign only because the later `_subscribeToBars`
happened to unsubscribe the resurrected subscription.

**`_startDataLoad`'s own two failure exits re-subscribe too**, through
`_restoreSubscriptionAfterFailedReset`. It unsubscribes and nulls
`_barSubscriptionGuid` at the TOP, so `!symbolToResolve` and a `resolveSymbol`
that errors each leave the chart with nothing — and on a reconnect the
replacement exchange has an empty market list, which makes `resolveSymbol` the
likeliest thing to fail of the two. Same narrow scope as above: `reason`
must be `'reset'`, since a reset re-subscribes the symbol and interval it already
had while a symbol change would bind the new market's ticks onto the old series.

**`ChartWidgetCore` needs the same fix, and it is the one mobile uses.** The
native Skia chart runs on `ChartWidgetCore` (via `useTealchartCore`), not on
`TealchartWidget` — `index.native.ts` deliberately exports no web widget. Its
`_loadBars` carries the same parameter and its reset callback passes `true`.
`unsubscribeBars` lives inside `_subscribeToBars`, so re-subscribing is also what
cleans up, and the reset callback bails unless its subscription is still the
current one, which means the symbol and interval are unchanged and `_bars` belongs
to the market being re-subscribed.

The narrow scope is load-bearing, not caution. `_loadBars`'s other callers are the
init path, `_handleRecoveryNeeded` and `_startDataLoad`; the latter two null the
guid before loading, so they strand nothing. Re-subscribing for all of them would
break two things: on `_startDataLoad`'s symbol/interval change `_symbolInfo` is
already the new market while `_bars` deliberately still holds the old one (that is
what `_barsAreForRequestedMarket` fades) and `_handleNewBar` has no market-key
guard, so the new symbol's ticks would append to the old symbol's series; and
`_handleNewBar` reaches `_handleRecoveryNeeded` directly, bypassing
`_triggerRecovery`'s backoff and retry cap, so a venue serving ticks while failing
history would retry once per tick without bound.

**The web host has a backstop for live bars; mobile does not.** On web,
`DefaultDatafeed`'s `startMonitoring` watchdog re-subscribes its kline listener
after `KLINES_TIMEOUT_MS` of silence, and `useChartSession` drives `resetData()`
on every reconnect regardless — so a stranded guid costs the bars that CLOSED
during the gap, plus the chart's own reset. Mobile has the same `resetData()`
(below), but `DefaultDatafeed`'s watchdog is not there, and a host that never calls
`resetData()` leaves the same shape terminal until the chart remounts. So do not
read the web backstop as cover for both halves — and remember `packages/tealchart` is excluded from `yarn sync`, so
a fix here reaches mobile only through Copybara into its `vendor/tealchart`.

## Web drops another market's bars when its load fails (TEAL-848)

A failed resolve or history read for a new symbol or interval (`_settleFailedLoad`)
drops the previous market's bars and clears their legend values and last-trade tag.
The legend shows "Chart data unavailable" and identifies the failed history read or
symbol resolution. A failed reset of the same market keeps its bars.
On an empty chart, the notice stays mounted through same-market reloads until
success or a market change. Retry uses the reset flow, preserves an exchange-qualified
request and keeps focus while loading. Hosts can localize the notice with `translations`.
The first successful symbol resolve after a startup failure restores the active
saved layout. Later reloads leave the current layout in place.
An empty chart hides both crosshair axis labels even when it retains a viewport.
A replacement widget removes preserved chart DOM when its load settles, including
on failure.
While a switch is pending, the faded preview keeps its own interval in the legend
and axes. The toolbar shows the requested interval.

- A market is the requested symbol with its exchange prefix (`_requestedSymbol`) and
  interval, so a failed Bybit -> Binance switch of the same symbol drops too. A request
  that resolved to an exchange-qualified name is that market (`_canonicalSymbol`): bare
  `BTCUSDT` resolved as `BYBITV5:BTCUSDT` is `BYBITV5:BTCUSDT`. Bare tickers never alias,
  or a feed that names every exchange's market `BTCUSDT` would merge them.
- Dropping bars restarts the studies on empty history (`TealscriptManager.setBars([])`).
- `_symbolInfo` is reused only if it resolved for that request (`_symbolInfoRequest`):
  after a failed BTC -> ETH resolve, a retry resolves ETH, never loads BTC as ETH; a
  failed reset re-subscribes only that request's market; and a symbol switch skips as
  unchanged only against it, so switching back after a failed switch loads again.
- An emptied chart belongs to the requested market (`_barsMarketKey`), so live bars a
  reset subscribes afterwards are that market's. A failed first resolve shows the notice.
- Dropping supersedes in-flight history pages, and no page runs for bars that are
  not the requested market's, or with metadata resolved for another request.
- The switch that failed keeps its pending placement. A pan or zoom on the empty
  chart captures time placement on the retained viewport's scale, even while a
  reset is pending.

## Native charts never draw another symbol's bars (AGT-127)

`ChartWidgetCore.setSymbol` keeps the previous market's `_bars` until the new
ones land, and the native render used to draw them faded to `LOADING_OPACITY`
(0.7), holding that snapshot through the load. On a mobile account switch the
previous market is another VENUE: woo-t's BTCUSDT showed okx-t's BTCUSD candles
for the whole load, and for good once woo's kline read failed, because a failed
load ended in `loading: false` alone. Now `nativeBarsBelongToOtherMarket` decides
what may be drawn: a different symbol renders an empty chart (the legend's dots
still say loading), and `shouldHoldNativeRenderSnapshotForTransition` refuses to
hold such a snapshot. The previous INTERVAL of the same market keeps its fade
while the replacement loads. `onLoadFailed` reports a failed resolve or history
read for the request's own market; `loadFailed` then clears the previous
interval too and shows "Chart data unavailable" whenever nothing is drawn. A
failed reset of the same market keeps its bars, as the section above requires.

`TealchartApi.resetData()` works on native as on web: it resolves the market and loads
it again. A host calls it to retry a failed load, because the chart never does by
itself. Bars that a failed switch left behind are another market's, so the core drops
them first, and the render lets go of its held snapshot once the core has no bars for
the market. Kept, they came back faded under the new interval on every retry, and a
source switch left the previous venue's candles on screen.
Like web, a reset that fails subscribes anyway, also when only the resolve failed: live
bars then start an empty chart, and are never added to another market's. Under a new
source identity it is a `_switchSource`, which has nothing to subscribe to until a
resolve succeeds.
No history is paged for bars of another interval, for the same reason as for a symbol's.

A venue change under an UNCHANGED symbol string (okx-t BTCUSDT -> woo-t
BTCUSDT) arrives only as the datafeed's reset, which looks exactly like a
reconnect. The datafeed's optional `getSourceIdentity()` tells them apart
(AGT-136): `ChartWidgetCore` records the source each market was resolved under,
and a reset under a DIFFERENT source runs `_switchSource` — bars and plots are
dropped (not faded), the symbol is re-resolved for the new venue and reloaded,
and the reset is re-armed even if that load fails. `onSourceChange` reaches the
native viewport through `nativeViewportMarket`, so the view resets as on a
symbol switch. A reset under the same source, or from a feed that reports none,
is still a reconnect and keeps its bars. NX's `DefaultDatafeed` reports
`<venue>:<live|testnet>`; it must stay stable across a reconnect.

## Indicator warm-up history (`core/historyWarmup.ts`)

Both hosts (`TealchartWidget` on web, `ChartWidgetCore` on native) size history
to the active TealScript studies' `historyRequirement.bars` (largest wins): a
fresh load asks for warm-up plus the 300-bar visible page in one request (capped
at `MAX_HISTORY_BACKFILL_BAR_COUNT`), and a declaration that arrives after the
first page pages left to the same start. During that warm-up paging the studies
are NOT given each page; they get the bars once, when paging ends, runs out of
history or fails (`_finishWarmupBackfill`). Native learns the requirement via
the optional `IIndicatorManager.getHistoryRequirementBars` /
`setOnHistoryRequirementChanged` pair, which `MobileIndicatorManager` implements.

**The start is snapped to a fixed grid** of `HISTORY_ANCHOR_GRID_BARS` bars from
the epoch, and loaded bars are trimmed to begin on a grid line once they reach
the warm-up start. Path-dependent scripts (signal repeat filters, `var`
state) depend on their first bar, and a start of `now - N bars` moved every
interval, so refreshes drew different arrows. Trimming the CHART's bars, not a
slice handed to the study, is deliberate: plot `values` and `bar_index`
drawings are index-aligned with the bars the study received, so feeding it a
suffix would offset every output. Charts with no requirement are untouched.
Gap repair keeps the default page and is not trimmed.

## Native live-gap backfill (`ChartWidgetCore`)

A live stream carries only the bar in progress, so bars that closed while iOS
had the app suspended, or while the socket was down, never arrive on it. On
mobile nothing else refills them: `resetData()` is the host's to call, and
`DefaultDatafeed`'s missing-candle check parses TradingView's `SYM_#_RES` guid,
which the core's `chart_*` guid never matches. So `_handleNewBar` refetches
from the last held bar to now whenever a rollover skips a slot, or arrives after
`LIVE_SILENCE_BACKFILL_MS` of stream silence (the closed bar missed its final
ticks). The fetched bars merge UNDER the live bar, which stays authoritative
for its own slot. A refused read retries with bounded backoff, because right
after a resume the account route can refuse until its socket and auth recover;
a second gap while one is in flight widens the next request instead of racing
it, and `_loadBars` / dispose cancel all of it (AGT-88).

## Native refocus recentre (`nativeLiveEdgeResume.ts`)

Sam's rule (AGT-104, revised 2026-11-22): after a return from the background,
if the newest candle is OFF screen, bring it back centred at the same zoom; if
it is on screen, do not move. `useNativeViewportRuntime` arms a check on the
`background` -> `active` transition and runs it on every bars change for
`NATIVE_REFOCUS_RECENTRE_WINDOW_MS`, because the newest bar usually arrives
after the return (live tick, AGT-88 backfill). The first recentre, a gesture,
or any other placement (a layout restore) ends it. A view scrolled into history
IS recentred: the earlier rule (follow for 150 s only if the newest bar was in
view at the background edge, #1552) left those stranded and was replaced.

## Live-edge follow, web + native (`viewport/liveEdge.ts`)

ONE rule, applied to every change of the bars in view (AGT-156, AGT-416). A view
is following when the newest bar it was last drawn against is inside its window.
When the newest bar advances (rollover, a resumed stream that skipped bars, gap
repair or a backfill that runs past the live bar), `followLiveEdge` shifts it by
exactly that advance: the zoom stays and the newest candle keeps its x. Prepends,
ticks to the bar in progress and views scrolled into history leave the window
alone. In auto scale mode the axis refits on EVERY bars change, ticks included.
On web it also refits when the chart or its panes change height, a held divider included, and
every fit keeps the highest candle below the top bar (`ChartCore.getMainPaneCover`): the main pane
is painted behind it. The bar may take at most half the pane, so under 64 px part of it still hides.
A hand-placed view follows only in auto scale mode; a native auto-owned view is
the chart's own placement and always follows.

The earlier fixes held one path each, and that is why they kept regressing: web
followed only inside `_handleNewBar`, and native refitted a hand-placed view only
when a new bar printed. So a gap repair newer than the live bar never moved the
web view, and a native live candle ran off the plot within its bar. Route a new
bars-changing path through this rule rather than adding another shift.

- **Web** (`TealchartWidget._followLiveEdge`): `_liveEdgeBarTime` is the newest
  bar the window was carried to, reset on each data load and re-based by
  `onViewportChange` (the user placed the window). Nothing writes the viewport
  under a drag or pinch (`isViewportGestureActive`), the data-load render included.
  The widget's copy is the pre-gesture window, and pushing it snapped the chart
  back on every tick. A history prepend refits through it too: the window stays,
  and bars landing inside it refit the axis. A pinch moves the chart through the internal callback only,
  so its release publishes the settled window through `onViewportChange`.
- **Native** (`followNativeLiveEdge`): runs in the SAME render that brings the
  bars. The bars the settled window belongs to are state (`autoFollow`), and a
  changed `bars` updates the window during render, so React re-runs the render
  before committing and no commit pairs new bars with the old window. A layout
  effect committed one frame of the old range at every rollover (AGT-90).
  `nativeRolloverViewport.test.tsx` records each commit and fails on that shape.
  A new market's first bars only rebase; the data-load restore frames them.
- **Web cold start**: `_loadLayoutFromAdapter` passes `{ coldStart: true }`, and
  the auto-saved layout keeps only its zoom (`ViewportController.restoreAtLiveEdge`),
  measured at the layout's interval. It lands at the newest bar with the
  fresh-load right padding. The absolute window reopened hours behind the market,
  where the follow rule correctly never engages. A layout the user picks still
  restores its absolute window. Native's cold launch is below (centred, AGT-148).

## Reading and setting the view, web + native (`viewport/chartView.ts`)

`TealchartApi.getView()`, `setView(target)` and `viewChanged()` are additive extensions, installed by each owner
through `setViewController`. TradingView's own time-scale setters stay as they are.

- **Origin.** `user` is a pan, zoom, scale or reset on this chart, reported during the drag too. Everything else is
  `program`: `setView`, the live edge, a load, a layout. So two charts that send each other only `user` changes
  cannot loop. A press that moved nothing is not a change (web `onViewportChange` runs on its release as well).
- **Price.** A target with prices holds that range: auto scale stands down without its setting changing
  (web `AutoScaleManager.setMainPriceHeld`, native `heldPriceAutoScaleRef`), because the setting is what a layout
  saves. The hold ends when the user scales or resets, on a market change or layout load, or with a `setView`
  without prices, which hands the axis back to the setting.
- **Layouts.** `setView` never marks a layout edited. On native, every other viewport change still does.
- **Who wins.** `setView` returns false under a gesture, a wheel glide or a held trading line.
- **No bars yet.** The window applies at once and its history is paged in; it does not move when that lands or when
  there is none. While the market's own bars are loading it is queued like a picked layout, so the load lands on it.
  The time range is cut to `DEFAULT_MAX_VISIBLE_BARS` intervals.
- **Checked twice.** A view can come from another person's machine. `normalizeChartViewTarget` checks what comes in and
  what the cut leaves, and a view that cannot be drawn is refused with the chart left as it is.
- With nobody listening, neither platform does any view work per frame (web `_reportsView`, native `useNativeChartView`).

## Follow mode, web + native (`viewport/viewFollower.ts`)

`TealchartApi.followView(view, market)` moves the chart along a stream of views. One `ViewFollower` serves both
platforms; the owner only places its frames (`placeView`), refuses them under the user's hand, and hands the axis back
(`releasePrice`). `viewFollowEnded` says what ended it:

- `user`: their own pan, zoom, scale or reset, or auto scale switched on or off (`handleUserScaleChange`), which may
  leave the view as it is. A layout that brings another setting is not a switch: following goes on, and hands the axis
  back to the new setting when it ends.
- `market`: another symbol, timeframe or venue (`handleMarketChange`). The chart cannot tell who switched, so a host
  whose leader switched calls `followView` again. Pass the `market` of the `viewChanged` event along with its view:
  one of another market, or of none that can be read, is refused, so a view still on its way cannot land on the new one.
- `program`: `stopFollowingView()`, a host `setView`, or a native chart that unmounts. Unmounting never disposes the
  native `TealchartApi`, it only takes the controller away. `dispose()` itself reports nothing.
- **Covered plot.** Candles run on under the price axis (web and native) and the web top bar. The followed range goes
  into the part that nothing covers, so a narrow chart loses none of it. Send `visible` from `viewChanged`, not
  `view`: sending `view` would zoom out a little each time the lead passes from one chart to the other.
- **Every value is checked.** A followed view goes through `normalizeChartViewTarget`, then its range once more with the
  covered part added (`ViewFollower.follow`), which may take the window past the 3000-bar cap by that share. A bad one
  is refused and the chart goes on to the last good one.
- A press that has not moved the chart pauses the frames and does not end following.
- A move the chart makes itself (a load, a layout) is put right.
- **Native** writes frames to the shared viewport on the UI thread, which checks the gesture flags itself
  (`glideNativeSharedViewport`). React gets a commit when the move settles or leaves the drawn candidate window, never
  per frame. `glideViewRef` is where the chart is in between; anything else that places the view clears it.

## Other people's cursors, web + native (`rendering/peerCursors.ts`)

`TealchartApi.setPeerCursors(list)` takes everyone else's cursors, the whole list each time. The tracks (from, to and
when) and all layout and shapes are shared; each platform only runs the frames and draws the names.

- **Never the candles.** Web paints them in `renderCrosshairOverlay`, native on a transparent canvas of its own
  (`NativePeerCursorOverlay`), mounted only while someone is there. `TealchartWidget.peerCursors.test.ts` and the
  overlay's test move 20 cursors and fail if the main canvas is painted or the chart renders.
- Frames run only while a cursor moves or fades (`nextPeerCursorFrameIn`); in between there is one timer.
- Sending an unchanged place is not a move, so an idle cursor still fades.
- **The list comes from other people.** The first 50 (`PEER_CURSOR_LIMIT`, a session's member limit) with an id and a
  possible place count, and the first of two with one id. A colour is `#` and 3 or 6 hex digits or it becomes grey:
  of anything else canvas would keep the last person's colour and Skia make black.
- **Names** are plain text of at most 24 visible characters (`utils/visibleCharacters.ts`), without control or direction
  marks. The tag is at most 160 px wide and a longer name ends in an ellipsis. Native names are Skia paragraphs, which
  fall back to system fonts for scripts and emoji the axis font lacks.
- Pointer, arrow and tag stay on the price pane, clear of both axes: the pointer turns round beside an edge, and a plot
  too narrow for the tag shows none.

## The own cursor, web + native (`interaction/ownCursor.ts`)

`TealchartApi.ownCursorChanged()` reports this chart's cursor for others to see: `moved` with a time and price at most
20 times a second, always including the place it stops in, and `left` once. `crossHairMoved` stays as it is (web:
leading edge only, nothing on leave), because hosts rely on it.

- Web takes the raw pointer (`EventManager.reportOwnCursor`), not the crosshair, which hides over candles and labels.
  Native and web touch have no hover, so there it is the crosshair while it shows, or a finger that draws or edits a
  drawing.
- No hover move is handled during a press, so a press that draws, edits or holds something reports by itself
  (`reportPressedCursor`). A new drag mode over the plot has to do the same, or others see the cursor stop.
- A lifted finger or pen leaves the cursor at its last place, reported once more and then no more: others see it fade.
- Only the price pane has a price that means the same to others: an axis, an indicator pane or the page is `left`.
- The place is reported again when the chart moves under a still pointer.

## Others' unfinished drawings, web + native

In a shared session the others see a drawing while it is drawn: `SharedDrawingSession` sends it as the `preview` a drag of
a finished drawing also uses, so at the same rate and never two at once.

- What goes out is what the own chart paints (`resolveUserDrawingDraft`), a stroke thinned to 250 points.
- On the other charts it is only painted (`othersDrafts`), faded like an own draft. It is in no list, so nothing can select,
  save, undo or hit it. Its id starts with `unfinished:`, which tells it from the drag of a drawing someone deleted.
- It goes when its maker finishes it, gives it up, leaves or becomes a viewer, and after 10 seconds without a sign of it.
- Older clients ignore it, and get the drawing when it is finished.

## Market switch, web + native (`captureMarketSwitchPlacement`)

Sam's rule (AGT-416, 2026-11-30), shared in `viewport/liveEdge.ts`, covers every
market change: symbol, timeframe or both. The placement is measured from what is on
SCREEN: the visible window, the newest bar drawn, and the interval those bars are
on (web `_barsInterval`, native `loadedBarsIntervalRef`). It does not matter whether
those bars are the requested market's.

- **Bar spacing** keeps its pixel width, because the bar count in view is kept. No
  fit rule overrides it.
- **At the live edge** (newest bar in view), the intent is the newest candle's offset
  from the right edge, in bar widths. That is the same pixel distance, on the new
  market's newest candle.
- **Scrolled back**, it is the rightmost visible TIME, kept at the right edge. The
  scroll position is never carried as a count of bars.
- **Recentring** on the newest candle is the last resort: only when that time is more
  than one capped backfill (`MAX_HISTORY_BACKFILL_BAR_COUNT` bars) before the loaded
  page.
- **Auto scale** comes back on for every pane, and a live-edge landing stays
  auto-owned.

What each piece prevents (AGT-147 is the failure behind several of them):

- **Bar-count carry:** a 1h view three bars back opened three MINUTES back on 1m. A
  quieter market's older newest bar moved a scrolled-back window.
- **Nothing on screen to measure:** `handleMarketSwitch(null)` keeps a switch still
  waiting for its bars. Replacing it with null fell back to the old view scale, the
  AGT-147 failure again: a symbol switch then a timeframe switch, or two timeframe
  switches in a row.
- **A fresh capture always wins,** so a pan after a failed load counts.
- **A reset reload** during a switch consumes the pending placement.
- **A picked layout whose bars are not on screen** (its timeframe is loading, or a
  load failed and left the previous one's) is queued for the next load (web
  `placeNextLoad`, native `windowInterval`) and pinned. It is never written over bars
  it does not describe, where a switch measured it in them: a 60h window in 1m bars
  is 3,600 bars in view. A pinned placement survives a symbol or timeframe switch
  before it lands. On its own market and timeframe, a layout placement
  (`createLayoutPlacement`) is never recentred, and keeps its saved price range while
  auto scale is off. Any later market switch drops the whole layout marker
  (`withoutLayout`). Keeping the recentre exemption across a switch opened a 60m
  layout 2,000h back on 1m 120,000 bars back. A pan or zoom releases the pin
  (web `handleUserPlacement`, native `commitPanViewport`): after a failed layout
  load, the user's gesture is the newer intent, and the next switch measures it. A layout applied to the bars on screen clears a queued one.
  The invariant: web `_viewport` and the native settled window always describe the
  bars on screen.
- **Native** measures the settled window, never the overscanned render candidate,
  which carried a wider zoom.
- **Empty history** (web, TEAL-847): seconds on a fresh load return no bars, so the
  first live bar into that empty history places the window (`_placeFirstLiveBar`), and
  only that bar: its later updates must not refit a hand-scaled axis. Left in place, the
  previous interval's window drew 30s bars days wide and the next switch measured it.
  With no history to scroll to, a scrolled-back switch or reset that would leave the
  newest candle off screen recentres on it at the same zoom (a picked layout is exempt),
  and nothing to restore opens at the live edge (`handleBarsLoaded` `withoutHistory`).
  Placement sets `_barsInterval`, so the next switch measures the placed bars. A first
  live bar that arrives while a load is in flight is owed a placement
  (`_liveBarPlacementOwed`), which a failed load or an empty page pays. Until then a
  switch carries the pending placement on, because the window on screen is not on that
  bar's scale. An empty page for the same market and source keeps bars that are all live
  (`_barsAreLiveOnly`, TEAL-867); bars that came from history are still replaced by it.
- **Sparse seconds** (web + native, TEAL-847): seconds bars are built from trades, so a
  second with no trade has no bar. On a sub-minute interval (`isSubMinuteIntervalMs`) the
  default window (`defaultViewport`) is `DEFAULT_VISIBLE_BARS` interval slots at the live
  edge, not the span of the loaded bars (one bar used to open an hour wide). It is shared by
  `ViewportController`, `ChartCore.resetViewport`, `TealchartVanilla`'s `SimpleChart` and
  native's `autoViewport`: the native reset target, and the zoom of its centred first load.
  Slot widths use the interval (`secondsIntervalMs`), not the gaps between bars: in
  `TealchartRenderer` through `setSecondsIntervalMs`, which also sizes the candle
  coordinates handed to jailbreak indicators, and on native through `getNativeVisibleBars`,
  whose `interval` sizes candles, volume, columns, stripes and taps. Plots with an offset
  get their bars from `getNativeOffsetPlotBars`, which takes the same interval as `slotMs`.
  That is a constant per tick; only minute and longer charts still measure the bars
  (`getNativeBarInterval`, and the first gap for offset plots).
  Script drawings placed by `bar_index` beyond the loaded bars step by the same slot from the
  nearest loaded bar (`barIndexToTime`, `DrawingCoordinateResolvers.slotMs`), web and native.
  Minute and longer charts still step by the first gap from the first bar.
  `SimpleChart` adopts a picked interval when its host sets the new bars.
  Axis marks and the crosshair show seconds through the one worklet-safe
  `formatTimeAxisLabel`. On native only a seconds chart does (`showSeconds`): a minute chart
  zoomed in keeps minute labels, where web's axis follows the mark spacing alone. The native
  seconds crosshair snaps its time again before printing, because the trip through pixels can
  land just under the slot. Not covered on native: a scrolled-back switch into an empty
  seconds history does not recentre on the first live bar as web does (**Empty history**).
  Regression tests: `src/mobile/nativeSecondsTimeframes.test.tsx`, whose minute-and-longer
  half passed unchanged before the seconds rules reached native.

Do not carry a manual price range or manual ownership across a switch (AGT-147).
Regression tests: `nativeIntervalSwitchViewport.test.tsx` and `TealchartWidget.test.ts`
-> "timeframe switch placement (AGT-416)".

## Native first load centres the newest candle (AGT-104, AGT-148)

A first load opens with the newest candle centred (`firstLoadViewport`: the
default zoom via `createNativeCentredViewScale`); `autoViewport` stays the
double-tap reset target. A layout stores its viewport as absolute times, so a
cold launch used to reopen hours later on the window it had then, as a manual
view that never followed new bars. The mount restore now passes
`{ coldLaunch: true }` to `onApplyLayout`, and `applyNativeViewport(...,
{ centreNewestBar: { interval } })` keeps only the saved zoom, measured in bars
at the LAYOUT's interval, and queues a data-load restore keyed to that interval
so the interval switch the layout triggers does not replace it. It lands centred
on the newest bar, axis fitted, auto-owned. A stale saved window never wins on a
cold launch; a layout the user picks later still restores its absolute window,
and any explicit window retires a centring still waiting on bars. The auto
viewport effect stands down while a data-load restore is pending, or a first
load would overwrite the restore in the same commit.
`nativeFirstLoadViewport.test.tsx` is the regression test.

## `mouse_up` names its press (TEAL-91)

`subscribe('mouse_up', (event) => ...)` passes TradingView's `MouseEventParams`. Hosts place
orders from it and recognise a press delivered twice by the object's IDENTITY, so pass the same
object on, never a copy. Web passes the browser's own release event. Native's `runOnJS` copies its
arguments, so the tap sends a touch-down count (`canvasPressSequence`) and `createNativePressEvents`
keeps one object per count; client, page and screen coordinates are all the window's there. `event`
is undefined when Escape, blur or a pointer cancel ends the press: nothing was released. A web touch
tap on the plot emits no `mouse_up` (`touchend` is consumed), and `mouse_down` still passes nothing.
`TealchartWidget.mouseUp.test.ts` and `nativeMouseUpPress.test.tsx` pin both platforms.

## TradingView Compatibility

Implements TradingView-compatible interfaces:

- `IChartingLibraryWidget` — widget lifecycle (`onChartReady`, `remove`)
- `IChartWidgetApi` — per-chart operations (symbol, interval, studies, trading lines)
- `IOrderLineAdapter`, `IPositionLineAdapter` — trading line adapters
- Layout save/load via `transformer/` (bidirectional conversion)

TradingView is the canonical public API shape. If TradingView exposes an
imperative method on widget/chart/datafeed/order-line/position-line interfaces,
Tealchart must mirror that method name and chaining semantics instead of adding
a React prop, adapter wrapper, or parallel helper API. Tealstreet-only features
such as `setCancelAsSubmit`, compact labels, PnL, TP/SL controls, and bracket callbacks are additive extensions on the same imperative adapter
objects, not a second line API. `src/imperative-contract.test.ts` compares the
Tealchart interfaces against the vendored TradingView declarations; update that
test when TradingView is
upgraded or when a deliberate backwards-compatible extension is added.

Datafeed input follows TradingView's external shape. For example, datafeed bars
may omit `volume`; Tealchart normalizes them at the widget/core boundary before
renderer, tealscript, and Skia paths see the stricter internal `Bar` shape.

Exchange-prefixed symbols (for example `BYBITV5:BTCUSDT`) are resolved with the full string but stored internally as the clean symbol (`BTCUSDT`), including during initial widget construction. A prefix change with the same clean symbol must still reload data so adapters that key by `EXCHANGE:SYMBOL` get fresh symbol info and subscriptions.

Order and position trading-line labels derive their body, quantity, price-label, and action-button colors from `lineColor` using the package defaults in `constants.ts`: blue for buy/unspecified lines, red when consumers supply the default sell/short color, dark low-glare label fills, and filled quantity/PnL-style text on accent segments. Consumers should set semantic line color and line length rather than restyling every label segment. PnL must be passed separately with `setPnl` / `setProfitState`; it is the only label segment that flips to profit/loss color independently of `lineColor`.

The `transformer/README.md` documents the TradingView layout schema in detail.

Official hosted study identifiers (`SMA@tv-basicstudies-278`, or exact builtin
display names in `tv-basicstudies`/`tv-prostudies`) use the same existing indicator
mapping registry as licensed `STD;` layouts. Private/Pine namespaces and approximate
display names are preserved as unsupported sources, never guessed from a name.
The `hosted` entry exports the existing transformer and state types so desktop
adapters can preserve the same saved-chart schema without another storage format.

Editor-created sources without a catalog row carry optional
`IndicatorInstance.inlineTealscript` (`code`, `overlay`) in the existing
`_tealstreetOriginalIndicators` metadata. Hosted saved layouts preserve that
descriptor through save, import and resave, and feed it back to the existing
runtime resolver. Stable builtin/catalog studies keep their identifiers; no
schema migration or native executable source is added. Current parent study
state owns removal and replacement of inline source metadata.

**Indicator (study) templates are TradingView study-template JSON.**
`transformer/studyTemplate.ts` writes `{ panes, version: 3, symbol?, interval? }`
through the same `toTvFormat`/`fromTvFormat` projection layouts use, so a
template saved here applies natively on a TradingView chart and vice versa. Two
TradingView requirements are load-bearing: a `MainSeries` source must be present
(its `applyStudyTemplate` asserts one, then discards its state), and every
`rightAxisesState[].state` needs `m_priceRange` and `m_isAutoScale` or its
`PriceScale.restoreState` throws. Volume (a Tealchart setting, not a study) and
drawings never enter a template; inline TealScript source never does either.
The only extra key is the `tealstreet` envelope whose shared fields the web app
validates (`apps/web/src/components/chart/indicatorTemplates/templateDocument.ts`);
Tealchart adds the engine-private `tealchartIndicators`, authoritative on read.
A TealScript instance there points at `tealscriptStudies` **by index**, never by
its own sourceId, so rewriting that one list (a marketplace install) remaps every
instance. On read a study this user does not have is left out and reported in
`missingTealscriptStudies`; TradingView studies Tealchart cannot render become
`preservedTradingViewStudies` and are re-emitted on the next save.

`TealchartApi.createStudyTemplate(options)` / `applyStudyTemplate(template)` are
the TradingView method names and shapes; the widget installs their handler.
Applying REPLACES every indicator (one store write plus `_replaceRuntimeIndicators`,
the layout-load path — indicators have no undo stack), switches to a saved
interval but never a saved symbol (the host owns the market). The web top bar's
templates button (`ui/IndicatorTemplateSelector`, icon-only beside Indicators)
exists only when the host `save_load_adapter` implements all four TradingView
study-template methods (`supportsStudyTemplates`); a rejecting `getAllStudyTemplates`
is how a host says "unavailable" — the menu shows its message and offers no save.
Names are typed in the modal, not `prompt()`, which Electron lacks. **Native has
no templates menu yet**: `index.native` exports the same reader/writer, but the
mobile UI is an open parity gap.

## Commands

```bash
yarn build:package    # Build dist/ as the npm package (entry: src/standalone/index.ts)
yarn test             # Vitest
yarn typecheck        # tsc --noEmit
yarn lint             # ESLint
```

## Key Dependencies

- `konva` — vector graphics for interactive web trading geometry
- `nanostores` — per-chart state stores and subscriptions
- `jotai` / `jotai-optics` / `optics-ts` — legacy state helpers and nested updates
- `@tealstreet/tealscript` — indicator scripting via Web Workers

## The npm package

`yarn build:package` builds `dist/` from `src/standalone/`. Order and position lines (with Konva) and shared sessions
are left out of its main entry: `tsup.config.ts` swaps `interaction/tradeLineLayer` and `collab/SharedDrawingSession`
for `standalone/optionalParts.ts` in `ChartCore` and `TealchartWidget`. So on web reach Konva, `PriceLineManager` and
`BracketScaleOverlay` only through `getTradeLineLayer()`, and expect null. Without that layer the canvas draws the axis
tags and keeps their countdown going. The package check in CI fails when a page loads 300 KB gzip or more.

An outside app's `store` (`standalone/store.ts`) becomes an `ISaveLoadAdapter` of its own per chart, which remembers the
version that chart last read or saved. So never read a layout through it just to look at it: that would count as having
seen a newer one, and the next autosave would overwrite it. `getAllCharts` therefore answers `isTealchart` itself. A layout changed
elsewhere comes through `onChartChanged` and counts as seen only after `accept()`, when the chart really shows it. Web
only: native does not know `StoreConflictError` or `onChartChanged`.

## Web + Mobile Feature Parity

**CRITICAL: All features must be implemented for BOTH web (canvas/HTML) and mobile (React Native/Skia).**

When implementing any new feature, always implement it for both platforms in the same PR. Do not ship web-only or mobile-only features. The two platforms share:

- `ChartWidgetCore` — shared bar fetching, indicator management, pane management
- `chartState.ts` — shared state (AVAILABLE_TIMEFRAMES, chart settings)
- `labelCollision.ts` — shared collision resolution for web rendering
- `InteractiveLineState.ts` — shared drag state machine
- `ViewportController` / `viewScale.ts` — shared viewport preservation

Platform-specific rendering:

- **Web**: `ChartCore.ts` (canvas + Konva interactive lines), `EventManager.ts` (mouse/touch)
- **Mobile**: `SkiaTealchart.tsx` (passive Skia canvas) plus pure native frame/projection helpers

When adding features like TP/SL drag preview, crosshair improvements, or new line types — implement for both platforms.

## External chart hosts

The `./analysis` source entry exposes pure loaded-bar snapshots, inclusive
millisecond range selection, normalized OHLC shape similarity and a curated
loaded-bars-only builtin descriptor catalog. It imports no UI, model or fetch
runtime. `TealchartApi.getAnalysisSnapshot` returns at most 500 newest contiguous
bars within the requested range, with clipping and truncation metadata; defaults
use the owner's visible range. Similarity requires a fully loaded 5–500-bar
query, excludes overlapping query windows and scans at most 2,000 newest
candidate windows. Results disclose the searched range/count and scan cap.
Web and native install readers from their authoritative data owners; loading,
stale market, disposal and invalid data return explicit unavailable reasons.
Native reads also wait for held frames and viewport layout to settle.
Snapshots clone only finite OHLCV fields from sorted unique timestamps.
`contextRevision` advances on market/account/reset changes and owner history
generations, retaining a stable identity during ticks and viewport movement.
The package owns no AI provider credentials, prompts, transport or extra history.

`AnalysisSelector` is reusable presentation for external hosts. Frozen frames can
supply ordered millisecond/CSS-pixel candle anchors for native index-based time
scales; affine first-party projections retain their existing path. Hosts can admit
trusted DOM events and synchronously block financial input while selection is
active. Geometry or ownership changes cancel the frozen selection visibly.
Idle controls reveal on plot hover and hide 750 ms after leaving or losing focus;
keyboard-focused controls and active selection actions stay available. Hosts supply
the drawing-rail boundary; controls also clear native toggle overhangs. Escape
clears active and retained selections and emits a cancel intent without analysis.
Controls are displayed before measuring wrapped height so their first placement
stays above the time axis on narrow main plots.

`TealchartApi.addBuiltinIndicator(id)` is the awaitable saved-indicator capability.
The web owner uses the picker path, including instance mapping, layout dirtiness,
save/restore and removal through the returned study. Raw `createStudy` retains
its managed-script semantics. Owners without this capability fail explicitly;
native analysis currently has no saved-indicator owner. Runtime replacement
detaches old instance mappings before teardown so restored settings survive.
Layout loading applies render options before creating replacement workers.

`@tealstreet/tealchart/hosted` is the narrow web entry for hosts that supply their
own candles, data, and viewport. It exports the real `TealchartApi` and snapshot
reader, `OemsTradingRuntime`, `PriceLineManager`, shared trading-line assembly,
projected label layout, existing bracket preview draw pass, and canvas adapter.
It does not construct a Tealchart widget or datafeed. External hosts call
`PriceLineManager.cancelDrag()` before clearing a binding, disabling gestures,
or disposing presentation. This reuses Escape cancellation and never commits a
stale drag into the next binding; destroying rendered groups alone leaves the
manager's active-drag ownership latched.

`interaction/OemsTradingRuntime.ts` owns the web OEMS action manager and the raw
versus action-applied line snapshots extracted from `ChartCore`. Both normal
`ChartCore` and external hosts use it. Keep action transitions in the existing
`OemsActionManager`/`oemsLineState`; external presentation must not create a
second pending-action or reconciliation manager. The runtime receives registered
adapter callbacks from its owner. Frame transports keep those functions in the
parent and resolve gestures by the stable adapter ID.

Native order moves require a touch-down-issued sequence and timestamp. A begin
consumes the native arm before hopping to JS; begin/update/end callbacks cannot
re-arm a completed gesture. The tracked `nativeOrderMoveLease.ts` captures the admitted line and
consumes its commit once, before invoking business callbacks. Its 15-second age
limit starts at the physical touch, including queued JS delivery. Re-renders do
not renew it, and chart replacement starts above the native sequence already
issued. A replacement line callback cannot inherit the captured intent. Retained
Fast Refresh state missing the new touch shared values clears safely and refuses
financial callbacks until the native state is rebuilt.
Begin and commit also capture an effect-owned chart/state lifetime fence. Layout
cleanup closes it before queued callbacks can first arrive after unmount or
replacement; ordinary per-drag retirement does not close the live chart. Effect
setup admits the same live instance again during StrictMode effect replay.
After callback identity is rechecked, the move action uses current line state
with the captured callbacks so a TP/SL update during the drag is not rolled back
in the optimistic preview.
The lease and native-hook regression suites ship beside the implementation;
consumer checkouts must not supply untracked copies of this financial guard.
Capture depends on the required `onMove` callback; the optional `onMoving`
preview notification never decides whether an admitted order may commit.
A released move whose next touch already owns the drag state still goes out, and
leaves that state alone: the UI thread numbers a touch before JS has delivered the
last release. A busy JS thread gets even the drag's start that late
(`canBeginNativeMove`). Its own preview still goes, or the line stays drawn where
nothing rests. Releasing a preview never disarms a finger that has landed since:
`clearNativeOrderDragPreview`, not `clearNativeOrderDragState`. Nor does it take
down the preview of a newer drag that JS has not handled (`activeTouchSequence`),
even of the same line; that newer drag then replaces the older move. A move the chart drops, because the line changed under the
finger or its last change has no answer yet, is reported through
`onOemsActionFailed`; never drop one quietly, the trader believes the stop moved.
The lease remembers why a release finds no line (`takeMissed`), once per touch, so a repeated delivery stays
silent. Scale sends nothing, so a move left to a later drag that ends there is reported too.

`setBracketsEditable(editable)` is a Tealstreet order-line extension. Omitted
keeps the old behaviour (the tag's TP/SL handles drag, the lines do not); `true`
also makes the TP/SL price lines draggable, through a Konva band on web and a
thin `lineDrag` zone on native that yields to label controls; `false` leaves the
brackets display-only. A line drag commits through the parent's
`onTPMoveEnd`/`onSLMoveEnd`, and a native TP/SL drag holds the same touch lease
and lifetime fence as an order move (`nativeBracketMoveRuntime.test.tsx`).

**Price-scale menu (TEAL-852).** Web right-click on the price axis that no trading
line or axis tag claims goes to `EventManager.onPriceAxisContextMenu`, not the chart
menu. `ChartCore` shows a `ContextMenu` for the pane under the pointer: Auto (a
`checked` toggle through `onAutoScaleDisabled`/`onAutoScaleEnabled`; off pins an
indicator pane's current range), Reset price scale (auto back on for every pane,
time range kept; `resetViewport` also resets time), and Settings… (`onOpenScaleSettings`,
chart settings on its Scales tab; omitted without a settings modal). Native unchanged.
A mouse press on the axis turns Auto off only once it moves 5 px vertically, so a bare click saves nothing.
A touch long-press takes the same axis routing, and a browser `contextmenu` for that
hold replaces its menu rather than opening a second. The widget copies the main pane's
controller state into the saved `autoScale` (`_syncAutoScaleSetting`); a layout load sets
it both ways. A pinned indicator range is cleared with its auto-scale flag on a market
switch and when the indicator panes are replaced, whose ids are reused.

**Chart menu order (TEAL-1332).** Right-click and the "+" button share one list, built
only by `interaction/contextMenuItems.ts`: host rows marked `'top'`, then the chart's own
rows, then host rows marked `'bottom'`, each group in registration order. Add a chart row
by adding a provider to `TealchartWidget._builtInContextMenuItems`; never splice it into
the host's list. Without a host callback there are no rows and no "+" button. Native has
no built-in rows and shows the host's list as registered.

**Order-line context menu (TEAL-41).** `setContextMenuItems(items)` and
`onContextMenuItemClick(callback)` are Tealchart-only order-line extensions. The
menu opens only on a line with items, a callback and no pending OEMS action
(`interaction/orderLineContextMenu.ts`), so the host picks the lines - limit
orders, for Tealstreet - by setting items or an empty list. Web: right-click,
claimed by `EventManager.onTradingLineContextMenu` before the chart menu, hit
through `PriceLineManager.getOrderLineIdAtPoint`, shown by the keyboard-driven
`ContextMenu`; a line without items still gets the chart menu. Native: a 500ms
long-press on the painted order label or axis tag runs simultaneously with the
order drag, which still starts at once. Bare-line holds and web right-clicks fall
through to the chart (TEAL-318); drag targets are unchanged. Menu hits use existing
label/tag geometry and painted overlap ownership, without control hit slop.
Native double-tap retains the line span (`row.contextMenuX1..X2`). Only vertical
drift past 10 pt (`NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL`,
UIKit's `allowableMovement`) fails it, with 24 pt sideways; the old 8 pt in any
direction almost never held, so a hold read as a drag (TEAL-62). Opening it
retires that touch's drag: the line snaps back and nothing can amend afterwards.
A double-tap on the same hit area opens the same menu beside the single tap,
which still acts at once. Each tap is held to 5 pt from its OWN touch-down (RNGH's
`maxDistance` runs from the first tap's). That alone cannot stop an amend: the pan
restarts its translation where it activates, so a wobbling tap can report more.
So while the touches are a double-tap candidate the line is claimed
(`menuTapClaim`) and the order drag commits nothing while any claim is set (a
menu-only order drawn over an editable one is claimed while the editable one is
dragged), whichever `onEnd` runs first; a real drag travels past the tap bound, which drops the claim, and
commits as before. A recognized double-tap retires the drag before it re-reads
the line, so a line that moved or lost its menu mid-press cannot free the wobble
once finalize drops the claim. A cancelled pan (`onEnd` with `success` false, as
a second finger delivers) never commits an order or TP/SL move. The pane-maximize double-tap stands down on a menu line. Taps and drags still hit the label box only; a label, price
tag or action button under the finger keeps the point. It opens at
activation (`onStart`, 500ms, finger still down), never on release, and only
then calls `SkiaTealchart`'s `onOrderLineContextMenuOpen`, once, for host
feedback such as a haptic; a long-press on no menu line never calls it. A click
re-reads the live line, and an open menu closes when its line loses the menu.

Position lines opt in to the same menu with `setContextMenuItems(items)` and
`onContextMenuItemClick(callback)`, using `OrderLineContextMenuItem` and its click
event shape. Empty items or an omitted callback leave existing behavior intact.
Web right-click and native long-press/double-tap use the existing label/tag
ownership and menu UI, named “Position actions”. Pending actions suppress it;
clicks re-read the live position and removed positions dismiss the menu.

`rendering/priceLineLayout.ts` is the shared measurement/collision/clipping pass.
`TealchartRenderer.computeExternalPriceLineLabelBounds` supplies existing
measurement and grow-only tag widths against a host's actual projection.
Projection coordinates and pane bounds use CSS pixels in the overlay container;
logarithmic/percentage scales must use the host conversion, not a fabricated
linear viewport. `renderExternalCanvasPriceLines` draws only primitives marked
`renderLineOnCanvas`, once, while `PriceLineManager` owns their tags and the other
interactive lines. `rendering/bracketDragPreview.ts` retains the existing draw
pass and inline PnL behavior with injected projection and price-axis rendering.
Registered custom PnL calculators remain callbacks in `TealchartApi`, not
serializable render snapshot fields. `tealscript/timeframeInfo.ts` preserves the
existing widget resolution-to-runtime flags; Hosted and normal widgets both use
`createTealscriptTimeframeInfo` rather than deriving daily/weekly/monthly flags
independently.

`rendering/externalAxisLabels.ts` lets hosts provide native boxed value tags
(last trade, studies, drawings and crosshair) with their original formatting,
colors and projected CSS coordinates. `TealchartRenderer.layoutExternalAxisLabels`
reuses the existing bounded label collision pass and updates supplied OEMS bounds
in place before `PriceLineManager.update`, so presentation and hit tests agree.
Anonymous OEMS bounds retain the collision cache's positional fallback; never
fabricate a shared empty ID, which aliases distinct tags on cache hits and makes
unchanged order stacks jump between cached and fresh passes.
Collision stacking preserves projected Y order, including inverted scales, through
fixed-tag eviction. Ordering passes scale with the label count, and the quantized
cache key includes label rank so subpixel crossings cannot reuse a reversed stack.
`computeExternalIndicatorAxisLabels` reuses existing Tealscript tag eligibility,
formatting, grow-only measured width, font and plot-color border with the host's
value converter; these tags join the same pass. `renderExternalIndicatorAxisGuides`
reuses the normal guide style with exact host bar-index anchors, including plot
offsets. Floating crosshair tags bypass collisions. Ordinary tags sit below
interactive trading geometry; last trade and crosshair use separate foreground
layers, with last trade above trading tags and crosshair above last trade.
`renderExternalAxisLabels` draws only those tags. Native numeric scale ticks stay
host-owned; hosts release native label suppression on clear, model replacement
or canvas failure and apply DPR once to each owned canvas.

`TealchartRenderer.renderExternalOverlayContent` reuses existing main/indicator
plot, drawing, and execution render passes without candles, grids, backgrounds,
or axis chrome. Its projection is scoped to that call and restored even on
failure. Hosts supply real pane bounds, visible-time bounds, native millisecond
`timeToX`, array-relative `barIndexToX`, price/value projection, and positive CSS
pixel bar spacing. Plot offsets and `bar_index` drawings use native index space,
including future slots, rather than time interpolation across market-session
gaps. Callers own the canvas DPR transform. This above-candle pass does not make
behind-candle output or candle recoloring available; hosts must gate those until
they have native draw-order capabilities.

## Line identity (OEMS)

**A line is the adapter it was drawn from.** `createOrderLine()` mints `order_1`,
`order_2`... and returns an adapter that lives until the host removes it. That id
is the line's identity everywhere in the OEMS layer, and it is the only thing
that survives what the venue does.

This is TradingView's model. Its line adapter has no order identity at all — it
is a line at a price, and the venue's id is payload a host attaches, not a name
the chart answers to. `getOemsOrderObjectId` returns `line.id` for exactly that
reason.

**Never key on `orderId`.** On most venues an amend is a cancel and a place, so
the venue's id changes mid-action. Keying on it orphans the pending action the
moment the host re-points its adapter at the replacement, and the chart then
draws a line the host has already retired — beside its replacement. The
precedence `orderId || id` lived in **seven** places: `oemsLineState`,
`PriceLineManager` and `tradeLineLayout`, and four more inside `ChartCore`
(`getBoundTradingObject` twice, `_updateBracketDragState` twice) that survived
the first sweep. Web then started actions under the venue's id and looked them
up under the adapter's, so nothing rendered as pending — and the bracket drag's
`find` failed outright, which is a drag that works with no preview at all.

If you are looking for another one: it is any `find` over `orderLines` or
`positionLines`, and it must compare `getOemsOrderObjectId` /
`getOemsPositionObjectId`, never a raw field. Note that only a host which
actually sets `orderId`/`positionId` shows the symptom, so a fixture that leaves
them undefined passes either way.

**Colour is not identity, and neither is any other styling.** A previous version
hashed `quantity|lineColor` to recognise a replacement. A line whose order is in
flight is faded by the host, so it hashed as `rgba(...,0.4)` and came back as
`rgb(...)`: same order, no match, two lines until a 30s timeout. The logic layer
reads no presentation field, and there is nothing left in it to tempt you.

**Confirmation is still by field.** `confirmState` compares the optimistic state
against what came back, with the price allowed a tick of slack
(`createOemsStateEquals`) — the venue rounds to its own tick and an exact
comparison would never match.

**A bracket the user drags into existence has no order yet.** The optimistic
TP/SL is merged into `brackets` even when the line has none
(`applyOemsBracketActionState`), or it would have nowhere to live. Bracket
_creation_ settles on the callback rather than the echo (`settleOnCallback`),
which is deliberate — see `3c84ee37` — because the echo may arrive as its own
order line and never as a bracket on the parent.

### What owns an object

An action owns its object **only while its callback is in the air**. Once the
venue has answered, the action is merely waiting for a snapshot to echo the new
state, and that wait must never cost the user their next gesture: a second change
to the same price starts beside it and, once accepted or shown by the host, supersedes it (`superseded`), and an object that has left the snapshot
by then is dropped (`abandoned`) rather than held to the timeout. Both are restricted to
`awaitingConfirmation` — a callback still in flight owns its object outright, so
a host that clears and rebuilds its lines in one pass cannot cancel it.

**Changes to different prices wait side by side.** Moving the TP and then the SL leaves two actions on the line,
each with its own echo and deadline. An action draws, and waits for, only its own `changes`; everything else is
the host's. When the second dropped the first, the TP jumped back to the price the host still showed, and the
second then waited out its 30 s for that old price to return. The first is then `overtaken`: still drawn, but the
line is `isPending` on the last action started only, so a lost echo cannot keep ✕ and the menus off for longer.

**A refused second move goes back to the first, not to the host's older price.** So the first is given up only
when the second is accepted, or the host's line shows it, which can come before the answer. Until then both are
on the line and the later one is drawn.

**After a drag back, the host's old price is not an answer.** A line moved and then dragged back to the price
the host still shows matches the host at once. That action (`matchesStaleHost`) is confirmed only after the host
has shown another price, or `OEMS_STALE_ECHO_WAIT_MS` after its own answer, for a host that never shows the first
move. Taken for an echo, it freed the line before the venue had answered, and the first move's echo then made it
jump; one that takes longer than that wait still does. Two other old prices are still taken for an answer: the
host's own, when a single move is within its tick, and an earlier move's echo, when a third move returns to it.

**A TP or SL can leave while its line stays.** The host's own line decides, on web and native
(`oemsLineState.getRemovedBracket`). One that no waiting action moved is no longer drawn. A moved one stays
drawn at most `OEMS_REMOVED_BRACKET_WAIT_MS`, counted from the venue's answer or the removal, whichever is
later, because an amend can be a cancel and a place; back in time, it waits on as before. Until then
`actionState.removedBrackets` names it and its line can't be dragged. Its chip still can, as a chip also
places a first TP or SL. A native TP/SL drag whose TP or SL the host removes under the finger sends nothing,
nor does one of a line whose TP or SL had already left the host's data when the drag began; web ends the drag
of a line, not of a chip, there.

**A `confirmsRemoved` action keeps its object either way** — cancel, close and
reverse. It is confirmed by the line leaving the feed, so there is no echo to
give up waiting for, and letting a second click through would submit the same
cancel twice.

That distinction is the whole reason the gates differ. On web, the drag gates
read `isAwaitingCallback` and the click gates read `isPending` in
`PriceLineManager` — cancel, close, reverse, and the click half of the
TP/SL hit rect, which shares one rect with a drag and so is gated separately
inside `dragend`. Gating a drag on `isPending` is the bug this replaced: a
confirmation that never matched left the line refusing every later drag for
thirty seconds.

Native only shares the drag-zone gate (`tradeLineLayout`) and the dim. Its click
path reads action state off the **raw** snapshot, where it is never set, so that
gate is dead code and `startAction` is the only guard that actually holds — and
`startNativeBracketMoveAction` has no gate at all. Do not read
`shouldClear*DragForSnapshot`'s `isPending` as one of these: there it means the
optimistic state now owns the line, which is when the preview may retire.

**Start actions from the raw lines**, never the action-applied ones. What an action
changes is read against its original state, and so is whether the host has since
removed the TP or SL it moved: both need what the host showed, not an earlier guess.

**The adapter module is shared.** `interaction/oemsLineState.ts` is used by both
`ChartCore` and the native runtime. It was duplicated once, drifted, and the
drift was invisible because the tests passed `{}` where the render data actually
carries `null`.

### What hosts must do

**Keep the adapter alive across an amend.** Do not remove a line and create
another because the venue reissued its id, or because the set of available
actions changed. Re-point the adapter you already have. Register callbacks
**once**, as closures that read your current line at call time, so a handler
appearing or disappearing never costs you the adapter — glyde's
`bindOrderLineCallbacks` is the reference shape.

A host that destroys its adapter is telling the chart the order is gone. The
chart believes it, because that is the contract. The orphaned action is now
dropped by the same snapshot pass that retires the line, so what a host pays for
breaking this is the churn itself — a remove and a create — and no longer a
replacement line that refuses to be dragged.

### Drag state on native: `active` vs `activeObjectId`

A trade-line drag holds two pieces of state and they retire at different times.

- `active` is **gesture arbitration**. The axis pinch fails outright while it is
  true, and the drag's own touch guard skips its checks. It must fall on the
  frame the finger lifts — `releaseNativeOrderDragGesture` /
  `releaseNativeBracketDragGesture`, called from the commit branch of `onEnd`.
- `activeObjectId` is **the preview**. It survives the gesture so the line keeps
  drawing at the dropped price until the projection carries it, and it is
  retired by `shouldClear*DragForSnapshot`.

Holding `active` until the projection caught up looked equivalent and was not.
When a host removed its adapter instead of re-pointing it, the hand-off never
came, and `active` stranded true forever: no axis pinch, and the next touch
resumed the dead drag rather than starting a new one — a drag that silently did
nothing until something else cleared it.

The hand-off therefore also retires on a line that has **gone**, not only on one
that went pending. `!line` is a terminal state, not a reason to keep waiting.

**An action that fails still has to release the line.** A rejected callback, a
`false`, or a timeout settles the action, and that can happen before any render
sees it pending — so waiting for the pending state waits forever. The preview
then keeps drawing where the user dropped it while its drag zone stays at the
price the venue still holds: the line looks solid and healthy, and every tap
lands on empty chart because it is not where it appears. `commitOrderMove`
records a hand-off so `shouldReleaseNativeOrderDragForSnapshot` can tell "action
gone" from "commit not started yet", which is the only reason that branch is
safe.

The host is not doing anything wrong here — throwing, rejecting, or returning
`false` from `onMove` is the documented way to say a move failed, and the action
layer honours it. It was the drag preview that had no failure path.

**Nothing retires a live gesture.** The hand-off runs only while `active` is
false, which is the whole reason these two pieces of state exist separately.
Every retirement condition is true at some point during a normal drag — the
first snapshot after touch-down still carries the pre-drag price, so it matches
`activePrice` exactly, and a snapshot arriving mid-amend may not carry the line
at all. Firing on those dropped the line back where it started while the finger
was still down, with `active` false afterwards so nothing could move it again.

**Except a bracket drag that outlived its touch (AGT-123).** A TP/SL drag whose
finalize never arrived (a tap as the app returned to the foreground) stays
`active` with no finger down: its partial picker and dashed preview line stayed
up for minutes after the order was cancelled, the crosshair and axis pinch
stayed blocked, and the next pan anywhere resumed the dead drag and committed a
TP where it ended. Two things now end it. The bracket gesture's FIRST touch
while still `active` clears the stale state before hit-testing (a second finger
joining a live drag is unaffected). And `shouldRetireActiveNativeBracketDrag`
retires an `active` bracket drag whose own order/position line left the
snapshot, even during a real drag, which then simply ends. Other lines coming
and going never retire it: keying on the whole line set killed a live TP/SL
drag whenever an unrelated order filled. This does not extend to the
order-line drag, whose live-gesture rule above still holds.

**The order drag claims its line when the pan activates, never on touch-down
(TEAL-211).** `onTouchesDown` only arms the touch and records the zone it went
down on (`touchObjectId`); `onStart`, 2 pt in, claims that zone by id and sets
`activeObjectId`. Claiming in `onBegin` changed what a still finger rested on
(when labels stacked, it lifted the touched label out of the stack), so a tap on
one label's text then found the neighbour and its ✕ cancelled that order, and a
long-press on the lower label found no label. Do not re-hit-test at the
activation point: those 2 pt can cross onto an overlapping neighbour. The claim still lifts the label inside the canvas tap's own 8 pt, so
the tap resolves its trade-line action at touch-down too (`tradeLineTapTarget`)
and acts on lift only when the same order and action resolve there. A TP/SL
chip's drag claims at touch-down too (a TP/SL line band claims at activation,
TEAL-667), so that target ignores the claim. At lift the
tap presses nothing while a TP/SL drag that moved past its commit distance holds
the touch (`hasNativeBracketDragPassedCommit`), or while a committed one still
previews that same line (`isNativeBracketPreviewOf`). A press retires the touch's
live TP/SL claim, because Android's up event can carry the pan past its commit
distance in `onEnd` alone: whichever gesture hears the lift first does the one
thing.
**The host's `onMoving` fires once, immediately before the `onMove` of an
admitted move** — inside `startNativeOrderMoveAction`'s action callback, and
nowhere else; `beginOrderMove` only takes the lease. Hosts capture their amend
intent on `onMoving` and spend it on `onMove`, so one sent at activation, or at
any point a commit could still be refused (a short drag, a drifting hold whose
menu opened, a drag out and back, a cancelled pan, a conflicting pending action,
replaced render-data callbacks), left that intent to expire and fail the next
drag. `onMoving` must be synchronous, as TradingView's is: one that returns a
promise refuses the move with a warning, since an amend deferred behind it could
outlive its action's reservation (timeout, early confirmation) or its line
(removed, replaced, unmounted). Web still sends it per `dragmove` (TEAL-228). A long-press or double-tap that opens a menu retires the touch with
`retireNativeOrderDragTouch`: an active drag snaps back, a pending one is
disarmed so it never activates under the open menu. A drifting hold whose drag
did activate opens the menu for the dragged line (unless it moved or lost its
menu), because the drag draws it at its own price, off the finger. Tests that
check this need derived values that update a frame late, as Reanimated's do:
`nativeStackedTradeLabelTouch.test.tsx` models that, and the package mock, which
recomputes on every read, hides the bug.

**A failure only the chart saw goes to the host's `onOemsActionFailed`
(TEAL-232).** `OemsActionManager`'s `onActionFailed` reports a callback that threw
synchronously (`threw`, with its error) and a refusal chart code raises by
throwing `OemsActionRefusedError` inside the callback (`refused`: the chart called
no further host callback; the async `onMoving` above is the one today). Neither
proves nothing was sent: that `onMoving` already ran, and may have started work.
A callback's `false`, rejection, a conflicting pending action and a timeout are
not reported: the host answered those itself, or nothing failed. `SkiaTealchart`
passes the prop through `useNativeOemsLineRuntime`, whose ref holds it only
from a layout effect until cleanup: neither a suspended render's listener nor an
unmounted chart's hears a failure. Web's `OemsTradingRuntime` does not wire it yet.

### Scaled TP/SL exit

`setBracketScale(config)` plus `onBracketScale(callback)` on a position line add a
Scale button right of 100% to a TP/SL drag, only while partials are enabled.
Releasing on it sends nothing: it holds a dotted line at that price with a grabber
per order count (1, 2, 5, 10), and dragging a grabber to a second price calls
`onBracketScale({side, count, firstPrice, secondPrice})` once.

- **`interaction/bracketScale.ts` owns the ladder and the gesture layout** and is
  worklet-safe, so web and native share it; hosts import it from
  `@tealstreet/tealchart/bracket-scale`. The host rebuilds the ladder from its live
  position when the callback runs, because the position can change while the line is held.
- The ladder counts whole lots and ticks: sizes add up to the position's whole lots and
  never more, orders 1 and N sit on the two chosen prices, and a count of 1 is one order at
  the second. A count whose smallest order is under the minimum is dimmed with the reason.
- **One order at or past the market refuses the whole ladder** (`wrongSide`): a long's TP and a
  short's SL must sit above it, the other two below, entry price aside. The chart passes its
  newest bar's close to `buildBracketScaleLadder` while dragging and again at release. That is
  not the price a venue triggers on, and it is null before any bar, which refuses nothing. So
  **the host must check every order against its own trigger price before it sends the first**,
  limit take profits included, and refuse them all, never part, with its single TP/SL message.
- A release is a mouse or touch end. Konva also fires `dragend` for `touchcancel` and
  `stopDrag`; those keep the line and send nothing, like native's `success: false`.
- **The held line is chart UI state, never an order line.** Escape, a tap elsewhere, a
  symbol change, the position closing or flipping, `setBracketScale(null)` (hosts use it for
  a lost connection), another TP/SL drag and disposal all drop it without a callback.
  Panning keeps it. Clear it before any call that could end a Konva drag: `stopDrag`
  fires `dragend` synchronously.
- **Scale takes half a band (27.5px) of travel right of the start, never less near the price
  axis**, where chips usually sit: the finger may cross the axis to reach it. Shrinking the travel to
  the plot's room let a TP/SL drag that drifted 9px swallow the move. Only when the chart's outer edge
  is nearer than that will less do, and then only for a mostly horizontal drag.
- While Scale is offered, web reads native's one-row scale below (percentages only to the
  left), because its own ladder uses both directions and Scale needs the right. Without it
  web's ladder is unchanged.

- **Native holds the line in React state** (`useNativeBracketScale`) and re-reads its position
  in every render, so `readSettledLineSnapshot` returns null while one is held. The grabber pan
  is `Exclusive` ahead of the chart's gestures only while a line is held, and fails at touch-down
  off its grabbers. With nothing held, `createNativeChartGesture` returns the chart's own
  `Simultaneous`: never leave a disabled gesture in an `Exclusive` there, every gesture waits on it. Nor the
  pinch: it is `Gesture.Manual`, which never ends by itself, and UIKit resets linked recognizers together, so one pan
  under a held line left the whole app deaf to touch. It runs beside the `Exclusive` and stands down on a held grabber.
  The hook clears `grab` and `drag` whenever no line is held: a drag detached with its line never finalizes. A release spends a touch lease like an order move. Labels are
  drawn in the axis font, which has no fallback glyphs, so a native host supplies only text it covers.

### Native partial TP/SL scale

A partial TP/SL drag on native picks its size from one left-to-right scale
(`resolvePartialBracketScaleMarkers`): smallest percent on the left, the largest
under the drag origin. A drag with no sideways movement stays full size, moving
left steps down, moving back right steps up, and anything right of the origin
holds the largest. The travel per band (`activeScaleStep`) is fixed when the
drag begins and compresses only when the origin is too close to the left edge
for the full 55px interval. Web keeps its own ladder, which reads distance in
either direction (`calculatePartialBracketPercent`).

The thumb covers everything below the touch point, so the chips and the summary
pill stack above the finger (`resolveNativePartialScaleLayout`); near the pane
top the pill drops below and steps sideways off the thumb, and a row with no
room above slides so the selected chip lands beside the finger. The selected
chip is filled with the bracket colour, drawn larger, and the rest dim.

Each pair of chips keeps room for either one to be the enlarged selection plus a
4px gap (TEAL-1358), so the centres never depend on the selection and nothing
moves as it changes. A row too wide for its zone takes more of the chart, then
shrinks as a whole. Under 80% text (a phone split side by side) it becomes two
rows of three in shared columns, on web too; `row` and
`partialBracketScaleRowPitch` place the second. Near the pane top that block
stays on the chart and may leave part of the selected chip under the thumb. Pass the growth you draw with as `activeScale`: laying the
row out without it is what let 100% cover Scale near the price axis. The row and
the finger travel are separate: beside the price axis Scale cannot fit right of
the finger, so the row sits left of it and the bands still follow the travel.

## Frame timing on native

Two bugs lived here, and both are invisible on web because the browser's
animation frame collapses them. Skia commits per notification and draws them.

**Removals are deferred, additions are not.** A host reconciling its feed removes
a stale line in one store update and creates the replacement in the next — real
time apart. Painting between them draws a frame with no line. Deferring the
_notification_ does not work: any unrelated line ticking triggers one, and with
live orders that is constant. The **deletion** is deferred instead
(`LINE_REMOVAL_COALESCE_MS`), and creating a line flushes pending removals, so
remove-then-create collapses into a single paint.

**Shared values move faster than closures.** `livePrice` reads the drag from a
shared value and falls back to `line.price` from its closure. Writing a shared
value re-evaluates the worklet on the UI thread at once, but a new closure
reaches it only on Reanimated's next propagation. Releasing the drag the moment
the snapshot went pending handed the line to a closure still holding the
_original_ price — one frame at the old position, ~23ms. The hand-off waits a
frame.

**Any worklet mixing a shared value with a captured one has this hazard, and it
has bitten three times.** The shape to look for is a value that a gesture drives
through a shared value and React commits through a prop, where JS clears the
shared value to hand back over:

| shared (immediate)                | closure (a frame later)          |
| --------------------------------- | -------------------------------- |
| `orderDragState.activePrice`      | `line.price`                     |
| `paneRangeOverrides[paneId]`      | `pane.yMin` / `pane.yMax`        |
| `bracketDragState.activeObjectId` | the line's optimistic `brackets` |

These retire through `mobile/interaction/nativeReleaseHold.ts`, never inline and
never through a private `requestAnimationFrame` gate.

**Indicator pane range is the exception, and the reason is worth reading before
you route the next one through the hold controller.** A hold cannot fix it,
because the flap is not the hold releasing early — it is the _write_ that
releasing performs. Clearing `paneRangeOverrides[paneId]` from JS marks every
plot worklet that reads it dirty, and those worklets still hold the pre-drag
`pane.yMin`/`yMax` in their closures until Reanimated restarts them, so the run
triggered by the clear draws the pre-drag range. A `useLayoutEffect` made it
worse by firing before the restarts were even queued. Dragging a MACD pane
snapped back to its pre-drag scale on release, on both platforms.

So the override is never cleared. It is written `committed: true` on release,
carrying the range the drag started from, and `shouldApplyNativePaneRangeOverride`
decides inside the worklet whether it still applies: while the pane is still on
the drag-start range it does, once the pane carries the committed range the two
agree and it makes no difference, and once auto-scale moves the pane elsewhere it
goes inert. The preview retires in the draw pass, so nothing has to be cleared
and no run can be woken early. Same principle as the pane divider's bitmap, one
layer down.

## Worklets do not hoist

A `'worklet'` function declaration is rewritten by the Reanimated plugin into an
assignment carrying a serialized closure. Function declarations hoist;
assignments do not. So a worklet that calls another worklet **declared below it
in the same file** captures `undefined`, and the call throws the moment it runs
on the UI thread — `getNativePaneAtY is not a function`.

Nothing catches this before a device does. TypeScript resolves the symbol
happily, eslint sees a legal forward reference, and the test suite runs against
`src/test/reanimatedMock.tsx`, which never builds a closure at all. Declare
every worklet above its callers and read the ordering as load-bearing, not
cosmetic.

**A worklet never defaults a parameter to a module binding either.** The plugin
unpacks the closure as the body's first statement, and parameter defaults run
before the body, so `function f(y, slop = SLOP) { 'worklet'; … }` reads `SLOP` as
a missing UI-runtime global and throws. Mobile Build 52 (Worklets 0.10) aborted
on the first chart tap this way (`NATIVE_TRADE_LABEL_HIT_SLOP`). Resolve the
default in the body (`slop ?? SLOP`). `src/mobile/workletParameterScope.test.ts`
compiles every source file with the real worklets plugin and fails on one.

## One commit, two channels

Pane geometry used to reach the canvas twice over: plain props took the new frame
in the commit that produced it, while every `useDerivedValue` closing over `frame`
took it one Reanimated propagation later. `Container.redraw()` re-records on the
commit and paints immediately, then starts its mapper - so a commit painted with
new props and old derived values, and a pane maximize sheared for a frame.

**It does not any more, and the rule that keeps it that way is: inside the canvas,
nothing reads pane geometry off a plain prop, and no element count depends on it.**
A commit paints all-old, and the propagation after it paints all-new: two
self-consistent frames. (With one exception, noted below - a maximize during a
data load, where the static branches are on screen.)

Two attempts to hide the seam failed first, and both are worth knowing about.

A covering bitmap could never have worked _as a sibling `<Canvas>`_ - its own
reconciler root, its own `CAMetalLayer`, its own drawable present - with its
visibility an `opacity` toggle on a React Native view, a third pipeline again.
Nothing ordered the three. At the _release_ both orderings look identical, which
is why two fixes aimed there changed nothing; at the _start_ both orderings expose
the live chart underneath. It also cost a `makeImageSnapshot` per tap, which is a
full offscreen GPU render run synchronously on the JS thread.

The pane divider still uses one, because that drag cannot re-lay-out per frame -
that is what made it crawl. It is not the reverted shape: the bands are a child of
the _same_ `<Canvas>` as the plot paths, so there is one reconciler root and one
present, and no view opacity in the picture. The snapshot is paid once per divider
grab rather than per tap. Do not move it back out to a sibling canvas, and do not
reach for a covering bitmap for anything that could instead ride the derived
channel.

A gate that observed the propagation was tried and reverted. Echoing pane
geometry through a `useDerivedValue` and releasing on the echo is sound in
principle; the attempt paid for it by mounting the echo as an unmemoized
`<Canvas>` child, which re-rendered on every parent render - every bar tick -
invalidating the Skia scene graph and repainting each time. The chart became slow
enough that double taps started missing the 200ms inter-tap window, so the
maximize worked about half the time. If you try it again, `memo` is not optional,
and the thing to measure is repaints per tick.

**Nothing outside the canvas can retire a preview that covers it.** The pane
divider's bitmap was retired from JS on the React commit - the all-old frame - so
Android showed the pre-drag layout until the repaint landed, while iOS never did,
the seam being one paint wide there and many here. Four attempts to name the
moment the repaint lands each got closer and none was right: an extra animation
frame, a single-commit clear, a JS echo of the committed geometry, then comparing
the committed signature inside the draw pass. They all reduce to JS or a mapper
trying to observe a repaint neither can see. Reanimated _could_ order it, since
mappers are sorted topologically on declared shared-value outputs - but the plot
paths declare only themselves, and `useDerivedValue` cannot declare another
output.

**So the preview outlives the repaint instead of chasing it.**
`NativePaneDividerResizeLayer` takes the committed geometry signature and the one
the released drag asked for as plain props, reads both through the band's own
`useDerivedValue`, and collapses the bitmap to zero height once they agree **and**
a fixed number of presented frames have passed, counted on the UI thread with
`useFrameCallback`. That count is the one tuned number in this drag and it is a
fence, not a mechanism: a pane-geometry commit rebuilds every plot path in the
canvas, measured at roughly a quarter of a second on Android with the frames on
the pre-drag layout throughout, so the fence is sized to outlast it. Being late
costs a stretched bitmap for a few more frames; being early is the flap. iOS pays
nothing visible - its paths land in one frame, and the bitmap covering them is
already at the committed geometry. Disposal trails the fence and the ceiling
trails disposal, so neither can uncover a preview that is still drawing.

**An on-device instrument here may read chart state and must never hold it.** The
Android gesture overlay used to keep its log in chart state, so every append
re-rendered the whole chart - and a divider drag logs once per gesture update,
which put a full chart render on every frame of the drag being measured. It never
mounted on iOS, so the one platform showing the flap was the only one paying for
the log, and no timing read through it was sound.

**What is left is the legend**, and it cannot be fixed this way: it is a React
Native view outside the canvas, and it drops a pane's rows the moment that pane's
height reaches zero. So it is held on the frame it was last drawn at until the
layout agrees with the ratios that were asked for, then released one animation
frame later - the frame the canvas repaints on. The ratio gate is what covers
transitions taking more than one commit and stops a bar tick's re-frame releasing
early; the 250ms ceiling is there so a layout that never converges cannot freeze
the legend.

**The seam closes per branch, not globally.** A `<Group clip>` must ride the same
channel as the paths drawn inside it. Live branches build their paths in
`useDerivedValue`, so their clip is a `useDerivedValue` too. Projected and static
branches build paths in a `useMemo` or inline, so their clip stays a plain rect.
Either pairing is self-consistent; crossing them is what shears a pane for a
frame.

Do not be tempted to lift every clip out of the derived values instead, nor to
push every clip into them. Either blanket move crosses one branch's channels.
Note too that capturing a plain number rather than `frame` changes nothing:
anything captured in a worklet closure travels on the closure channel.

Which branch is on screen when: `holdingSnapshot` comes from
`shouldHoldNativeRenderSnapshotForTransition`, which keys on bars, symbol,
interval, `isLoading` and projection readiness - **a pane maximize does not set
it**. So during an ordinary maximize `staticProjection` is null and the live
branches are the ones drawing. The static branches belong to data loads, where
being all-plain makes them internally consistent on their own.

The gap that leaves: a maximize tapped _while a data load is holding_ puts the
plot and candle layers on the commit channel and the grid on the derived one, so
that combination can still shear for a frame. Rare, and not worth a bitmap.

Shared-value props are free here. The Skia container restarts one mapper over
every shared value in the tree and it fires once per frame, so a clip that only
changes when `frame` changes adds no repaint that the sibling path was not
already causing. Identity also stabilises, which _reduces_ memo pressure.

**Geometry must not decide what exists.** Mount and unmount happen on the React
commit, full stop, so a layer that filters panes by `height > 0` or sizes a tick
array from `pane.height` adds and removes nodes a frame before the canvas follows.
Pooling ticks at the full plot height and hiding the spares was measured and
rejected - it triples the node count and scales with pane count. What works is
collapsing the whole layer into one node whose _contents_ carry the geometry:
the pane separators and both axis grid lines are a single derived `SkPath` each,
and both axis label sets are a single `Glyphs` node each, laid out in a worklet
from a char-to-glyph map resolved once on the JS thread. Three panes went from 136
Skia nodes and 476 mapper dispatches to about four and four.

Two traps in that last part. The axis font is **not** monospace - it resolves to
the system font, and the "character width" beside it is a digit's ink bounds, not
an advance - so glyph advances must come from `font.getGlyphWidths`, or every
label loosens around its punctuation. And a character outside the label alphabet
is dropped rather than drawn, so a new format character truncates labels silently;
there is a test pinning the alphabet for that reason.

## The live last bar on native

A tick that only moves the last bar does not render React. `useTealchartCore`
hands every emit to `onLatestBar` before dispatching; the chart publishes the
bar and the last-trade line's price, colour and text into shared values
(`mobile/render/nativeLiveTail.ts`), and the candle/volume worklets, the
last-trade line and tag, the tag stack, the gesture autoscale and the legend
read them in place of the bar their closures hold. The dispatch is skipped only
when `canPaintNativeLiveTail` says the live channel painted the tick completely:
same market and bar as the commit, live branches on screen, high/low inside the
range autoscale fitted, and text the committed tag can hold. Anything else —
a new bar, history, a new high, a wider label, a hold — dispatches as before.

Rules that keep it correct:

- **Match on market and time, never time alone.** Bar times repeat across
  symbols and intervals; every live value carries `symbol\ninterval` and is
  ignored by a closure from another market.
- **Never read a shared value's `.value` on the JS thread on the tick path.** In
  Reanimated 4 that is a synchronous round trip to the UI runtime that copies the
  value back. Decide from committed JS data (`NativeLiveTailCommit`) instead.
- **A new last-bar consumer must read the live channel**, or it shows the
  committed bar until the next dispatch. React state `bars` is no longer updated
  per tick; only the core's own array is.
- **A rollover is never published ahead of its commit.** The tail applies only
  to the committed last bar, so publishing the next slot's bar early left the
  closing candle on whatever React last committed for it, often its opening
  values, until the new bars rendered: the rollover glitch of AGT-90.
  `routeNativeLatestBar` defers a new slot of the committed market, and the
  commit-ref layout effect in `SkiaTealchart` flushes it (`flushDeferred`) once
  the committed last bar is that bar. A format change republishes the bar on
  screen, never a deferred one.

Indicator results take the same route. `MobileIndicatorManager` diffs each
worker result against the committed plots (`nativeIndicatorTail.ts`): identical
re-sends are dropped, and a result that moved only the last bar of plain `plot`
series — no offset, trackprice or fill, pane ranges unchanged — is offered to
the chart, which publishes the moved points (plot paths, legend), the re-resolved
readouts (`NativeIndicatorOutputAxisLabelLayer`, matched by layout generation)
and the readouts' tag-stack prices. Anything else renders, and a result that
renders replaces the published tail so an older one cannot override the commit.
Extending the tail to another plot type means making its worklets read the tail
first; until then `diffNativeIndicatorPlotTail` must keep refusing it.

## Trade lines on native never re-render the canvas (TEAL-279)

A `<Canvas>` re-records its whole scene graph whenever it renders with a new
children element - twice: once on `resetAfterCommit`, once more in
`SkiaSGRoot.render` - and each shared value bound to a Skia prop is read back
from JS during that record with a synchronous UI-runtime call. Order lines used
to be React props with about twenty derived values each, so one order change
cost a full chart re-record plus 44 synchronous reads per resting line
(~110 ms + 11 ms per order on a dev build).

Now `SkiaTealchart` builds a plain `NativeTradeLineScene` and writes it to one
shared value in a layout effect. `NativeTradeLinesPicture` re-records each line's
label and tag on the UI thread when the scene changes, and each frame only
translates them (`nativeTradeLinePainter.ts`). The canvas itself is
`NativeChartCanvas`, memoised with everything in it, so an owner render whose
canvas props did not change records nothing. Keep it that way:

- **Line data never reaches the canvas as a prop.** `nativeTradeLineCanvasRender.test.tsx`
  mounts the real chart and fails if a price, quantity or text change renders it.
  Bracket price lines still are props, so `nativePriceLines` hands back the previous
  list when nothing in it moved.
- **Every canvas prop must keep its identity across owner renders**, including the
  pane-divider `overlay` element, which is memoised for that reason.
- `nativeTradeLineRedraw.test.tsx` drives react-native-skia's own reconciler with a
  recorder that counts shared-value reads; `TEAL_279_BENCH=1` prints the table.
- A held projection passes the layout and the scene as plain props, and each pair
  re-mounts the picture (`key`), so its first picture is computed
  in the render that switches branch and lands on that commit.

**A label-only line change does not render the chart either (TEAL-402).** NX re-applies a
position's PnL and notional on every price frame, and each one used to render the whole
`SkiaTealchart` owner to rebuild the scene. The core runtime's `onLinesChanged` now asks
`resolveNativeTradeLineDirectScene` first (`mobile/render/nativeTradeLineDirectScene.ts`):
when every changed field is in `DIRECT_LINE_KEYS` (label text, PnL, profit state,
`positionData`) and each changed line's re-measured geometry lays out exactly as committed
(only segment text and colours and the zones' pricing fields may differ), it writes the
scene shared value and republishes the zones through the bridge's
`syncInteractionGeometry`, and nothing renders. Any other change, a label that grew or shrank,
a pending OEMS action or drag hand-off (`readSettledLineSnapshot` returns null), or a held
projection renders as before. A render reads the lines afresh, but its memo can hand back
the scene from before a direct write (the PnL went back to the committed value), so the
commit compares its scene with the last one written, never its memo dependencies, and
republishes its zones after any direct write. A field that moves a box, a zone or a
tag must never join `DIRECT_LINE_KEYS`. `nativeTradeLineDirectScene.test.tsx` pins it, and
`TEAL_402_BENCH=1` on `nativeFeedBurst.bench.test.tsx` prints the 60 ms burst numbers.

**An unchanged line keeps its identity end to end (TEAL-453).** An order or position adapter's
`_getRenderData()` returns one frozen object until a setter changes the line (every setter goes
through `notifyChange`, which drops it), and the OEMS overlay returns a line with no action as
it is. Geometry is memoized per render-data object, scene lines per geometry, and the zone
publisher keeps each equal zone and row object, so a change to one line re-measures and
re-serializes that line alone. A new render-data field must be written through a setter that
calls `notifyChange`, or the snapshot keeps the old value. Never mutate a line, geometry or
scene object after it is built. `TEAL_453_BENCH=1` (or `=alloc` for V8 allocation sites) on
`mobile/tradeLineChurn.bench.test.tsx` prints the 200-order numbers.

**A line's art is recorded once per change, on each runtime (TEAL-909).** Every mount of
`NativeTradeLinesPicture` records its first picture on the JS thread, and every scene write records
on the UI thread; each used to record every line, though a write usually changes a few. Each runtime
keeps the art it last recorded per tag id (`getNativeTradeLineArtCache`, two generations of 512) with
the values it came from, and `recordNativeTradeLineAssets` reuses each piece (label, stroke, tag,
edge marker) whose values still match: a price move re-records the tag alone. The comparison is by
value, because the UI runtime unpacks every write into new objects. The key is the fonts' identity,
so the chart's fonts are shared per process (`getSharedNativeSkiaFont`). A new input to a piece's
paint must join its comparison in `recordNativeTradeLine`, or a change to it draws the old art.
`TEAL_453_BENCH=1` prints `lineArt`, the pictures and Skia objects a scene write records.

## No UI-runtime reads on the render path (TEAL-447)

Every `.value` read on the JS thread is a synchronous `executeOnUIRuntimeSync`: the
JS thread waits for the UI runtime to be free, then copies the value back. Under the
1x crash replay on an iPhone 13 Pro those reads were 19.5% of the JS thread, nearly
all from a chart render and the line-snapshot sync. Removing only the hottest ones
once moved the wait to the next read, so the rule is none at all:

- **Analysis.** `getAnalysisContextIdentity` reads no visible range: readers get
  `{ includeVisibleRange }`, true only for a snapshot without a range. The native
  selector frame carries no viewport ranges. `NativeAnalysisSelectorOverlay` reads
  them when a selection starts or a request is sent, and the passive highlight
  projects through the live viewport in a worklet.
- **Drag hand-off.** `resolveNativeDragBusyMask` runs in a UI reaction that reports
  idle/busy changes to JS. The snapshot sync skips an idle drag with no hand-off
  without reading, and a busy report re-runs it, deciding any snapshot that landed
  while the mirror lagged.
- **Tag sources.** Only JS writes them, so `syncNativePriceAxisTagSources` compares
  against the last list written (`publishNativePriceAxisTagSources`), never the UI copy.

`nativeUiRuntimeReads.test.tsx` mounts the chart with counted shared values
(`src/test/uiRuntimeReadCounter.ts`). A steady market with 200 orders must make
zero reads. In a crash the only reads left are the viewport follow/auto-scale sync
on renders that move the viewport (about 27 per move). That path decides gesture
ownership, so it still reads the gesture flags and viewport. `TEAL_447_BENCH=1`
prints the counts, `TEAL_447_TRACE=1` the call sites.

## The axis-tag stack runs on every UI frame (TEAL-388)

`resolvedPriceAxisTags` re-resolves the whole stack whenever the live last trade or the
viewport moves, on the UI runtime, where Hermes interprets it. With 200 order tags crowded
onto one axis it was most of the UI thread. Keep it linear per pass:

- **The settle loop stops on a repeat.** An overflowing stack moves tags and moves them back,
  reporting a change every pass; it used to run all n passes, each with two comparator sorts.
  Tags are sorted once, by price, and a pass reads only their centres, so one that ends where it began ends the loop.
- **The readout-free stack is not resolved twice.** With no readouts to drop, the second stack
  in `resolveNativeAxisTagsKeepingTradeTags` would be the first one again.
- **Lookups by id use a `Map` or `Set`**, never a scan per tag. Per-frame consumers of the stack
  index it once (`indexNativeResolvedPriceAxisTags`), as the trade-line picture does.

The output must not change. `TEAL_453_BENCH=1` on `mobile/tradeLineChurn.bench.test.tsx` prints
`uiMsPerFrame` for this work; run it with `--pool=forks --execArgv=--jitless` for an
interpreter, and `TEAL_388_DUMP=<file>` writes every frame's stack, placements and "+N" tags
to compare against a baseline.

## Gesture rebuilds on native

The chart's fifteen gestures are composed into one `Gesture.Simultaneous`, so a
new identity for _any_ of them rebuilds the composition and makes the
`GestureDetector` re-attach. Nearly all of them take `controlZones`, which React
derives from layout — so anything that reaches that array at UI speed rebuilds
the entire gesture tree.

The reset-view button was exactly that. Its visibility was React state and its
zone lived in the array, so revealing it, and then dismissing it 2.5s later,
rebuilt every gesture twice per tap and re-rendered the whole chart with it. It
is a shared value now, and the gestures that must yield to the button resolve
its circle from the frame at touch time (`isNativeResetViewControlPoint`)
instead of reading a published zone.

Anything else that moves faster than layout belongs in a shared value the
worklets read, never in `controlZones`. `drawingEditDragZonesShared` is the
other instance of the same shape.

A stable gesture identity is not enough on its own. RNGH's `GestureDetector`
re-applies every attached handler in an effect keyed on **all** of its props,
children included, and the chart canvas is its child — so every bar tick
re-sent fifteen handler configs to native (6.4% of the JS thread under a
4-ticks/s load). `NativeStableGestureDetector` hands the canvas through context
to a memoized detector whose only prop is the gesture. Do not put the canvas
back as a direct child of a plain `GestureDetector`.

## Gotchas

- `TealchartRenderer` is pure canvas — no React; test it independently
- Text width caching (`ctx.measureText`) provides ~10x speedup — invalidate on font changes
- `PaneManager` treats main chart as "just another pane" (type: `'main'`)
- Gap detection has exponential backoff — don't remove the debounce
- Generated Konva layers must Z-order correctly: canvas → price lines → context menu
- Trade-line draw order is a base tier plus a promotion, and the promotion has to
  be rebuilt rather than stacked. Base order is plain price lines → order lines →
  position lines, so a position label always covers an order label it overlaps.
  Hover, selection and an active drag lift one line above that tier — on web in
  `PriceLineManager.applyFloatingLineOrder`, on native through
  `promoteNativeSelectedTradeLineGeometry` (native has no hover). Web used to do
  it with bare `moveToTop()` calls, which nothing ever undid: hovering an order
  once left it permanently above the positions it covered. Each line group now
  carries a `baseOrder` attr assigned at render time and the whole order is
  re-applied by `zIndex` on every hover/selection change.
  Submit previews such as Average Fill use existing priority 60 within the order
  tier; ordinary orders use 50. Priority changes rebuild resting paint order.
  Positions/fixed tags retain their tiers and interaction promotions still reset.
  Equal-distance hover ties follow the current painted group's z-index, so a
  covered entry cannot displace a same-price Average Fill label. Selected/drag
  promotions keep their precedence; unequal centers still choose the nearer row.
- **A trade-line button's symbol comes from its action (TEAL-1186).** `utils/tradeLineButtonIcon.ts` maps
  each action to its symbol: ✓ places orders (`setCancelAsSubmit`), × only cancels or removes. Every painter
  (Konva, both canvas passes, native scene) draws `button.icon` and never picks a symbol from `button.type`,
  which is `cancel` for a submit preview too. `tradeLineButtonIcon.test.ts` presses each line kind's buttons
  on web and native and fails if the drawn symbol disagrees with what ran.
- The last-trade tag is king: it is the only `fixed` price line, it never moves
  in collision resolution, nothing is drawn over it, and the crosshair is the
  only thing allowed to cover it. Both halves had holes. Its draw tier sits
  above orders and positions in `baseDrawRank`. And when a stack of order and
  position tags grows taller than its band, something has to give —
  `resolveLabelCollisionsWithinBounds` used to trade the overlap for a clamp and
  park a label right on the fixed tag. `evictOverlapsWithFixed` runs last and
  pushes the movable labels clear instead, past the band edge if that is what it
  takes, where the caller's off-screen filter drops them.
- **A label's box and text go through `resolveTradeLabelPaint`** (`utils/tradeLabelPaint.ts`), web and native, with the
  chart's background. The default box is dark. On a light chart (relative luminance over 0.5) it takes the chart's
  background, and its text is darkened only until it reads at 4.5:1. A dark, see-through or unknown background, a box
  colour the host set itself, and a text colour that cannot be parsed are painted exactly as given. Lines, borders and
  filled tags keep their colours, and a native TP/SL drag keeps its dark-chart tint (`resolveBracketDragColor`).
- **Chart labels never de-overlap; only axis tags do (TEAL-272, Sam).** Every order, position, liquidation and alert
  label is drawn at its own line's price, on both runtimes, however close another is: close labels overlap. Stacking
  them (GLYDE-462, #1584/#1588) floated labels off their lines, and every fix after it (#1590-#1594 and the closed
  #1600) patched its consequences; it was removed, with the TEAL-223 squeeze and `getMainPaneBand`. Do not
  reintroduce it, and never let a label ride its axis tag's offset.
  Overlapping labels are owned the way they are seen: **the label drawn on top owns what it paints.** Web:
  `PriceLineManager.resolveTradeLabelSlots` records each slotted label's painted pieces on whole pixels (its body
  and inline buttons, then its TP/SL chips with their 1 px spacer; the gap between shows the label underneath) and its
  controls. `clipTouchTargetToLabelSlot` gives a control its own pieces minus any drawn above it, plus its invisible
  44 px reach minus every other label's pieces. The reach (`measureTradeLabelControlReach`) stops halfway to the next
  visible label drawn across its x, and a label elsewhere along the row leaves it whole (TEAL-224). It is read with the
  current draw order: a label hidden under labels drawn above it reaches nowhere and limits no one, and on the same row
  the label drawn on top takes the whole reach (a hidden order at the same price once took half of the visible ✕'s).
  All of it is read at hit-draw time, so a hover or selection promotion applies at once; `getTradeLabelHitGeometry`
  builds it once per slot build and draw order rather than once per hit shape. Hover and the context
  menu ask the same questions first (`findTradingLineAtPoint`: a trade line's axis tag, then the topmost painted
  piece, then the reaches), so they pick the order a press there acts on (TEAL-222). Every slotted label's pieces and
  reaches are cut out of other lines' full-width hover rows and TP/SL drag bands, and line strokes do not listen. A
  label outside the slots (floating, or a dragged or held order) owns its painted pieces in draw order, while its
  invisible reach yields every other painted label (TEAL-328). `getPaintedTradeLabels` reads those labels' retained
  rectangles for both clipped hits and the picker; `findUnslottedTradeLabelTargetAt` handles only reach off all paint.
  Web hit pieces, control edges and axis tags snap in chart coordinates before
  cancelling fractional node/group translations (TEAL-227); passive bands must snap too, or Konva can search
  neighbouring pixels for another order. Exact pickers floor pointers like Konva's 1x hit canvas.
  The entire price-axis column is cut out of chart-area control hit regions, so docked overhang cannot amend an order.
  Test clicks through a real hit canvas (`@napi-rs/canvas`). Native: rows are in
  draw order, and `findNativeTradeLineRowIndex` gives a touch inside a drawn label to the last row drawn there; only in
  the slop around the boxes does the nearest centre win (AGT-162). The drag and action-zone lookups take only the
  owner's zones, so a position drawn over an order refuses the order's drag. **A covered order stays reachable**, at
  any price, through its axis tag, which de-overlaps. On web the pointer over the price axis hovers it (`EventManager`
  `onPriceAxisHover`, skipped during a line drag), which promotes its line on top, and that hover stays while the
  pointer crosses empty chart to the label, until another line is hovered (`axisTagHoveredLineId`). Hovering its line
  clear of the labels works too, unless another line shares its price. On native, its axis-tag row is hit where the de-overlapped tag is drawn
  (`getNativeTradeLineRowCenterY` over `NativeTradeLabelLayout.axisTags`), and that tap selects it, which draws its
  label last, on top. Every trade tag stays on the canvas, live and held
  (`resolveNativePriceAxisTagStackKeepingTradeTags`): when the stack would push one off, the indicator readouts are
  dropped first; if that is not enough, only trade tags and the fixed last-trade tag keep the axis, trade tags in price
  order packed down to their own height, and a run that still cannot fit collapses its tags nearest the edge into one
  "+N" tag there. An order's TP/SL tag, and a price line typed liquidation, order or position (`tradeTag`), is a
  trade tag: it packs and collapses with the rest and is never dropped; only
  tags that are no order's (readouts, plain price lines) are. Dropped and collapsed tags are `hidden`: neither drawn
  nor hit. A drawn trade tag is hit by its painted box, at the tag's own height, never the label band
  (`findNativeTradeAxisTagAt`): packed tags abut, and an 18 pt band selected the neighbour. A tap on one selects its
  order, a TP/SL tag's its owner. A drawn tag owns its pixels: the order-drag and action-zone lookups yield there,
  so a TP/SL line's band reaching onto the axis never takes another tag's touch. A liquidation tag consumes
  its tap without selecting a neighbour. Every drag starting in the price-axis column scales its pane,
  including over editable order and TP/SL tags (TEAL-354). No axis tag borrows an amend handle.
  Order and bracket amendment starts only from chart-area handles or lines; tag taps still select
  their owner, and menus and overflow pickers remain available.
  Liquidation-only overflow uses the axis lane with neutral colours when no order/position tag can supply geometry. Tapping "+N" opens the one picker (`onTradeAxisTagOverflowTap`, the context-menu
  overlay), and picking an order, or a TP/SL of one, selects that order. A tap on any of them waits while the layout
  settles. Native rows still span the gap before the TP/SL chips; the top label's controls take it.
  `NativeTradeLabelLayout` is the scale labels are drawn on plus the drawn axis tags. While a data load holds a static
  projection, the bridge builds it from the held scale, with the axis tags de-overlapped on that scale
  (`resolveHeldNativePriceAxisTagCenters`; the static branches of trade and price lines draw tags there). Every hit
  test (labels, tags, TP/SL bands, the order-line menu) reads those values, so a tap lands where the label or tag is
  drawn (TEAL-220), and a covered order stays reachable from its tag through the hold. No order or TP/SL drag begins while it is held: nothing moves a held line and the drag prices off
  the live scale, so it would commit a price nobody saw. The canvas swaps branch on the React commit but the
  gesture-side layout's mapper restarts a frame later, so the bridge tags each layout with a revision and writes the
  drawn one to `drawnTradeLabelLayoutRevision` in a layout effect; while they differ
  (`isNativeTradeLabelLayoutSettling`) a tap on any trade-line target, both drags and the order menus do nothing.
- A dragged order leaves the web label slots (`unslotOrderLine`) and draws above them with whole targets; a cancel or a
  release where it began puts it back, and a committed drop stays out until the next rebuild carries its amend,
  through any later drags (TEAL-221).
- Crosshair overlay canvas has `z-index: 3` — above interactive line container (`z-index: 2`)
- Trading-line labels and line segments must be clamped after the overlaid left drawing rail (`leftToolRailInset + leftToolRailWidth`) in both web and mobile paths. Do not place labels or left-extending line segments at raw `margins.left`. Left-edge jailbreak indicator tooltips (absorption etc.) follow the same bound: `ChartCore` passes `getChartLabelMinX()` as `leftMinX` to `drawJailbreakTooltipGroups`; a fixed 20px put them behind the rail.
- TP/SL drag hit rects must convert with absolute Konva coordinates. Cached line groups shift on price updates, so local rect `x`/`y` can be stale relative to the chart.
- TP/SL empty-button drags create external bracket orders; only existing numeric TP/SL bracket lines should enter the OEMS optimistic bracket-mutation lifecycle. Otherwise the chart invents a bracket state that consumers cannot confirm and leaves stale TP/SL lines behind.
- Cursor writes are centralized through `ChartCore.applyCursor`; active Konva line drags must keep `grabbing`. The hover cursor is the plot input layer engine's (`PLOT_INPUT_LAYERS.md`, "Hover cursor"), resolved once per frame; Konva hit targets name theirs with `tealchartCursor` and never set one on enter or leave.
- All crosshair rendering is canvas-drawn (+ button, price label, time label) — zero DOM mutations for performance
- Event handlers (mousemove, drag, touch) defer all processing to RAF — event handler itself is near-zero cost
- `style.cursor` writes are guarded (`this.cursor !== cursor`) to avoid triggering style recalculation
- **A trade label is one target edge to edge (TEAL-1007, TEAL-752).** `PriceLineManager.isTradeLayerTargetAtPoint` covers its
  drawn bounds, the gaps beside its TP/SL chips and a body that does not drag included. The click, the cursor and the
  hover crosshair with its tooltip all read that one hit (`ChartCore.plotTapHitsAt`). Never give one of them its own label
  test: they then disagree in the gaps and flicker. Raised candles over a label and an armed tool take all of them.
- **A trade-line rebuild draws the scene and the hit canvas together, at once (TEAL-1007).** `PriceLineManager.render`
  destroys the nodes the hit canvas points at, and the last-trade tag's text alone rebuilds it on a price tick. Leaving the
  draw to Konva's next frame flashed the tooltip and lost presses. Never refresh the hit canvas alone: cancel, close and
  reverse act on the control pressed, so they would act on one not on screen yet. Moves and re-orders may batch: both canvases lag alike.
- **Per-chart interval persistence**: the interval lives in the chartKey-scoped `chartStore.settings`. A widget created with an explicit `interval` uses (and persists) it; created without one, it restores the interval a prior widget with the same `chartKey` persisted, else defaults to `'60'`. `setResolution` writes the new interval back to the store (via `_handleIntervalChange` → `_startDataLoad`, which persists `newInterval`). The store is held in a **process-lifetime** `chartStoreCache` (`getChartStore`), so tests must call `clearChartStoreCache()` (from `state/chartState`) in `afterEach` to avoid interval bleed across tests.
- Resolution inputs are normalized at Tealchart API boundaries and in shared viewport math. Accept string resolutions (`'1h'`, `'60'`) and legacy numeric minute resolutions (`60`); keep missing interval semantics intact where `undefined`/`null` means "not provided" (for example, widget construction and `setSymbol`).

## `createMultipointShape` exists for TradingView parity

`TealchartApi` implements `createMultipointShape({ shape: 'icon' })` and
`removeEntity` alongside `createExecutionShape`, because the web app's fill
markers (`ExecutionMarksManager`) call the former on BOTH chart engines. When a
shared caller reaches for a TradingView method tealchart lacks, the call throws
inside an async handler and surfaces as an unhandled rejection: nothing renders
and nothing is logged. Anything the web app calls against both engines has to
exist here.

Only `icon` is implemented; any other shape REJECTS by name rather than
returning a handle to a drawing that was never made.

**An execution adapter's `_getRenderData()` returns a COPY (`{ ...data }`)** (order and
position adapters return a cached frozen object, TEAL-453). Assigning to its result is
silently discarded, so per-drawing render state — `markerShape` is the first —
must be passed into `_createExecutionLineAdapter`, not set afterwards.

`markerShape` picks the glyph: `arrow` is TradingView's tall stem-and-head marker
offset `arrowSpacing` px beside the bar, `caret` the squat triangle planted ON
the price that icon shapes draw. Defaults to `arrow`, so existing execution
shapes are unchanged.

**Fill arrows are grouped, counted, sized and explained in `src/fills/` (TEAL-996), and nowhere else.**
A host groups its fills with `groupFills` (one arrow per bar and side; the count is orders, not partial
fills; an order belongs to the bar of its first fill) and passes the group as `fill` to
`createMultipointShape`. The renderer does the rest on every web and external-host paint:

- `overrides.size` is the user's maximum. `fitFillMarkers` shrinks an arrow only where it would overlap one
  on the same side, down to a dot below 8 px. It runs at paint time over every arrow, off-screen ones
  included, so sizes hold still while scrolling. Gaps are rounded first: they are unrounded floats, and one
  exactly on a size step flickered.
- `TealchartRenderer.getFillTooltips(x, y)` reads the arrows as last painted. Pass the POINTER, not the
  crosshair, which snaps to a bar while an arrow sits at its own time. `ChartCore` asks only while it draws
  the crosshair, so an order label hides this tooltip like every other (TEAL-1007). An external host draws the
  groups with `drawJailbreakTooltipGroups`.
- `RenderOptions.fillTooltip` carries the host's wording, time zone, size step and privacy (`hideSize`).
  `TealchartWidget.setFillTooltip` merges changes in without a rebuild, and they outlive `changeTheme` and
  layout loads, which rebuild the render options from the host's.
- An arrow's TIP is on the fill price (it was centred there until 2026-12), and every arrow and dot has a thin
  outline in `backgroundColor`. `FillMarkerPlacement.y` is the tip; `PlacedFillMarker.y` is the arrow's middle.
- Two opt-in modes; a host that passes neither gets the grouped look. `groupFills(..., { perOrder: true })` gives
  one arrow per order. `fill.outsideCandle` puts buys below the candle and sells above it, with a dash at the
  price (`placeFillMarker`). That arrow stops at the pane's edge but never crosses its own price, and falls back
  to the price where no bar holds the fill (`findFillBar`: a data gap) or `hideCandles` is on.
- `fill` is plain data so it survives a frame bridge. An icon without it draws exactly as before.
- The native Skia chart paints no execution markers at all yet, so none of this shows there.

**Pine Style reset persistence:** Applying settings always publishes the override
list, including an empty list after Reset, so the host clears persisted overrides.
Background plot arrays use source-bar coordinates. Apply plot.offset during web projection and native offset-bar selection, preserving raw color/value indices and show_last source filtering; never pre-shift samples a second time.

Pine box border_width zero suppresses border strokes in the shared web/native painter.
Keep box fill and text, every border style, and width-one commands unchanged.
Line and polyline zero widths retain their runtime one-pixel normalization.

Hosted study adapters keep managed study IDs in the existing `TealchartApi`: hosts wire
`setOnStudyInputsChange` to their existing `TealscriptManager` owner so `IStudyApi.setInputs`
merges values and re-executes that same worker. Removed handles cannot trigger input callbacks.
The hosted entry exports the existing indicator picker and settings modal for app-origin controls.

`renderExternalOverlayContent` projects the existing plot, drawing and execution renderers
through host-provided time/index/price callbacks. Native bar indices are relative to the supplied
bars; explicit irregular-time projection replaces viewport interpolation. The scoped projection
is restored in `finally`, so later normal Tealchart renders keep their own viewport coordinates.
The host supplies pane dimensions and native bar spacing; this pass does not draw OHLCV.

`hosted/canvasCommands.ts` records and replays a bounded Canvas2D primitive allowlist for existing
jailbreak indicators that must retain app-origin data/account access. Text metrics come from a
real app canvas. Gradient handles and captured image pixels are explicit resources; the complete
batch is validated before any draw operation. Replayers own DPR/clip placement and accept only
finite commands for the current native projection revision. Business indicator classes remain
with the app's original `JailbreakIndicatorManager` and factories.

**Jailbreak repaint requests.** `IndicatorDrawArgs.requestRepaint` lets an
indicator whose data arrives between frames (order-flow websocket frames) ask
for a repaint. `JailbreakIndicatorManager.setRepaintHandler` injects it into
every draw; `TealchartWidget` sets it to `markDirty(DIRTY.REPAINT)` and clears it
on destroy. `DIRTY.REPAINT` repaints the main canvas and crosshair overlay only,
and is deliberately OUTSIDE `FULL`: `ChartCore.paint` gates on
`dirty & (... | DIRTY.FULL)`, so any bit inside `FULL` also rebuilds interactive
lines. The TradingView path supplies the same field from the patched bundle; see
`apps/web/src/components/chart/CLAUDE.md`.

**Web display scaling.** `ChartCore` watches its canvas owner window's device
pixel ratio. DPR-only changes rebuild canvas backing stores and the Konva scene
ratio, then repaint without resizing the
viewport or rebuilding trading nodes. Host contexts apply DPR once; renderer
ratio and Konva hit canvases remain at 1. Dispose also retires the watcher when
old DOM is preserved during widget replacement.
`SimpleChart` uses the same owner-window watcher and pins renderer DPR to 1;
its frame scheduling and cancellation use that window too. It removes both
display-scale and CSS-resize subscriptions before disposal.

External hosts and ChartCore share `rendering/jailbreakTooltips.ts` for the
original grouped hover/left tooltip placement and styling. Tooltip bar callbacks
consume seconds, as do existing jailbreak drawing factories; internal renderer
and host geometry retain milliseconds. The hosted recorder omits repeated current
property assignments with save/restore semantics while retaining its bounded
100,000-command limit.

ContextMenu accepts `openDirection: 'left'` to place the measured menu width
left of its anchor, still clamped to the viewport. Existing callers keep the
default rightward opening; Hosted uses left at its right-axis plus button.

Hosted last-trade external axis labels match web Konva text placement: shared
11px sizing, two-row centers 11px apart, and alphabetic glyph metrics measured
with an alphabetic baseline. Ordinary external tags retain native middle alignment.

Legacy web price projection maps a flat price range to its midpoint, matching
unified pane projection and keeping gradient endpoints finite.

Built-in MACD and Volume histograms explicitly request linewidth 3 to preserve
their web appearance; Pine histogram widths remain literal pixel widths.

Web readouts consume ChartCore effective plots after editable display overrides,
so a hidden plot has neither a status value nor a Data Window row.

Web readout spans/rows retain their DOM identity across ticks. Unchanged formatted
readouts skip publication; a closed Data Window defers its rows until opened.

`TealchartWidgetOptions.showDataWindow` defaults to false on web. Only explicit
true mounts its control; legend status values remain available by default.

Native background pictures retain the axis-exclusive clip width
`frame.priceAxisLeft - frame.contentLeft` in live and static branches. Gesture
tests retain the mounted picture before changing shared viewport values.

`IndicatorSettingsModal.openWith` accepts optional Style input definitions for
canvas indicators without plot outputs. Colors preserve hex alpha and expose
opacity; Defaults resets both Inputs and Style input values.
Input and palette rows share two equal, shrinkable label/control columns; each
palette control groups its swatch and opacity slider, wrapping on narrow panes. Labels
wrap, and the modal and footer stay within the chart surface on narrow layouts.
Settings content retains the base modal's zero minimum height so a wrapped footer
stays visible while Inputs and Style scroll on short chart surfaces.

Analysis controls are package-owned and model-neutral on web and Skia. The host
opts in with `onAnalysisRequest` and may toggle it without remounting through
`setAnalysisRequestHandler`; no handler means no controls. `startAnalysisSelection`
arms a temporary main-plot time-span selector, and `cancelAnalysisSelection`
clears it. Selection uses the candle projection width, excludes axes/study panes,
freezes geometry until completion, and visibly cancels on identity, viewport,
layout or focus changes. Its input surface contains financial mouse/touch events;
native selection disables the normal canvas gestures and reserves measured real
controls. Completed requests leave a passive identity-bound range highlight.

Native widget mount activity is separate from terminal `remove()`. React StrictMode
layout-effect replay restores liveness before owner layout callbacks; it cannot revive a removed
widget. Analysis readers and imperative handlers share this liveness predicate.

Replacing a native `ChartWidgetCore` rebinds its analysis reader and advances the
public analysis revision even when market and per-core request counters repeat.

## Resolutions the datafeed lacks are resampled on web (TEAL-850)

`TealchartWidget` reads and subscribes bars through `core/ResolutionResampler`. A
resolution missing from the datafeed's `supported_resolutions` is built from the
largest native one of the same unit that divides it (3D from 1D, 8h from 4h, 10S
from 5S), for history and live ticks, as TradingView's multipliers do. The web top
bar offers those derived timeframes and accepts derivable custom intervals (at most
59S, 1440 minutes, 365D, 52W, 12M), and keeps added custom intervals as menu options;
the venue list alone left the custom-interval dialog nothing it could add.

- Native list: the symbol's `supported_resolutions`, else the datafeed config's. A
  config that arrives after the first load and changes whether the interval is
  resampled reloads it.
- Anchors (TradingView's): intraday buckets are epoch multiples, as
  `normalizeDatafeedBars` keys them. Multi-day and -month counts restart each calendar
  year (3D opens Jan 1, 4, 7, …). Multi-week counts start at the year's first full week
  (its first Monday on or after Jan 1); the days before it belong to the previous
  year's last bar. Every anchor is idempotent (`start(start(t)) === start(t)`).
- The last-trade countdown uses the next bucket open for each resampled bar's
  close. The widget keeps that bucket alignment with the displayed bars while
  a market or interval switch loads.
- Once that close has passed, the countdown runs to the following one (`countdownTargetMs`) until the
  next bar arrives. Every painter of it, `PriceLineManager`'s one-second text update included, resolves
  its target there; reading `countdownToTime` alone leaves the tag at 00:00.
- Native bars are normalized and deduplicated on the native resolution before
  aggregating. A leading bucket whose first bar opens a whole base bar after the bucket
  is partial and dropped, so paging fetches it whole; a lone one (a new listing) is
  kept. Venues stamping daily bars at their own midnight (OKX 16:00 UTC) are not partial.
- Live: the newest bucket's state carries from history into ticks and across
  resubscribes. A base bar missed anywhere, across a rollover too, asks for one cache
  reset per subscription; the next base open is `barCloseTimeMs`, so months are no gap.
  Bucket keys use the qualified market request when available, including for feeds
  with sparse symbol metadata. Retired listeners cannot update the bucket (TEAL-859).
- Native history per request is capped at `MAX_RESAMPLED_BASE_BARS` by range as well
  as `countBack` (aligned forward to a bucket open): the Tealstreet datafeed pages by
  from/to and ignores countBack. A capped window with no bars walks back (in a loop,
  not recursion) through the rest of the requested range before reporting no history.
- The newest `MAX_HELD_BUCKETS` buckets keep base bars by open time and recompute
  candles from them. This lets a reset reload that lands after live rollovers repair
  the older candle it ends on (TEAL-863). A superseded response for the same bucket leaves its state alone. A newer
  response replaces the bars at its own timestamps unless the held copy has more
  volume. Live bars that REST has yet to catch up with stay in the returned candle.
  One reset per subscription covers both missed bars and feed resets. A window
  answered twice is reported once.

Native (`ChartWidgetCore`) still offers native resolutions only.

## `intervalToMs`: uppercase `M` is months

`utils/intervalMs.ts` reads TradingView resolutions. An UPPERCASE `M` (`1M`,
`3M`, `M`) is MONTHS and a lowercase `m` is minutes, so the month check runs on
the raw string before the case-insensitive unit switch. It used to read `1M` as
one minute, so a monthly chart's first fetch (`now - INITIAL_BAR_COUNT *
intervalToMs(interval)`) reached back a few hours and loaded empty. The month
is a nominal 30 days for DURATION math only (fetch ranges, viewport, gap
timeouts); `normalizeDatafeedBars` never re-buckets bars of a day or longer, so
calendar-month bar times are kept as the venue sends them.
Native intervals use `barCloseTimeMs` for close times. It adds whole calendar
months for monthly bars and a fixed duration for weekly and shorter bars.

Native v102's extend.both arrow-both line keeps heads on the supplied endpoints.
The shared painter extends its shaft independently. Other captured lines/boxes
cover the four extension modes; universal arrow metrics remain held.

Native v102 arrow-both heads are open stroked chevrons with a continuing shaft
and empty interior. The shared line/polyline head primitive uses its width/color;
only the captured v6 line earns native topology credit, with metrics held.

V103 visible-gap PNG/map locks bind finite linebr/areabr holes and marker offset
displacement in v5/v6, plus the v6 dashed-with-break stroke class. Keep the
continuous line/area controls separate. CSV screen alignment does not shift the
engine source arrays; painters apply offset once. Exact step turn placement,
native raster metrics and dash periods remain held despite readable lanes.

Native v103 table plates retain B/C after destination replacement and show zero
cell dimensions auto-size like omitted dimensions. Original PNG/map controls
bound these alternatives; resolved fonts, exact metrics and stopped v5 stay held.

V103 v5 extension/stroke rows bind each line and box to its own lane through both
painters. Separate v5/v6 retained-linefill PNGs witness a single blue current band,
an empty old band and deleted right fill with positive parent/left-fill controls.
Each retained fill boundary follows both parent segments and connects their
corresponding left/right endpoints; equal bounds alone cannot witness a filled band.
Frozen windows and original PNG hashes bound these classes; raster metrics stay held.

Drawing paint traces retain text alignment and baseline at fillText, including
save/restore. Copy appearance checks bind those fields to each object's column;
text coordinates alone do not establish centered ink.
Copy and constructor captions compare their recorded font recipes at their own
positions. Line dashes bind each copy to its constructor and distinguish long
dashes from the dotted source without certifying native font sizes or dash periods.

V103 copy appearance locks compare full source/copy/constructor RGBA patches at
independent anchors through web and native painters in one viewport. Local
copy/control equality includes executing opacity and body extents; native
absolute glyph, alpha, DPI and raster metrics remain held.

V103 copy/control equality also requires an independent primitive appearance
reference for each object, including body, border and caption ink. Original PNG
component colors, areas and bounds bind the native facts; local normal-font
metrics instantiate those recipes without claiming native font/DPI equivalence.

V103 styles bind closed dashed triangles, fillgaps, plot controls and markers to
native PNGs. Both polyline versions witness open endpoint chevrons. Relative
plotarrow heights are supported; direction and universal raster metrics stay held.
Style locks bind each CSV bar/value or drawing footprint, rejecting palette-preserving
style/position swaps without claiming hidden creation order for disjoint subjects.

V104's isolated v6 blue dashed lanes at widths1/4/8 have proportional painted
periods in their original PNG. Pine drawing and plot painters scale each own
stroke recipe by its width, including native Skia effects and serialized drawing
worklets. Dotted styles, boxes, polylines, plots and hlines extend the shared rule
by inference, with separate regression gates; this capture credits only v6 lines.
Exact native pixel periods, phase resets, clipping and universal dash ratios stay held.

V104 v5 wrap/alignment locks bind each of three boxes to its source position,
complete caption and independently painted local raster. Whole-word wrap counts
use active font measurements; native glyph metrics remain unobserved.

V104 v5 vertical alignment binds complete EDGE ink to left/top, middle/center
and right/bottom equal-height boxes. Compare complete per-object local rasters
under system and DejaVu-only fonts; exact native font/padding metrics stay held.

V104 v6 plotarrow sign-direction is bound to its own closed CSV signs and PNG
tip narrowing, shoulders and shaft through web and native painters. Use separate
plotarrow glyphs; plotshape arrows retain their existing marker geometry. The older
v103 sign-direction facet and universal native raster metrics remain held.

Live bar gaps repair history without replacing the live subscription. One read is
in flight per widget; stale or failed history retries after 5 s, doubling to 60 s
until history advances through the gap. Live ticks survive a late history response;
symbol/interval/reset transitions and removal retire the repair and its timer.
Hosts may observe `onDatafeedRecovery` decisions without enabling debug logging.


## Off-range stops: edge markers and the position chip (TEAL-632)

A stop far from the price draws nowhere on the plot, so a protected position read as unprotected
(Auto SL 97% away, and the position line showed only its add-SL button). Two host-driven,
Tealchart-only extensions answer it; TradingView adapters lack both, so hosts call them with
optional chaining.

- **`setEdgeMarkerText(text)` on an order line.** While the line's price is outside the main pane,
  a pill with an arrow toward the price and the host's text is pinned to the top or bottom edge,
  right-aligned to the price axis. Markers at one edge stack nearest-price first. Geometry is shared
  (`utils/tradeLineEdgeMarker.ts`); web draws it in the main price-line label pass from
  `TealchartRenderPassOptions.tradeLineEdgeMarkers`, native records it per scene line and
  `paintNativeTradeLines` places it per frame. A dragged line, an in-range line and a collapsed main
  pane draw none. Markers are display-only and take no input, so both platforms draw them beneath the
  trade labels: drawn on top, a pill hid a label's buttons while a tap there still pressed them.
- **`setStopLossText(text)` on a position line** adds a label segment in the SL button's colours
  after PnL, so the line names its stop on both platforms (`resolvePositionTradeLineLabel`). The SL
  drag button stays.

Both setters go through `notifyChange`; neither field is in `DIRECT_LINE_KEYS`, because both move
geometry.

## Plot input layers: one stack, web and native (TEAL-531, TEAL-667)

**`PLOT_INPUT_LAYERS.md` is the one place plot input order is defined.** Read it before changing any
tap, click, hit test or layer rule. It replaces the per-case rules of #1639, #1644 and #1645: a
tap is resolved once, top down, by `resolvePlotTap` in `interaction/plotInputLayers.ts`, and only
the resolved target's handler runs. The stack, top first, is: an armed drawing tool, then trade
labels and tags, then drawings, then candles, then the canvas. Line bodies claim no taps. Raised
candles (`tradeLinesInFront` false) sit above the labels and drawings. Each platform supplies only
its geometry; `plotInputLayers.parity.test.ts` runs one fixture table through both entry points.

Paint follows the same order. Web paints raised candles on a foreground series canvas; native moves
candle paint above the trade layer (`createNativeRaisedSeriesClip`, bounded at the plot like the
candle hit test). Both omit the original candle paint while raised, and keep volume below.

The editable TP/SL band is the one draggable line body:

- **Native:** its drag records the band at touch-down (`touchLineDragKey`) and claims it by that
  identity when the pan activates. The pan restarts its translation there, so re-hit-testing the
  activation point could land on a neighbouring line.
- **Native, shared lift:** the canvas tap records the band it went down on (`tradeLineTapBand`).
  Past the band's commit distance, or committed and still previewing, the lift belongs to the drag.
  Short of it, the tap retires the drag and acts alone. The drag records the touch sequence it began
  under (`activeTouchSequence`), so a preview left by an earlier touch never takes a new tap's lift.
- **Web:** the band is `tealchartDragOnly`. `EventManager` blocks a pan from it and runs its release
  as a plot tap only if the press never travelled `BRACKET_LINE_DRAG_DISTANCE` (3 px), where Konva
  starts the band's drag.
  Until then `isDragging()` is false, so `PriceLineManager` itself holds rebuilds from the press to
  the release (`beginBracketPress`): one tick's rebuild would destroy the band Konva is about to drag.
  Never rebuild while the band's drag is active, whatever ended the press: destroying a dragging node
  fires `dragend`, which commits a price the user has not released.

Drag starts go through `resolvePlotDragStart` (TEAL-690): drawing tool, labels, the TP/SL band,
drawings, else pan. A native drawing-edit drag yields to a label or band under it, a web press on a
label Konva does not drag holds the press instead of panning, and DOM chrome over the plot carries
`CHART_CHROME_ATTR` so `EventManager` ignores presses on it. The reset button is revealed by hover
geometry, never by an element over the plot.

## Fib retracement and position levels

A **fib retracement** is measured back from the end of the move, as in TradingView: 0 at the second
anchor, 1 at the first, and 1.618 past the first. Web paint, hit testing and native share
`resolveFibRetracementFromAnchors`. The stored anchors carry no direction flag, so a drawing saved before
this rule reads the new way too: 0 and 1 swap lines, so do 0.382 and 0.618, 0.5 stays, and 0.236, 0.786,
1.618 and 2.618 move. Fib extension (0 at the first anchor, 1 at the second) and trend-based extension
project forwards.

A **long or short position** takes the more profitable level as its target and the other as its stop, not the
click order (`orderUserDrawingPositionLevels`), on every paint: the stored anchors are never reordered. With
both levels on one side of the entry there is no valid plan: the wrong one reads "Invalid target" or "Invalid
stop" (compact too), R:R reads `--`, and a target that loses is painted red. While placing, the last level
waits on the entry until the pointer crosses it, so a placement under way never reads as invalid; a click on
the wrong side still places it there. Native does not draw position tools.

## Web ruler and drawing rail state (TEAL-855)

`TealchartWidgetUI` re-renders the top bar and rail only when `getUserDrawingToolbarStateKey` changes,
so every field a rail button shows must be in that key (`measureMode` was missing: the ruler never
looked pressed), and rail click handlers read `this.options.userDrawingState` at click time rather
than the render's `state`. Measure mode is an armed tool in the plot stack (`isPlotDrawingInputArmed`
in `ChartCore`). A drag measures and a release leaves the measurement `finished` on screen; a click
starts one, hover (`onPlotHover`, unsnapped) moves its end, a second click finishes it, and a further
click or Escape leaves measure mode (`tapUserDrawingMeasure`, keyboard `exitMeasure`). `ChartCore`
keeps its drag-local `userDrawingMeasureLastPoint` until the state has no measure: clearing it on every
state push froze a drag measurement at its first move. A release applies its own point when the last move
is still waiting for its frame (`applyQueuedDrawingDragAt`, mouse, pen and touch), or the measurement froze
one move behind. Selecting any tool, the Cursor included, leaves measure mode; reselecting the armed tool
keeps its selection. While measuring only the ruler reads pressed, on the rail and the favourites bar. The
measure, price range and date-and-price range labels are signed from the first anchor to the second, bar
count included (100 -> 90 reads `-10.00 (-10.00%)`), as in TradingView. The bar count is shared, so a
standalone Date Range or Info Line drawn right to left also reads `-3 bars`. A zero or negative base
(indicator panes) shows no percent: -10 -> -20 is not +100%. Hover moves skip an unchanged point and the
layout comparison (`updateMeasure` is never saved). Native has no ruler. `TealchartWidget.measureTool.test.ts`
drives the real widget, rail and `EventManager`.

## Shared chart sessions: the wire contract (`collab/protocol.ts`)

Several people draw on one chart. `collab/protocol.ts` holds version 1 of the messages, their validators and
`applyChange`, the room's rules. The chart and the room server both run this file, so it imports only
`drawings/types.ts`, `roomMemory.ts` and `sharedIndicators.ts` and uses no DOM, React or Node API. Import it as `@tealstreet/tealchart/collab/protocol`.
The host supplies a `SharedSessionTransport`; the library opens no socket and sees no credential.

- Every object has a closed field list. A new field, drawing kind or style key is a wire change: older
  clients refuse it, so it needs a new `SHARED_SESSION_VERSION`. A new `UserDrawingKind` does not compile
  until `DRAWING_SHAPES` lists it, and a new style key until `STYLE_OPTIONAL` does.
- Only the kinds in `DRAWING_SHAPES` are shared. The protocol cannot tell who made a
  drawing, so whatever sends one must send the user's own drawings only, never a host's trade or alert lines.
- Colors are plain color values, so showing a drawing never loads anything from an address. Images are not shared in
  this version: they stay on their owner's chart.
- **Indicators are version 1 plus an ability.** A client says `can: ['indicators']` in its `hello`, and the
  server remembers that per connection. Anything for a connection without it goes through `withoutIndicators`, which
  leaves the words such a page knows. A change of indicators only still moves its `seq`, as deletes of ids it never had.
  A server from before this refuses `can`, so servers go first. `olderPage.test.ts` runs the session as it was then
  (`test/fixtures/sharedSessionBeforeIndicators.js`, never to be updated) against a room with indicators.
- An indicator's code has no field. A built-in goes by its id, a listed one by the id and name of its public listing, and
  any other only as `private`. Settings go along for a built-in only, and the room keeps of them just what that built-in has
  (`sharedIndicators.ts`), so they cannot carry text. One that is not a script has to say `showsAccount: false`, or it is refused.
- Drawings and indicators share one set of ids, and the same rules for `rev`, `restore`, `gone` and `idTaken`. A drawing
  whose pane is gone stays in the room. The chart does not draw it until the pane is back.
- The limits apply on both sides. A client ends the session on a message that fails its check, on more than a room may
  hold (`overLimit`) and on a `memberId` the room did not introduce. A preview is at most 16 KB.
- A drawing's `rev` is the `seq` of the change that last wrote it. The last change wins, whatever its `baseRev`.
  `baseRev` 0 only creates, and only under an id nobody used before (`idTaken`). An edit of a drawing the room does not
  have is refused as `gone`, unless it has `restore`. The room applies all of a change or none of it.
- A change belongs to the person who made it: the room remembers it under their `memberId` and its `opId`, so a
  `memberId` must survive a reconnect. One that is sent again is confirmed, not applied. Each person's changes are
  remembered separately, the last 500 of each, and so are their last 2,000 deletes. The whole room remembers at most
  5,000 changes and 20,000 deletes: people who left (`noteSharedPresence`) lose their oldest first, then whoever has the most.
  Everyone's newest change always stays, so one that was waiting for its answer is still recognised when they reconnect.
- What a full room forgets follows from its entries and from who is there, never from who came first to some number. So a
  room read back from storage forgets the same as one that kept running. `roomMemory.test.ts` compares the two.
- That memory (`roomMemory.ts`) is never copied or walked by `applyChange`, so an old room costs no more than a new one.
  Keep it so. An older state stays readable, but it is rebuilt once, so a server should only go on from the newest.
- `visible` is part of a drawing, so hiding a shared drawing hides it for everybody, as moving it does. Undo brings it back.
- A change that alters nothing takes no `seq`, is confirmed to its author only and is not remembered.
- A confirmation without content never moves a copy's `seq`. One that is ahead of the copy is a gap.
- `applyChange` is the room's side and `applyToSharedCopy` the client's; no one else writes either. On a `gap` the
  client sends `hello` with `lastSeq` on the same connection, and the room answers with a `welcome`.
- `canSendSharedMessage` says which role may send what, for both sides. The server enforces the rates; `applyChange` has no clock.
- `z` orders drawings back to front, equal keys by drawing id. `assignOrderKeys` turns a chart's order into the fewest
  new keys, and gives neighbours new ones where a gap got too tight.
- The 64 KB limit is for client messages. A `welcome` holds the whole room and can be larger.

## Shared chart sessions: the chart's side (`collab/SharedDrawingSession.ts`)

`startSharedSession(options)` on the web widget and on the native chart's handle joins a session and returns it.
One class serves both; each platform supplies a `SharedDrawingChart`. The session compares the chart's drawings with
what it last put there, by reference, after every change. It never reads commands or their affected ids.

- **The room's drawings replace the user's own on the chart, not in the layout.** Saving, market maps and dirtiness
  read `_getOwnUserDrawingState` (web) or `ownUserDrawingState` (native). Anything that replaces a market's drawings
  runs inside `runWithOwnDrawings`; without it, a layout load would delete everyone's work. A host that saves from
  `onUserDrawingStateChange` gets the room's drawings, so it must use `exportUserDrawingStateForLayout`.
- Images and other new ones the protocol refuses stay on this chart and in its own layout, for every role, and so do
  drawings on indicator panes while indicators are not shared. `notShared` tells the host. `shareOwnDrawings` also leaves
  out hidden drawings and indicators.
- **Indicators** are shared when the host passes `indicators` and the room can. Inside the session one is an
  `IndicatorItem` in the same queue, history and rules as a drawing, so nothing about sending, undo or `gone` is written
  twice. The last change of an indicator wins whole. What the chart reports is compared by value, as native hands out new
  objects each time; a chart reports what it was given too, and that must come out as no change.
- The room's indicators replace the user's own on the chart, never in the layout: saving reads `ownIndicators`, and a
  layout loaded meanwhile goes through `replaceOwnIndicators`. One that shows the account stays on this chart.
- **What is not built in says nothing about itself** (`chartIndicators.ts`). Its id starts with that of its catalog, so a
  room gets a short hash of it, in pane ids too, and its owner's chart finds it again by the same hash. Its settings stay
  in `_instances` on this chart, and a change of them is neither sent nor undone. Others get a placeholder with `sharedNotice`,
  which opens its pane, runs nothing, and says why in the legend (`indicators/sharedNotice.ts`).
- Each platform changes single running indicators (web `_showSharedIndicators`, native `nativeSharedIndicators.ts`): a new
  setting never starts a script again, except going back to a default. A script that was loading is brought up to date after.
- "Save a copy" is `copySharedChart` and `TealchartApi.addSavedIndicators`: new ids, and nothing that was not drawn.
- **A session never changes what somebody had saved.** At its end `splitSharedChart` gives an owner what to add at once
  (`kept`: drawn by them in this session, changed by nobody else, on a pane their chart has) and what to ask about (`offered`,
  all the rest as a copy). The room stores who changed a drawing last, not who made it, so `isOwnWork` goes by what this
  session saw. After a reload it knows of none, and they are all offered. A host must read both before it calls `leave()`.
- `changedByOther` tells the host when someone else changed or deleted a drawing the user made in this session or has
  selected, and who. One event covers all of one change.
- A viewer's change of a shared drawing is undone. That, and a refused command (`reportViewOnly`), reach the host as
  `rejected` with `readOnly`.
- Other members' drags are drawn at most once per frame (`_drawPreviews`), which swaps those drawings only.
- **A held drawing** (an edit drag, or a web label without its text) is not sent until it is let go. Others see
  a drag as a preview. Its end is merged field by field onto the newest version (`mergeDrawingEdit`). If someone
  deletes it meanwhile, the drag ends. A drag cut short (window blur, Escape, `touchcancel`) must let go too, through
  `onUserDrawingEditEnd`: the drawing stays where it was, and everyone gets that place.
- **One change is in flight at a time.** A change sent again could otherwise land on top of a later one. Without an
  answer in 10 s, or when a `seq` is skipped, the session says `hello` again on the same connection and gets
  the whole room. A `rateLimited` change is tried again. After `gone` the rest of the change goes as a new one, and
  after `idTaken` its new drawings get new ids. Any other rejection is dropped and reported.
- An own change gets its `opId` and `baseRev`s when it is first sent, by when the room has numbered the changes before
  it. From then on it is sent again as it was.
- **A viewer's chart is view-only** (`drawings/viewOnly.ts`), also from the moment a role changes. A viewer can draw
  nothing, private drawings included: those stay in sight as they were and can be edited again after the session or as an
  editor. The tool, selection and drawing panels are put away, a drag ends and its drawing goes back, the tool rail is
  hidden, and presses go through the drawings to the chart. Every command that could change a drawing is refused where
  commands are dispatched, so a new control needs no check of its own. A drawing changed in any other way is put back.
- **`seen` and the ping.** `seen` tells the server how many characters this connection has read, after every `welcome` and at
  most once a second while messages come. `SHARED_PING` goes out every 30 s as plain text, so a transport must send what
  `encodeSharedClientMessage` returns and hand over texts as received, `SHARED_PONG` too. When nothing at all comes for 10 s
  after a ping, the host gets `unresponsive` and should reconnect. The session itself changes nothing.
- **A rebuilt chart loses no edits.** `ended` hands the host the unconfirmed ones (`unsent`), in order and with their
  `opId`s, and the next session of the same person takes them as `unsentEdits`. One that was already sent goes again exactly as
  it was, so the room applies it once. They pass the same checks as any edit. An edit of a drawing someone deleted
  meanwhile is left out and reported as `editSkipped`, in every session.
- Another market ends the session. Nothing the chart does may let it follow the chart to a new market.
- **Undo and redo in a session are the session's own** (`undo`, `redo`), as the chart's snapshots hold the whole
  chart and would erase other people's work. One history holds all the user does, shared and private, in order. A step is
  one thing they did, such as a whole drag, and undo always takes the last one. A private part is taken back on this chart only.
- A step's shared part is taken back only while its drawings are still as the step left them. Otherwise nothing
  happens but an `undoSkipped`, which names the drawings and who changed them, and the next undo takes the step before. Another member's reorder alone does not count. When
  two people delete one drawing, only the one whose delete the room applied can bring it back (`_gone`). The one case
  the room cannot tell apart is a delete that was on its way when the connection broke: it counts as the user's own.
- The chart's own history restarts empty after a session.
- A web duplicate drag begins inside `runBeforeDrag`, so the copy is sent once, where it is dropped, as one step.
- Native ignores the `userDrawingState` prop during a session, as a host that echoes state can be a change behind. Its
  handle has the web widget's `getUserDrawingState` and `setUserDrawingState` for a host that edits on purpose.

`SharedDrawingSession.test.ts` drives several charts through random work, delays, duplicates and broken
connections against `test/fakeSharedRoom.ts`, and expects every chart to end the same as the room.
