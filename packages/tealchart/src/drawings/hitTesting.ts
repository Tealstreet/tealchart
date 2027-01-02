import type {
  DrawingCoordinateSpace,
  DrawingScreenPoint,
  DrawingScreenRect,
  DrawingScreenSegment,
  ResolvedUserDrawingGeometry,
} from './coordinates';
import type { UserDrawing, UserDrawingHandleRole, UserDrawingTextAnnotation } from './types';

import { anchorToScreenPoint, resolveUserDrawingGeometry } from './coordinates';
import { measureUserDrawingTextLines, resolveUserDrawingBalloonLayout, resolveUserDrawingTextLabelLayout } from './textLayout';
import { userDrawingPointHasHandle } from './types';

export interface UserDrawingHitTestOptions {
  tolerance?: number;
  handleTolerance?: number;
  labelWidth?: number;
  labelHeight?: number;
  measureTextLabelLine?: UserDrawingHitTestTextMeasure;
  /** Tolerances to try where the ones above hit nothing, so a wide reach never beats a drawing right under the point. */
  reach?: Pick<UserDrawingHitTestOptions, 'tolerance' | 'handleTolerance'>;
}

/** How far a fingertip's tap reaches a drawing, on web and native. */
export const USER_DRAWING_FINGER_REACH = { handleTolerance: 12, tolerance: 10 } as const;

export function withFingerReach(
  options: UserDrawingHitTestOptions,
  source: 'mouse' | 'touch' | undefined,
): UserDrawingHitTestOptions {
  return source === 'touch' ? { ...options, reach: USER_DRAWING_FINGER_REACH } : options;
}

export interface UserDrawingHitResult {
  drawing: UserDrawing;
  handle?: UserDrawingHandleRole;
  pointIndex?: number;
  distance: number;
}

export type UserDrawingHitTestTextMeasure = (drawing: UserDrawingTextAnnotation, line: string) => number;

interface ResolvedUserDrawingHitTestOptions {
  tolerance: number;
  handleTolerance: number;
  labelWidth: number;
  labelHeight: number;
  measureTextLabelLine?: UserDrawingHitTestTextMeasure;
}

const DEFAULT_TOLERANCE = 6;
const DEFAULT_HANDLE_TOLERANCE = 8;
const DEFAULT_LABEL_WIDTH = 72;
const DEFAULT_LABEL_HEIGHT = 20;
const ELLIPSE_HIT_TEST_SEGMENTS = 96;

export function distanceBetweenPoints(a: DrawingScreenPoint, b: DrawingScreenPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distanceToSegment(point: DrawingScreenPoint, segment: DrawingScreenSegment): number {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) return distanceBetweenPoints(point, segment.start);

  const rawT = ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared;
  const t = Math.max(0, Math.min(1, rawT));
  return distanceBetweenPoints(point, {
    x: segment.start.x + t * dx,
    y: segment.start.y + t * dy,
  });
}

export function distanceToRectEdge(point: DrawingScreenPoint, rect: DrawingScreenRect): number {
  const left = rect.x;
  const right = rect.x + rect.width;
  const top = rect.y;
  const bottom = rect.y + rect.height;

  const insideX = point.x >= left && point.x <= right;
  const insideY = point.y >= top && point.y <= bottom;

  if (insideX && insideY) {
    return Math.min(point.x - left, right - point.x, point.y - top, bottom - point.y);
  }

  const clampedX = Math.max(left, Math.min(right, point.x));
  const clampedY = Math.max(top, Math.min(bottom, point.y));
  return Math.hypot(point.x - clampedX, point.y - clampedY);
}

function pointInRect(point: DrawingScreenPoint, rect: DrawingScreenRect): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

function pointInExpandedRect(point: DrawingScreenPoint, rect: DrawingScreenRect, tolerance: number): boolean {
  return (
    point.x >= rect.x - tolerance &&
    point.x <= rect.x + rect.width + tolerance &&
    point.y >= rect.y - tolerance &&
    point.y <= rect.y + rect.height + tolerance
  );
}

function pointInAnyExpandedItemRect<T extends { rect: DrawingScreenRect }>(
  point: DrawingScreenPoint,
  items: readonly T[],
  tolerance: number,
): boolean {
  for (const item of items) {
    if (pointInExpandedRect(point, item.rect, tolerance)) return true;
  }
  return false;
}

function maxRadiusFromItems<T extends { radius: number }>(items: readonly T[]): number {
  let maxRadius = 0;
  for (const item of items) {
    maxRadius = Math.max(maxRadius, item.radius);
  }
  return maxRadius;
}

function pointInExpandedCircleBounds(
  point: DrawingScreenPoint,
  center: DrawingScreenPoint,
  radius: number,
  tolerance: number,
): boolean {
  const expandedRadius = radius + tolerance;
  return (
    point.x >= center.x - expandedRadius &&
    point.x <= center.x + expandedRadius &&
    point.y >= center.y - expandedRadius &&
    point.y <= center.y + expandedRadius
  );
}

function distanceToCircleEdge(point: DrawingScreenPoint, center: DrawingScreenPoint, radius: number): number {
  return Math.abs(distanceBetweenPoints(point, center) - radius);
}

function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

function isAngleBetween(angle: number, start: number, end: number): boolean {
  const normalizedAngle = normalizeAngle(angle);
  const normalizedStart = normalizeAngle(start);
  const normalizedEnd = normalizeAngle(end);
  if (normalizedStart <= normalizedEnd) {
    return normalizedAngle >= normalizedStart && normalizedAngle <= normalizedEnd;
  }
  return normalizedAngle >= normalizedStart || normalizedAngle <= normalizedEnd;
}

function distanceToArcEdge(
  point: DrawingScreenPoint,
  center: DrawingScreenPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
): number {
  const angle = Math.atan2(point.y - center.y, point.x - center.x);
  if (isAngleBetween(angle, startAngle, endAngle)) {
    return distanceToCircleEdge(point, center, radius);
  }

  const start = { x: center.x + Math.cos(startAngle) * radius, y: center.y + Math.sin(startAngle) * radius };
  const end = { x: center.x + Math.cos(endAngle) * radius, y: center.y + Math.sin(endAngle) * radius };
  return Math.min(distanceBetweenPoints(point, start), distanceBetweenPoints(point, end));
}

function distanceToEllipseEdge(
  point: DrawingScreenPoint,
  center: DrawingScreenPoint,
  radiusX: number,
  radiusY: number,
): number {
  if (radiusX <= 0 || radiusY <= 0) return distanceBetweenPoints(point, center);

  let distance = Number.POSITIVE_INFINITY;
  let previous = {
    x: center.x + radiusX,
    y: center.y,
  };

  for (let index = 1; index <= ELLIPSE_HIT_TEST_SEGMENTS; index++) {
    const angle = (index / ELLIPSE_HIT_TEST_SEGMENTS) * Math.PI * 2;
    const current = {
      x: center.x + radiusX * Math.cos(angle),
      y: center.y + radiusY * Math.sin(angle),
    };
    distance = Math.min(distance, distanceToSegment(point, { start: previous, end: current }));
    previous = current;
  }

  return distance;
}

function distanceToPolyline(point: DrawingScreenPoint, points: readonly DrawingScreenPoint[]): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (points.length === 1) return distanceBetweenPoints(point, points[0]!);

  let distance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < points.length; index++) {
    distance = Math.min(
      distance,
      distanceToSegment(point, {
        start: points[index - 1]!,
        end: points[index]!,
      }),
    );
  }
  return distance;
}

function pointInPolygon(point: DrawingScreenPoint, polygon: readonly DrawingScreenPoint[]): boolean {
  let inside = false;
  for (let index = 0, previousIndex = polygon.length - 1; index < polygon.length; previousIndex = index++) {
    const current = polygon[index]!;
    const previous = polygon[previousIndex]!;
    if (
      current.y > point.y !== previous.y > point.y &&
      point.x < ((previous.x - current.x) * (point.y - current.y)) / (previous.y - current.y) + current.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToClosedPolyline(point: DrawingScreenPoint, points: readonly DrawingScreenPoint[]): number {
  if (points.length < 2) return Number.POSITIVE_INFINITY;

  let distance = distanceToPolyline(point, points);
  distance = Math.min(
    distance,
    distanceToSegment(point, {
      start: points[points.length - 1]!,
      end: points[0]!,
    }),
  );
  return distance;
}

function hitTestResolvedGeometry(
  geometry: ResolvedUserDrawingGeometry,
  point: DrawingScreenPoint,
  space: DrawingCoordinateSpace,
  options: ResolvedUserDrawingHitTestOptions,
): UserDrawingHitResult | null {
  if (!geometry.drawing.visible || geometry.drawing.locked) return null;

  const handleHit = hitTestUserDrawingHandle(geometry, point, space, options.handleTolerance);
  if (handleHit) return handleHit;

  if (
    geometry.kind === 'rectangle' ||
    geometry.kind === 'image' ||
    geometry.kind === 'priceRange' ||
    geometry.kind === 'dateRange' ||
    geometry.kind === 'datePriceRange'
  ) {
    // A visible fill makes the whole interior grabbable, like long/short
    // positions; an unfilled shape is grabbable only near its edges.
    const hasVisibleFill =
      geometry.drawing.style.fillVisible !== false && Boolean(geometry.drawing.style.fillColor);
    if (hasVisibleFill && pointInRect(point, geometry.rect)) {
      return { drawing: geometry.drawing, distance: 0 };
    }
    const distance = distanceToRectEdge(point, geometry.rect);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'longPosition' || geometry.kind === 'shortPosition') {
    if (pointInRect(point, geometry.position.profitRect) || pointInRect(point, geometry.position.riskRect)) {
      return { drawing: geometry.drawing, distance: 0 };
    }
    const distance = Math.min(
      distanceToRectEdge(point, geometry.position.profitRect),
      distanceToRectEdge(point, geometry.position.riskRect),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'forecast') {
    const distance = distanceToSegment(point, geometry.forecast.segment);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'anchoredVolumeProfile' || geometry.kind === 'fixedRangeVolumeProfile') {
    const insideBin = geometry.volumeProfile.bins.some(
      (bin) => bin.volume > 0 && pointInRect(point, bin.rect),
    );
    if (insideBin) return { drawing: geometry.drawing, distance: 0 };
    const guideDistance = Math.min(
      Number.POSITIVE_INFINITY,
      ...geometry.volumeProfile.guides.map((guide) => distanceToSegment(point, guide.segment)),
    );
    const distance = Math.min(guideDistance, distanceToRectEdge(point, geometry.volumeProfile.bounds));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'projection') {
    const distance = Math.min(
      distanceToSegment(point, geometry.projection.baseSegment),
      distanceToSegment(point, geometry.projection.projectionSegment),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'barsPattern') {
    if (pointInRect(point, geometry.pattern.bounds)) {
      return { drawing: geometry.drawing, distance: 0 };
    }
    const distance = distanceToRectEdge(point, geometry.pattern.bounds);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'table') {
    if (pointInRect(point, geometry.table.bounds)) {
      return { drawing: geometry.drawing, distance: 0 };
    }
    const distance = distanceToRectEdge(point, geometry.table.bounds);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'trianglePattern') {
    const distance = pointInPolygon(point, geometry.pattern.polygon.points)
      ? 0
      : Math.min(
          ...geometry.pattern.boundaries.map((boundary) => distanceToSegment(point, boundary)),
          distanceToClosedPolyline(point, geometry.pattern.polygon.points),
        );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (
    geometry.kind === 'xabcdPattern' ||
    geometry.kind === 'cypherPattern' ||
    geometry.kind === 'threeDrivesPattern' ||
    geometry.kind === 'elliottImpulseWave' ||
    geometry.kind === 'elliottCorrectiveWave' ||
    geometry.kind === 'elliottDoubleComboWave' ||
    geometry.kind === 'elliottTripleComboWave' ||
    geometry.kind === 'elliottTriangleWave'
  ) {
    const distance = distanceToPolyline(point, geometry.pattern.polyline.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'headShouldersPattern') {
    const distance = Math.min(
      distanceToPolyline(point, geometry.pattern.polyline.points),
      distanceToSegment(point, geometry.pattern.neckline),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'abcdPattern') {
    const distance = distanceToPolyline(point, geometry.pattern.polyline.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'circle') {
    const distance = distanceToCircleEdge(point, geometry.circle.center, geometry.circle.radius);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibCircles') {
    if (
      !pointInExpandedCircleBounds(
        point,
        geometry.fibCircles.center,
        maxRadiusFromItems(geometry.fibCircles.circles),
        options.tolerance,
      )
    ) {
      return null;
    }
    const distance = Math.min(
      ...geometry.fibCircles.circles.map((circle) =>
        distanceToCircleEdge(point, geometry.fibCircles.center, circle.radius),
      ),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibArcs') {
    if (!pointInAnyExpandedItemRect(point, geometry.fibArcs.arcs, options.tolerance)) {
      return null;
    }
    const distance = Math.min(
      ...geometry.fibArcs.arcs.map((arc) =>
        distanceToArcEdge(point, geometry.fibArcs.center, arc.radius, arc.startAngle, arc.endAngle),
      ),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibSpeedResistanceArcs') {
    if (!pointInAnyExpandedItemRect(point, geometry.fibSpeedResistanceArcs.arcs, options.tolerance)) {
      return null;
    }
    const distance = Math.min(
      ...geometry.fibSpeedResistanceArcs.arcs.map((arc) =>
        distanceToArcEdge(
          point,
          geometry.fibSpeedResistanceArcs.center,
          arc.radius,
          arc.startAngle,
          arc.endAngle,
        ),
      ),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibWedge') {
    if (
      !pointInExpandedCircleBounds(
        point,
        geometry.fibWedge.center,
        maxRadiusFromItems(geometry.fibWedge.arcs),
        options.tolerance,
      )
    ) {
      return null;
    }
    const distance = Math.min(
      ...geometry.fibWedge.arcs.map((arc) =>
        distanceToArcEdge(point, geometry.fibWedge.center, arc.radius, arc.startAngle, arc.endAngle),
      ),
      ...geometry.fibWedge.boundaries.map((boundary) => distanceToSegment(point, boundary)),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibSpiral') {
    const distance = distanceToPolyline(point, geometry.fibSpiral.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'pin') {
    const radius = Math.max(options.tolerance, options.labelHeight / 2);
    const stemStart = { x: geometry.point.x, y: geometry.point.y - radius * 1.8 };
    const distance = Math.min(
      distanceBetweenPoints(point, stemStart),
      distanceToSegment(point, { start: stemStart, end: geometry.point }),
    );
    return distance <= radius ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'ellipse') {
    if (!pointInExpandedRect(point, geometry.ellipse.rect, options.tolerance)) return null;
    const distance = distanceToEllipseEdge(
      point,
      geometry.ellipse.center,
      geometry.ellipse.radiusX,
      geometry.ellipse.radiusY,
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (
    geometry.kind === 'textLabel' ||
    geometry.kind === 'note' ||
    geometry.kind === 'callout' ||
    geometry.kind === 'comment' ||
    geometry.kind === 'anchoredText' ||
    geometry.kind === 'anchoredNote' ||
    geometry.kind === 'priceLabel' ||
    geometry.kind === 'priceNote' ||
    geometry.kind === 'emoji' ||
    geometry.kind === 'sticker' ||
    geometry.kind === 'balloon' ||
    geometry.kind === 'signpost'
  ) {
    const drawing = geometry.drawing as UserDrawingTextAnnotation;
    const lineHeight = Math.max(1, options.labelHeight - 2);
    const wrapWidth = drawing.style.textWrap ? drawing.style.textMaxWidth : undefined;
    const measuredLines = measureUserDrawingTextLines(
      drawing.text,
      (line) => Math.max(0, options.measureTextLabelLine?.(drawing, line) ?? line.length * 6),
      wrapWidth === undefined ? undefined : Math.max(1, wrapWidth - 12),
    );
    const lines = measuredLines.map((line) => line.text);
    const lineWidths = measuredLines.map((line) => line.width);
    const balloonLayout =
      geometry.kind === 'balloon'
        ? resolveUserDrawingBalloonLayout({
            text: drawing.text,
            point: geometry.point,
            textAlign: drawing.textAlign,
            lineWidths,
            lines,
            boxWidth: wrapWidth,
            labelPadding: 6,
            lineHeight,
          })
        : null;
    const layout =
      balloonLayout ??
      resolveUserDrawingTextLabelLayout({
        text: drawing.text,
        point: geometry.point,
        textAlign: drawing.textAlign,
        lineWidths,
        lines,
        boxWidth: wrapWidth,
        labelPadding: 6,
        lineHeight,
      });
    const labelWidth = Math.max(options.labelWidth, layout.box.width);
    const labelHeight = Math.max(options.labelHeight, layout.box.height);
    const rect = {
      x: geometry.point.x - labelWidth / 2,
      y: balloonLayout ? layout.box.y : geometry.point.y - labelHeight / 2,
      width: labelWidth,
      height: labelHeight,
    };
    const inside =
      point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
    if (inside) return { drawing: geometry.drawing, distance: 0 };
    if (geometry.kind === 'callout' || geometry.kind === 'priceNote') {
      const distance = distanceToSegment(point, { start: geometry.tip, end: geometry.point });
      return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
    }
    if (balloonLayout) {
      const distance = Math.min(
        distanceToSegment(point, { start: balloonLayout.tail.left, end: balloonLayout.tail.tip }),
        distanceToSegment(point, { start: balloonLayout.tail.tip, end: balloonLayout.tail.right }),
      );
      return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
    }
    return null;
  }

  if (geometry.kind === 'path' || geometry.kind === 'brush' || geometry.kind === 'highlighter') {
    const distance = distanceToPolyline(point, geometry.polyline.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'curve') {
    const distance = distanceToPolyline(point, geometry.curve.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'doubleCurve') {
    const distance = distanceToPolyline(point, geometry.doubleCurve.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'arc') {
    const distance = distanceToPolyline(point, geometry.arc.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'anchoredVwap') {
    const distance = Math.min(
      distanceToPolyline(point, geometry.vwap.points),
      distanceBetweenPoints(point, geometry.vwap.anchor),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'triangle') {
    const distance = pointInPolygon(point, geometry.polygon.points) ? 0 : distanceToClosedPolyline(point, geometry.polygon.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'sector') {
    const distance = pointInPolygon(point, geometry.sector.polygon.points)
      ? 0
      : distanceToClosedPolyline(point, geometry.sector.polygon.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'pitchfork') {
    const distance = Math.min(
      distanceToSegment(point, geometry.pitchfork.median),
      distanceToSegment(point, geometry.pitchfork.upper),
      distanceToSegment(point, geometry.pitchfork.lower),
      ...geometry.pitchfork.parallels.map((parallel) => distanceToSegment(point, parallel.segment)),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'pitchfan') {
    const distance = Math.min(...geometry.pitchfan.rays.map((ray) => distanceToSegment(point, ray.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibFan') {
    const distance = Math.min(...geometry.fibFan.rays.map((ray) => distanceToSegment(point, ray.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibSpeedResistanceFan') {
    const distance = Math.min(
      ...geometry.fibSpeedResistanceFan.rays.map((ray) => distanceToSegment(point, ray.segment)),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'gannFan') {
    const distance = Math.min(...geometry.gannFan.rays.map((ray) => distanceToSegment(point, ray.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibChannel') {
    const distance = pointInPolygon(point, geometry.fibChannel.polygon.points)
      ? 0
      : Math.min(...geometry.fibChannel.levels.map((level) => distanceToSegment(point, level.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'gannBox' || geometry.kind === 'gannSquare' || geometry.kind === 'gannSquareFixed') {
    const distance = pointInRect(point, geometry.gannBox.rect)
      ? 0
      : Math.min(
          distanceToRectEdge(point, geometry.gannBox.rect),
          ...geometry.gannBox.levels.flatMap((level) => [
            distanceToSegment(point, level.horizontal),
            distanceToSegment(point, level.vertical),
          ]),
          ...geometry.gannBox.angles.map((angle) => distanceToSegment(point, angle)),
        );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'fibTimeZone') {
    const distance = Math.min(...geometry.fibTimeZone.levels.map((level) => distanceToSegment(point, level.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'trendBasedFibTime') {
    const distance = Math.min(
      ...geometry.trendBasedFibTime.levels.map((level) => distanceToSegment(point, level.segment)),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'cyclicLines') {
    const distance = Math.min(...geometry.cyclicLines.levels.map((level) => distanceToSegment(point, level.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'timeCycles') {
    const distance = Math.min(
      ...geometry.timeCycles.cycles.flatMap((cycle) => [
        distanceToPolyline(point, cycle.points),
        distanceToSegment(point, cycle.startBoundary),
        distanceToSegment(point, cycle.endBoundary),
      ]),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'sineLine') {
    const distance = distanceToPolyline(point, geometry.sineLine.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (
    geometry.kind === 'parallelChannel' ||
    geometry.kind === 'regressionTrend' ||
    geometry.kind === 'rotatedRectangle' ||
    geometry.kind === 'flatTopBottom' ||
    geometry.kind === 'disjointChannel'
  ) {
    const distance = pointInPolygon(point, geometry.channel.polygon.points)
      ? 0
      : Math.min(
          distanceToSegment(point, geometry.channel.base),
          distanceToSegment(point, geometry.channel.parallel),
          distanceToClosedPolyline(point, geometry.channel.polygon.points),
        );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (
    geometry.kind === 'fibRetracement' ||
    geometry.kind === 'fibExtension' ||
    geometry.kind === 'trendBasedFibExtension'
  ) {
    const distance = Math.min(...geometry.fib.levels.map((level) => distanceToSegment(point, level.segment)));
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'trendAngle') {
    const distance = distanceToSegment(point, geometry.angle.segment);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'crossLine') {
    const distance = Math.min(
      distanceToSegment(point, geometry.crossLine.horizontal),
      distanceToSegment(point, geometry.crossLine.vertical),
    );
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'arrowMarker') {
    const distance = pointInPolygon(point, geometry.marker.points) ? 0 : distanceToClosedPolyline(point, geometry.marker.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'arrowMark') {
    const distance = pointInPolygon(point, geometry.mark.points) ? 0 : distanceToClosedPolyline(point, geometry.mark.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if (geometry.kind === 'icon') {
    const distance = pointInPolygon(point, geometry.icon.points) ? 0 : distanceToClosedPolyline(point, geometry.icon.points);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  if ('segment' in geometry) {
    const distance = distanceToSegment(point, geometry.segment);
    return distance <= options.tolerance ? { drawing: geometry.drawing, distance } : null;
  }

  return null;
}

function hitTestUserDrawingHandle(
  geometry: ResolvedUserDrawingGeometry,
  point: DrawingScreenPoint,
  space: DrawingCoordinateSpace,
  tolerance: number,
): UserDrawingHitResult | null {
  const handles: Array<{ handle: UserDrawingHandleRole; point: DrawingScreenPoint; pointIndex?: number }> = [];

  switch (geometry.kind) {
    case 'line':
    case 'trendAngle':
    case 'infoLine':
    case 'arrowLine':
    case 'arrowMarker':
    case 'ray': {
      if (
        geometry.drawing.kind === 'trendLine' ||
        geometry.drawing.kind === 'trendAngle' ||
        geometry.drawing.kind === 'extendedLine' ||
        geometry.drawing.kind === 'infoLine' ||
        geometry.drawing.kind === 'arrowLine' ||
        geometry.drawing.kind === 'arrowMarker' ||
        geometry.drawing.kind === 'ray'
      ) {
        handles.push(
          { handle: 'start', point: anchorToScreenPoint(geometry.drawing.points[0], space) },
          { handle: 'end', point: anchorToScreenPoint(geometry.drawing.points[1], space) },
        );
      }
      break;
    }
    case 'horizontalRay':
      if (geometry.drawing.kind === 'horizontalRay') {
        handles.push({ handle: 'center', point: anchorToScreenPoint(geometry.drawing.point, space) });
      }
      break;
    case 'crossLine':
      if (geometry.drawing.kind === 'crossLine') {
        handles.push({ handle: 'center', point: anchorToScreenPoint(geometry.drawing.point, space) });
      }
      break;
    case 'rectangle':
    case 'image':
    case 'gannBox':
    case 'gannSquare':
    case 'gannSquareFixed':
    case 'circle':
    case 'ellipse':
    case 'priceRange':
    case 'datePriceRange':
      {
        const rect =
          geometry.kind === 'gannBox' || geometry.kind === 'gannSquare' || geometry.kind === 'gannSquareFixed'
            ? geometry.gannBox.rect
            : geometry.kind === 'circle'
              ? geometry.circle.rect
              : geometry.kind === 'ellipse'
                ? geometry.ellipse.rect
                : geometry.rect;
        handles.push(
          { handle: 'topLeft', point: { x: rect.x, y: rect.y } },
          { handle: 'topRight', point: { x: rect.x + rect.width, y: rect.y } },
          {
            handle: 'bottomRight',
            point: { x: rect.x + rect.width, y: rect.y + rect.height },
          },
          { handle: 'bottomLeft', point: { x: rect.x, y: rect.y + rect.height } },
        );
      }
      break;
    case 'dateRange':
      handles.push(
        { handle: 'start', point: { x: geometry.rect.x, y: geometry.rect.y + geometry.rect.height / 2 } },
        {
          handle: 'end',
          point: { x: geometry.rect.x + geometry.rect.width, y: geometry.rect.y + geometry.rect.height / 2 },
        },
      );
      break;
    case 'fibRetracement':
    case 'fibExtension':
    case 'fibFan':
    case 'fibSpeedResistanceFan':
    case 'fibArcs':
    case 'fibSpeedResistanceArcs':
    case 'fibCircles':
    case 'fibSpiral':
    case 'fibTimeZone':
    case 'cyclicLines':
    case 'timeCycles':
    case 'sineLine':
    case 'forecast':
    case 'fixedRangeVolumeProfile':
    case 'gannFan':
      if (
        geometry.drawing.kind === 'fibRetracement' ||
        geometry.drawing.kind === 'fibExtension' ||
        geometry.drawing.kind === 'fibFan' ||
        geometry.drawing.kind === 'fibSpeedResistanceFan' ||
        geometry.drawing.kind === 'fibArcs' ||
        geometry.drawing.kind === 'fibSpeedResistanceArcs' ||
        geometry.drawing.kind === 'fibCircles' ||
        geometry.drawing.kind === 'fibSpiral' ||
        geometry.drawing.kind === 'fibTimeZone' ||
        geometry.drawing.kind === 'cyclicLines' ||
        geometry.drawing.kind === 'timeCycles' ||
        geometry.drawing.kind === 'sineLine' ||
        geometry.drawing.kind === 'forecast' ||
        geometry.drawing.kind === 'fixedRangeVolumeProfile' ||
        geometry.drawing.kind === 'gannFan'
      ) {
        handles.push(
          { handle: 'start', point: anchorToScreenPoint(geometry.drawing.points[0], space) },
          { handle: 'end', point: anchorToScreenPoint(geometry.drawing.points[1], space) },
        );
      }
      break;
    case 'anchoredVolumeProfile':
      if (geometry.drawing.kind === 'anchoredVolumeProfile') {
        handles.push({ handle: 'center', point: anchorToScreenPoint(geometry.drawing.point, space) });
      }
      break;
    case 'path':
    case 'brush':
    case 'highlighter':
      geometry.polyline.points.forEach((pathPoint, pointIndex, points) => {
        if (!userDrawingPointHasHandle(geometry.kind, pointIndex, points.length)) return;
        handles.push({ handle: 'center', point: pathPoint, pointIndex });
      });
      break;
    case 'curve':
      if (geometry.drawing.kind === 'curve') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'doubleCurve':
      if (geometry.drawing.kind === 'doubleCurve') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'arc':
    case 'sector':
      if (geometry.drawing.kind === 'arc' || geometry.drawing.kind === 'sector') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'triangle':
      geometry.polygon.points.forEach((trianglePoint, pointIndex) => {
        handles.push({ handle: 'center', point: trianglePoint, pointIndex });
      });
      break;
    case 'fibWedge':
      if (geometry.drawing.kind === 'fibWedge') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'fibChannel':
      if (geometry.drawing.kind === 'fibChannel') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'trendBasedFibExtension':
      if (geometry.drawing.kind === 'trendBasedFibExtension') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'trendBasedFibTime':
      if (geometry.drawing.kind === 'trendBasedFibTime') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'pitchfork':
      if (
        geometry.drawing.kind === 'pitchfork' ||
        geometry.drawing.kind === 'schiffPitchfork' ||
        geometry.drawing.kind === 'modifiedSchiffPitchfork' ||
        geometry.drawing.kind === 'insidePitchfork'
      ) {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'pitchfan':
      if (geometry.drawing.kind === 'pitchfan') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'parallelChannel':
      if (geometry.drawing.kind === 'parallelChannel') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'rotatedRectangle':
      if (geometry.drawing.kind === 'rotatedRectangle') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'flatTopBottom':
      if (geometry.drawing.kind === 'flatTopBottom') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'disjointChannel':
      if (geometry.drawing.kind === 'disjointChannel') {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'longPosition':
    case 'shortPosition':
    case 'projection':
      if (
        geometry.drawing.kind === 'longPosition' ||
        geometry.drawing.kind === 'shortPosition' ||
        geometry.drawing.kind === 'projection'
      ) {
        geometry.drawing.points.forEach((anchor, pointIndex) => {
          handles.push({ handle: 'center', point: anchorToScreenPoint(anchor, space), pointIndex });
        });
      }
      break;
    case 'barsPattern':
      if (geometry.drawing.kind === 'barsPattern') {
        handles.push({ handle: 'center', point: anchorToScreenPoint(geometry.drawing.points[2], space), pointIndex: 2 });
      }
      break;
    case 'trianglePattern':
      geometry.pattern.points.forEach((patternPoint, pointIndex) => {
        handles.push({ handle: 'center', point: patternPoint, pointIndex });
      });
      break;
    case 'xabcdPattern':
    case 'cypherPattern':
    case 'threeDrivesPattern':
    case 'elliottImpulseWave':
    case 'elliottCorrectiveWave':
    case 'elliottDoubleComboWave':
    case 'elliottTripleComboWave':
    case 'elliottTriangleWave':
    case 'headShouldersPattern':
      geometry.pattern.polyline.points.forEach((patternPoint, pointIndex) => {
        handles.push({ handle: 'center', point: patternPoint, pointIndex });
      });
      break;
    case 'abcdPattern':
      geometry.pattern.polyline.points.forEach((patternPoint, pointIndex) => {
        handles.push({ handle: 'center', point: patternPoint, pointIndex });
      });
      break;
    case 'regressionTrend':
      handles.push(
        { handle: 'center', point: geometry.channel.base.start, pointIndex: 0 },
        { handle: 'center', point: geometry.channel.base.end, pointIndex: 1 },
        { handle: 'center', point: geometry.channel.parallel.start, pointIndex: 2 },
      );
      break;
    case 'textLabel':
    case 'note':
    case 'comment':
    case 'anchoredText':
    case 'anchoredNote':
    case 'priceLabel':
    case 'emoji':
    case 'sticker':
    case 'signpost':
      handles.push({ handle: 'center', point: geometry.point });
      break;
    case 'callout':
    case 'priceNote':
      handles.push({ handle: 'center', point: geometry.tip, pointIndex: 0 });
      handles.push({ handle: 'center', point: geometry.point, pointIndex: 1 });
      break;
    case 'anchoredVwap':
      handles.push({ handle: 'center', point: geometry.vwap.anchor });
      break;
    case 'arrowMark':
      handles.push({ handle: 'center', point: geometry.mark.point });
      break;
    case 'pin':
      handles.push({ handle: 'center', point: geometry.point });
      break;
    case 'table':
      handles.push({ handle: 'center', point: geometry.table.point });
      break;
    case 'icon':
      handles.push({ handle: 'center', point: geometry.icon.center });
      break;
    case 'horizontalLine':
    case 'verticalLine':
      break;
  }

  for (const candidate of handles) {
    const distance = distanceBetweenPoints(point, candidate.point);
    if (distance <= tolerance) {
      return {
        drawing: geometry.drawing,
        handle: candidate.handle,
        pointIndex: candidate.pointIndex,
        distance,
      };
    }
  }

  return null;
}

export function hitTestUserDrawing(
  drawing: UserDrawing,
  point: DrawingScreenPoint,
  space: DrawingCoordinateSpace,
  options: UserDrawingHitTestOptions = {},
): UserDrawingHitResult | null {
  if (
    point.x < space.chartLeft ||
    point.x >= space.chartRight ||
    point.y < space.pane.top ||
    point.y >= space.pane.bottom
  ) {
    return null;
  }

  return hitTestResolvedGeometry(resolveUserDrawingGeometry(drawing, space), point, space, {
    tolerance: options.tolerance ?? DEFAULT_TOLERANCE,
    handleTolerance: options.handleTolerance ?? DEFAULT_HANDLE_TOLERANCE,
    labelWidth: options.labelWidth ?? DEFAULT_LABEL_WIDTH,
    labelHeight: options.labelHeight ?? DEFAULT_LABEL_HEIGHT,
    measureTextLabelLine: options.measureTextLabelLine,
  });
}

export function hitTestUserDrawings(
  drawings: readonly UserDrawing[],
  point: DrawingScreenPoint,
  spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  options: UserDrawingHitTestOptions = {},
): UserDrawingHitResult | null {
  for (let index = drawings.length - 1; index >= 0; index--) {
    const drawing = drawings[index]!;
    const space = spacesByPaneId.get(drawing.paneId);
    if (!space) continue;

    const hit = hitTestUserDrawing(drawing, point, space, options);
    if (hit) return hit;
  }

  return options.reach
    ? hitTestUserDrawings(drawings, point, spacesByPaneId, { ...options, ...options.reach, reach: undefined })
    : null;
}
