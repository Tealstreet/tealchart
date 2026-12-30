import type { SkCanvas, SkParagraph } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';
import type { PeerCursorTrack } from '../../rendering/peerCursors';
import type { TealchartApi } from '../../TealchartApi';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues, NativeViewportValues } from './nativeSharedViewport';

import { memo, useEffect, useMemo, useState } from 'react';

import { Canvas, createPicture, Picture, Skia } from '@shopify/react-native-skia';
import { StyleSheet } from 'react-native';
import { useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';

import {
  layoutPeerCursor,
  nextPeerCursorFrameIn,
  paintPeerCursorShape,
  PEER_CURSOR_FONT_SIZE,
  PEER_CURSOR_NAME_WIDTH,
  peerCursorOpacity,
  peerCursorPlace,
} from '../../rendering/peerCursors';
import { createNativeDrawingContext } from './nativeDrawingContext';
import {
  getNativePriceAxisTagFloor,
  isNativeMainPaneVisible,
  sharedPriceToNativeY,
  sharedTimeToNativeX,
  snapshotNativeViewport,
} from './nativeSharedViewport';

export interface NativePeerCursorName {
  paragraph: SkParagraph;
  height: number;
  width: number;
}

/** A paragraph falls back to the system's fonts, where the axis font has only its own glyphs. */
function createNativePeerCursorName(name: string, color: string): NativePeerCursorName | null {
  if (!name) return null;
  const paragraph = Skia.ParagraphBuilder.Make({ ellipsis: '…', maxLines: 1 })
    .pushStyle({ color: Skia.Color(color), fontSize: PEER_CURSOR_FONT_SIZE })
    .addText(name)
    .build();
  paragraph.layout(PEER_CURSOR_NAME_WIDTH);
  return { paragraph, height: paragraph.getHeight(), width: Math.min(PEER_CURSOR_NAME_WIDTH, Math.ceil(paragraph.getLongestLine())) };
}

export function paintNativePeerCursors(
  canvas: SkCanvas,
  tracks: readonly PeerCursorTrack[],
  names: Readonly<Record<string, NativePeerCursorName>>,
  viewport: NativeViewportValues,
  frame: NativeChartFrame,
  outlineColor: string,
  now: number,
): void {
  'worklet';
  if (!isNativeMainPaneVisible(frame)) return;
  const ctx = createNativeDrawingContext(canvas, {});
  const bounds = {
    left: frame.contentLeft,
    right: frame.priceAxisLeft,
    top: frame.mainPane.top,
    bottom: getNativePriceAxisTagFloor(frame),
  };
  for (let index = 0; index < tracks.length; index += 1) {
    const track = tracks[index];
    const opacity = peerCursorOpacity(track, now);
    if (opacity <= 0) continue;
    const place = peerCursorPlace(track, now);
    const name = names[`${track.textColor} ${track.name}`];
    const shape = layoutPeerCursor(
      sharedTimeToNativeX(place.time, viewport, frame),
      sharedPriceToNativeY(place.price, viewport, frame),
      name ? name.width : 0,
      bounds,
    );
    if (!shape) return;
    const text = paintPeerCursorShape(ctx, shape, track.color, outlineColor, opacity);
    if (!name || shape.tag.width === 0) continue;
    // A paragraph has its colour built in, so the fade goes on a layer.
    if (opacity < 1) {
      const layer = Skia.Paint();
      layer.setAlphaf(opacity);
      canvas.saveLayer(layer);
    }
    name.paragraph.paint(canvas, text.textX, text.textMiddleY - name.height / 2);
    if (opacity < 1) canvas.restore();
  }
}

export interface NativePeerCursorOverlayProps {
  chartApi: TealchartApi;
  frame: NativeChartFrame;
  outlineColor: string;
  sharedViewport: NativeViewportSharedValues;
}

/**
 * Other people's cursors on a canvas of their own above the chart's, so one that moves never redraws
 * the candles. Moves go to the UI thread as shared values; React renders only for who is here.
 */
export const NativePeerCursorOverlay = memo(function NativePeerCursorOverlay(props: NativePeerCursorOverlayProps) {
  const { chartApi } = props;
  const tracks = useSharedValue<readonly PeerCursorTrack[]>(chartApi.getPeerCursorTracks());
  const [labels, setLabels] = useState(() => describeLabels(chartApi.getPeerCursorTracks()));
  const clock = useSharedValue(0);
  const frames = useFrameCallback(() => {
    'worklet';
    clock.value += 1;
  }, false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const animate = () => {
      const wait = nextPeerCursorFrameIn(chartApi.getPeerCursorTracks(), Date.now());
      frames?.setActive?.(wait === 0);
      // One more frame once it stands still, for the exact place it stopped in.
      if (wait !== 0) clock.value += 1;
      if (wait !== null) timer = setTimeout(animate, wait === 0 ? 100 : wait);
    };
    const update = () => {
      const next = chartApi.getPeerCursorTracks();
      tracks.value = next;
      setLabels(describeLabels(next));
      clearTimeout(timer);
      animate();
    };
    update();
    const unsubscribe = chartApi.onPeerCursorsChange(update);
    return () => {
      unsubscribe();
      clearTimeout(timer);
      frames?.setActive?.(false);
    };
  }, [chartApi, clock, frames, tracks]);

  if (!labels) return null;
  return <NativePeerCursorCanvas {...props} clock={clock} labels={labels} tracks={tracks} />;
});

/** Changes only with who is here and what they are called. Empty with nobody. */
function describeLabels(tracks: readonly PeerCursorTrack[]): string {
  if (tracks.length === 0) return '';
  return JSON.stringify([...new Set(tracks.map(({ name, textColor }) => `${textColor} ${name}`))].sort());
}

const NativePeerCursorCanvas = memo(function NativePeerCursorCanvas({
  clock,
  frame,
  labels,
  outlineColor,
  sharedViewport,
  tracks,
}: NativePeerCursorOverlayProps & {
  clock: SharedValue<number>;
  labels: string;
  tracks: SharedValue<readonly PeerCursorTrack[]>;
}) {
  const names = useMemo(() => {
    const byLabel: Record<string, NativePeerCursorName> = {};
    for (const label of JSON.parse(labels) as string[]) {
      const split = label.indexOf(' ');
      const name = createNativePeerCursorName(label.slice(split + 1), label.slice(0, split));
      if (name) byLabel[label] = name;
    }
    return byLabel;
  }, [labels]);
  const picture = useDerivedValue(() => {
    'worklet';
    // Read so that every frame of a move or a fade paints again.
    const frameCount = clock.value;
    const now = Date.now();
    const viewport = snapshotNativeViewport(sharedViewport);
    const current = tracks.value;
    return createPicture((canvas) => {
      if (frameCount >= 0) paintNativePeerCursors(canvas, current, names, viewport, frame, outlineColor, now);
    });
  });
  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Picture picture={picture} />
    </Canvas>
  );
});
