import type { CSSProperties } from 'react';
import type { TealchartLoaderThemeInput } from './tealchartLoaderModel';

import React, { useMemo } from 'react';

import {
  resolveTealchartLoaderTheme,
  TEALCHART_LOADER_CYCLE_MS,
  TEALCHART_LOADER_LABEL,
  TEALCHART_LOADER_LAYOUT,
  TEALCHART_LOADER_START_SCALE,
  TEALCHART_LOADER_VIEWBOX,
  tealchartLoaderKeyframes,
} from './tealchartLoaderModel';

export interface TealchartLoaderProps extends TealchartLoaderThemeInput {
  /** Shown in the loader's place when the chart could not load. */
  errorMessage?: string;
  className?: string;
  style?: CSSProperties;
}

const CLASS = 'tealchart-loader';
const { local } = tealchartLoaderKeyframes(0);
const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

// One keyframe for every candle; each starts `delayMs` later. Reduced motion
// shows the skeleton fully drawn and still.
const LOADER_CSS = `
.${CLASS}__candle {
  transform-box: fill-box;
  transform-origin: center;
  animation: ${CLASS}-draw ${TEALCHART_LOADER_CYCLE_MS}ms ease-out infinite both;
}
@keyframes ${CLASS}-draw {
  0% { opacity: 0; transform: scaleY(${TEALCHART_LOADER_START_SCALE}); }
  ${pct(local.drawn)} { opacity: 1; transform: scaleY(1); }
  ${pct(local.holdEnd)} { opacity: 1; transform: scaleY(1); }
  ${pct(local.faded)} { opacity: 0; transform: scaleY(1); }
  100% { opacity: 0; transform: scaleY(1); }
}
@media (prefers-reduced-motion: reduce) {
  .${CLASS}__candle { animation: none; opacity: 1; transform: none; }
}
`;

const containerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
};

/**
 * Tealchart's loading placeholder for web hosts: a faint skeleton chart in the
 * chart's own colours. An overlay only; it gates nothing, so the first real
 * render is never held behind it. `errorMessage` replaces it on failure.
 */
export function TealchartLoader({ chromeTheme, className, errorMessage, renderOptions, style }: TealchartLoaderProps) {
  const colors = useMemo(
    () => resolveTealchartLoaderTheme({ chromeTheme, renderOptions }),
    [chromeTheme, renderOptions],
  );
  const rootClass = className ? `${CLASS} ${className}` : CLASS;

  if (errorMessage) {
    return (
      <div className={rootClass} data-tealchart-loader="error" role="alert" style={{ ...containerStyle, ...style }}>
        <span style={{ color: colors.text, fontSize: 13 }}>{errorMessage}</span>
      </div>
    );
  }

  const { axes, candles, grid } = TEALCHART_LOADER_LAYOUT;
  return (
    <div
      aria-label={TEALCHART_LOADER_LABEL}
      className={rootClass}
      data-tealchart-loader="loading"
      role="status"
      style={{ ...containerStyle, ...style }}
    >
      <style>{LOADER_CSS}</style>
      <svg
        aria-hidden="true"
        focusable="false"
        style={{ width: 'min(40%, 200px)', height: 'auto', overflow: 'visible' }}
        viewBox={`0 0 ${TEALCHART_LOADER_VIEWBOX.width} ${TEALCHART_LOADER_VIEWBOX.height}`}
      >
        {grid.map((line, index) => (
          <line key={`grid-${index}`} {...line} stroke={colors.grid} strokeWidth={0.5} />
        ))}
        {axes.map((line, index) => (
          <line key={`axis-${index}`} {...line} stroke={colors.axis} strokeLinecap="round" strokeWidth={0.75} />
        ))}
        {candles.map((candle) => {
          const color = candle.up ? colors.up : colors.down;
          return (
            <g
              className={`${CLASS}__candle`}
              data-tealchart-loader-candle={candle.index}
              key={candle.index}
              style={{ animationDelay: `${tealchartLoaderKeyframes(candle.index).delayMs}ms` }}
            >
              <line
                stroke={color}
                strokeWidth={0.75}
                x1={candle.wick.x}
                x2={candle.wick.x}
                y1={candle.wick.y1}
                y2={candle.wick.y2}
              />
              <rect fill={color} rx={0.75} {...candle.body} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
