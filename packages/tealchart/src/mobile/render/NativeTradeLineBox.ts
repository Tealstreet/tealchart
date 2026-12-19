import type { NativeTradeLineCornerStyle } from '../utils/tradeLineLayout';

import { Skia } from '@shopify/react-native-skia';

export function createNativeTradeLineBoxPath(
  x: number,
  y: number,
  width: number,
  height: number,
  corners: NativeTradeLineCornerStyle,
) {
  'worklet';
  const radius = 2;
  const leftRadius = corners === 'all' || corners === 'left' ? radius : 0;
  const rightRadius = corners === 'all' || corners === 'right' ? radius : 0;
  const path = Skia.Path.Make();

  path.moveTo(x + leftRadius, y);
  path.lineTo(x + width - rightRadius, y);
  if (rightRadius > 0) path.quadTo(x + width, y, x + width, y + rightRadius);
  path.lineTo(x + width, y + height - rightRadius);
  if (rightRadius > 0) path.quadTo(x + width, y + height, x + width - rightRadius, y + height);
  path.lineTo(x + leftRadius, y + height);
  if (leftRadius > 0) path.quadTo(x, y + height, x, y + height - leftRadius);
  path.lineTo(x, y + leftRadius);
  if (leftRadius > 0) path.quadTo(x, y, x + leftRadius, y);
  path.close();

  return path;
}
