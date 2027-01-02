/** Draws an indicator as a small SVG, from its real values. So a list of all needs no script. */
import { bars, type Example, type Plot } from './indicators';

const SHOWN = 72;
const WIDTH = 288;
const HEIGHT = 108;
const STEP = WIDTH / SHOWN;

const shownBars = bars.slice(-SHOWN);
const round = (value: number) => Math.round(value * 10) / 10;
const xOf = (index: number) => round((index + 0.5) * STEP);
const valuesOf = (plot: Plot) => plot.values.slice(-SHOWN);
const colorOf = ({ color }: Plot, index: number) =>
  (Array.isArray(color) ? color.slice(-SHOWN)[index] : color) ?? 'none';
const numbersIn = (plots: Plot[]) =>
  plots
    .flatMap((plot) => (plot.type === 'plotshape' || plot.type === 'fill' ? [] : valuesOf(plot)))
    .filter((value) => typeof value === 'number');

type Scale = (value: number) => number;

function createScale(values: number[]): Scale {
  const lowest = Math.min(...values);
  const range = Math.max(...values) - lowest || 1;
  return (value) => round(HEIGHT - 6 - ((value - lowest) / range) * (HEIGHT - 12));
}

/** All overlays have one scale, so that they can share one drawing of the candles. */
let overlayScale: Scale;

export function renderSharedCandles(examples: readonly Example[]): string {
  const plots = examples.filter(({ isOverlay }) => isOverlay).flatMap((example) => example.plots);
  overlayScale = createScale([...numbersIn(plots), ...shownBars.flatMap(({ high, low }) => [high, low])]);
  const draw = (isUp: boolean) =>
    shownBars
      .map(({ open, high, low, close }, index) => {
        if (close >= open !== isUp) return '';
        const [top, bottom] = [overlayScale(Math.max(open, close)), overlayScale(Math.min(open, close))];
        const x = xOf(index);
        return `M${x} ${overlayScale(high)}V${overlayScale(low)}M${round(x - 1.3)} ${top}h2.6v${round(Math.max(bottom - top, 0.6))}h-2.6z`;
      })
      .join('');
  return `<svg width="0" height="0" class="unseen" aria-hidden="true"><symbol id="candles" viewBox="0 0 ${WIDTH} ${HEIGHT}"><path class="up" d="${draw(true)}"/><path class="down" d="${draw(false)}"/></symbol></svg>`;
}

/** A line can change its color, and then it is several lines. */
function renderLine(plot: Plot, scale: Scale): string {
  const parts: { color: string; path: string }[] = [];
  let last: { color: string; x: number; y: number } | undefined;
  valuesOf(plot).forEach((value, index) => {
    if (typeof value !== 'number') {
      last = undefined;
      return;
    }
    const point = { color: colorOf(plot, index), x: xOf(index), y: scale(value) };
    if (last?.color === point.color) parts.at(-1)!.path += `L${point.x} ${point.y}`;
    else parts.push({ color: point.color, path: `M${last ? `${last.x} ${last.y}L` : ''}${point.x} ${point.y}` });
    last = point;
  });
  return parts.map(({ color, path }) => `<path d="${path}" stroke="${color}"/>`).join('');
}

function renderBars(plot: Plot, scale: Scale): string {
  const paths = new Map<string, string>();
  valuesOf(plot).forEach((value, index) => {
    if (typeof value !== 'number') return;
    const color = colorOf(plot, index);
    paths.set(color, `${paths.get(color) ?? ''}M${xOf(index)} ${scale(0)}V${scale(value)}`);
  });
  return [...paths].map(([color, path]) => `<path d="${path}" stroke="${color}" stroke-width="2.4"/>`).join('');
}

function renderDots(plot: Plot, scale: Scale): string {
  return valuesOf(plot)
    .map((value, index) =>
      typeof value === 'number'
        ? `<circle cx="${xOf(index)}" cy="${scale(value)}" r="1.2" fill="${colorOf(plot, index)}" stroke="none"/>`
        : '',
    )
    .join('');
}

/** Small triangles that point up below a candle and down above it. */
function renderMarkers(plot: Plot, isOverlay: boolean): string {
  const isUp = plot.shape === 'triangleup';
  return valuesOf(plot)
    .map((value, index) => {
      if (!value) return '';
      const { high, low } = shownBars[index];
      const y = isOverlay ? (isUp ? overlayScale(low) + 9 : overlayScale(high) - 9) : isUp ? HEIGHT - 3 : 3;
      return `<path d="M${round(xOf(index) - 3.5)} ${round(y)}h7l-3.5 ${isUp ? -6 : 6}z" fill="${colorOf(plot, index)}" stroke="none"/>`;
    })
    .join('');
}

function renderArea(plot: Plot, plots: Plot[], scale: Scale): string {
  const edges = [plot.plot1Id, plot.plot2Id].map((id) => plots.find((other) => other.id === id));
  if (!edges[0] || !edges[1]) return '';
  const [upper, lower] = edges.map((edge) =>
    valuesOf(edge!).map((value, index) => `${xOf(index)} ${scale(Number(value))}`),
  );
  return `<path d="M${upper.join('L')}L${lower.reverse().join('L')}z" fill="${colorOf(plot, 0)}" stroke="none"/>`;
}

export function renderPicture({ plots, isOverlay }: Example): string {
  const needsZero = plots.some(({ style }) => style === 'histogram');
  const scale = isOverlay ? overlayScale : createScale([...numbersIn(plots), ...(needsZero ? [0] : [])] as number[]);
  const order = ['fill', 'hline', 'plot', 'plotshape'];
  const drawn = [...plots]
    .sort(
      (a, b) =>
        order.indexOf(a.type) - order.indexOf(b.type) ||
        Number(b.style === 'histogram') - Number(a.style === 'histogram'),
    )
    .map((plot) => {
      if (plot.type === 'fill') return renderArea(plot, plots, scale);
      if (plot.type === 'hline') return `<path class="level" d="M0 ${scale(Number(valuesOf(plot)[0]))}H${WIDTH}"/>`;
      if (plot.type === 'plotshape') return renderMarkers(plot, isOverlay);
      if (plot.style === 'histogram') return renderBars(plot, scale);
      return plot.style === 'circles' ? renderDots(plot, scale) : renderLine(plot, scale);
    })
    .join('');
  return `<svg class="indicator-picture" viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true">${isOverlay ? '<use href="#candles"/>' : ''}${drawn}</svg>`;
}
