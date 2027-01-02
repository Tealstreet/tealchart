import type { PlotOutput } from '@tealstreet/tealscript';
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native';
import type { IndicatorOutputReadout } from '../../rendering/indicatorOutputReadouts';
import type { IndicatorInstance, PlotStyleOverride } from '../../state/chartState';
import type { Bar, ResolutionString } from '../../types';
import type { NativeCrosshairSharedValues } from '../interaction/nativeCrosshair';
import type { NativeOverlayActionHitTarget } from '../interaction/nativeOverlayActionGestures';
import type { NativeLeftToolRailLayout } from '../utils/leftToolRailLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeLiveTailBar } from './nativeLiveTail';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeLegendLiveSource } from './useNativeLegendLiveValue';

import React from 'react';

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import {
  LEGEND_BACKGROUND_OPACITY,
  LOADING_DOT_COUNT,
  LOADING_DOT_MAX_OPACITY,
  LOADING_DOT_MIN_OPACITY,
  LOADING_DOT_PERIOD_MS,
  LOADING_DOT_STAGGER_MS,
} from '../../constants';
import { getTranslation } from '../../i18n/defaults';
import { getSharedNoticeLabel } from '../../indicators/sharedNotice';
import {
  getIndicatorOutputReadouts,
  resolveIndicatorReadoutSourceIndex,
} from '../../rendering/indicatorOutputReadouts';
import { getResolutionLabel } from '../../state/chartState';
import { withColorAlpha } from '../../utils/colorAlpha';
import { nativeCrosshairXToTime } from '../interaction/nativeCrosshairContextMenu';
import { useNativeCallback } from '../interaction/useNativeCallback';
import { formatNativeTradeLinePrice } from '../utils/tradeLineLayout';
import { NativeDrawingIcon } from './NativeDrawingIcon';
import { NativeFloatingOverlay } from './NativeFloatingOverlay';
import { NativeIndicatorStyleOverlay } from './NativeIndicatorStyleOverlay';
import { isNativeMainPaneVisible } from './nativeSharedViewport';
import { NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER, useNativeFontScale } from './nativeTextScaling';
import { useNativeLegendLiveSource, useNativeLegendLiveValue } from './useNativeLegendLiveValue';

export interface NativeLegendIndicator {
  id: string;
  inputs: Record<string, unknown>;
  isVisible: boolean;
  name: string;
  sharedNotice?: IndicatorInstance['sharedNotice'];
}

export interface NativeLegendIndicatorPaneInfo {
  inputs?: Record<string, unknown>;
  name?: string;
  overlay: boolean;
  paneId?: string;
  format?: string;
  precision?: number;
  scale?: string;
}

export type NativeLegendActionType = 'removeIndicator' | 'toggleIndicator' | 'dataWindow' | 'style';

export interface NativeLegendActionCommand {
  indicatorId: string;
  type: NativeLegendActionType;
}

export type NativeLegendActionHitTarget = NativeOverlayActionHitTarget<NativeLegendActionCommand>;

export interface NativeChartLegendOverlayProps {
  activeIndicators?: readonly NativeLegendIndicator[];
  bars: readonly Bar[];
  /** Market of `bars`; the live tail only replaces their last bar from the same one. */
  liveMarket?: string;
  /** The live tail as the view reads it, mirrored from `subscribeLiveTail` by the runtime. */
  liveTailBar?: NativeLiveTailBar | null;
  subscribeLiveTail?: (listener: (bar: NativeLiveTailBar | null) => void) => () => void;
  /** Indicator results painted without a chart render; the readouts follow them. */
  subscribeLivePlots?: (listener: (plots: readonly PlotOutput[]) => void) => () => void;
  plots?: readonly PlotOutput[];
  sourceIndex?: number;
  crosshair?: NativeCrosshairSharedValues;
  sharedViewport?: NativeViewportSharedValues;
  dataWindowIndicatorId?: string;
  backgroundColor?: string;
  onOpenDataWindow?: (indicatorId: string) => void;
  onCloseDataWindow?: () => void;
  onOpenStyle?: (indicatorId: string) => void;
  onSaveStyle?: (indicatorId: string, overrides: PlotStyleOverride[]) => void;
  styleOverrides?: Readonly<Record<string, readonly PlotStyleOverride[]>>;
  downColor: string;
  frame: NativeChartFrame;
  gridColor?: string;
  indicatorPaneInfo?: Readonly<Record<string, NativeLegendIndicatorPaneInfo>>;
  interval: string;
  isLoading: boolean;
  leftToolRailLayout: NativeLeftToolRailLayout | null;
  mutedTextColor: string;
  onActionTargetsChange?: (targets: readonly NativeLegendActionHitTarget[]) => void;
  onRemoveIndicator?: (indicatorId: string) => void;
  onToggleIndicator?: (indicatorId: string) => void;
  pricePrecision: number;
  symbol: string;
  /** Whether the host's data is live, shown as a dot. Without it the legend has none. */
  dataLive?: boolean;
  textColor: string;
  upColor: string;
}

const LEGEND_ACTION_HIT_SLOP = { left: 6, right: 6, top: 6, bottom: 6 };

function formatNativeLegendPrice(value: number, pricePrecision: number): string {
  return formatNativeTradeLinePrice(value, pricePrecision);
}

function formatNativeLegendInputValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  return String(value);
}

function formatNativeLegendInputs(inputs: Record<string, unknown> | undefined): string {
  if (!inputs) return '';

  return Object.values(inputs)
    .map(formatNativeLegendInputValue)
    .filter((value): value is string => Boolean(value))
    .slice(0, 4)
    .join(' · ');
}

function getNativeLegendLeft(frame: NativeChartFrame, leftToolRailLayout: NativeLeftToolRailLayout | null): number {
  return Math.max(
    frame.contentLeft + 6,
    leftToolRailLayout?.collapsed ? 12 : (leftToolRailLayout?.railRect.width ?? 0) + 8,
  );
}

function isOverlayLegendIndicator(
  indicator: NativeLegendIndicator,
  paneInfo: Readonly<Record<string, NativeLegendIndicatorPaneInfo>>,
): boolean {
  return paneInfo[indicator.id]?.overlay !== false;
}

interface NativeIndicatorLegendRowProps {
  liveValues?: React.ReactNode;
  actionKeyPrefix: string;
  indicator: NativeLegendIndicator;
  mutedTextColor: string;
  onActionButtonLayout: (
    key: string,
    action: NativeLegendActionType,
    indicatorId: string,
    event: LayoutChangeEvent,
  ) => void;
  onRemoveIndicator?: (indicatorId: string) => void;
  onRowLayout: (key: string, event: LayoutChangeEvent) => void;
  onToggleIndicator?: (indicatorId: string) => void;
  paneInfo?: NativeLegendIndicatorPaneInfo;
  readouts: readonly IndicatorOutputReadout[];
  editable: boolean;
  onOpenStyle?: (indicatorId: string) => void;
  onOpenDataWindow?: (indicatorId: string) => void;
  textColor: string;
}

interface NativeLegendActionOrigin {
  action: NativeLegendActionType;
  indicatorId: string;
  key: string;
  left: number;
  top: number;
}

interface NativeLegendActionLayout {
  action: NativeLegendActionType;
  button?: LayoutRectangle;
  indicatorId: string;
  rowKey: string;
}

interface NativeIndicatorPaneLegend {
  indicators: NativeLegendIndicator[];
  pane: NativeChartFrame['panes'][number];
}

const ignoreNativeLegendRowLayout = () => undefined;
const ignoreNativeLegendActionButtonLayout = () => undefined;

function areNativeLayoutRectanglesEqual(a: LayoutRectangle | undefined, b: LayoutRectangle): boolean {
  return a?.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export function areNativeLegendActionTargetsEqual(
  a: readonly NativeLegendActionHitTarget[],
  b: readonly NativeLegendActionHitTarget[],
): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (
      left.command.indicatorId !== right.command.indicatorId ||
      left.command.type !== right.command.type ||
      left.enabled !== right.enabled ||
      left.x1 !== right.x1 ||
      left.x2 !== right.x2 ||
      left.y1 !== right.y1 ||
      left.y2 !== right.y2
    ) {
      return false;
    }
  }
  return true;
}

export function resolveNativeLegendActionTargets({
  actionLayouts,
  actionOrigins,
  rowLayouts,
}: {
  actionLayouts: Readonly<Record<string, NativeLegendActionLayout>>;
  actionOrigins: readonly NativeLegendActionOrigin[];
  rowLayouts: Readonly<Record<string, LayoutRectangle>>;
}): NativeLegendActionHitTarget[] {
  const targets: NativeLegendActionHitTarget[] = [];

  for (const origin of actionOrigins) {
    const actionLayout = actionLayouts[origin.key];
    const rowLayout = rowLayouts[actionLayout?.rowKey ?? ''];
    const buttonLayout = actionLayout?.button;
    if (!actionLayout || !rowLayout || !buttonLayout) continue;

    targets.push({
      command: {
        indicatorId: actionLayout.indicatorId,
        type: actionLayout.action,
      },
      enabled: true,
      x1: origin.left + rowLayout.x + buttonLayout.x - LEGEND_ACTION_HIT_SLOP.left,
      x2: origin.left + rowLayout.x + buttonLayout.x + buttonLayout.width + LEGEND_ACTION_HIT_SLOP.right,
      y1: origin.top + rowLayout.y + buttonLayout.y - LEGEND_ACTION_HIT_SLOP.top,
      y2: origin.top + rowLayout.y + buttonLayout.y + buttonLayout.height + LEGEND_ACTION_HIT_SLOP.bottom,
    });
  }

  return targets;
}

function renderNativeIndicatorLegendRow({
  liveValues,
  actionKeyPrefix,
  indicator,
  mutedTextColor,
  onActionButtonLayout,
  onRemoveIndicator,
  onRowLayout,
  onToggleIndicator,
  paneInfo,
  readouts,
  editable,
  onOpenStyle,
  onOpenDataWindow,
  textColor,
}: NativeIndicatorLegendRowProps) {
  const { name, notice } = getSharedNoticeLabel({ ...indicator, name: paneInfo?.name || indicator.name });
  const inputsText = notice ?? formatNativeLegendInputs(paneInfo?.inputs ?? indicator.inputs);
  const rowOpacity = indicator.isVisible ? 1 : 0.52;
  const rowKey = `${actionKeyPrefix}:${indicator.id}`;
  const toggleActionKey = `${rowKey}:toggleIndicator`;
  const removeActionKey = `${rowKey}:removeIndicator`;

  return (
    <View
      key={indicator.id}
      onLayout={(event) => onRowLayout(rowKey, event)}
      pointerEvents="box-none"
      style={[styles.indicatorRow, { opacity: rowOpacity }]}
    >
      <View pointerEvents="none" style={styles.indicatorTextGroup}>
        <Text
          maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={[styles.indicatorName, { color: textColor }]}
        >
          {name}
        </Text>
        {inputsText ? (
          <Text
            maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            style={[styles.indicatorInputs, { color: mutedTextColor }]}
          >
            {inputsText}
          </Text>
        ) : null}
      </View>
      {liveValues ?? renderNativeStatusReadouts(readouts)}
      {onOpenStyle && editable ? (
        <Pressable
          accessibilityLabel={`Edit ${name} Style`}
          accessibilityRole="button"
          hitSlop={6}
          onLayout={(event) => onActionButtonLayout(`${rowKey}:style`, 'style', indicator.id, event)}
          onPress={() => onOpenStyle(indicator.id)}
          style={styles.iconButton}
        >
          <NativeDrawingIcon name="gear" color={mutedTextColor} size={14} strokeWidth={2} />
        </Pressable>
      ) : null}
      {onOpenDataWindow && readouts.some((readout) => readout.dataWindow) ? (
        <Pressable
          accessibilityLabel={`Open ${name} Data Window`}
          accessibilityRole="button"
          hitSlop={6}
          onLayout={(event) => onActionButtonLayout(`${rowKey}:dataWindow`, 'dataWindow', indicator.id, event)}
          onPress={() => onOpenDataWindow(indicator.id)}
          style={styles.iconButton}
        >
          <NativeDrawingIcon name="objectTree" color={mutedTextColor} size={14} strokeWidth={2} />
        </Pressable>
      ) : null}
      {onToggleIndicator ? (
        <Pressable
          accessibilityLabel={indicator.isVisible ? `Hide ${name}` : `Show ${name}`}
          accessibilityRole="button"
          hitSlop={6}
          onLayout={(event) => onActionButtonLayout(toggleActionKey, 'toggleIndicator', indicator.id, event)}
          onPress={() => onToggleIndicator?.(indicator.id)}
          style={styles.iconButton}
        >
          <NativeDrawingIcon
            color={mutedTextColor}
            name={indicator.isVisible ? 'eye' : 'eyeOff'}
            size={14}
            strokeWidth={2}
          />
        </Pressable>
      ) : null}
      {onRemoveIndicator ? (
        <Pressable
          accessibilityLabel={`Remove ${name}`}
          accessibilityRole="button"
          hitSlop={6}
          onLayout={(event) => onActionButtonLayout(removeActionKey, 'removeIndicator', indicator.id, event)}
          onPress={() => onRemoveIndicator?.(indicator.id)}
          style={styles.iconButton}
        >
          <NativeDrawingIcon color={mutedTextColor} name="trash" size={14} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );
}

function resolveNativeOverlayLegendIndicators(
  activeIndicators: readonly NativeLegendIndicator[],
  indicatorPaneInfo: Readonly<Record<string, NativeLegendIndicatorPaneInfo>>,
): NativeLegendIndicator[] {
  return activeIndicators.filter((indicator) => isOverlayLegendIndicator(indicator, indicatorPaneInfo));
}

function resolveNativeIndicatorPaneLegends({
  activeIndicators,
  frame,
  indicatorPaneInfo,
}: {
  activeIndicators: readonly NativeLegendIndicator[];
  frame: NativeChartFrame;
  indicatorPaneInfo: Readonly<Record<string, NativeLegendIndicatorPaneInfo>>;
}): NativeIndicatorPaneLegend[] {
  return (
    frame.panes
      // Height, not just type: maximising another pane collapses this one to
      // nothing, and its legend would otherwise float over the pane that was
      // maximised - taking its action hit targets, and their reserved gesture
      // zones, along with it.
      .filter((pane) => pane.type === 'indicator' && pane.height > 0)
      .map((pane) => ({
        pane,
        indicators: activeIndicators.filter((indicator) => indicatorPaneInfo[indicator.id]?.paneId === pane.id),
      }))
      .filter((paneLegend) => paneLegend.indicators.length > 0)
  );
}

function resolveNativeLegendActionOrigins({
  indicatorPanes,
  left,
  onRemoveIndicator,
  onToggleIndicator,
  onOpenDataWindow,
  dataWindowIndicatorIds,
  editableIndicatorIds,
  onOpenStyle,
  overlayIndicators,
  top,
}: {
  indicatorPanes: readonly NativeIndicatorPaneLegend[];
  left: number;
  onRemoveIndicator?: (indicatorId: string) => void;
  onToggleIndicator?: (indicatorId: string) => void;
  onOpenDataWindow?: (indicatorId: string) => void;
  dataWindowIndicatorIds?: ReadonlySet<string>;
  editableIndicatorIds?: ReadonlySet<string>;
  onOpenStyle?: (indicatorId: string) => void;
  overlayIndicators: readonly NativeLegendIndicator[];
  top: number;
}): NativeLegendActionOrigin[] {
  const origins: NativeLegendActionOrigin[] = [];
  const appendOrigins = (indicator: NativeLegendIndicator, blockTop: number, actionKeyPrefix: string) => {
    const rowKey = `${actionKeyPrefix}:${indicator.id}`;
    if (onOpenStyle && editableIndicatorIds?.has(indicator.id)) {
      origins.push({ action: 'style', indicatorId: indicator.id, key: `${rowKey}:style`, left, top: blockTop });
    }
    if (onOpenDataWindow && dataWindowIndicatorIds?.has(indicator.id)) {
      origins.push({
        action: 'dataWindow',
        indicatorId: indicator.id,
        key: `${rowKey}:dataWindow`,
        left,
        top: blockTop,
      });
    }
    if (onToggleIndicator) {
      origins.push({
        action: 'toggleIndicator',
        indicatorId: indicator.id,
        key: `${rowKey}:toggleIndicator`,
        left,
        top: blockTop,
      });
    }
    if (onRemoveIndicator) {
      origins.push({
        action: 'removeIndicator',
        indicatorId: indicator.id,
        key: `${rowKey}:removeIndicator`,
        left,
        top: blockTop,
      });
    }
  };

  for (const indicator of overlayIndicators) {
    appendOrigins(indicator, top, 'main');
  }
  for (const { pane, indicators } of indicatorPanes) {
    for (const indicator of indicators) {
      appendOrigins(indicator, pane.top + 6, pane.id);
    }
  }

  return origins;
}

type NativeOhlcProps = Pick<
  NativeChartLegendOverlayProps,
  'bars' | 'sourceIndex' | 'liveMarket' | 'liveTailBar' | 'pricePrecision' | 'downColor' | 'upColor'
>;

function resolveNativeOhlc({
  bars,
  sourceIndex,
  liveMarket,
  liveTailBar,
  pricePrecision,
  downColor,
  upColor,
}: NativeOhlcProps) {
  const selectedIndex = sourceIndex ?? bars.length - 1;
  const selectedBar = bars[selectedIndex] ?? null;
  const latestBar =
    selectedBar &&
    selectedIndex === bars.length - 1 &&
    liveTailBar &&
    liveMarket &&
    liveTailBar.market === liveMarket &&
    liveTailBar.time === selectedBar.time
      ? { ...selectedBar, ...liveTailBar }
      : selectedBar;
  const previousBar = bars[selectedIndex - 1] ?? null;
  const change = latestBar && previousBar ? latestBar.close - previousBar.close : 0;
  const valueColor = change < 0 ? downColor : upColor;
  const ohlcItems: Array<readonly [string, string]> = latestBar
    ? ([
        ['O', formatNativeLegendPrice(latestBar.open, pricePrecision)],
        ['H', formatNativeLegendPrice(latestBar.high, pricePrecision)],
        ['L', formatNativeLegendPrice(latestBar.low, pricePrecision)],
        ['C', formatNativeLegendPrice(latestBar.close, pricePrecision)],
      ] as const)
    : [];
  return { valueColor, ohlcItems };
}

function renderNativeOhlc(
  { valueColor, ohlcItems }: ReturnType<typeof resolveNativeOhlc>,
  mutedTextColor: string,
  textGroundColor: string,
) {
  return (
    ohlcItems.length > 0 && (
      <View pointerEvents="none" style={{ ...styles.ohlcRow, ...styles.textGround, backgroundColor: textGroundColor }}>
        {ohlcItems.map(([label, value]) => (
          <View key={label} style={styles.ohlcItem}>
            <Text
              maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
              style={[styles.ohlcLabel, { color: mutedTextColor }]}
            >
              {label}
            </Text>
            <Text
              maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
              style={[styles.ohlcValue, { color: valueColor }]}
            >
              {value}
            </Text>
          </View>
        ))}
      </View>
    )
  );
}

function equalNativeOhlc(left: ReturnType<typeof resolveNativeOhlc>, right: ReturnType<typeof resolveNativeOhlc>) {
  return (
    left.valueColor === right.valueColor &&
    left.ohlcItems.length === right.ohlcItems.length &&
    left.ohlcItems.every((item, index) => item[1] === right.ohlcItems[index][1])
  );
}

function NativeLegendLiveOhlc({
  source,
  mutedTextColor,
  textGroundColor,
  ...props
}: NativeOhlcProps &
  Pick<NativeChartLegendOverlayProps, 'mutedTextColor'> & {
    textGroundColor: string;
    source: NativeLegendLiveSource<NativeLiveTailBar | null>;
  }) {
  const { bars, sourceIndex, liveMarket, liveTailBar, pricePrecision, downColor, upColor } = props;
  const select = React.useCallback(
    (value: NativeLiveTailBar | null | undefined) =>
      resolveNativeOhlc({
        bars,
        sourceIndex,
        liveMarket,
        liveTailBar: value === undefined ? liveTailBar : value,
        pricePrecision,
        downColor,
        upColor,
      }),
    [bars, sourceIndex, liveMarket, liveTailBar, pricePrecision, downColor, upColor],
  );
  const snapshot = useNativeLegendLiveValue(source, select, equalNativeOhlc);
  return renderNativeOhlc(snapshot, mutedTextColor, textGroundColor);
}

function renderNativeStatusReadouts(readouts: readonly IndicatorOutputReadout[]) {
  return readouts
    .filter((readout) => readout.statusLine)
    .map((readout) => (
      <Text
        maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
        key={readout.plotId}
        accessibilityLabel={`${readout.title}: ${readout.values.join(' · ')}`}
        style={[styles.ohlcValue, { color: readout.color, marginRight: 4 }]}
      >
        {readout.values.join(' · ')}
      </Text>
    ));
}

function renderNativeDataWindowReadouts(readouts: readonly IndicatorOutputReadout[], textColor: string) {
  return readouts
    .filter((readout) => readout.dataWindow)
    .map((readout) => (
      <View key={readout.plotId} style={styles.row}>
        <Text style={{ color: textColor, marginRight: 8 }}>{readout.title}</Text>
        <Text style={[styles.ohlcValue, { color: readout.color }]}>{readout.values.join(' · ')}</Text>
      </View>
    ));
}

function equalNativeReadouts(left: readonly IndicatorOutputReadout[], right: readonly IndicatorOutputReadout[]) {
  return (
    left.length === right.length &&
    left.every((item, index) => {
      const other = right[index];
      return (
        item.plotId === other.plotId &&
        item.title === other.title &&
        item.color === other.color &&
        item.values.length === other.values.length &&
        item.values.every((value, at) => value === other.values[at])
      );
    })
  );
}

function NativeLegendLiveReadouts({
  bars,
  plots,
  sourceIndex,
  indicatorPaneInfo,
  pricePrecision,
  source,
  indicatorId,
  dataWindow,
  textColor,
}: Pick<
  NativeChartLegendOverlayProps,
  'bars' | 'plots' | 'sourceIndex' | 'indicatorPaneInfo' | 'pricePrecision' | 'textColor'
> & { source: NativeLegendLiveSource<readonly PlotOutput[]>; indicatorId: string; dataWindow: boolean }) {
  const select = React.useCallback(
    (value: readonly PlotOutput[] | undefined) =>
      getIndicatorOutputReadouts({
        plots: (value ?? plots ?? []).filter((plot) => (plot.scriptId ?? 'unknown') === indicatorId),
        totalBarCount: bars.length,
        sourceIndex,
        indicatorPaneInfo,
        pricePrecision,
      }).filter((readout) => (dataWindow ? readout.dataWindow : readout.statusLine)),
    [plots, bars.length, sourceIndex, indicatorPaneInfo, pricePrecision, indicatorId, dataWindow],
  );
  // A new committed plot array supersedes the tail painted over the previous one.
  const readouts = useNativeLegendLiveValue(source, select, equalNativeReadouts, plots);
  return dataWindow ? renderNativeDataWindowReadouts(readouts, textColor) : renderNativeStatusReadouts(readouts);
}

interface NativeChartLegendOverlayViewProps extends NativeChartLegendOverlayProps {
  liveTailSource?: NativeLegendLiveSource<NativeLiveTailBar | null>;
  livePlotSource?: NativeLegendLiveSource<readonly PlotOutput[]>;
  onActionButtonLayout: (
    key: string,
    action: NativeLegendActionType,
    indicatorId: string,
    event: LayoutChangeEvent,
  ) => void;
  onRowLayout: (key: string, event: LayoutChangeEvent) => void;
}

function NativeChartLegendOverlayView({
  liveTailSource,
  livePlotSource,
  activeIndicators = [],
  bars,
  dataLive,
  liveMarket,
  liveTailBar,
  plots = [],
  sourceIndex,
  dataWindowIndicatorId,
  backgroundColor = '#171b24',
  onOpenDataWindow,
  onCloseDataWindow,
  onOpenStyle,
  downColor,
  frame,
  gridColor,
  indicatorPaneInfo = {},
  interval,
  isLoading,
  leftToolRailLayout,
  mutedTextColor,
  onActionButtonLayout,
  onRemoveIndicator,
  onRowLayout,
  onToggleIndicator,
  pricePrecision,
  symbol,
  textColor,
  upColor,
}: NativeChartLegendOverlayViewProps) {
  const selectedIndex = sourceIndex ?? bars.length - 1;
  // Tail publications change final samples only; metadata changes arrive in committed
  // plots. Controls and layout can therefore stay on the committed metadata.
  const readouts = getIndicatorOutputReadouts({
    plots,
    totalBarCount: bars.length,
    sourceIndex: selectedIndex,
    indicatorPaneInfo,
    pricePrecision,
  });
  const textGroundColor = withColorAlpha(backgroundColor, LEGEND_BACKGROUND_OPACITY);
  const left = getNativeLegendLeft(frame, leftToolRailLayout);
  const maxWidth = Math.max(120, frame.priceAxisHitLeft - left - 8);
  const top = frame.mainPane.top + 6;
  const overlayIndicators = resolveNativeOverlayLegendIndicators(activeIndicators, indicatorPaneInfo);
  const indicatorPanes = resolveNativeIndicatorPaneLegends({ activeIndicators, frame, indicatorPaneInfo });

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {isNativeMainPaneVisible(frame) ? (
        <View pointerEvents="box-none" style={[styles.legendBlock, { left, maxWidth, top }]}>
          <View pointerEvents="none" style={[styles.row, styles.textGround, { backgroundColor: textGroundColor }]}>
            <Text
              maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[styles.symbol, { color: textColor }]}
            >
              {symbol}
            </Text>
            <Text
              maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
              style={[styles.meta, { color: mutedTextColor }]}
            >
              {getResolutionLabel(interval as ResolutionString)}
            </Text>
            {dataLive !== undefined && (
              <View
                accessible
                accessibilityLabel={getTranslation(undefined, dataLive ? 'dataLive' : 'dataNotLive')}
                accessibilityRole="image"
                style={[
                  styles.statusDot,
                  dataLive ? { backgroundColor: upColor } : { borderColor: mutedTextColor, borderWidth: 1 },
                ]}
              />
            )}
          </View>
          {isLoading && <NativeLegendLoadingDots color={mutedTextColor} />}
          {liveTailSource ? (
            <NativeLegendLiveOhlc
              bars={bars}
              liveMarket={liveMarket}
              liveTailBar={liveTailBar}
              sourceIndex={sourceIndex}
              pricePrecision={pricePrecision}
              downColor={downColor}
              upColor={upColor}
              mutedTextColor={mutedTextColor}
              textGroundColor={textGroundColor}
              source={liveTailSource}
            />
          ) : (
            renderNativeOhlc(
              resolveNativeOhlc({ bars, liveMarket, liveTailBar, sourceIndex, pricePrecision, downColor, upColor }),
              mutedTextColor,
              textGroundColor,
            )
          )}
          {overlayIndicators.map((indicator) =>
            renderNativeIndicatorLegendRow({
              actionKeyPrefix: 'main',
              indicator,
              mutedTextColor,
              onActionButtonLayout,
              onRemoveIndicator,
              onRowLayout,
              onToggleIndicator,
              paneInfo: indicatorPaneInfo[indicator.id],
              readouts: readouts.filter((readout) => readout.scriptId === indicator.id),
              liveValues: livePlotSource ? (
                <NativeLegendLiveReadouts
                  bars={bars}
                  plots={plots}
                  sourceIndex={sourceIndex}
                  indicatorPaneInfo={indicatorPaneInfo}
                  pricePrecision={pricePrecision}
                  source={livePlotSource}
                  indicatorId={indicator.id}
                  textColor={textColor}
                  dataWindow={false}
                />
              ) : undefined,
              onOpenDataWindow,
              onOpenStyle,
              editable: plots.some((plot) => plot.scriptId === indicator.id && plot.editable !== false),
              textColor,
            }),
          )}
        </View>
      ) : null}

      {dataWindowIndicatorId && onCloseDataWindow ? (
        <NativeFloatingOverlay
          visible
          onRequestClose={onCloseDataWindow}
          backdropAccessibilityLabel="Close Data Window"
          contentContainerStyle={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <ScrollView style={{ backgroundColor, padding: 16, borderRadius: 8, maxWidth: '90%', maxHeight: '80%' }}>
            <Text style={{ color: textColor, fontWeight: '600', marginBottom: 8 }}>Data Window</Text>
            {livePlotSource ? (
              <NativeLegendLiveReadouts
                bars={bars}
                plots={plots}
                sourceIndex={sourceIndex}
                indicatorPaneInfo={indicatorPaneInfo}
                pricePrecision={pricePrecision}
                source={livePlotSource}
                indicatorId={dataWindowIndicatorId}
                textColor={textColor}
                dataWindow
              />
            ) : (
              renderNativeDataWindowReadouts(
                readouts.filter((readout) => readout.scriptId === dataWindowIndicatorId),
                textColor,
              )
            )}
            <Pressable
              accessibilityLabel="Close Data Window"
              accessibilityRole="button"
              onPress={onCloseDataWindow}
              style={{ paddingTop: 12 }}
            >
              <Text style={{ color: textColor }}>Close</Text>
            </Pressable>
          </ScrollView>
        </NativeFloatingOverlay>
      ) : null}
      {indicatorPanes.map(({ pane, indicators }) => (
        <View
          key={pane.id}
          pointerEvents="box-none"
          style={[
            styles.legendBlock,
            styles.paneLegendBlock,
            { borderColor: gridColor, left, maxWidth, top: pane.top + 6 },
          ]}
        >
          {indicators.map((indicator) =>
            renderNativeIndicatorLegendRow({
              actionKeyPrefix: pane.id,
              indicator,
              mutedTextColor,
              onActionButtonLayout,
              onRemoveIndicator,
              onRowLayout,
              onToggleIndicator,
              paneInfo: indicatorPaneInfo[indicator.id],
              readouts: readouts.filter((readout) => readout.scriptId === indicator.id),
              liveValues: livePlotSource ? (
                <NativeLegendLiveReadouts
                  bars={bars}
                  plots={plots}
                  sourceIndex={sourceIndex}
                  indicatorPaneInfo={indicatorPaneInfo}
                  pricePrecision={pricePrecision}
                  source={livePlotSource}
                  indicatorId={indicator.id}
                  textColor={textColor}
                  dataWindow={false}
                />
              ) : undefined,
              onOpenDataWindow,
              onOpenStyle,
              editable: plots.some((plot) => plot.scriptId === indicator.id && plot.editable !== false),
              textColor,
            }),
          )}
        </View>
      ))}
    </View>
  );
}

export function NativeChartLegendOverlayImpl(props: NativeChartLegendOverlayProps) {
  return NativeChartLegendOverlayView({
    ...props,
    onActionButtonLayout: ignoreNativeLegendActionButtonLayout,
    onRowLayout: ignoreNativeLegendRowLayout,
  });
}

export function NativeLoadingDot({ color, index }: { color: string; index: number }) {
  const pulse = useSharedValue(LOADING_DOT_MIN_OPACITY);

  React.useEffect(() => {
    // Web runs this as a CSS keyframe: half the period each way, reversed, with
    // each dot started a stagger later so the three chase one another.
    pulse.value = withDelay(
      index * LOADING_DOT_STAGGER_MS,
      withRepeat(
        withTiming(LOADING_DOT_MAX_OPACITY, {
          duration: LOADING_DOT_PERIOD_MS / 2,
          easing: Easing.inOut(Easing.ease),
        }),
        -1,
        true,
      ),
    );
  }, [index, pulse]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.Text
      maxFontSizeMultiplier={NATIVE_CHART_MAX_FONT_SIZE_MULTIPLIER}
      style={[styles.loadingDot, { color }, animatedStyle]}
    >
      •
    </Animated.Text>
  );
}

export function NativeLegendLoadingDots({ color }: { color: string }) {
  return (
    <View pointerEvents="none" style={styles.loadingDots}>
      {Array.from({ length: LOADING_DOT_COUNT }, (_, index) => (
        <NativeLoadingDot key={index} color={color} index={index} />
      ))}
    </View>
  );
}

function NativeChartLegendOverlayRuntime(props: NativeChartLegendOverlayProps) {
  const fontScale = useNativeFontScale();
  const liveTailSource = useNativeLegendLiveSource(props.subscribeLiveTail);
  const livePlotSource = useNativeLegendLiveSource(props.subscribeLivePlots, props.plots);
  const [styleIndicatorId, setStyleIndicatorId] = React.useState<string>();
  const openStyle = React.useCallback((id: string) => setStyleIndicatorId(id), []);
  const closeStyle = React.useCallback(() => setStyleIndicatorId(undefined), []);
  const [dataWindowIndicatorId, setDataWindowIndicatorId] = React.useState<string>();
  const [sourceIndex, setSourceIndex] = React.useState<number>();
  const updateSourceIndex = useNativeCallback(setSourceIndex);
  const openDataWindow = React.useCallback((id: string) => setDataWindowIndicatorId(id), []);
  const closeDataWindow = React.useCallback(() => setDataWindowIndicatorId(undefined), []);
  const barTimes = React.useMemo(() => props.bars.map((bar) => ({ time: bar.time })), [props.bars]);
  const { crosshair, sharedViewport, frame } = props;
  useAnimatedReaction(
    () => {
      if (!crosshair?.visible.value || !sharedViewport) return undefined;
      return resolveIndicatorReadoutSourceIndex(
        barTimes,
        nativeCrosshairXToTime(crosshair.x.value, sharedViewport, frame),
      );
    },
    (next, previous) => {
      if (next !== previous) runOnJS(updateSourceIndex)(next);
    },
    [barTimes, props.crosshair, props.sharedViewport, props.frame],
  );
  const [rowLayouts, setRowLayouts] = React.useState<Record<string, LayoutRectangle>>({});
  const [actionLayouts, setActionLayouts] = React.useState<Record<string, NativeLegendActionLayout>>({});
  const lastActionTargetsRef = React.useRef<readonly NativeLegendActionHitTarget[]>([]);
  const onActionTargetsChangeRef = React.useRef(props.onActionTargetsChange);
  const left = getNativeLegendLeft(props.frame, props.leftToolRailLayout);
  const top = props.frame.mainPane.top + 6;
  const overlayIndicators = React.useMemo(
    () => resolveNativeOverlayLegendIndicators(props.activeIndicators ?? [], props.indicatorPaneInfo ?? {}),
    [props.activeIndicators, props.indicatorPaneInfo],
  );
  const indicatorPanes = React.useMemo(
    () =>
      resolveNativeIndicatorPaneLegends({
        activeIndicators: props.activeIndicators ?? [],
        frame: props.frame,
        indicatorPaneInfo: props.indicatorPaneInfo ?? {},
      }),
    [props.activeIndicators, props.frame, props.indicatorPaneInfo],
  );
  const dataWindowIndicatorIds = React.useMemo(
    () =>
      new Set(
        getIndicatorOutputReadouts({ plots: props.plots ?? [], totalBarCount: props.bars.length })
          .filter((readout) => readout.dataWindow)
          .map((readout) => readout.scriptId),
      ),
    [props.plots, props.bars.length],
  );
  const editableIndicatorIds = React.useMemo(
    () =>
      new Set((props.plots ?? []).filter((plot) => plot.editable !== false).map((plot) => plot.scriptId ?? 'unknown')),
    [props.plots],
  );
  const actionOrigins = React.useMemo(
    () =>
      resolveNativeLegendActionOrigins({
        indicatorPanes,
        left,
        onRemoveIndicator: props.onRemoveIndicator,
        onToggleIndicator: props.onToggleIndicator,
        onOpenDataWindow: openDataWindow,
        dataWindowIndicatorIds,
        editableIndicatorIds,
        onOpenStyle: props.onSaveStyle ? openStyle : undefined,
        overlayIndicators,
        top,
      }),
    [
      editableIndicatorIds,
      openStyle,
      props.onSaveStyle,
      indicatorPanes,
      left,
      overlayIndicators,
      props.onRemoveIndicator,
      props.onToggleIndicator,
      openDataWindow,
      dataWindowIndicatorIds,
      top,
    ],
  );
  const nativeLegendActionTargets = React.useMemo(
    () => resolveNativeLegendActionTargets({ actionLayouts, actionOrigins, rowLayouts }),
    [actionLayouts, actionOrigins, rowLayouts],
  );
  React.useEffect(() => {
    onActionTargetsChangeRef.current = props.onActionTargetsChange;
  }, [props.onActionTargetsChange]);
  React.useEffect(() => {
    if (areNativeLegendActionTargetsEqual(lastActionTargetsRef.current, nativeLegendActionTargets)) return;
    lastActionTargetsRef.current = nativeLegendActionTargets;
    onActionTargetsChangeRef.current?.(nativeLegendActionTargets);
  }, [nativeLegendActionTargets]);
  React.useEffect(() => {
    return () => {
      lastActionTargetsRef.current = [];
      onActionTargetsChangeRef.current?.([]);
    };
  }, []);
  const handleRowLayout = React.useCallback((key: string, event: LayoutChangeEvent) => {
    const nextLayout = event.nativeEvent.layout;
    setRowLayouts((previous) => {
      if (areNativeLayoutRectanglesEqual(previous[key], nextLayout)) return previous;
      return {
        ...previous,
        [key]: nextLayout,
      };
    });
  }, []);
  const handleActionButtonLayout = React.useCallback(
    (key: string, action: NativeLegendActionType, indicatorId: string, event: LayoutChangeEvent) => {
      const nextLayout = event.nativeEvent.layout;
      setActionLayouts((previous) => {
        const previousLayout = previous[key];
        if (previousLayout && areNativeLayoutRectanglesEqual(previousLayout.button, nextLayout)) return previous;
        return {
          ...previous,
          [key]: {
            action,
            button: nextLayout,
            indicatorId,
            rowKey: key.slice(0, key.lastIndexOf(':')),
          },
        };
      });
    },
    [],
  );

  return (
    <>
      {styleIndicatorId && props.onSaveStyle ? (
        <NativeIndicatorStyleOverlay
          key={styleIndicatorId}
          name={props.activeIndicators?.find((indicator) => indicator.id === styleIndicatorId)?.name ?? 'Indicator'}
          plots={(props.plots ?? []).filter((plot) => plot.scriptId === styleIndicatorId)}
          overrides={props.styleOverrides?.[styleIndicatorId] ?? []}
          backgroundColor={props.backgroundColor ?? '#171b24'}
          textColor={props.textColor}
          onClose={closeStyle}
          onSave={(overrides) => {
            props.onSaveStyle?.(styleIndicatorId, overrides);
            closeStyle();
          }}
        />
      ) : null}
      <NativeChartLegendOverlayView
        // Text whose content did not change kept its old measurement after a text-size
        // change, leaving the legend stretched until a relaunch (AGT-154).
        key={fontScale}
        {...props}
        liveTailBar={null}
        liveTailSource={liveTailSource}
        livePlotSource={livePlotSource}
        sourceIndex={sourceIndex}
        dataWindowIndicatorId={dataWindowIndicatorId}
        onOpenDataWindow={openDataWindow}
        onOpenStyle={props.onSaveStyle ? openStyle : undefined}
        onCloseDataWindow={closeDataWindow}
        onActionButtonLayout={handleActionButtonLayout}
        onRowLayout={handleRowLayout}
      />
    </>
  );
}

export const NativeChartLegendOverlay = React.memo(NativeChartLegendOverlayRuntime);
NativeChartLegendOverlay.displayName = 'NativeChartLegendOverlay';

const styles = StyleSheet.create({
  loadingDots: {
    flexDirection: 'row',
    paddingLeft: 4,
    paddingTop: 2,
  },
  loadingDot: {
    fontSize: 20,
    letterSpacing: 1,
    lineHeight: 20,
  },
  meta: {
    fontSize: 11,
    fontWeight: '500',
  },
  ohlcRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 1,
  },
  ohlcItem: {
    alignItems: 'center',
    flexDirection: 'row',
    marginRight: 6,
  },
  ohlcLabel: {
    fontSize: 10,
    marginRight: 2,
  },
  ohlcValue: {
    fontFamily: 'monospace',
    fontSize: 10,
    fontWeight: '500',
  },
  root: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  legendBlock: {
    position: 'absolute',
  },
  paneLegendBlock: {
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 1,
  },
  // The margins take back what the padding adds, so the text stays where it was.
  textGround: {
    alignSelf: 'flex-start',
    borderRadius: 3,
    marginHorizontal: -3,
    paddingHorizontal: 3,
  },
  statusDot: {
    borderRadius: 3,
    height: 6,
    marginLeft: 8,
    width: 6,
  },
  indicatorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginTop: 1,
  },
  indicatorTextGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
  },
  indicatorName: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '600',
    marginRight: 5,
  },
  indicatorInputs: {
    flexShrink: 1,
    fontFamily: 'monospace',
    fontSize: 10,
    fontWeight: '500',
    marginRight: 3,
  },
  iconButton: {
    alignItems: 'center',
    height: 22,
    justifyContent: 'center',
    marginLeft: 1,
    width: 22,
  },
  symbol: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '600',
    marginRight: 6,
  },
});
