/* eslint-disable */
// The shared session as pages ran it before indicators were shared, at f1be2277e. Do not edit or update it: pages that
// are still open behave like this. Made with `esbuild collab/SharedDrawingSession.ts --bundle --format=esm --target=es2022`.
// packages/tealchart/src/drawings/drawingId.ts
var createUserDrawingId = () => `drawing_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

// packages/tealchart/src/drawings/types.ts
var USER_DRAWING_ICON_NAMES = ["star", "circle", "square", "triangle", "flag", "arrowUp", "arrowDown"];
var USER_DRAWING_TREND_LINE_EXTENDS = ["none", "left", "right", "both"];
var MAX_USER_DRAWING_TABLE_ROWS = 12;
var MAX_USER_DRAWING_TABLE_COLUMNS = 8;
var DEFAULT_USER_DRAWING_STYLE = {
  lineColor: "#f5c542",
  lineWidth: 1,
  lineStyle: "solid",
  opacity: 1,
  lineVisible: true,
  fillVisible: true,
  fillColor: "rgba(245, 197, 66, 0.12)",
  fillOpacity: 1,
  textColor: "#f5c542",
  fontSize: 12
};
var DEFAULT_USER_DRAWING_PATH_STYLE = {
  ...DEFAULT_USER_DRAWING_STYLE,
  lineWidth: 2
};
var DEFAULT_USER_DRAWING_BRUSH_STYLE = {
  ...DEFAULT_USER_DRAWING_STYLE,
  lineWidth: 4
};
var DEFAULT_USER_DRAWING_HIGHLIGHTER_STYLE = {
  ...DEFAULT_USER_DRAWING_STYLE,
  lineWidth: 8,
  opacity: 0.35
};
var USER_DRAWING_FONT_SIZES = [8, 10, 12, 14, 16, 20, 24, 28, 32, 40];
var USER_DRAWING_FONT_FAMILIES = ["sans-serif", "serif", "monospace"];
var USER_DRAWING_FONT_WEIGHTS = ["normal", "bold"];
var USER_DRAWING_FONT_STYLES = ["normal", "italic"];
var USER_DRAWING_TEXT_MAX_WIDTHS = [120, 180, 240, 320, 480];
var DEFAULT_USER_DRAWING_MEASUREMENT_LABEL_POSITION = "center";
var USER_DRAWING_MEASUREMENT_LABEL_POSITIONS = ["center", "top", "bottom"];
var DEFAULT_USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENT = "center";
var USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENTS = ["left", "center", "right"];
var DEFAULT_USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENT = "center";
var USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENTS = ["left", "center", "right"];
var DEFAULT_USER_DRAWING_BARS_PATTERN_DISPLAY_MODE = "candles";
var USER_DRAWING_BARS_PATTERN_DISPLAY_MODES = ["candles", "line"];
var DEFAULT_USER_DRAWING_RISK_REWARD_STATS_MODE = "full";
var USER_DRAWING_RISK_REWARD_STATS_MODES = ["full", "compact"];
var DEFAULT_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT = 12;
var MIN_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT = 2;
var MAX_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT = 200;
var USER_DRAWING_VOLUME_PROFILE_ROW_COUNTS = [12, 24, 48];
var DEFAULT_USER_DRAWING_VOLUME_PROFILE_VALUE_AREA_RATIO = 0.7;
var USER_DRAWING_VOLUME_PROFILE_VALUE_AREA_RATIOS = [0.5, 0.7, 0.8];
var DEFAULT_USER_DRAWING_VOLUME_PROFILE_WIDTH_RATIO = 1;
var USER_DRAWING_VOLUME_PROFILE_WIDTH_RATIOS = [0.25, 0.5, 1];
var USER_DRAWING_OPACITIES = [1, 0.75, 0.5, 0.25, 0.1];
function normalizeUserDrawingFontSize(fontSize) {
  return USER_DRAWING_FONT_SIZES.reduce(
    (nearest, candidate) => Math.abs(candidate - fontSize) < Math.abs(nearest - fontSize) ? candidate : nearest
  );
}
function normalizeUserDrawingFontFamily(fontFamily) {
  return USER_DRAWING_FONT_FAMILIES.includes(fontFamily) ? fontFamily : "sans-serif";
}
function normalizeUserDrawingFontWeight(fontWeight) {
  return USER_DRAWING_FONT_WEIGHTS.includes(fontWeight) ? fontWeight : "normal";
}
function normalizeUserDrawingFontStyle(fontStyle) {
  return USER_DRAWING_FONT_STYLES.includes(fontStyle) ? fontStyle : "normal";
}
function normalizeUserDrawingOpacity(opacity) {
  if (!Number.isFinite(opacity)) return 1;
  return Math.max(0, Math.min(1, opacity));
}
function normalizeUserDrawingTextMaxWidth(textMaxWidth) {
  if (!Number.isFinite(textMaxWidth)) return 180;
  return USER_DRAWING_TEXT_MAX_WIDTHS.reduce(
    (nearest, candidate) => Math.abs(candidate - textMaxWidth) < Math.abs(nearest - textMaxWidth) ? candidate : nearest
  );
}
function normalizeUserDrawingRiskRewardStatsMode(statsMode) {
  return USER_DRAWING_RISK_REWARD_STATS_MODES.includes(statsMode) ? statsMode : DEFAULT_USER_DRAWING_RISK_REWARD_STATS_MODE;
}
function normalizeUserDrawingMeasurementLabelPosition(position) {
  return USER_DRAWING_MEASUREMENT_LABEL_POSITIONS.includes(position) ? position : DEFAULT_USER_DRAWING_MEASUREMENT_LABEL_POSITION;
}
function normalizeUserDrawingMeasurementLabelAlignment(alignment) {
  return USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENTS.includes(alignment) ? alignment : DEFAULT_USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENT;
}
function normalizeUserDrawingRiskRewardLabelAlignment(alignment) {
  return USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENTS.includes(alignment) ? alignment : DEFAULT_USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENT;
}
function normalizeUserDrawingBarsPatternDisplayMode(displayMode) {
  return USER_DRAWING_BARS_PATTERN_DISPLAY_MODES.includes(displayMode) ? displayMode : DEFAULT_USER_DRAWING_BARS_PATTERN_DISPLAY_MODE;
}
function normalizeUserDrawingVolumeProfileRowCount(rowCount) {
  if (!Number.isFinite(rowCount)) return DEFAULT_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT;
  return Math.max(
    MIN_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT,
    Math.min(MAX_USER_DRAWING_VOLUME_PROFILE_ROW_COUNT, Math.round(rowCount))
  );
}
function normalizeUserDrawingVolumeProfileValueAreaRatio(valueAreaRatio) {
  if (!Number.isFinite(valueAreaRatio)) return DEFAULT_USER_DRAWING_VOLUME_PROFILE_VALUE_AREA_RATIO;
  return Math.max(0, Math.min(1, valueAreaRatio));
}
function normalizeUserDrawingVolumeProfileWidthRatio(widthRatio) {
  if (!Number.isFinite(widthRatio)) return DEFAULT_USER_DRAWING_VOLUME_PROFILE_WIDTH_RATIO;
  return Math.max(0.05, Math.min(1, widthRatio));
}
function normalizeUserDrawingStyle(style) {
  const fontSize = style.fontSize === void 0 ? void 0 : normalizeUserDrawingFontSize(style.fontSize);
  const fontFamily = style.fontFamily === void 0 ? void 0 : normalizeUserDrawingFontFamily(style.fontFamily);
  const fontWeight = style.fontWeight === void 0 ? void 0 : normalizeUserDrawingFontWeight(style.fontWeight);
  const fontStyle = style.fontStyle === void 0 ? void 0 : normalizeUserDrawingFontStyle(style.fontStyle);
  const opacity = style.opacity === void 0 ? void 0 : normalizeUserDrawingOpacity(style.opacity);
  const fillOpacity = style.fillOpacity === void 0 ? void 0 : normalizeUserDrawingOpacity(style.fillOpacity);
  const textMaxWidth = style.textMaxWidth === void 0 ? void 0 : normalizeUserDrawingTextMaxWidth(style.textMaxWidth);
  const measurementLabelAlignment = style.measurementLabelAlignment === void 0 ? void 0 : normalizeUserDrawingMeasurementLabelAlignment(style.measurementLabelAlignment);
  const measurementLabelPosition = style.measurementLabelPosition === void 0 ? void 0 : normalizeUserDrawingMeasurementLabelPosition(style.measurementLabelPosition);
  const riskRewardLabelAlignment = style.riskRewardLabelAlignment === void 0 ? void 0 : normalizeUserDrawingRiskRewardLabelAlignment(style.riskRewardLabelAlignment);
  const barsPatternDisplayMode = style.barsPatternDisplayMode === void 0 ? void 0 : normalizeUserDrawingBarsPatternDisplayMode(style.barsPatternDisplayMode);
  const riskRewardStatsMode = style.riskRewardStatsMode === void 0 ? void 0 : normalizeUserDrawingRiskRewardStatsMode(style.riskRewardStatsMode);
  const volumeProfileRowCount = style.volumeProfileRowCount === void 0 ? void 0 : normalizeUserDrawingVolumeProfileRowCount(style.volumeProfileRowCount);
  const volumeProfileValueAreaRatio = style.volumeProfileValueAreaRatio === void 0 ? void 0 : normalizeUserDrawingVolumeProfileValueAreaRatio(style.volumeProfileValueAreaRatio);
  const volumeProfileWidthRatio = style.volumeProfileWidthRatio === void 0 ? void 0 : normalizeUserDrawingVolumeProfileWidthRatio(style.volumeProfileWidthRatio);
  if (fontSize === style.fontSize && fontFamily === style.fontFamily && fontWeight === style.fontWeight && fontStyle === style.fontStyle && opacity === style.opacity && fillOpacity === style.fillOpacity && textMaxWidth === style.textMaxWidth && measurementLabelAlignment === style.measurementLabelAlignment && measurementLabelPosition === style.measurementLabelPosition && riskRewardLabelAlignment === style.riskRewardLabelAlignment && barsPatternDisplayMode === style.barsPatternDisplayMode && riskRewardStatsMode === style.riskRewardStatsMode && volumeProfileRowCount === style.volumeProfileRowCount && volumeProfileValueAreaRatio === style.volumeProfileValueAreaRatio && volumeProfileWidthRatio === style.volumeProfileWidthRatio) {
    return style;
  }
  return {
    ...style,
    ...fontSize === void 0 ? {} : { fontSize },
    ...fontFamily === void 0 ? {} : { fontFamily },
    ...fontWeight === void 0 ? {} : { fontWeight },
    ...fontStyle === void 0 ? {} : { fontStyle },
    ...opacity === void 0 ? {} : { opacity },
    ...fillOpacity === void 0 ? {} : { fillOpacity },
    ...textMaxWidth === void 0 ? {} : { textMaxWidth },
    ...measurementLabelAlignment === void 0 ? {} : { measurementLabelAlignment },
    ...measurementLabelPosition === void 0 ? {} : { measurementLabelPosition },
    ...riskRewardLabelAlignment === void 0 ? {} : { riskRewardLabelAlignment },
    ...barsPatternDisplayMode === void 0 ? {} : { barsPatternDisplayMode },
    ...riskRewardStatsMode === void 0 ? {} : { riskRewardStatsMode },
    ...volumeProfileRowCount === void 0 ? {} : { volumeProfileRowCount },
    ...volumeProfileValueAreaRatio === void 0 ? {} : { volumeProfileValueAreaRatio },
    ...volumeProfileWidthRatio === void 0 ? {} : { volumeProfileWidthRatio }
  };
}
function getRequiredAnchorCount(tool) {
  switch (tool) {
    case "trendLine":
    case "trendAngle":
    case "extendedLine":
    case "infoLine":
    case "arrowLine":
    case "arrowMarker":
    case "ray":
    case "rectangle":
    case "image":
    case "circle":
    case "ellipse":
    case "priceRange":
    case "dateRange":
    case "datePriceRange":
    case "forecast":
    case "fibRetracement":
    case "fibExtension":
    case "fibFan":
    case "fibSpeedResistanceFan":
    case "fibArcs":
    case "fibSpeedResistanceArcs":
    case "fibCircles":
    case "fibSpiral":
    case "gannFan":
    case "gannBox":
    case "gannSquare":
    case "gannSquareFixed":
    case "fibTimeZone":
    case "cyclicLines":
    case "timeCycles":
    case "sineLine":
    case "callout":
    case "priceNote":
    case "fixedRangeVolumeProfile":
      return 2;
    case "triangle":
    case "curve":
    case "arc":
    case "polyline":
    case "fibWedge":
    case "fibChannel":
    case "trendBasedFibExtension":
    case "trendBasedFibTime":
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork":
    case "pitchfan":
    case "rotatedRectangle":
    case "parallelChannel":
    case "regressionTrend":
    case "flatTopBottom":
    case "projection":
    case "sector":
    case "longPosition":
    case "shortPosition":
    case "barsPattern":
    case "elliottCorrectiveWave":
    case "elliottDoubleComboWave":
    case "path":
    case "brush":
    case "highlighter":
      return 3;
    case "doubleCurve":
    case "disjointChannel":
    case "trianglePattern":
    case "abcdPattern":
      return 4;
    case "threeDrivesPattern":
    case "headShouldersPattern":
    case "elliottImpulseWave":
    case "elliottTripleComboWave":
    case "elliottTriangleWave":
    case "xabcdPattern":
    case "cypherPattern":
      return 5;
    case "horizontalLine":
    case "verticalLine":
    case "arrowMarkLeft":
    case "arrowMarkRight":
    case "arrowMarkUp":
    case "arrowMarkDown":
    case "horizontalRay":
    case "crossLine":
    case "note":
    case "comment":
    case "anchoredText":
    case "anchoredNote":
    case "priceLabel":
    case "pin":
    case "icon":
    case "flagMark":
    case "emoji":
    case "sticker":
    case "balloon":
    case "signpost":
    case "table":
    case "textLabel":
    case "anchoredVwap":
    case "anchoredVolumeProfile":
      return 1;
    case "select":
      return 0;
  }
}

// packages/tealchart/src/drawings/dateRange.ts
var SECOND = 1e3;
var MINUTE = 60 * SECOND;
var HOUR = 60 * MINUTE;
var DAY = 24 * HOUR;

// packages/tealchart/src/state/chartState.ts
import { atom, computed, map } from "nanostores";

// packages/tealchart/src/utils/priceFormatters.ts
var highPriceFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
});
var standardPriceFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
var smallPriceFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 6
});

// packages/tealchart/src/state/chartState.ts
var AVAILABLE_TIMEFRAMES = [
  { value: "1S", label: "1 second", shortLabel: "1s", group: "seconds" },
  { value: "5S", label: "5 seconds", shortLabel: "5s", group: "seconds" },
  { value: "15S", label: "15 seconds", shortLabel: "15s", group: "seconds" },
  { value: "30S", label: "30 seconds", shortLabel: "30s", group: "seconds" },
  { value: "1", label: "1 minute", shortLabel: "1m", group: "minutes", defaultFavorite: true },
  { value: "3", label: "3 minutes", shortLabel: "3m", group: "minutes", defaultFavorite: true },
  { value: "5", label: "5 minutes", shortLabel: "5m", group: "minutes", defaultFavorite: true },
  { value: "15", label: "15 minutes", shortLabel: "15m", group: "minutes", defaultFavorite: true },
  { value: "30", label: "30 minutes", shortLabel: "30m", group: "minutes", defaultFavorite: true },
  { value: "60", label: "1 hour", shortLabel: "1h", group: "hours", defaultFavorite: true },
  { value: "120", label: "2 hours", shortLabel: "2h", group: "hours", defaultFavorite: true },
  { value: "240", label: "4 hours", shortLabel: "4h", group: "hours", defaultFavorite: true },
  { value: "360", label: "6 hours", shortLabel: "6h", group: "hours" },
  { value: "480", label: "8 hours", shortLabel: "8h", group: "hours" },
  { value: "720", label: "12 hours", shortLabel: "12h", group: "hours" },
  { value: "1D", label: "1 day", shortLabel: "1D", group: "days" },
  { value: "3D", label: "3 days", shortLabel: "3D", group: "days" },
  { value: "1W", label: "1 week", shortLabel: "1W", group: "days" },
  { value: "1M", label: "1 month", shortLabel: "1M", group: "days" }
];
var DEFAULT_FAVORITE_TIMEFRAME_VALUES = AVAILABLE_TIMEFRAMES.filter(
  (timeframe) => timeframe.defaultFavorite
).map((timeframe) => timeframe.value);

// packages/tealchart/src/drawings/coordinates.ts
var FIB_SPEED_RESISTANCE_FAN_LEVELS = [1 / 3, 2 / 3, 1];
var FIB_SPEED_RESISTANCE_ARC_LEVELS = [1 / 3, 2 / 3, 1];
var FIB_SPIRAL_TURNS = 4;
var FIB_SPIRAL_SEGMENTS_PER_TURN = 64;
var FIB_SPIRAL_STEPS = Array.from(
  { length: FIB_SPIRAL_TURNS * FIB_SPIRAL_SEGMENTS_PER_TURN + 1 },
  (_, index) => index / FIB_SPIRAL_SEGMENTS_PER_TURN * Math.PI * 2
);
var GANN_FAN_LEVELS = [
  { ratio: 0.125, label: "1/8" },
  { ratio: 0.25, label: "1/4" },
  { ratio: 1 / 3, label: "1/3" },
  { ratio: 0.5, label: "1/2" },
  { ratio: 1, label: "1/1" },
  { ratio: 2, label: "2/1" },
  { ratio: 3, label: "3/1" },
  { ratio: 4, label: "4/1" },
  { ratio: 8, label: "8/1" }
];
var GANN_BOX_LEVELS = [0, 0.125, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.875, 1];

// packages/tealchart/src/drawings/toolbar.ts
var USER_DRAWING_TOOL_DESCRIPTORS = [
  { tool: "select", icon: "\u2316", label: "Select" },
  { tool: "trendLine", icon: "\u2571", label: "Trend line" },
  { tool: "trendAngle", icon: "\u2220", label: "Trend angle" },
  { tool: "extendedLine", icon: "\u27F7", label: "Extended line" },
  { tool: "infoLine", icon: "i", label: "Info line" },
  { tool: "arrowLine", icon: "\u2197", label: "Arrow line" },
  { tool: "arrowMarker", icon: "\u27A4", label: "Arrow marker" },
  { tool: "arrowMarkLeft", icon: "\u2190", label: "Arrow mark left" },
  { tool: "arrowMarkRight", icon: "\u2192", label: "Arrow mark right" },
  { tool: "arrowMarkUp", icon: "\u2191", label: "Arrow mark up" },
  { tool: "arrowMarkDown", icon: "\u2193", label: "Arrow mark down" },
  { tool: "ray", icon: "\u2197", label: "Ray" },
  { tool: "horizontalRay", icon: "\u21A6", label: "Horizontal ray" },
  { tool: "crossLine", icon: "\u2295", label: "Cross line" },
  { tool: "horizontalLine", icon: "H", label: "Horizontal line" },
  { tool: "verticalLine", icon: "V", label: "Vertical line" },
  { tool: "rectangle", icon: "\u25A1", label: "Rectangle" },
  { tool: "circle", icon: "\u25CB", label: "Circle" },
  { tool: "ellipse", icon: "\u2B2D", label: "Ellipse" },
  { tool: "rotatedRectangle", icon: "\u25B1", label: "Rotated rectangle" },
  { tool: "priceRange", icon: "\u0394", label: "Price range" },
  { tool: "dateRange", icon: "\u2194", label: "Date range" },
  { tool: "datePriceRange", icon: "\u229E", label: "Date and price range" },
  { tool: "longPosition", icon: "L", label: "Long position" },
  { tool: "shortPosition", icon: "S", label: "Short position" },
  { tool: "forecast", icon: "\u2197", label: "Forecast" },
  { tool: "projection", icon: "\u2301", label: "Projection" },
  { tool: "sector", icon: "\u25D4", label: "Sector" },
  { tool: "barsPattern", icon: "\u25A5", label: "Bars pattern" },
  { tool: "trianglePattern", icon: "\u25B3", label: "Triangle pattern" },
  { tool: "abcdPattern", icon: "A", label: "ABCD pattern" },
  { tool: "xabcdPattern", icon: "X", label: "XABCD pattern" },
  { tool: "cypherPattern", icon: "Cy", label: "Cypher pattern" },
  { tool: "threeDrivesPattern", icon: "3", label: "Three drives pattern" },
  { tool: "headShouldersPattern", icon: "HS", label: "Head and shoulders pattern" },
  { tool: "elliottImpulseWave", icon: "123", label: "Elliott impulse wave" },
  { tool: "elliottCorrectiveWave", icon: "ABC", label: "Elliott corrective wave" },
  { tool: "elliottDoubleComboWave", icon: "WXY", label: "Elliott double combo wave" },
  { tool: "elliottTripleComboWave", icon: "WXYXZ", label: "Elliott triple combo wave" },
  { tool: "elliottTriangleWave", icon: "ABCDE", label: "Elliott triangle wave" },
  { tool: "anchoredVwap", icon: "\u223F", label: "Anchored VWAP" },
  { tool: "anchoredVolumeProfile", icon: "AVP", label: "Anchored volume profile" },
  { tool: "fixedRangeVolumeProfile", icon: "VP", label: "Fixed range volume profile" },
  { tool: "fibRetracement", icon: "F", label: "Fib retracement" },
  { tool: "fibExtension", icon: "E", label: "Fib extension" },
  { tool: "trendBasedFibExtension", icon: "TBE", label: "Trend-based fib extension" },
  { tool: "fibFan", icon: "F", label: "Fib fan" },
  { tool: "fibSpeedResistanceFan", icon: "S", label: "Fib speed resistance fan" },
  { tool: "fibArcs", icon: "A", label: "Fib arcs" },
  { tool: "fibSpeedResistanceArcs", icon: "A", label: "Fib speed resistance arcs" },
  { tool: "fibCircles", icon: "O", label: "Fib circles" },
  { tool: "fibWedge", icon: "W", label: "Fib wedge" },
  { tool: "fibSpiral", icon: "S", label: "Fib spiral" },
  { tool: "fibChannel", icon: "C", label: "Fib channel" },
  { tool: "fibTimeZone", icon: "T", label: "Fib time zone" },
  { tool: "trendBasedFibTime", icon: "B", label: "Trend-based fib time" },
  { tool: "cyclicLines", icon: "|", label: "Cyclic lines" },
  { tool: "timeCycles", icon: "\u2229", label: "Time cycles" },
  { tool: "sineLine", icon: "\u223F", label: "Sine line" },
  { tool: "gannFan", icon: "G", label: "Gann fan" },
  { tool: "gannBox", icon: "\u25A1", label: "Gann box" },
  { tool: "gannSquare", icon: "\u25C7", label: "Gann square" },
  { tool: "gannSquareFixed", icon: "\u25C7F", label: "Gann square fixed" },
  { tool: "triangle", icon: "\u25B3", label: "Triangle" },
  { tool: "curve", icon: "\u2312", label: "Curve" },
  { tool: "doubleCurve", icon: "\u2248", label: "Double curve" },
  { tool: "arc", icon: "\u25DC", label: "Arc" },
  { tool: "polyline", icon: "\u2301", label: "Polyline" },
  { tool: "pitchfork", icon: "\u03A8", label: "Pitchfork" },
  { tool: "schiffPitchfork", icon: "S", label: "Schiff pitchfork" },
  { tool: "modifiedSchiffPitchfork", icon: "M", label: "Modified Schiff pitchfork" },
  { tool: "insidePitchfork", icon: "I", label: "Inside pitchfork" },
  { tool: "pitchfan", icon: "F", label: "Pitchfan" },
  { tool: "parallelChannel", icon: "\u25B1", label: "Parallel channel" },
  { tool: "regressionTrend", icon: "\u224B", label: "Regression trend" },
  { tool: "flatTopBottom", icon: "\u25B0", label: "Flat top/bottom" },
  { tool: "disjointChannel", icon: "\u25C7", label: "Disjoint channel" },
  { tool: "path", icon: "\u2301", label: "Path" },
  { tool: "brush", icon: "\u270E", label: "Brush" },
  { tool: "highlighter", icon: "\u25B0", label: "Highlighter" },
  { tool: "note", icon: "N", label: "Note" },
  { tool: "anchoredText", icon: "AT", label: "Anchored text" },
  { tool: "anchoredNote", icon: "AN", label: "Anchored note" },
  { tool: "callout", icon: "C", label: "Callout" },
  { tool: "comment", icon: "!", label: "Comment" },
  { tool: "priceLabel", icon: "PL", label: "Price label" },
  { tool: "priceNote", icon: "$", label: "Price note" },
  { tool: "pin", icon: "P", label: "Pin" },
  { tool: "icon", icon: "*", label: "Icon" },
  { tool: "flagMark", icon: "\u2691", label: "Flag mark" },
  { tool: "image", icon: "IMG", label: "Image" },
  { tool: "emoji", icon: "\u263A", label: "Emoji" },
  { tool: "sticker", icon: "\u2605", label: "Sticker" },
  { tool: "balloon", icon: "B", label: "Balloon" },
  { tool: "signpost", icon: "S", label: "Signpost" },
  { tool: "table", icon: "TBL", label: "Table" },
  { tool: "textLabel", icon: "T", label: "Text label" }
];
var USER_DRAWING_TOOLBAR_ACTION_DESCRIPTORS = [
  { action: "undo", icon: "\u21B6", label: "Undo drawing command" },
  { action: "redo", icon: "\u21B7", label: "Redo drawing command" },
  { action: "duplicateSelected", icon: "\u29C9", label: "Duplicate selected drawing" },
  { action: "deleteSelected", icon: "\u232B", label: "Delete selected drawing" },
  { action: "bringForward", icon: "\u2191", label: "Bring selected drawing forward" },
  { action: "sendBackward", icon: "\u2193", label: "Send selected drawing backward" },
  { action: "bringToFront", icon: "\u21E7", label: "Bring selected drawing to front" },
  { action: "sendToBack", icon: "\u21E9", label: "Send selected drawing to back" },
  { action: "measure", icon: "\u2195", label: "Measure date and price range" },
  { action: "zoomIn", icon: "+", label: "Zoom in" },
  { action: "cancelDraft", icon: "\xD7", label: "Cancel draft drawing" },
  { action: "clearAll", icon: "\u2327", label: "Clear all drawings" },
  { action: "hideAll", icon: "\u25CC", label: "Hide all drawings" },
  { action: "showAll", icon: "\u25CF", label: "Show all drawings" },
  { action: "lockAll", icon: "\u{1F512}", label: "Lock all drawings" },
  { action: "unlockAll", icon: "\u{1F513}", label: "Unlock all drawings" }
];
function getUserDrawingToolbarActionDescriptor(action) {
  const descriptor = USER_DRAWING_TOOLBAR_ACTION_DESCRIPTORS.find((item) => item.action === action);
  if (!descriptor) throw new Error(`Unknown user drawing toolbar action: ${action}`);
  return descriptor;
}
var USER_DRAWING_FONT_SIZE_DESCRIPTORS = [
  ...USER_DRAWING_FONT_SIZES.map((fontSize) => ({ fontSize, label: `${fontSize} pixel font size` }))
];
var USER_DRAWING_FONT_FAMILY_DESCRIPTORS = USER_DRAWING_FONT_FAMILIES.map((fontFamily) => ({
  fontFamily,
  icon: fontFamily === "monospace" ? "M" : fontFamily === "serif" ? "R" : "S",
  label: `${fontFamily} font family`
}));
var USER_DRAWING_FONT_WEIGHT_DESCRIPTORS = USER_DRAWING_FONT_WEIGHTS.map((fontWeight) => ({
  fontWeight,
  icon: fontWeight === "bold" ? "B" : "N",
  label: fontWeight === "bold" ? "Bold text" : "Normal text"
}));
var USER_DRAWING_FONT_STYLE_DESCRIPTORS = USER_DRAWING_FONT_STYLES.map((fontStyle) => ({
  fontStyle,
  icon: fontStyle === "italic" ? "I" : "R",
  label: fontStyle === "italic" ? "Italic text" : "Regular text"
}));
var USER_DRAWING_TEXT_MAX_WIDTH_DESCRIPTORS = [
  ...USER_DRAWING_TEXT_MAX_WIDTHS.map((textMaxWidth) => ({
    textMaxWidth,
    label: `${textMaxWidth} pixel text box width`
  }))
];
var USER_DRAWING_TREND_LINE_EXTEND_DESCRIPTORS = USER_DRAWING_TREND_LINE_EXTENDS.map((extend) => ({
  extend,
  icon: extend === "none" ? "\u2014" : extend === "left" ? "\u2190" : extend === "right" ? "\u2192" : "\u2194",
  label: extend === "none" ? "Do not extend trend line" : extend === "left" ? "Extend trend line left" : extend === "right" ? "Extend trend line right" : "Extend trend line both ways"
}));
var USER_DRAWING_ICON_NAME_DESCRIPTORS = USER_DRAWING_ICON_NAMES.map(
  (iconName) => ({
    iconName,
    icon: iconName === "star" ? "*" : iconName === "circle" ? "\u25CB" : iconName === "square" ? "\u25A1" : iconName === "triangle" ? "\u25B3" : iconName === "flag" ? "\u2691" : iconName === "arrowUp" ? "\u2191" : "\u2193",
    label: iconName === "arrowUp" ? "Arrow up icon" : iconName === "arrowDown" ? "Arrow down icon" : `${iconName.charAt(0).toUpperCase()}${iconName.slice(1)} icon`
  })
);
var USER_DRAWING_OPACITY_DESCRIPTORS = [
  ...USER_DRAWING_OPACITIES.map((opacity) => ({
    opacity,
    label: `${Math.round(opacity * 100)} percent opacity`
  }))
];
var USER_DRAWING_FILL_OPACITY_DESCRIPTORS = [
  ...USER_DRAWING_OPACITIES.map((opacity) => ({
    opacity,
    label: `${Math.round(opacity * 100)} percent fill opacity`
  }))
];
var USER_DRAWING_RISK_REWARD_STATS_MODE_DESCRIPTORS = USER_DRAWING_RISK_REWARD_STATS_MODES.map((statsMode) => ({
  statsMode,
  label: statsMode === "compact" ? "Compact position stats" : "Full position stats"
}));
var USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENT_DESCRIPTORS = USER_DRAWING_RISK_REWARD_LABEL_ALIGNMENTS.map((alignment) => ({
  alignment,
  label: alignment === "left" ? "Left position labels" : alignment === "right" ? "Right position labels" : "Center position labels"
}));
var USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENT_DESCRIPTORS = USER_DRAWING_MEASUREMENT_LABEL_ALIGNMENTS.map((alignment) => ({
  alignment,
  label: alignment === "left" ? "Left aligned measurement label" : alignment === "right" ? "Right aligned measurement label" : "Center aligned measurement label"
}));
var USER_DRAWING_MEASUREMENT_LABEL_POSITION_DESCRIPTORS = USER_DRAWING_MEASUREMENT_LABEL_POSITIONS.map((position) => ({
  position,
  label: position === "top" ? "Top measurement label" : position === "bottom" ? "Bottom measurement label" : "Center measurement label"
}));
var USER_DRAWING_BARS_PATTERN_DISPLAY_MODE_DESCRIPTORS = USER_DRAWING_BARS_PATTERN_DISPLAY_MODES.map((displayMode) => ({
  displayMode,
  label: displayMode === "line" ? "Line bars pattern" : "Candlestick bars pattern"
}));
var USER_DRAWING_VOLUME_PROFILE_ROW_COUNT_DESCRIPTORS = USER_DRAWING_VOLUME_PROFILE_ROW_COUNTS.map((rowCount) => ({
  rowCount,
  label: `${rowCount} volume profile rows`
}));
var USER_DRAWING_VOLUME_PROFILE_VALUE_AREA_RATIO_DESCRIPTORS = USER_DRAWING_VOLUME_PROFILE_VALUE_AREA_RATIOS.map((valueAreaRatio) => ({
  valueAreaRatio,
  label: `${Math.round(valueAreaRatio * 100)} percent value area`
}));
var USER_DRAWING_VOLUME_PROFILE_WIDTH_RATIO_DESCRIPTORS = USER_DRAWING_VOLUME_PROFILE_WIDTH_RATIOS.map((widthRatio) => ({
  widthRatio,
  label: `${Math.round(widthRatio * 100)} percent profile width`
}));
var USER_DRAWING_STYLE_TOOLBAR_ACTION_DESCRIPTORS = [
  { action: "hideSelected", icon: "\u25CC", label: "Hide selected drawing" },
  { action: "showSelected", icon: "\u25CF", label: "Show selected drawing" },
  { action: "lockSelected", icon: "\u{1F512}", label: "Lock selected drawing" },
  { action: "unlockSelected", icon: "\u{1F513}", label: "Unlock selected drawing" }
];
var USER_DRAWING_SELECTED_ACTION_SURFACE_ACTIONS = [
  {
    id: "primary",
    label: "Primary",
    items: [
      {
        id: "openProperties",
        icon: "\u2699",
        label: "Open selected drawing properties",
        enabled: false,
        command: { type: "openProperties" }
      },
      {
        id: "openObjectTree",
        icon: "\u2630",
        label: "Open drawing object tree",
        enabled: false,
        command: { type: "openObjectTree" }
      },
      {
        id: "editText",
        icon: "T",
        label: "Edit drawing text",
        enabled: false,
        command: { type: "editText", drawingId: "" }
      },
      {
        id: "copySelected",
        icon: "\u29C9",
        label: "Copy selected drawing",
        enabled: false,
        command: { type: "copySelected" }
      },
      {
        ...getUserDrawingToolbarActionDescriptor("duplicateSelected"),
        id: "duplicateSelected",
        enabled: false,
        command: { type: "toolbarAction", action: "duplicateSelected" }
      },
      {
        id: "duplicateEditDrag",
        icon: "\u21F1",
        label: "Duplicate while dragging selected drawing",
        enabled: false,
        command: { type: "setDuplicateEditDrag", duplicate: true }
      },
      {
        id: "saveSelectedStyleAsDefault",
        icon: "\u2605",
        label: "Set as default style for this drawing type",
        enabled: false,
        command: { type: "saveSelectedStyleAsDefault" }
      },
      {
        ...getUserDrawingToolbarActionDescriptor("deleteSelected"),
        id: "deleteSelected",
        enabled: false,
        command: { type: "toolbarAction", action: "deleteSelected" },
        destructive: true
      }
    ]
  },
  {
    id: "arrange",
    label: "Arrange",
    items: [
      {
        ...getUserDrawingToolbarActionDescriptor("bringForward"),
        id: "bringForward",
        enabled: false,
        command: { type: "toolbarAction", action: "bringForward" }
      },
      {
        ...getUserDrawingToolbarActionDescriptor("sendBackward"),
        id: "sendBackward",
        enabled: false,
        command: { type: "toolbarAction", action: "sendBackward" }
      },
      {
        ...getUserDrawingToolbarActionDescriptor("bringToFront"),
        id: "bringToFront",
        enabled: false,
        command: { type: "toolbarAction", action: "bringToFront" }
      },
      {
        ...getUserDrawingToolbarActionDescriptor("sendToBack"),
        id: "sendToBack",
        enabled: false,
        command: { type: "toolbarAction", action: "sendToBack" }
      }
    ]
  },
  {
    id: "visibility",
    label: "Visibility",
    items: USER_DRAWING_STYLE_TOOLBAR_ACTION_DESCRIPTORS.map((descriptor) => ({
      ...descriptor,
      id: descriptor.action,
      enabled: false,
      command: { type: "styleAction", action: descriptor.action }
    }))
  }
];
var USER_DRAWING_TOOL_SET = new Set(USER_DRAWING_TOOL_DESCRIPTORS.map((descriptor) => descriptor.tool));
var GENERATED_LABEL_TEXT_APPEARANCE_DRAWING_KINDS = /* @__PURE__ */ new Set([
  "table",
  "infoLine",
  "trendAngle",
  "priceRange",
  "dateRange",
  "datePriceRange",
  "longPosition",
  "shortPosition",
  "forecast",
  "projection",
  "fibRetracement",
  "fibExtension",
  "trendBasedFibExtension",
  "fibFan",
  "fibSpeedResistanceFan",
  "fibChannel",
  "fibTimeZone",
  "trendBasedFibTime",
  "cyclicLines",
  "timeCycles",
  "gannFan",
  "gannBox",
  "gannSquare",
  "gannSquareFixed",
  "fibCircles",
  "fibArcs",
  "fibSpeedResistanceArcs",
  "fibWedge",
  "fibSpiral",
  "trianglePattern",
  "abcdPattern",
  "xabcdPattern",
  "cypherPattern",
  "threeDrivesPattern",
  "headShouldersPattern",
  "elliottImpulseWave",
  "elliottCorrectiveWave",
  "elliottDoubleComboWave",
  "elliottTripleComboWave",
  "elliottTriangleWave"
]);
var GENERATED_LABEL_VISIBILITY_DRAWING_KINDS = /* @__PURE__ */ new Set([
  ...GENERATED_LABEL_TEXT_APPEARANCE_DRAWING_KINDS
]);
GENERATED_LABEL_VISIBILITY_DRAWING_KINDS.delete("table");

// packages/tealchart/src/drawings/marketDrawings.ts
var normalizeMarketSymbol = (symbol) => {
  const separator = symbol.indexOf(":");
  return separator === -1 ? symbol : `${symbol.slice(0, separator).toUpperCase()}${symbol.slice(separator)}`;
};
var getBareSymbol = (market) => market.split(":")[1] || void 0;
var isSameMarket = (a, b) => a.includes(":") && b.includes(":") ? normalizeMarketSymbol(a) === normalizeMarketSymbol(b) : (getBareSymbol(a) ?? a) === (getBareSymbol(b) ?? b);

// packages/tealchart/src/collab/protocol.ts
var SHARED_SESSION_VERSION = 1;
var SHARED_SESSION_PANE_ID = "main";
var SHARED_SESSION_LIMITS = {
  /** UTF-8 size of one client message. A `welcome` holds the whole room, so server messages can be larger. */
  messageBytes: 64 * 1024,
  /** UTF-8 size of one preview, without the `memberId` the server adds. */
  previewBytes: 16 * 1024,
  drawings: 2e3,
  /** UTF-8 size of every drawing in the room, each with its order key. */
  roomBytes: 2 * 1024 * 1024,
  members: 50,
  previewsPerSecond: 10,
  presencesPerSecond: 15,
  seenPerSecond: 1,
  /** A client sends `SHARED_PING` this often, in milliseconds. */
  pingInterval: 3e4,
  /** Changes of one person: this many a second over time, and this many at once. The server enforces it. */
  changesPerSecond: 20,
  changesAtOnce: 60,
  idLength: 128,
  nameLength: 100,
  marketLength: 128,
  intervalLength: 16,
  orderKeyLength: 256,
  lineWidth: 100,
  /** Lengths are in UTF-16 units, as `String.length` counts them. */
  textLength: 2e3,
  tableCellLength: 500,
  pathPoints: 5e3,
  /** The range of a JavaScript date, in milliseconds either way of 1970. */
  time: 864e13,
  price: 1e15,
  /** A view's smallest time range in milliseconds, and its smallest price range as a share of the price. */
  viewTimeRange: 1,
  viewPriceShare: 1e-12,
  /**
   * What a room remembers, of each person and in all. A person's oldest go first. When the room is full, the
   * oldest of people who left go first, and then the oldest of whoever has the most (the oldest of all decides a tie). Everyone's newest change stays,
   * even over the limit, so a change is still recognised when someone reconnects.
   */
  rememberedDeletes: 2e3,
  rememberedChanges: 500,
  roomRememberedDeletes: 2e4,
  roomRememberedChanges: 5e3
};
var SHARED_PING = "ping";
var SHARED_PONG = "pong";
var SHARED_SESSION_ROLES = ["owner", "editor", "viewer"];
var SHARED_CHANGE_REJECTIONS = [
  "readOnly",
  "gone",
  "idTaken",
  "tooManyDrawings",
  "roomFull",
  "invalid",
  "rateLimited"
];
var SHARED_SESSION_END_REASONS = [
  "closed",
  "removed",
  "expired",
  /** Temporarily off, or a limit was reached. It can work again later. */
  "paused",
  "full",
  "unsupportedVersion",
  "error"
];
var EDITORS = ["owner", "editor"];
var SENDERS = {
  hello: SHARED_SESSION_ROLES,
  presence: SHARED_SESSION_ROLES,
  change: EDITORS,
  preview: EDITORS,
  bring: EDITORS,
  seen: SHARED_SESSION_ROLES
};
var canSendSharedMessage = (role, type) => SENDERS[type].includes(role);
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
var isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
var isBoolean = (value) => typeof value === "boolean";
var isString = (value) => typeof value === "string";
var isCount = (value) => Number.isSafeInteger(value) && value >= 0;
var isText = (maxLength) => (value) => typeof value === "string" && value.length > 0 && value.length <= maxLength;
var isOneOf = (values) => (value) => values.includes(value);
var isInRange = (min, max) => (value) => isFiniteNumber(value) && value >= min && value <= max;
var isTime = isInRange(-SHARED_SESSION_LIMITS.time, SHARED_SESSION_LIMITS.time);
var isPrice = isInRange(-SHARED_SESSION_LIMITS.price, SHARED_SESSION_LIMITS.price);
var isStringUpTo = (maxLength) => (value) => typeof value === "string" && value.length <= maxLength;
var isListOf = (check, min = 0, max = Infinity) => (value) => Array.isArray(value) && value.length >= min && value.length <= max && value.every(check);
var isNullOr = (check) => (value) => value === null || check(value);
var findBadField = (value, required, optional = {}) => {
  for (const key of Object.keys(required)) if (!hasOwn(value, key) || !required[key](value[key])) return key;
  for (const key of Object.keys(value)) {
    if (hasOwn(required, key)) continue;
    if (!hasOwn(optional, key) || !optional[key](value[key])) return key;
  }
  return null;
};
var isShape = (required, optional) => (value) => isRecord(value) && findBadField(value, required, optional) === null;
var isId = isText(SHARED_SESSION_LIMITS.idLength);
var isRole = isOneOf(SHARED_SESSION_ROLES);
var isName = isText(SHARED_SESSION_LIMITS.nameLength);
var ORDER_KEY = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
var isOrderKey = (value) => typeof value === "string" && value.length <= SHARED_SESSION_LIMITS.orderKeyLength && ORDER_KEY.test(value);
var COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{1,32}|(?:rgb|hsl)a?\([0-9a-z.,%/+\s-]{1,64}\))$/i;
var isColor = (value) => typeof value === "string" && COLOR.test(value);
var STYLE_REQUIRED = {
  lineColor: isColor,
  lineWidth: isInRange(0, SHARED_SESSION_LIMITS.lineWidth),
  lineStyle: isOneOf(["solid", "dashed", "dotted"])
};
var STYLE_OPTIONAL = {
  opacity: isFiniteNumber,
  lineVisible: isBoolean,
  fillVisible: isBoolean,
  fillColor: isColor,
  fillOpacity: isFiniteNumber,
  textColor: isColor,
  fontSize: isFiniteNumber,
  fontFamily: isString,
  fontWeight: isString,
  fontStyle: isString,
  textUnderline: isBoolean,
  textLineThrough: isBoolean,
  textWrap: isBoolean,
  textMaxWidth: isFiniteNumber,
  labelsVisible: isBoolean,
  measurementLabelAlignment: isString,
  measurementLabelPosition: isString,
  riskRewardLabelAlignment: isString,
  barsPatternDisplayMode: isString,
  barsPatternUpColor: isColor,
  barsPatternDownColor: isColor,
  riskRewardStatsMode: isString,
  volumeProfileGuidesVisible: isBoolean,
  volumeProfileRowCount: isFiniteNumber,
  volumeProfileValueAreaRatio: isFiniteNumber,
  volumeProfileWidthRatio: isFiniteNumber
};
var isStyleShape = isShape(STYLE_REQUIRED, STYLE_OPTIONAL);
var isStyle = (value) => isStyleShape(value) && normalizeUserDrawingStyle(value) === value;
var isAnchor = isShape({ time: isTime, price: isPrice }, { pressure: isInRange(0, 1) });
var isBarShape = isShape({ time: isTime, open: isPrice, high: isPrice, low: isPrice, close: isPrice });
var isBar = (value) => {
  if (!isBarShape(value)) return false;
  const { high, low } = value;
  return high >= low;
};
var isTable = (value) => isListOf(
  isListOf(isStringUpTo(SHARED_SESSION_LIMITS.tableCellLength), 1, MAX_USER_DRAWING_TABLE_COLUMNS),
  1,
  MAX_USER_DRAWING_TABLE_ROWS
)(value) && value.every((row) => row.length === value[0].length);
var TEXT_FIELDS = {
  text: isStringUpTo(SHARED_SESSION_LIMITS.textLength),
  textAlign: isOneOf(["left", "center", "right"])
};
var DRAWING_SHAPES = {
  trendLine: ["points", { extend: isOneOf(USER_DRAWING_TREND_LINE_EXTENDS) }],
  trendAngle: ["points"],
  extendedLine: ["points"],
  infoLine: ["points"],
  arrowLine: ["points"],
  arrowMarker: ["points"],
  arrowMarkLeft: ["point"],
  arrowMarkRight: ["point"],
  arrowMarkUp: ["point"],
  arrowMarkDown: ["point"],
  ray: ["points"],
  horizontalRay: ["point"],
  crossLine: ["point"],
  horizontalLine: ["price"],
  verticalLine: ["time"],
  rectangle: ["points"],
  circle: ["points"],
  ellipse: ["points"],
  rotatedRectangle: ["points"],
  priceRange: ["points"],
  dateRange: ["points"],
  datePriceRange: ["points"],
  longPosition: ["points"],
  shortPosition: ["points"],
  forecast: ["points"],
  projection: ["points"],
  sector: ["points"],
  barsPattern: ["points", { bars: isListOf(isBar, 1, SHARED_SESSION_LIMITS.pathPoints) }],
  trianglePattern: ["points"],
  abcdPattern: ["points"],
  xabcdPattern: ["points"],
  cypherPattern: ["points"],
  threeDrivesPattern: ["points"],
  headShouldersPattern: ["points"],
  elliottImpulseWave: ["points"],
  elliottCorrectiveWave: ["points"],
  elliottDoubleComboWave: ["points"],
  elliottTripleComboWave: ["points"],
  elliottTriangleWave: ["points"],
  anchoredVwap: ["point"],
  anchoredVolumeProfile: ["point"],
  fixedRangeVolumeProfile: ["points"],
  fibRetracement: ["points"],
  fibExtension: ["points"],
  trendBasedFibExtension: ["points"],
  fibFan: ["points"],
  fibSpeedResistanceFan: ["points"],
  fibArcs: ["points"],
  fibSpeedResistanceArcs: ["points"],
  fibCircles: ["points"],
  fibWedge: ["points"],
  fibSpiral: ["points"],
  fibChannel: ["points"],
  fibTimeZone: ["points"],
  trendBasedFibTime: ["points"],
  cyclicLines: ["points"],
  timeCycles: ["points"],
  sineLine: ["points"],
  gannFan: ["points"],
  gannBox: ["points"],
  gannSquare: ["points"],
  gannSquareFixed: ["points"],
  triangle: ["points"],
  curve: ["points"],
  doubleCurve: ["points"],
  arc: ["points"],
  polyline: ["points"],
  pitchfork: ["points"],
  schiffPitchfork: ["points"],
  modifiedSchiffPitchfork: ["points"],
  insidePitchfork: ["points"],
  pitchfan: ["points"],
  parallelChannel: ["points"],
  regressionTrend: ["points"],
  flatTopBottom: ["points"],
  disjointChannel: ["points"],
  path: ["path"],
  brush: ["path"],
  highlighter: ["path"],
  note: ["point", TEXT_FIELDS],
  callout: ["points", TEXT_FIELDS],
  comment: ["point", TEXT_FIELDS],
  anchoredText: ["position", TEXT_FIELDS],
  anchoredNote: ["position", TEXT_FIELDS],
  priceLabel: ["point", TEXT_FIELDS],
  priceNote: ["points", TEXT_FIELDS],
  pin: ["point"],
  icon: ["point", { iconName: isOneOf(USER_DRAWING_ICON_NAMES) }],
  flagMark: ["point"],
  emoji: ["point", TEXT_FIELDS],
  sticker: ["point", TEXT_FIELDS],
  balloon: ["point", TEXT_FIELDS],
  signpost: ["point", TEXT_FIELDS],
  table: ["point", { cells: isTable, textAlign: TEXT_FIELDS.textAlign }],
  textLabel: ["point", TEXT_FIELDS]
};
var SHARED_DRAWING_KINDS = Object.keys(DRAWING_SHAPES);
var geometryFields = (kind, geometry) => {
  switch (geometry) {
    case "points": {
      const count = getRequiredAnchorCount(kind);
      return { points: isListOf(isAnchor, count, count) };
    }
    case "path":
      return { points: isListOf(isAnchor, 2, SHARED_SESSION_LIMITS.pathPoints) };
    case "point":
      return { point: isAnchor };
    case "position":
      return { position: isShape({ x: isInRange(0, 1), y: isInRange(0, 1) }) };
    case "price":
      return { price: isPrice };
    case "time":
      return { time: isTime };
  }
};
var DRAWING_FIELDS = new Map(
  SHARED_DRAWING_KINDS.map((kind) => {
    const [geometry, extra] = DRAWING_SHAPES[kind];
    const fields = {
      id: isId,
      kind: isString,
      paneId: isOneOf([SHARED_SESSION_PANE_ID]),
      visible: isBoolean,
      locked: isBoolean,
      createdAt: isTime,
      updatedAt: isTime,
      style: isStyle,
      ...geometryFields(kind, geometry),
      ...extra
    };
    return [kind, fields];
  })
);
var DRAWING_OPTIONAL = { name: isStringUpTo(SHARED_SESSION_LIMITS.nameLength) };
var parseSharedDrawing = (value) => {
  if (!isRecord(value)) return { ok: false, error: "drawing is not an object" };
  const fields = DRAWING_FIELDS.get(value.kind);
  if (value.kind === "image") return { ok: false, error: "images are not shared" };
  if (!fields) return { ok: false, error: "unknown drawing kind" };
  const bad = findBadField(value, fields, DRAWING_OPTIONAL);
  return bad === null ? { ok: true, value } : { ok: false, error: `bad drawing field "${bad.slice(0, 64)}"` };
};
var isDrawing = (value) => parseSharedDrawing(value).ok;
var isRecordOfDrawing = isShape({ drawing: isDrawing, z: isOrderKey, rev: isCount, by: isId });
var isMember = isShape({ memberId: isId, name: isName, role: isRole, guest: isBoolean });
var isRoomListOf = (check) => isListOf(check, 0, SHARED_SESSION_LIMITS.drawings);
var isViewShape = isShape({ startTime: isTime, endTime: isTime, priceMin: isPrice, priceMax: isPrice });
var isView = (value) => {
  if (!isViewShape(value)) return false;
  const { startTime, endTime, priceMin, priceMax } = value;
  const { viewTimeRange, viewPriceShare } = SHARED_SESSION_LIMITS;
  const smallest = Math.max(Math.abs(priceMin), Math.abs(priceMax)) * viewPriceShare;
  return endTime - startTime >= viewTimeRange && priceMax > priceMin && priceMax - priceMin >= smallest;
};
var PRESENCE_FIELDS = {
  cursor: isNullOr(isShape({ time: isTime, price: isPrice })),
  view: isView,
  interval: isText(SHARED_SESSION_LIMITS.intervalLength)
};
var CLIENT_MESSAGES = /* @__PURE__ */ new Map([
  ["hello", [{ v: isOneOf([SHARED_SESSION_VERSION]), clientId: isId }, { lastSeq: isCount }]],
  [
    "change",
    [
      {
        opId: isId,
        upserts: isListOf(isShape({ drawing: isDrawing, z: isOrderKey, baseRev: isCount }, { restore: isBoolean })),
        deletes: isListOf(isShape({ id: isId, baseRev: isCount }))
      }
    ]
  ],
  ["preview", [{ drawing: isNullOr(isDrawing) }]],
  ["presence", [PRESENCE_FIELDS, { following: isId }]],
  ["bring", [{}]],
  ["seen", [{ chars: isCount }]]
]);
var SERVER_MESSAGES = /* @__PURE__ */ new Map([
  [
    "welcome",
    [
      {
        memberId: isId,
        role: isRole,
        seq: isCount,
        market: isText(SHARED_SESSION_LIMITS.marketLength),
        drawings: isRoomListOf(isRecordOfDrawing),
        members: isListOf(isMember, 0, SHARED_SESSION_LIMITS.members)
      }
    ]
  ],
  [
    "changes",
    [{ seq: isCount, opId: isId, by: isId, upserts: isRoomListOf(isRecordOfDrawing), deletes: isRoomListOf(isId) }]
  ],
  ["rejected", [{ opId: isId, reason: isOneOf(SHARED_CHANGE_REJECTIONS), current: isRoomListOf(isRecordOfDrawing) }]],
  ["preview", [{ memberId: isId, drawing: isNullOr(isDrawing) }]],
  ["presence", [{ memberId: isId, ...PRESENCE_FIELDS }, { following: isId }]],
  ["bring", [{ memberId: isId }]],
  ["ended", [{ reason: isOneOf(SHARED_SESSION_END_REASONS) }]]
]);
var MEMBER_EVENTS = /* @__PURE__ */ new Map([
  ["joined", [{ event: isString, member: isMember }]],
  ["left", [{ event: isString, memberId: isId }]],
  ["role", [{ event: isString, memberId: isId, role: isRole }]],
  ["renamed", [{ event: isString, memberId: isId, name: isName }]]
]);
var checkMessage = (value, shapeOf) => {
  if (!isRecord(value)) return { ok: false, error: "message is not an object" };
  const shape = shapeOf(value);
  if (!shape) return { ok: false, error: "unknown message" };
  const bad = findBadField(value, { type: isString, ...shape[0] }, shape[1]);
  return bad === null ? { ok: true, value } : { ok: false, error: `bad field "${bad.slice(0, 64)}" in ${String(value.type)}` };
};
var checkChange = ({ upserts, deletes }) => {
  if (upserts.length + deletes.length === 0) return "empty change";
  if (deletes.some(({ baseRev }) => baseRev === 0)) return "a delete needs its baseRev";
  if (upserts.some(({ baseRev, restore }) => restore && baseRev === 0)) return "a restore needs its baseRev";
  const ids = [...upserts.map(({ drawing }) => drawing.id), ...deletes.map(({ id }) => id)];
  return new Set(ids).size === ids.length ? null : "a drawing appears twice in one change";
};
var isPreviewTooLarge = ({ drawing }) => drawing !== null && getUtf8Size(JSON.stringify({ type: "preview", drawing })) > SHARED_SESSION_LIMITS.previewBytes;
var parseSharedClientMessage = (value) => {
  const result = checkMessage(value, ({ type }) => CLIENT_MESSAGES.get(type));
  if (!result.ok) return result;
  const message = result.value;
  if (message.type === "preview" && isPreviewTooLarge(message)) return { ok: false, error: "preview too large" };
  const error = message.type === "change" ? checkChange(message) : null;
  return error === null ? result : { ok: false, error };
};
var checkServerMessage = (message) => {
  switch (message.type) {
    case "preview":
      return isPreviewTooLarge(message) ? "preview too large" : null;
    case "changes": {
      const ids = [...message.upserts.map(({ drawing }) => drawing.id), ...message.deletes];
      return new Set(ids).size === ids.length ? null : "a drawing appears twice in one change";
    }
    case "welcome":
      return message.members.some(({ memberId }) => memberId === message.memberId) ? null : "members lacks the receiver";
    default:
      return null;
  }
};
var parseSharedServerMessage = (value) => {
  const result = checkMessage(
    value,
    ({ type, event }) => type === "member" ? MEMBER_EVENTS.get(event) : SERVER_MESSAGES.get(type)
  );
  if (!result.ok) return result;
  const error = checkServerMessage(result.value);
  return error === null ? result : { ok: false, error };
};
var getUtf8Size = (text) => {
  let size = text.length;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 128) continue;
    const isPairStart = code >= 55296 && code < 56320 && (text.charCodeAt(index + 1) & 64512) === 56320;
    if (isPairStart) {
      size += 2;
      index++;
    } else size += code < 2048 ? 1 : 2;
  }
  return size;
};
var decodeSharedClientMessage = (text) => {
  const { messageBytes } = SHARED_SESSION_LIMITS;
  if (text.length > messageBytes || getUtf8Size(text) > messageBytes) return { ok: false, error: "message too large" };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "message is not JSON" };
  }
  return parseSharedClientMessage(value);
};
var DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var END_KEY_DIGITS = 8;
var END_KEY_LIMIT = DIGITS.length ** END_KEY_DIGITS;
var readEndKey = (key) => {
  let value = 0;
  for (let index = 0; index < END_KEY_DIGITS; index++) value = value * 62 + DIGITS.indexOf(key[index] ?? "0");
  return value;
};
var writeEndKey = (value) => {
  let key = "";
  for (let rest = value, index = 0; index < END_KEY_DIGITS; index++, rest = Math.floor(rest / 62))
    key = DIGITS[rest % 62] + key;
  return key.replace(/0+$/, "");
};
var midpoint = (before, after) => {
  let prefix = "";
  let end = after;
  for (let index = 0; ; index++) {
    const low = DIGITS.indexOf(before[index] ?? "0");
    const high = end === null ? DIGITS.length : DIGITS.indexOf(end[index] ?? "0");
    if (high - low > 1) return prefix + DIGITS[Math.floor((low + high) / 2)];
    prefix += DIGITS[low];
    if (high > low) end = null;
  }
};
var createOrderKeyBetween = (before, after) => {
  if (before !== null && after !== null) {
    if (before >= after) throw new RangeError("Order keys must be different and in order");
    return midpoint(before, after);
  }
  if (before !== null) {
    const next = readEndKey(before) + 1;
    return next < END_KEY_LIMIT ? writeEndKey(next) : midpoint(before, null);
  }
  if (after !== null) {
    const previous = readEndKey(after) - 1;
    return previous > 0 ? writeEndKey(previous) : midpoint("", after);
  }
  return midpoint("", null);
};
var compareSharedDrawings = (a, b) => {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  if (a.drawing.id === b.drawing.id) return 0;
  return a.drawing.id < b.drawing.id ? -1 : 1;
};
var getRecordBytes = ({ drawing, z }) => getUtf8Size(JSON.stringify(drawing)) + z.length;
var isSameSharedValue = (a, b) => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isSameSharedValue(item, b[index]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const [keys, others] = [a, b].map((value) => Object.keys(value).filter((key) => value[key] !== void 0));
  return keys.length === others.length && keys.every((key) => isSameSharedValue(a[key], b[key]));
};
var takeWithinLimits = (copy, next) => {
  const { drawings, roomBytes } = SHARED_SESSION_LIMITS;
  return next.drawings.size > drawings || next.bytes > roomBytes ? { type: "overLimit", copy } : { type: "applied", copy: next };
};
var applyToSharedCopy = (copy, message) => {
  if (message.type === "welcome") {
    const drawings2 = new Map(message.drawings.map((record) => [record.drawing.id, record]));
    const bytes2 = message.drawings.reduce((sum, record) => sum + getRecordBytes(record), 0);
    return takeWithinLimits(copy, { seq: message.seq, drawings: drawings2, bytes: bytes2 });
  }
  if (copy && message.seq <= copy.seq) return { type: "ignored", copy };
  const isConfirmation = message.upserts.length + message.deletes.length === 0;
  if (!copy || isConfirmation || message.seq > copy.seq + 1) return { type: "gap", copy };
  const drawings = new Map(copy.drawings);
  let { bytes } = copy;
  const remove = (id) => {
    const existing = drawings.get(id);
    if (existing) bytes -= getRecordBytes(existing);
  };
  for (const id of message.deletes) {
    remove(id);
    drawings.delete(id);
  }
  for (const record of message.upserts) {
    remove(record.drawing.id);
    bytes += getRecordBytes(record);
    drawings.set(record.drawing.id, record);
  }
  return takeWithinLimits(copy, { seq: message.seq, drawings, bytes });
};

// packages/tealchart/src/collab/sharedDrawingOrder.ts
var COMFORTABLE_KEY_LENGTH = 24;
var findOrderedRun = (drawings) => {
  const tails = [];
  const previous = [];
  const isAfter = (a, b) => a.z > b.z || a.z === b.z && a.id > b.id;
  drawings.forEach((drawing, index) => {
    if (drawing.z === null) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = low + high >> 1;
      if (isAfter(drawing, drawings[tails[middle]])) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1] : -1;
    tails[low] = index;
  });
  const run = /* @__PURE__ */ new Set();
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]) run.add(index);
  return run;
};
var createKeys = (before, after, count) => {
  if (count === 0) return [];
  if (before !== null && after !== null) {
    const middle = createOrderKeyBetween(before, after);
    const left = count - 1 >> 1;
    return [...createKeys(before, middle, left), middle, ...createKeys(middle, after, count - 1 - left)];
  }
  const keys = [];
  if (after !== null) {
    for (let next = after; keys.length < count; ) keys.unshift(next = createOrderKeyBetween(null, next));
  } else {
    for (let last = before; keys.length < count; ) keys.push(last = createOrderKeyBetween(last, null));
  }
  return keys;
};
var createMissingKeys = (drawings, kept) => {
  const assigned = /* @__PURE__ */ new Map();
  let before = null;
  let waiting = [];
  const place = (after) => {
    createKeys(before, after, waiting.length).forEach((key, index) => assigned.set(waiting[index], key));
    waiting = [];
  };
  drawings.forEach(({ id, z }, index) => {
    if (!kept.has(index) || waiting.length > 0 && before !== null && z <= before) {
      waiting.push(id);
      return;
    }
    if (waiting.length > 0) place(z);
    before = z;
  });
  place(null);
  return assigned;
};
var assignOrderKeys = (drawings) => {
  const kept = findOrderedRun(drawings);
  let assigned = createMissingKeys(drawings, kept);
  for (let reach = 4; kept.size > 0; reach *= 2) {
    const tight = drawings.flatMap(
      ({ id }, index) => (assigned.get(id)?.length ?? 0) > COMFORTABLE_KEY_LENGTH ? index : []
    );
    if (tight.length === 0) break;
    for (const index of tight) {
      for (let near = index - reach; near <= index + reach; near++) kept.delete(near);
    }
    assigned = createMissingKeys(drawings, kept);
  }
  return assigned;
};

// packages/tealchart/src/collab/SharedDrawingSession.ts
var PREVIEW_INTERVAL_MS = 1250 / SHARED_SESSION_LIMITS.previewsPerSecond;
var PRESENCE_INTERVAL_MS = 1250 / SHARED_SESSION_LIMITS.presencesPerSecond;
var SEEN_INTERVAL_MS = 1250 / SHARED_SESSION_LIMITS.seenPerSecond;
var PONG_LIMIT_MS = 1e4;
var RATE_LIMIT_RETRY_MS = 1e3;
var ANSWER_LIMIT_MS = 1e4;
var UNDO_CAPACITY = 100;
var PREVIEW_LIMIT_MS = 1e4;
var onNextFrame = (callback) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(callback);
  else setTimeout(callback, 16);
};
var isSameList = (a, b) => a.length === b.length && a.every((item, index) => item === b[index]);
var readJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
};
var createRandomId = (prefix) => `${prefix}_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
var toWire = (drawing, maxBytes) => {
  const text = JSON.stringify(drawing);
  if (getUtf8Size(text) > maxBytes) return { ok: false, error: "drawing too large" };
  return parseSharedDrawing(JSON.parse(text));
};
var checkUnsentChange = (change) => {
  const { opId, message } = change;
  const upserts = change.upserts.map(({ kind, drawing, z }) => ({ drawing, z, baseRev: kind === "create" ? 0 : 1 }));
  const deletes = change.deletes.map((id) => ({ id, baseRev: 1 }));
  const edits = decodeSharedClientMessage(JSON.stringify({ type: "change", opId, upserts, deletes }));
  if (!edits.ok) return edits.error;
  const sent = message && decodeSharedClientMessage(JSON.stringify(message));
  if (sent && !sent.ok) return sent.error;
  if (edits.value.type !== "change" || sent && (sent.value.type !== "change" || sent.value.opId !== opId)) {
    return "not a change";
  }
  return {
    opId,
    upserts: edits.value.upserts.map(({ drawing, z }, index) => ({ kind: change.upserts[index].kind, drawing, z })),
    deletes: [...change.deletes],
    message: sent?.value.type === "change" ? sent.value : null
  };
};
var mergeDrawingEdit = (original, edited, newest) => {
  if (edited.kind !== newest.kind || isSameSharedValue(original, newest)) return edited;
  const merge = (from, mine, theirs) => {
    const result = { ...theirs };
    for (const key of /* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(mine)])) {
      if (isSameSharedValue(from[key], mine[key])) continue;
      if (mine[key] === void 0) delete result[key];
      else result[key] = mine[key];
    }
    return result;
  };
  return {
    ...merge(original, edited, newest),
    style: merge(original.style, edited.style, newest.style)
  };
};
var replaceShownDrawings = (state, drawings) => {
  const ids = new Set(drawings.map(({ id }) => id));
  const { selection, textEdit } = state;
  const selectedIds = selection ? [.../* @__PURE__ */ new Set([selection.drawingId, ...selection.drawingIds ?? []])] : [];
  const kept = selectedIds.filter((id) => ids.has(id));
  return {
    ...state,
    drawings,
    selection: kept.length === selectedIds.length ? selection : kept.length > 0 ? { drawingId: kept[0], ...kept.length > 1 && { drawingIds: kept } } : null,
    textEdit: textEdit && ids.has(textEdit.drawingId) ? textEdit : null
  };
};
var LatestSender = class {
  constructor(_intervalMs, _send) {
    this._intervalMs = _intervalMs;
    this._send = _send;
  }
  _intervalMs;
  _send;
  _timer = null;
  _waiting = null;
  push(value) {
    this._waiting = { value };
    if (this._timer === null) this._flush();
  }
  stop() {
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
    this._waiting = null;
  }
  _flush = () => {
    this._timer = null;
    if (!this._waiting) return;
    const { value } = this._waiting;
    this._waiting = null;
    this._timer = setTimeout(this._flush, this._intervalMs);
    this._send(value);
  };
};
var SharedDrawingSession = class {
  constructor(_chart, _options) {
    this._chart = _chart;
    this._options = _options;
    if (_options.onEvent) this._listeners.add(_options.onEvent);
  }
  _chart;
  _options;
  _clientId = createRandomId("client");
  _status = "connecting";
  _ended = false;
  /** The room's drawings are on the chart. Stays true while the connection is away. */
  _active = false;
  /** The room answered the last hello, so its changes follow on from `_seq`. */
  _ready = false;
  /** The chart is being written to, so what it reports is not an edit. */
  _writing = false;
  _memberId = null;
  _market = null;
  _role = "viewer";
  _members = /* @__PURE__ */ new Map();
  _presences = /* @__PURE__ */ new Map();
  _copy = null;
  /** Own changes the room has not confirmed, oldest first. Only the first one is in flight. */
  _pending = [];
  _previews = /* @__PURE__ */ new Map();
  /** The room with the pending changes on top. */
  _base = /* @__PURE__ */ new Map();
  /** What the chart showed before the edits since. */
  _shown = /* @__PURE__ */ new Map();
  /** The chart's object for a wire copy, so an unchanged drawing keeps its identity. */
  _chartCopies = /* @__PURE__ */ new WeakMap();
  _seenDrawings = null;
  _seenHeld = "";
  /** The user's own drawings of this market. The layout keeps saving these. */
  _own = [];
  /** Drawings this user made in the session. */
  _made = /* @__PURE__ */ new Set();
  /** Own main-pane drawings that cannot be shared but stay in sight. */
  _notShared = /* @__PURE__ */ new Set();
  /** Own edits only, shared and private in the order they were made. */
  _undoSteps = [];
  _redoSteps = [];
  /** The step a drag or text placement is still adding to. */
  _openStep = null;
  /** What could be redone before that step. It can be again when the step comes to nothing. */
  _redoBeforeOpen = [];
  /** Drawings of own steps that left the room: their last `rev`, and whether the user deleted them. */
  _gone = /* @__PURE__ */ new Map();
  /** Who else last changed or deleted a drawing of an own step. */
  _changedBy = /* @__PURE__ */ new Map();
  _canUndo = false;
  _canRedo = false;
  _answerTimer = null;
  _pingTimer = null;
  /** Something came in since the last ping. */
  _isHeard = false;
  /** Characters received on this connection. */
  _seenChars = 0;
  _seenSender = new LatestSender(SEEN_INTERVAL_MS, () => {
    if (this._ready) this._options.transport.send({ type: "seen", chars: this._seenChars });
  });
  _isPreviewing = false;
  _isViewOnly = false;
  /** The room was sent a preview and not yet its end. */
  _isPreviewShown = false;
  /** Drawings whose preview changed since the last frame. */
  _previewsToDraw = /* @__PURE__ */ new Set();
  /** What a viewer's hand is on, so one drag is refused once. */
  _refusedHeld = "";
  _unsubscribe = [];
  _listeners = /* @__PURE__ */ new Set();
  _previewSender = new LatestSender(PREVIEW_INTERVAL_MS, (drawing) => {
    const wire = drawing && toWire(drawing, SHARED_SESSION_LIMITS.previewBytes - 64);
    const value = wire?.ok ? wire.value : null;
    if (!this._ready || !canSendSharedMessage(this._role, "preview") || !value && !this._isPreviewShown) return;
    this._isPreviewShown = value !== null;
    this._options.transport.send({ type: "preview", drawing: value });
  });
  _presence = null;
  _presenceSender = new LatestSender(PRESENCE_INTERVAL_MS, (presence) => {
    if (this._ready) this._options.transport.send({ type: "presence", ...presence });
  });
  /** The chart calls this once it holds the session, since a transport may answer at once. */
  connect() {
    const { transport } = this._options;
    this._unsubscribe.push(transport.onMessage((message) => this._handleMessage(message)));
    this._unsubscribe.push(transport.onStatus((status) => this._handleStatus(status)));
    return this;
  }
  get isActive() {
    return this._active;
  }
  /** The user may look at the room but not change it. */
  get isViewOnly() {
    return this._isViewOnly;
  }
  get isEnded() {
    return this._ended;
  }
  get status() {
    return this._status;
  }
  get memberId() {
    return this._memberId;
  }
  get role() {
    return this._role;
  }
  get members() {
    return [...this._members.values()];
  }
  /** Each other member's latest cursor and view. */
  get presences() {
    return this._presences;
  }
  /** Whether every own change has reached the room. */
  get isSynced() {
    return this._ready && this._pending.length === 0;
  }
  /** The drawings the user's own layout keeps while the chart shows the room. */
  get ownDrawings() {
    return this._own;
  }
  get canUndo() {
    return this._canUndo;
  }
  get canRedo() {
    return this._canRedo;
  }
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
  /** Shares this member's cursor and view. The latest wins; it is sent again after a reconnect. */
  sendPresence(presence) {
    if (this._ended) return;
    this._presence = presence;
    if (this._ready) this._presenceSender.push(presence);
  }
  /** Asks everyone to come to this member's view. False for a viewer, and without a connection. */
  bringEveryone() {
    if (!this._ready || !canSendSharedMessage(this._role, "bring")) return false;
    this._options.transport.send({ type: "bring" });
    return true;
  }
  /**
   * Takes back the last thing the user did, shared or private. When someone else changed those drawings since,
   * nothing happens but an `undoSkipped`, and the next undo takes the step before.
   */
  undo() {
    return this._step("undo");
  }
  redo() {
    return this._step("redo");
  }
  /** The chart calls this when it refused a viewer's command, so the host can say why nothing happened. */
  reportViewOnly() {
    if (this._isViewOnly) this._emit({ type: "rejected", reason: "readOnly", drawingIds: [] });
  }
  /** Leaves the session and shows the user's own drawings again. */
  leave() {
    this._end("left");
  }
  /** The chart calls this after every change of its drawings, and when a drag or text placement ends. */
  handleChartChange() {
    if (!this._active || this._writing) return;
    this._captureEdits();
    this._show();
  }
  /** The chart calls this when its market may have changed. A session never follows it to another one. */
  handleMarketChange(market) {
    if (this._market !== null && !isSameMarket(market, this._market)) this._end("marketChanged");
  }
  /** Runs `update` without sharing its edits yet. They go with the end of the drag it starts. */
  runBeforeDrag(update) {
    const wasWriting = this._writing;
    this._writing = true;
    try {
      return update();
    } finally {
      this._writing = wasWriting;
    }
  }
  /** Runs `update` with the user's own drawings on the chart, so replacing them never touches the room. */
  runWithOwnDrawings(update) {
    if (!this._active || this._writing) return update();
    this._writing = true;
    try {
      this._chart.showDrawings(this._own);
      return update();
    } finally {
      const own = this._chart.getDrawings();
      if (!isSameList(own, this._own)) {
        this._own = own;
        const keepShared = (step) => step.shared.length > 0 ? { ...step, own: null } : [];
        this._undoSteps = this._undoSteps.flatMap(keepShared);
        this._redoSteps = this._redoSteps.flatMap(keepShared);
        this._openStep = null;
      }
      this._writing = false;
      if (this._active) this._keepImages();
      this._show();
    }
  }
  // -- Messages ---------------------------------------------------------------------------------
  _emit(event) {
    for (const listener of [...this._listeners]) listener(event);
  }
  _handleStatus(status) {
    if (this._ended) return;
    this._status = status;
    this._ready = false;
    this._stopWaiting();
    this._stopPinging();
    this._seenSender.stop();
    this._seenChars = 0;
    this._clearOthers();
    this._emit({ type: "status", status });
    if (status === "open" && !this._ended) {
      this._sayHello();
      this._pingAfter(SHARED_SESSION_LIMITS.pingInterval);
    }
    this._show();
  }
  _clearOthers() {
    for (const memberId of [...this._previews.keys()]) this._setPreview(memberId, null);
    const memberIds = [...this._presences.keys()];
    this._presences.clear();
    for (const memberId of memberIds) this._emit({ type: "presence", memberId, presence: null });
  }
  /** Also asks for the whole room again when a change went missing. */
  _sayHello() {
    this._ready = false;
    this._waitForAnswer(ANSWER_LIMIT_MS);
    this._options.transport.send({
      type: "hello",
      v: SHARED_SESSION_VERSION,
      clientId: this._clientId,
      ...this._copy && { lastSeq: this._copy.seq }
    });
  }
  _stopPinging() {
    if (this._pingTimer !== null) clearTimeout(this._pingTimer);
    this._pingTimer = null;
  }
  _pingAfter(delayMs) {
    this._pingTimer = setTimeout(() => this._ping(), delayMs);
  }
  _ping() {
    this._isHeard = false;
    this._options.transport.send(SHARED_PING);
    const due = Date.now() + PONG_LIMIT_MS;
    this._pingTimer = setTimeout(() => {
      this._pingTimer = null;
      if (this._isHeard) this._pingAfter(SHARED_SESSION_LIMITS.pingInterval - PONG_LIMIT_MS);
      else if (Date.now() > due + PONG_LIMIT_MS) this._ping();
      else this._emit({ type: "unresponsive" });
    }, PONG_LIMIT_MS);
  }
  _stopWaiting() {
    if (this._answerTimer !== null) clearTimeout(this._answerTimer);
    this._answerTimer = null;
  }
  _waitForAnswer(delayMs, next = () => this._sayHello()) {
    this._stopWaiting();
    this._answerTimer = setTimeout(() => {
      this._answerTimer = null;
      if (!this._ended && this._status === "open") next();
    }, delayMs);
  }
  _handleMessage(raw) {
    if (this._ended) return;
    const isOpen = this._status === "open";
    this._isHeard = true;
    if (isOpen && this._pingTimer === null) this._pingAfter(SHARED_SESSION_LIMITS.pingInterval);
    if (raw === SHARED_PONG) return;
    if (isOpen) this._seenChars += (typeof raw === "string" ? raw : JSON.stringify(raw) ?? "").length;
    const parsed = parseSharedServerMessage(typeof raw === "string" ? readJson(raw) : raw);
    if (!parsed.ok) {
      this._end("invalidMessage", parsed.error);
      return;
    }
    const message = parsed.value;
    if (!isOpen && message.type !== "ended") return;
    if (this._ready) this._seenSender.push(null);
    switch (message.type) {
      case "welcome":
        this._handleWelcome(message);
        return;
      case "ended":
        this._end(message.reason);
        return;
    }
    if (!this._ready) return;
    switch (message.type) {
      case "changes":
        this._handleChanges(message);
        return;
      case "rejected":
        this._handleRejected(message);
        return;
      case "preview":
        if (message.memberId === this._memberId) return;
        if (this._isMember(message.memberId)) this._setPreview(message.memberId, message.drawing);
        return;
      case "presence": {
        const { type: _type, memberId, ...presence } = message;
        if (memberId === this._memberId) return;
        if (!this._isMember(memberId)) return;
        this._presences.set(memberId, presence);
        this._emit({ type: "presence", memberId, presence });
        return;
      }
      case "bring":
        if (message.memberId === this._memberId || !this._isMember(message.memberId)) return;
        this._emit({ type: "bring", memberId: message.memberId });
        return;
      case "member":
        this._handleMember(message);
    }
  }
  /** The room never speaks of someone it did not introduce, so then the session ends. */
  _isMember(memberId) {
    if (this._members.has(memberId)) return true;
    this._end("unknownMember");
    return false;
  }
  _setPreview(memberId, drawing) {
    const previous = this._previews.get(memberId);
    clearTimeout(previous?.timer);
    this._previews.delete(memberId);
    if (previous) this._drawPreview(previous.drawing.id);
    if (!drawing) return;
    const timer = setTimeout(() => this._setPreview(memberId, null), PREVIEW_LIMIT_MS);
    this._previews.set(memberId, { drawing, timer });
    this._drawPreview(drawing.id);
  }
  _drawPreview(id) {
    this._previewsToDraw.add(id);
    if (this._previewsToDraw.size === 1) onNextFrame(() => this._drawPreviews());
  }
  /** Swaps only the drawings whose preview changed. Everything else on the chart stays as it is. */
  _drawPreviews() {
    const ids = this._previewsToDraw;
    this._previewsToDraw = /* @__PURE__ */ new Set();
    if (!this._active || this._writing) return;
    const held = new Set(this._getHeldIds());
    const current = this._chart.getDrawings();
    const changed = /* @__PURE__ */ new Map();
    for (const id of ids) {
      const record = this._base.get(id);
      if (!record || held.has(id)) continue;
      const latest = this._getLatest(id, record.drawing);
      if (this._shown.get(id) !== latest) changed.set(id, latest);
    }
    if (changed.size === 0) return;
    for (const [id, drawing] of changed) this._shown.set(id, drawing);
    this._write(current.map((drawing) => changed.get(drawing.id) ?? drawing));
  }
  _handleWelcome(message) {
    if (this._ready && this._copy && message.seq < this._copy.seq) return;
    if (!isSameMarket(message.market, this._chart.getMarket())) {
      this._end("marketMismatch");
      return;
    }
    this._stopWaiting();
    this._memberId = message.memberId;
    this._market = message.market;
    this._members = new Map(message.members.map((member) => [member.memberId, member]));
    this._clearOthers();
    const result = applyToSharedCopy(this._copy, message);
    if (result.type === "overLimit") {
      this._end("limitExceeded");
      return;
    }
    const others = this._takeCopy(result.copy);
    this._ready = true;
    const previousRole = this._role;
    this._role = message.role;
    if (!this._active) this._activate(message);
    this._updateViewOnly();
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    this._seenSender.push(null);
    if (this._presence) this._presenceSender.push(this._presence);
    this._emit({ type: "members", members: this.members });
    if (previousRole !== message.role) this._emit({ type: "role", role: message.role });
    this._emit({ type: "ready" });
    for (const event of others) this._emit(event);
  }
  _activate({ role, seq, drawings }) {
    this._own = this._chart.getDrawings();
    this._active = true;
    this._writing = true;
    try {
      this._chart.onActiveChange(true);
    } finally {
      this._writing = false;
    }
    this._keepImages();
    if (this._takeUnsentEdits()) return;
    if (!this._options.shareOwnDrawings || role !== "owner" || seq > 0 || drawings.length > 0) return;
    const shared = this._own.filter((drawing) => drawing.visible && !this._isOwnOnly(drawing));
    const keys = assignOrderKeys(shared.map(({ id }) => ({ id, z: null })));
    const upserts = [];
    for (const drawing of shared) {
      const wire = this._toWire(drawing);
      if (wire) upserts.push({ kind: "create", drawing: wire, z: keys.get(drawing.id) });
      else this._notShared.add(drawing.id);
    }
    this._queueChange(upserts, []);
  }
  /** Queues what an earlier session of this person could not send. False when there is nothing to take. */
  _takeUnsentEdits() {
    const unsent = this._options.unsentEdits;
    if (!unsent || unsent.changes.length === 0) return false;
    if (unsent.memberId !== this._memberId || !isSameMarket(unsent.market, this._market)) {
      this._emitSkipped(unsent.changes.flatMap(({ upserts }) => upserts));
      return false;
    }
    for (const change of unsent.changes) {
      const checked = checkUnsentChange(change);
      if (typeof checked === "string") {
        for (const { drawing } of change.upserts)
          this._emit({ type: "notShared", drawingId: drawing.id, error: checked });
        continue;
      }
      this._pending.push(checked);
      for (const { kind, drawing } of checked.upserts) {
        if (kind === "create") this._made.add(drawing.id);
        const rev = change.goneRevs[drawing.id];
        if (kind === "restore" && rev !== void 0) this._gone.set(drawing.id, { rev, isOwn: true });
      }
    }
    return this._pending.length > 0;
  }
  /** What the room has not confirmed. What this session was given and could not take yet goes on to the next. */
  _getUnsentEdits() {
    if (!this._active) return this._options.unsentEdits;
    if (this._pending.length === 0) return void 0;
    const changes = this._pending.map((change) => {
      const goneRevs = {};
      for (const { kind, drawing } of change.upserts) {
        const gone = this._gone.get(drawing.id);
        if (kind === "restore" && gone?.isOwn) goneRevs[drawing.id] = gone.rev;
      }
      return { ...change, goneRevs };
    });
    return { memberId: this._memberId, market: this._market, changes };
  }
  _emitSkipped(upserts) {
    if (upserts.length === 0) return;
    const drawings = upserts.map(({ drawing: { id, kind } }) => {
      const memberId = this._changedBy.get(id) ?? null;
      return { id, kind, memberId, name: this._getName(memberId) };
    });
    this._emit({ type: "editSkipped", drawings });
  }
  /** Images are not shared, so the own ones stay in sight, and the host hears that nobody else sees them. */
  _keepImages() {
    for (const { id, kind, paneId } of this._own) {
      if (kind !== "image" || paneId !== SHARED_SESSION_PANE_ID || this._notShared.has(id)) continue;
      this._notShared.add(id);
      this._emit({ type: "notShared", drawingId: id, error: "images are not shared" });
    }
  }
  /** Takes over the room's new version. Drawings that did not change keep the chart's own objects. */
  _takeCopy(copy, own, by) {
    const previous = this._copy?.drawings;
    const others = this._findOthersChanges(copy, by);
    this._copy = copy;
    const steps = [...this._undoSteps, ...this._redoSteps].flatMap(({ shared }) => shared.map(({ id }) => id));
    const waiting = this._pending.flatMap(({ upserts }) => upserts.map(({ drawing }) => drawing.id));
    const needed = /* @__PURE__ */ new Set([...steps, ...waiting]);
    const sent = this._pending[0]?.message?.deletes ?? [];
    for (const id of needed) {
      const known = previous?.get(id);
      const next = copy.drawings.get(id);
      if (!known || known === next) continue;
      if (next) {
        const isOther = next.by !== this._memberId && !isSameSharedValue(known.drawing, next.drawing);
        if (isOther) this._changedBy.set(id, next.by);
        continue;
      }
      const isOwn = by === void 0 ? sent.some((item) => item.id === id) : by === this._memberId;
      this._gone.set(id, { rev: known.rev, isOwn });
      if (!isOwn) this._changedBy.set(id, by ?? null);
    }
    for (const id of this._gone.keys()) if (!needed.has(id) || copy.drawings.has(id)) this._gone.delete(id);
    for (const id of this._changedBy.keys()) if (!needed.has(id)) this._changedBy.delete(id);
    for (const [id, record] of copy.drawings) {
      const known = previous?.get(id);
      if (known === record) continue;
      const sent2 = own?.upserts.find(({ drawing }) => drawing.id === id)?.drawing ?? known?.drawing;
      const shown = sent2 && (this._chartCopies.get(sent2) ?? sent2);
      if (shown && isSameSharedValue(shown, record.drawing)) this._chartCopies.set(record.drawing, shown);
    }
    return others;
  }
  _getName(memberId) {
    return memberId !== null && this._members.get(memberId)?.name || null;
  }
  /** What others did to drawings this user made or has selected. Without `by` it is a welcome. */
  _findOthersChanges(copy, by) {
    const watched = /* @__PURE__ */ new Set([...this._made, ...this._chart.getSelectedDrawingIds()]);
    const sent = this._pending[0]?.message?.deletes ?? [];
    const events = /* @__PURE__ */ new Map();
    for (const id of watched) {
      const known = this._copy?.drawings.get(id);
      const next = copy.drawings.get(id);
      if (!known || known === next || !this._base.has(id)) continue;
      if (next && isSameSharedValue(known.drawing, next.drawing)) continue;
      if (!next && by === void 0 && sent.some((item) => item.id === id)) continue;
      const memberId = next?.by ?? by ?? null;
      if (memberId === this._memberId) continue;
      const action = next ? "changed" : "deleted";
      const key = JSON.stringify([action, memberId]);
      const drawings = [...events.get(key)?.drawings ?? [], { id, kind: known.drawing.kind }];
      events.set(key, { type: "changedByOther", action, memberId, name: this._getName(memberId), drawings });
    }
    return [...events.values()];
  }
  _handleChanges(message) {
    const { opId, by, upserts } = message;
    const result = applyToSharedCopy(this._copy, message);
    if (result.type === "gap") {
      this._sayHello();
      return;
    }
    if (result.type === "overLimit") {
      this._end("limitExceeded");
      return;
    }
    const isOwn = by === this._memberId && this._pending[0]?.message?.opId === opId;
    const own = isOwn ? this._pending.shift() : void 0;
    let others = [];
    if (result.type === "applied") {
      others = this._takeCopy(result.copy, own, by);
      const previewed = this._previews.get(by)?.drawing.id;
      if (upserts.some(({ drawing }) => drawing.id === previewed)) this._setPreview(by, null);
    }
    this._rebuildBase();
    this._show();
    if (own) {
      this._stopWaiting();
      this._sendNextChange();
    }
    for (const event of others) this._emit(event);
  }
  _handleRejected({ opId, reason, current }) {
    const change = this._pending[0];
    if (!change?.message || change.message.opId !== opId) return;
    const { upserts, deletes } = change.message;
    const named = /* @__PURE__ */ new Set([...upserts.map(({ drawing }) => drawing.id), ...deletes.map(({ id }) => id)]);
    if (current.some(({ drawing }) => !named.has(drawing.id))) {
      this._end("invalidMessage", "rejected names other drawings");
      return;
    }
    if (reason === "rateLimited") {
      this._waitForAnswer(RATE_LIMIT_RETRY_MS, () => this._sendNextChange());
      return;
    }
    this._stopWaiting();
    const drawingIds = [...change.upserts.map(({ drawing }) => drawing.id), ...change.deletes];
    const isSettled = reason === "gone" ? this._dropGone(change, current) : reason === "idTaken" && this._renew(change);
    if (isSettled) {
      change.message = null;
      change.opId = createRandomId("op");
    } else this._pending.shift();
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    if (isSettled) return;
    const refused = new Set(drawingIds);
    this._undoSteps = this._undoSteps.filter(
      (step) => !step.shared.some(({ id }) => refused.has(id)) || this._isUntouched(step, "before")
    );
    const isRefusedUndo = (step) => step.shared.some(({ id }) => refused.has(id)) && !this._isUntouched(step, "after");
    const undone = this._redoSteps.filter(isRefusedUndo);
    this._redoSteps = this._redoSteps.filter((step) => !undone.includes(step));
    this._undoSteps.push(...undone.filter((step) => this._isUntouched(step, "before")));
    this._reportUndo();
    this._emit({ type: "rejected", reason, drawingIds });
  }
  /** Leaves out the edits of drawings someone deleted, so the rest can go again. False when there were none. */
  _dropGone(change, current) {
    const known = new Set(current.map(({ drawing }) => drawing.id));
    const isGone = ({ kind, drawing }) => kind === "edit" && !known.has(drawing.id);
    const gone = change.upserts.filter(isGone);
    change.upserts = change.upserts.filter((upsert) => !isGone(upsert));
    this._emitSkipped(gone);
    return gone.length > 0;
  }
  /** Gives the change's new drawings new ids, here and in the changes after it. False when it has none. */
  _renew(change) {
    const created = change.upserts.filter(({ kind }) => kind === "create").map(({ drawing }) => drawing.id);
    const ids = new Map(created.map((id) => [id, createUserDrawingId()]));
    const renew = (record) => {
      const id = ids.get(record.drawing.id);
      if (id === void 0) return record;
      const drawing = { ...record.drawing, id };
      this._chartCopies.set(drawing, { ...this._chartCopies.get(record.drawing) ?? record.drawing, id });
      return { ...record, drawing };
    };
    for (const pending of this._pending) {
      pending.upserts = pending.upserts.map(renew);
      pending.deletes = pending.deletes.map((id) => ids.get(id) ?? id);
    }
    const renewStep = (step) => ({
      ...step,
      shared: step.shared.map(({ id, before, after }) => ({
        id: ids.get(id) ?? id,
        before: before && renew(before),
        after: after && renew(after)
      }))
    });
    this._undoSteps = this._undoSteps.map(renewStep);
    this._redoSteps = this._redoSteps.map(renewStep);
    this._redoBeforeOpen = this._redoBeforeOpen.map(renewStep);
    for (const [id, renewed] of ids) if (this._made.delete(id)) this._made.add(renewed);
    return ids.size > 0;
  }
  _handleMember(message) {
    if (message.type !== "member") return;
    const memberId = message.event === "joined" ? message.member.memberId : message.memberId;
    if (message.event === "left" && !this._members.has(memberId)) return;
    if (message.event !== "joined" && !this._isMember(memberId)) return;
    if (message.event === "joined" && !this._members.has(memberId)) {
      if (this._members.size >= SHARED_SESSION_LIMITS.members) {
        this._end("limitExceeded");
        return;
      }
    }
    const isDragging = message.event === "renamed" || message.event === "role" && message.role !== "viewer";
    if (!isDragging) this._setPreview(memberId, null);
    if (message.event === "joined") this._members.set(message.member.memberId, message.member);
    else if (message.event === "left") {
      this._members.delete(message.memberId);
      if (this._presences.delete(message.memberId)) {
        this._emit({ type: "presence", memberId: message.memberId, presence: null });
      }
    } else {
      const member = this._members.get(message.memberId);
      if (member) {
        const update = message.event === "role" ? { role: message.role } : { name: message.name };
        this._members.set(message.memberId, { ...member, ...update });
      }
      if (message.event === "role" && message.memberId === this._memberId) {
        this._role = message.role;
        this._updateViewOnly();
        this._show();
        this._emit({ type: "role", role: message.role });
      }
    }
    this._emit({ type: "members", members: this.members });
  }
  /** A drag of an own drawing shows in the own drawings while it lasts. One that is cut short goes back. */
  _dropOpenStep() {
    const open = this._openStep;
    this._openStep = null;
    if (!open?.own || open !== this._undoSteps.at(-1)) return;
    this._undoSteps.pop();
    this._redoSteps = this._redoBeforeOpen;
    this._own = open.own.before;
    this._chart.onOwnDrawingsChange();
  }
  _updateViewOnly() {
    const isViewOnly = this._active && this._role === "viewer";
    if (isViewOnly === this._isViewOnly) return;
    this._isViewOnly = isViewOnly;
    const wasWriting = this._writing;
    this._writing = true;
    try {
      this._previewSender.stop();
      this._isPreviewing = false;
      this._isPreviewShown = false;
      if (isViewOnly) this._dropOpenStep();
      this._chart.onViewOnlyChange(isViewOnly);
    } finally {
      this._writing = wasWriting;
    }
  }
  _end(reason, detail) {
    if (this._ended) return;
    const unsent = this._getUnsentEdits();
    this._ended = true;
    this._ready = false;
    this._status = "closed";
    this._stopWaiting();
    this._previewSender.stop();
    this._presenceSender.stop();
    this._seenSender.stop();
    this._stopPinging();
    for (const memberId of [...this._previews.keys()]) this._setPreview(memberId, null);
    this._presences.clear();
    this._members.clear();
    for (const unsubscribe of this._unsubscribe) unsubscribe();
    if (this._active) {
      this._active = false;
      this._writing = true;
      this._chart.showDrawings(this._own);
      this._undoSteps = [];
      this._redoSteps = [];
      this._openStep = null;
      this._gone.clear();
      this._changedBy.clear();
      this._canUndo = false;
      this._canRedo = false;
      this._chart.onActiveChange(false);
      this._updateViewOnly();
      this._writing = false;
    }
    this._options.transport.close();
    this._emit({ type: "ended", reason, ...detail !== void 0 && { detail }, ...unsent && { unsent } });
  }
  // -- Own edits --------------------------------------------------------------------------------
  _toWire(drawing) {
    const wire = toWire(drawing, SHARED_SESSION_LIMITS.messageBytes - 1024);
    if (!wire.ok) {
      this._emit({ type: "notShared", drawingId: drawing.id, error: wire.error });
      return null;
    }
    this._chartCopies.set(wire.value, drawing);
    return wire.value;
  }
  _isOwnOnly({ id, paneId }) {
    return !this._shown.has(id) && (paneId !== SHARED_SESSION_PANE_ID || this._notShared.has(id));
  }
  /** Compares the chart with what it was last given. Commands and their affected ids are not asked. */
  _captureEdits() {
    const drawings = this._chart.getDrawings();
    const held = new Set(this._chart.getHeldDrawingIds());
    const heldKey = [...held].join("\n");
    if (drawings === this._seenDrawings && heldKey === this._seenHeld) return;
    this._seenDrawings = drawings;
    this._seenHeld = heldKey;
    if (this._isViewOnly) {
      this._refuseEdits(drawings, heldKey);
      return;
    }
    const present = /* @__PURE__ */ new Set();
    const order = [];
    const edits = /* @__PURE__ */ new Map();
    let preview = null;
    for (const drawing of drawings) {
      const { id } = drawing;
      present.add(id);
      if (this._isOwnOnly(drawing)) continue;
      const original = this._shown.get(id);
      const newest = this._base.get(id);
      if (held.has(id)) {
        if (newest) order.push({ id, z: newest.z });
        if (original && original !== drawing) preview ??= drawing;
        continue;
      }
      if (original === drawing) {
        if (newest) order.push({ id, z: newest.z });
        continue;
      }
      if (original && !newest) continue;
      const edited = original ? mergeDrawingEdit(original, drawing, newest.drawing) : drawing;
      const wire = this._toWire(edited);
      if (wire && !(newest && isSameSharedValue(wire, newest.drawing))) edits.set(id, wire);
      if (wire || newest) order.push({ id, z: newest?.z ?? null });
      else this._notShared.add(id);
    }
    const deletes = [...this._shown.keys()].filter((id) => !present.has(id) && this._base.has(id));
    const keys = assignOrderKeys(order);
    const upserts = [.../* @__PURE__ */ new Set([...edits.keys(), ...keys.keys()])].map((id) => {
      const known = this._base.get(id);
      const drawing = edits.get(id) ?? known.drawing;
      return { kind: known ? "edit" : "create", drawing, z: keys.get(id) ?? known.z };
    });
    const after = new Map(deletes.map((id) => [id, null]));
    for (const { drawing, z } of upserts) after.set(drawing.id, { drawing, z });
    const items = [...after].map(([id, left]) => ({ id, before: this._base.get(id) ?? null, after: left }));
    if (items.length > 0) {
      this._queueChange(upserts, deletes);
      this._rebuildBase();
    }
    this._recordStep(items, this._captureOwnEdits(drawings), heldKey);
    if (preview || this._isPreviewing) this._previewSender.push(preview);
    this._isPreviewing = preview !== null;
    this._sendNextChange();
  }
  /** Remembers one thing the user did. All that happens during one drag or text placement is one step. */
  _recordStep(items, own, heldKey) {
    const open = this._openStep === this._undoSteps.at(-1) ? this._openStep : null;
    if (items.length > 0 || own) {
      if (open) this._undoSteps.pop();
      const shared = new Map(open?.shared.map((item) => [item.id, item]));
      for (const item of items) shared.set(item.id, { ...item, before: shared.get(item.id)?.before ?? item.before });
      let ownPart = own ? { before: open?.own?.before ?? own.before, after: own.after } : open?.own ?? null;
      if (ownPart && isSameList(ownPart.before, ownPart.after)) {
        this._own = ownPart.before;
        ownPart = null;
      }
      if (!open) this._redoBeforeOpen = this._redoSteps;
      const step = { shared: [...shared.values()], own: ownPart };
      if (step.shared.length > 0 || step.own) {
        this._openStep = step;
        this._undoSteps.push(step);
        if (this._undoSteps.length > UNDO_CAPACITY) this._undoSteps.shift();
        this._redoSteps = [];
      } else {
        this._openStep = null;
        this._redoSteps = this._redoBeforeOpen;
      }
    }
    if (heldKey === "") this._openStep = null;
  }
  /** Whether every drawing of the step is still as the step left it. */
  _isUntouched({ shared, own }, side) {
    if (own && this._own !== (side === "before" ? own.after : own.before)) return false;
    return shared.every((item) => this._isItemUntouched(item, side));
  }
  _isItemUntouched(item, side) {
    const now = this._base.get(item.id);
    const left = side === "before" ? item.after : item.before;
    const target = item[side];
    if (!left || !now) return !left && !now && this._gone.get(item.id)?.isOwn !== false;
    if (!isSameSharedValue(now.drawing, left.drawing)) return false;
    return !target || target.z === left.z || now.z === left.z;
  }
  _step(action) {
    if (!this._active || this._isViewOnly || this._chart.getHeldDrawingIds().length > 0) return false;
    const [from, to] = action === "undo" ? [this._undoSteps, this._redoSteps] : [this._redoSteps, this._undoSteps];
    const side = action === "undo" ? "before" : "after";
    const step = from.pop();
    if (!step) return false;
    if (!this._isUntouched(step, side)) {
      this._reportUndo();
      const drawings = step.shared.flatMap((item) => {
        if (this._isItemUntouched(item, side)) return [];
        const memberId = this._changedBy.get(item.id) ?? null;
        const { kind } = (item.before ?? item.after).drawing;
        return { id: item.id, kind, memberId, name: this._getName(memberId) };
      });
      this._emit({ type: "undoSkipped", action, drawings });
      return false;
    }
    const upserts = [];
    const deletes = [];
    for (const { id, before, after } of step.shared) {
      const [target, left] = side === "before" ? [before, after] : [after, before];
      const now = this._base.get(id);
      if (!target) deletes.push(id);
      else {
        const z = now && left?.z === target.z ? now.z : target.z;
        upserts.push({ kind: now ? "edit" : "restore", drawing: target.drawing, z });
      }
    }
    to.push(step);
    if (step.own) {
      this._own = step.own[side];
      this._chart.onOwnDrawingsChange();
    }
    this._queueChange(upserts, deletes);
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    return true;
  }
  _reportUndo() {
    const canEdit = this._active && !this._isViewOnly;
    const canUndo = canEdit && this._undoSteps.length > 0;
    const canRedo = canEdit && this._redoSteps.length > 0;
    if (canUndo === this._canUndo && canRedo === this._canRedo) return;
    this._canUndo = canUndo;
    this._canRedo = canRedo;
    this._chart.onUndoChange();
  }
  /** Tells the host what a viewer tried. The chart is put back right after. */
  _refuseEdits(drawings, heldKey) {
    const own = this._own.filter((drawing) => this._isOwnOnly(drawing));
    const given = new Map([...this._shown, ...own.map((drawing) => [drawing.id, drawing])]);
    const present = new Set(drawings.map(({ id }) => id));
    const edited = drawings.filter((drawing) => given.get(drawing.id) !== drawing);
    const removed = [...given.keys()].filter((id) => !present.has(id));
    if (edited.length + removed.length === 0) return;
    const isSameDrag = heldKey !== "" && heldKey === this._refusedHeld;
    this._refusedHeld = heldKey;
    const drawingIds = [...edited.map(({ id }) => id), ...removed];
    if (!isSameDrag) this._emit({ type: "rejected", reason: "readOnly", drawingIds });
  }
  /** Takes over the own drawings from the chart. Returns both versions when something changed. */
  _captureOwnEdits(drawings) {
    const edited = drawings.filter((drawing) => this._isOwnOnly(drawing));
    const known = this._own.filter((drawing) => this._isOwnOnly(drawing));
    if (edited.length === known.length && edited.every((drawing, index) => drawing === known[index])) return null;
    const waiting = edited[Symbol.iterator]();
    const own = [];
    for (const drawing of this._own) {
      if (!this._isOwnOnly(drawing)) own.push(drawing);
      else {
        const next = waiting.next();
        if (!next.done) own.push(next.value);
      }
    }
    const before = this._own;
    this._own = [...own, ...waiting];
    this._chart.onOwnDrawingsChange();
    return { before, after: this._own };
  }
  /** Splits a change that is too large for one message. */
  _queueChange(upserts, deletes) {
    for (const { kind, drawing } of upserts) if (kind === "create") this._made.add(drawing.id);
    let change;
    let size = 0;
    const open = (item) => {
      const itemSize = getUtf8Size(JSON.stringify(item)) + 50;
      if (!change || size + itemSize > SHARED_SESSION_LIMITS.messageBytes) {
        change = { opId: createRandomId("op"), upserts: [], deletes: [], message: null };
        this._pending.push(change);
        size = 200;
      }
      size += itemSize;
      return change;
    };
    for (const id of deletes) open(id).deletes.push(id);
    for (const upsert of upserts) open(upsert).upserts.push(upsert);
  }
  /** The change as the room can take it now, or null when someone deleted all it was about. */
  _createMessage({ opId, upserts, deletes }) {
    const room = this._copy.drawings;
    const message = {
      type: "change",
      opId,
      upserts: upserts.flatMap(({ kind, drawing, z }) => {
        if (kind === "create") return { drawing, z, baseRev: 0 };
        const baseRev = room.get(drawing.id)?.rev;
        if (baseRev !== void 0) return { drawing, z, baseRev };
        const gone = this._gone.get(drawing.id);
        return kind === "restore" && gone?.isOwn ? { drawing, z, baseRev: gone.rev, restore: true } : [];
      }),
      deletes: deletes.flatMap((id) => {
        const baseRev = room.get(id)?.rev;
        return baseRev === void 0 ? [] : { id, baseRev };
      })
    };
    return message.upserts.length + message.deletes.length > 0 ? message : null;
  }
  /** One at a time: a change that has to be sent again can then never land on top of a later one. */
  _sendNextChange() {
    if (!this._ready || this._answerTimer !== null) return;
    const skipped = [];
    for (let change = this._pending[0]; change; change = this._pending[0]) {
      if (!change.message) {
        change.message = this._createMessage(change);
        const sent = new Set(change.message?.upserts.map(({ drawing }) => drawing.id));
        skipped.push(...change.upserts.filter(({ drawing }) => !sent.has(drawing.id)));
        change.upserts = change.upserts.filter(({ drawing }) => sent.has(drawing.id));
      }
      if (change.message) {
        this._waitForAnswer(ANSWER_LIMIT_MS);
        this._options.transport.send(change.message);
        break;
      }
      this._pending.shift();
    }
    this._emitSkipped(skipped);
  }
  // -- The chart --------------------------------------------------------------------------------
  _rebuildBase() {
    const base = new Map(this._copy?.drawings);
    for (const { upserts, deletes } of this._pending) {
      for (const id of deletes) base.delete(id);
      for (const { kind, drawing, z } of upserts) {
        const isLost = kind === "edit" || kind === "restore" && this._gone.get(drawing.id)?.isOwn === false;
        if (!isLost || base.has(drawing.id)) base.set(drawing.id, { drawing, z });
      }
    }
    this._base = new Map([...base.values()].sort(compareSharedDrawings).map((record) => [record.drawing.id, record]));
  }
  _getHeldIds() {
    return this._isViewOnly ? [] : this._chart.getHeldDrawingIds();
  }
  /** What to show of a drawing nobody holds here: another member's drag of it, or the room's version. */
  _getLatest(id, drawing) {
    if (this._previews.size > 0 && !this._isEditedLocally(id)) {
      for (const preview of this._previews.values()) if (preview.drawing.id === id) return preview.drawing;
    }
    return this._chartCopies.get(drawing) ?? drawing;
  }
  _write(drawings) {
    this._writing = true;
    try {
      this._chart.showDrawings(drawings);
    } finally {
      this._writing = false;
    }
    this._markSeen();
  }
  _markSeen() {
    this._seenDrawings = this._chart.getDrawings();
    this._seenHeld = this._chart.getHeldDrawingIds().join("\n");
  }
  _isEditedLocally(id) {
    return this._pending.some(({ upserts }) => upserts.some(({ drawing }) => drawing.id === id));
  }
  /** Puts the room, the own changes on it and the other members' drags on the chart. */
  _show() {
    if (!this._active || this._writing) return;
    const current = this._chart.getDrawings();
    const held = new Set(this._getHeldIds());
    const heldDrawings = new Map(current.filter(({ id }) => held.has(id)).map((drawing) => [drawing.id, drawing]));
    const shown = /* @__PURE__ */ new Map();
    const drawings = [];
    for (const [id, { drawing }] of this._base) {
      const latest = this._getLatest(id, drawing);
      const heldDrawing = heldDrawings.get(id);
      drawings.push(heldDrawing ?? latest);
      shown.set(id, heldDrawing ? this._shown.get(id) ?? latest : latest);
    }
    for (const [id, drawing] of heldDrawings) {
      if (!shown.has(id) && !this._shown.has(id) && !this._isOwnOnly(drawing)) drawings.push(drawing);
    }
    this._shown = shown;
    drawings.push(...this._own.filter((drawing) => this._isOwnOnly(drawing)));
    if (drawings.length !== current.length || drawings.some((drawing, index) => drawing !== current[index])) {
      this._write(drawings);
    } else this._markSeen();
    this._reportUndo();
  }
};
export {
  SharedDrawingSession,
  mergeDrawingEdit,
  replaceShownDrawings
};
