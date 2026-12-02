# Chart loader (TEAL-78)

One loading placeholder for every tealchart host: nine monochrome candles
drawing in left to right, with no axes or grid lines, in the chart's own text
tokens. The view box fits the candles, so they sit centred in the host. Candles use `tertiaryTextColor`, never buy/sell
colours, so it reads as a neutral loader in light and dark themes. `tealchartLoaderModel.ts` owns the geometry, colours, clock and
show/hide rule; `TealchartLoader` (web, SVG + CSS) and `NativeTealchartLoader`
(React Native views + `Animated`) only paint it. Change the look in the model so
the two cannot drift.

- **Centred on the empty canvas, not the host box.** While loading, the canvas
  is blank: the price-axis lane has no labels or border, but the top bar, an
  expanded tool rail and the time axis still draw. The model's
  `resolveTealchartWebLoaderInsets` (web assumes the default top bar and expanded
  rail unless the host passes `showTopBar` / `showLeftToolRail` false) and `resolveNativeTealchartLoaderRect`
  give that box. Stopping at the price axis put the candles half an axis left.
- **It gates nothing.** Both painters are overlays with no pointer events. A host
  decides when to show one; neither delays a widget, a datafeed call or a frame.
- **Bars always win** (`resolveTealchartLoaderPhase`). The native chart shows it
  only while it has nothing to draw: first load, or another market's bars
  cleared away (AGT-127). A held same-market snapshot keeps drawing instead.
  A failed load with no bars shows the error text in the loader's place.
- **Reduced motion shows the candles still.** Web uses the
  `prefers-reduced-motion` media query; native follows `AccessibilityInfo`
  live and draws no candle until the OS has answered, so a reduced-motion user
  never sees a first animated frame.
- **Native animates on the native driver**: one looped value per loader, read by
  every candle through `interpolate`. Every candle's keyframes fit inside one
  cycle, which is what lets one linear loop drive them without wrapping.
- **Web's light entry is `@tealstreet/tealchart/loader`**, so a host can show the
  loader before the chart bundle (and Konva) has loaded. Native hosts import
  `NativeTealchartLoader` from `@tealstreet/tealchart/native`.
- Hosts still need their own adoption: the web app's `TealchartDirectWeb` overlay
  and the mobile app's `ChartEmptyState` render their own placeholders until they
  switch to these components.
