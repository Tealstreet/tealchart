import type { StyleProp, ViewStyle } from 'react-native';
import type { TealchartLoaderThemeInput } from './tealchartLoaderModel';

import React, { useEffect, useMemo, useRef, useState } from 'react';

import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';

import {
  resolveTealchartLoaderTheme,
  TEALCHART_LOADER_CYCLE_MS,
  TEALCHART_LOADER_LABEL,
  TEALCHART_LOADER_LAYOUT,
  TEALCHART_LOADER_START_SCALE,
  TEALCHART_LOADER_VIEWBOX,
  tealchartLoaderKeyframes,
} from './tealchartLoaderModel';

export interface NativeTealchartLoaderProps extends TealchartLoaderThemeInput {
  /** Shown in the loader's place when the chart could not load. */
  errorMessage?: string;
  style?: StyleProp<ViewStyle>;
}

const { height: VIEW_H, width: VIEW_W } = TEALCHART_LOADER_VIEWBOX;
const pctX = (value: number) => `${(value / VIEW_W) * 100}%` as const;
const pctY = (value: number) => `${(value / VIEW_H) * 100}%` as const;

/** Undefined until the OS answers, so a reduced-motion user never sees a first animated frame. */
function useReduceMotion(): boolean | undefined {
  const [reduceMotion, setReduceMotion] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let live = true;
    // A change event is newer than the initial query, so the query's answer
    // (or failure) must not overwrite it once one has arrived.
    let changed = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (live && !changed) setReduceMotion(enabled);
      })
      .catch(() => {
        if (live && !changed) setReduceMotion(false);
      });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled: boolean) => {
      changed = true;
      setReduceMotion(enabled);
    });
    return () => {
      live = false;
      subscription?.remove();
    };
  }, []);
  return reduceMotion;
}

/**
 * Tealchart's loading placeholder for native hosts, drawing the same skeleton
 * and clock as the web `TealchartLoader`. One looped value on the native
 * driver animates every candle, so nothing runs on the JS thread per frame.
 * An overlay only; `errorMessage` replaces it on failure.
 */
export function NativeTealchartLoader({ chromeTheme, errorMessage, renderOptions, style }: NativeTealchartLoaderProps) {
  const colors = useMemo(
    () => resolveTealchartLoaderTheme({ chromeTheme, renderOptions }),
    [chromeTheme, renderOptions],
  );
  const reduceMotion = useReduceMotion();
  const clock = useRef(new Animated.Value(0)).current;
  const animate = !errorMessage && reduceMotion === false;

  useEffect(() => {
    if (!animate) return;
    clock.setValue(0);
    const loop = Animated.loop(
      Animated.timing(clock, {
        toValue: 1,
        duration: TEALCHART_LOADER_CYCLE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [animate, clock]);

  const candleStyles = useMemo(
    () =>
      TEALCHART_LOADER_LAYOUT.candles.map((candle) => {
        if (!animate) return { opacity: reduceMotion ? 1 : 0 };
        const { inputRange, outputRange } = tealchartLoaderKeyframes(candle.index);
        return {
          opacity: clock.interpolate({ inputRange, outputRange }),
          transform: [
            {
              scaleY: clock.interpolate({
                inputRange,
                outputRange: outputRange.map((visible, index) =>
                  visible || index > 2 ? 1 : TEALCHART_LOADER_START_SCALE,
                ),
              }),
            },
          ],
        };
      }),
    [animate, clock, reduceMotion],
  );

  if (errorMessage) {
    return (
      <View
        accessibilityLiveRegion="polite"
        pointerEvents="none"
        style={[styles.container, style]}
        testID="tealchart-loader-error"
      >
        <Text style={[styles.errorText, { color: colors.text }]}>{errorMessage}</Text>
      </View>
    );
  }

  const { axes, candles, grid } = TEALCHART_LOADER_LAYOUT;
  return (
    <View
      accessibilityLabel={TEALCHART_LOADER_LABEL}
      accessibilityRole="progressbar"
      pointerEvents="none"
      style={[styles.container, style]}
      testID="tealchart-loader"
    >
      <View style={styles.skeleton}>
        {grid.map((line, index) => (
          <View
            key={`grid-${index}`}
            style={[
              styles.hLine,
              { backgroundColor: colors.grid, left: pctX(line.x1), top: pctY(line.y1), width: pctX(line.x2 - line.x1) },
            ]}
          />
        ))}
        {axes.map((line, index) =>
          line.y1 === line.y2 ? (
            <View
              key={`axis-${index}`}
              style={[
                styles.hLine,
                {
                  backgroundColor: colors.axis,
                  left: pctX(line.x1),
                  top: pctY(line.y1),
                  width: pctX(line.x2 - line.x1),
                },
              ]}
            />
          ) : (
            <View
              key={`axis-${index}`}
              style={[
                styles.vLine,
                {
                  backgroundColor: colors.axis,
                  left: pctX(line.x1),
                  top: pctY(line.y1),
                  height: pctY(line.y2 - line.y1),
                },
              ]}
            />
          ),
        )}
        {candles.map((candle, index) => {
          const color = candle.up ? colors.up : colors.down;
          const top = candle.wick.y1;
          const height = candle.wick.y2 - candle.wick.y1;
          const left = candle.body.x;
          const width = candle.body.width;
          return (
            <Animated.View
              key={candle.index}
              style={[
                styles.candle,
                { left: pctX(left), top: pctY(top), width: pctX(width), height: pctY(height) },
                candleStyles[index],
              ]}
              testID={`tealchart-loader-candle-${candle.index}`}
            >
              <View style={[styles.wick, { backgroundColor: color }]} />
              <View
                style={[
                  styles.body,
                  {
                    backgroundColor: color,
                    top: `${((candle.body.y - top) / height) * 100}%`,
                    height: `${(candle.body.height / height) * 100}%`,
                  },
                ]}
              />
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    justifyContent: 'center',
  },
  skeleton: {
    aspectRatio: VIEW_W / VIEW_H,
    maxWidth: 200,
    width: '40%',
  },
  hLine: {
    height: StyleSheet.hairlineWidth,
    position: 'absolute',
  },
  vLine: {
    position: 'absolute',
    width: StyleSheet.hairlineWidth,
  },
  candle: {
    position: 'absolute',
  },
  wick: {
    bottom: 0,
    left: '50%',
    marginLeft: -0.5,
    position: 'absolute',
    top: 0,
    width: 1,
  },
  body: {
    borderRadius: 1,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  errorText: {
    fontSize: 13,
  },
});
