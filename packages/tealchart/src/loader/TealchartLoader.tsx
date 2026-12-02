import type { CSSProperties } from 'react';
import type { TealchartLoaderThemeInput } from './tealchartLoaderModel';

import React, { useMemo } from 'react';

import {
  resolveTealchartLoaderTheme,
  resolveTealchartWebLoaderInsets,
  TEALCHART_LOADER_CYCLE_MS,
  TEALCHART_LOADER_LABEL,
  TEALCHART_LOADER_LAYOUT,
  TEALCHART_LOADER_SIZE,
  TEALCHART_LOADER_START_SCALE,
  TEALCHART_LOADER_VIEWBOX,
  tealchartLoaderKeyframes,
} from './tealchartLoaderModel';

export interface TealchartLoaderProps extends TealchartLoaderThemeInput {
  /** Shown in the loader's place when the chart could not load. */
  errorMessage?: string;
  /** Pass when the chart's left tool rail is known to be collapsed; it is expanded by default. */
  leftToolRailCollapsed?: boolean;
  className?: string;
  style?: CSSProperties;
}

const CLASS = 'tealchart-loader';
const { local } = tealchartLoaderKeyframes(0);
const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

// One keyframe for every candle; each starts `delayMs` later. Reduced motion
// shows the candles fully drawn and still.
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
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
};

/**
 * Tealchart's loading placeholder for web hosts: a short run of monochrome
 * candles in the chart's muted text colour. An overlay only; it gates nothing, so
 * the first real render is never held behind it. `errorMessage` replaces it on failure.
 */
export function TealchartLoader({
  chromeTheme,
  className,
  errorMessage,
  leftToolRailCollapsed,
  renderOptions,
  style,
}: TealchartLoaderProps) {
  const colors = useMemo(
    () => resolveTealchartLoaderTheme({ chromeTheme, renderOptions }),
    [chromeTheme, renderOptions],
  );
  const rootClass = className ? `${CLASS} ${className}` : CLASS;
  const rootStyle = { ...containerStyle, ...resolveTealchartWebLoaderInsets({ leftToolRailCollapsed }), ...style };

  if (errorMessage) {
    return (
      <div className={rootClass} data-tealchart-loader="error" role="alert" style={rootStyle}>
        <span style={{ color: colors.text, fontSize: 13 }}>{errorMessage}</span>
      </div>
    );
  }

  const { candles } = TEALCHART_LOADER_LAYOUT;
  return (
    <div
      aria-label={TEALCHART_LOADER_LABEL}
      className={rootClass}
      data-tealchart-loader="loading"
      role="status"
      style={rootStyle}
    >
      <style>{LOADER_CSS}</style>
      <svg
        aria-hidden="true"
        focusable="false"
        style={{
          width: `min(${TEALCHART_LOADER_SIZE.widthPercent}%, ${TEALCHART_LOADER_SIZE.maxWidth}px)`,
          height: 'auto',
          overflow: 'visible',
        }}
        viewBox={`0 0 ${TEALCHART_LOADER_VIEWBOX.width} ${TEALCHART_LOADER_VIEWBOX.height}`}
      >
        {candles.map((candle) => {
          return (
            <g
              className={`${CLASS}__candle`}
              data-tealchart-loader-candle={candle.index}
              key={candle.index}
              style={{ animationDelay: `${tealchartLoaderKeyframes(candle.index).delayMs}ms` }}
            >
              <line
                stroke={colors.candle}
                strokeWidth={0.75}
                x1={candle.wick.x}
                x2={candle.wick.x}
                y1={candle.wick.y1}
                y2={candle.wick.y2}
              />
              <rect fill={colors.candle} rx={0.75} {...candle.body} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
