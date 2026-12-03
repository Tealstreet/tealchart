export const NATIVE_PRICE_AXIS_COUNTDOWN_SAMPLE = '888:88:88';

export interface NativePriceAxisTagTextLayout {
  text: string;
  x: number;
}

export interface NativePriceAxisTagLayout {
  x: number;
  width: number;
  text: string;
  textX: number;
}

export interface NativePriceAxisTagFrame {
  dimensions: {
    width: number;
  };
}

export interface NativePriceAxisTagLayoutInput {
  frame: NativePriceAxisTagFrame;
  text: string;
  textWidth: (text: string) => number;
  minWidth: number;
  paddingX: number;
  leftInset: number;
  rightInset: number;
}

export * from '../../utils/priceAxisTagLayout';

export function fitNativePriceAxisTextToWidth(
  text: string,
  maxWidth: number,
  textWidth: (text: string) => number,
): string {
  if (maxWidth <= 0) return '';
  if (textWidth(text) <= maxWidth) return text;

  const suffix = '...';
  const suffixWidth = textWidth(suffix);
  if (suffixWidth > maxWidth) return '';

  let end = text.length;
  while (end > 0 && textWidth(`${text.slice(0, end)}${suffix}`) > maxWidth) {
    end -= 1;
  }

  return end > 0 ? `${text.slice(0, end)}${suffix}` : suffix;
}

export function createNativePriceAxisTagTextLayout(
  x: number,
  width: number,
  text: string,
  textWidth: (text: string) => number,
  paddingX: number,
): NativePriceAxisTagTextLayout {
  const availableWidth = Math.max(0, width - paddingX * 2);
  const displayText = fitNativePriceAxisTextToWidth(text, availableWidth, textWidth);
  const displayWidth = Math.min(availableWidth, textWidth(displayText));

  return {
    text: displayText,
    x: x + Math.max(0, (width - displayWidth) / 2),
  };
}

export function createNativePriceAxisTagLayout(input: NativePriceAxisTagLayoutInput): NativePriceAxisTagLayout {
  const axisLeft = input.leftInset;
  const axisRight = input.frame.dimensions.width - input.rightInset;
  const measuredWidth = input.textWidth(input.text) + input.paddingX * 2;
  const laneWidth = Math.max(0, axisRight - axisLeft);
  const width = Math.min(laneWidth, Math.max(0, Math.max(input.minWidth, measuredWidth)));
  const x = axisLeft;
  const label = createNativePriceAxisTagTextLayout(x, width, input.text, input.textWidth, input.paddingX);

  return {
    x,
    width,
    text: label.text,
    textX: label.x,
  };
}

export function getNativeCountdownLayoutText(label: string): string {
  return label.length <= 5 ? '88:88' : NATIVE_PRICE_AXIS_COUNTDOWN_SAMPLE;
}

export function getNativePriceLineMeasurementText(
  primaryLabel: string,
  secondaryLabel: string | undefined,
  textWidth: (text: string) => number,
): string {
  if (!secondaryLabel) return primaryLabel;
  return textWidth(primaryLabel) >= textWidth(secondaryLabel) ? primaryLabel : secondaryLabel;
}

export function getNativePriceAxisSingleLineTextBaselineOffset(tagHeight: number): number {
  return Math.round(tagHeight / 2 + 4);
}

export function getNativePriceAxisPrimaryTextBaselineOffset(tagHeight: number): number {
  return Math.round(tagHeight * 0.41);
}

export function getNativePriceAxisSecondaryTextBaselineOffset(tagHeight: number): number {
  return Math.round(tagHeight * 0.79);
}
