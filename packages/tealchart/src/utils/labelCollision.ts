/**
 * Label Collision Resolution - Cluster-Based Stacking
 *
 * Algorithm:
 * 1. Build clusters of overlapping labels (optimized: sort by Y, check adjacent only)
 * 2. For each cluster, stack labels from an anchor point (highest priority label)
 *
 * This makes gaps impossible by construction - each label is positioned
 * relative to the previous with explicit flush calculations.
 *
 * Performance optimizations:
 * - O(n log n) clustering via sorted adjacency check (was O(n²))
 * - Memoization based on input positions
 * - Early exit when no adjustments needed
 * - Iteration limits on all loops
 */

export interface LabelBounds {
  /** Optional identifier (used by mobile hook for caching) */
  id?: string;
  /** Original Y position (center of label) - never changes */
  originalY: number;
  /** Adjusted Y position after collision resolution */
  adjustedY: number;
  /** Label height in pixels */
  height: number;
  /** Priority for placement (higher = anchor, keeps exact position) */
  priority?: number;
  /** Fixed labels keep their projected position; other labels de-overlap around them. */
  fixed?: boolean;
  /**
   * Anchors its cluster ahead of any priority, so the labels around it give way. Unlike `fixed`
   * it still yields to a fixed label and to the band: a passive trade line's axis tag (TEAL-272).
   */
  pinned?: boolean;
}

// Memoization cache - keyed by hash of input positions
const collisionCache = new Map<string, { result: LabelBounds[]; timestamp: number }>();
const CACHE_MAX_SIZE = 50;
const CACHE_TTL_MS = 100; // Cache valid for 100ms (covers rapid re-renders)

/**
 * Clear the collision cache - call on component mount or significant state changes
 */
export function clearCollisionCache(): void {
  collisionCache.clear();
}

/**
 * Generate a cache key from label bounds
 */
function getCacheKey(labels: LabelBounds[]): string {
  // Include id (if present) so different sets of lines with same geometry produce different keys.
  const segments = labels.map((l) => {
    const originalYKey = l.fixed ? l.originalY : Math.round(l.originalY * 10);
    return `${l.id || ''}:${originalYKey}:${Math.round(l.height * 10)}:${l.priority ?? 0}:${l.fixed ? 1 : 0}:${l.pinned ? 1 : 0}`;
  });
  // Only sort when all labels have IDs — otherwise keep positional order
  // so index-based fallback in collision resolution stays consistent.
  const allHaveIds = labels.every((l) => l.id);
  if (allHaveIds) {
    segments.sort();
  }
  const ordering = labels
    .map((label, index) => ({ label, index }))
    .sort((a, b) => a.label.originalY - b.label.originalY)
    .map(({ label, index }) => (allHaveIds ? label.id : index));
  return `${segments.join('|')}#${JSON.stringify(ordering)}`;
}

/**
 * Check if two labels overlap, touch, or are very close based on their original positions
 * Uses margin to ensure nearby labels get clustered together
 */
function overlapsOrTouches(a: LabelBounds, b: LabelBounds): boolean {
  const margin = 2; // Cluster labels within 2px of each other
  const aTop = a.originalY - a.height / 2;
  const aBottom = a.originalY + a.height / 2;
  const bTop = b.originalY - b.height / 2;
  const bBottom = b.originalY + b.height / 2;
  // Overlap OR within margin of each other
  return aBottom >= bTop - margin && aTop <= bBottom + margin;
}

/**
 * Build clusters of overlapping labels using sorted adjacency check
 * O(n log n) for sort + O(n) for clustering = O(n log n) total
 * (Previously O(n²) with pairwise comparisons)
 */
function buildClusters<T extends LabelBounds>(labels: T[]): T[][] {
  if (labels.length === 0) return [];
  if (labels.length === 1) return [[labels[0]]];

  // Sort by originalY for efficient adjacent-only checking
  const sorted = [...labels].sort((a, b) => a.originalY - b.originalY);

  // Build clusters by checking only adjacent labels
  // Labels that overlap must be adjacent in Y-sorted order
  const clusters: T[][] = [];
  let currentCluster: T[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    // Check if current overlaps with ANY label in the current cluster
    // Since cluster is contiguous in Y, we only need to check the last few
    let overlapsCluster = false;

    // Check against cluster members from bottom up (most likely to overlap)
    for (let j = currentCluster.length - 1; j >= 0; j--) {
      if (overlapsOrTouches(currentCluster[j], current)) {
        overlapsCluster = true;
        break;
      }
      // Early exit: if current is completely below this cluster member, it won't overlap earlier ones
      const memberBottom = currentCluster[j].originalY + currentCluster[j].height / 2;
      const currentTop = current.originalY - current.height / 2;
      if (currentTop > memberBottom + 2) break;
    }

    if (overlapsCluster) {
      currentCluster.push(current);
    } else {
      // Start new cluster
      clusters.push(currentCluster);
      currentCluster = [current];
    }
  }

  // Don't forget the last cluster
  clusters.push(currentCluster);

  return clusters;
}

/**
 * Stack a cluster of labels from an anchor point
 * Anchor = highest priority label, stays at original position
 * Other labels stack above/below, flush against each other
 */
function stackCluster<T extends LabelBounds>(cluster: T[]): void {
  if (cluster.length === 0) return;

  if (cluster.length === 1) {
    // Single label - no collision, use original position
    cluster[0].adjustedY = cluster[0].originalY;
    return;
  }

  // Find anchor: fixed labels first, then pinned, then highest priority, then lowest originalY.
  const anchor = cluster.reduce((best, curr) => {
    if (curr.fixed && !best.fixed) return curr;
    if (best.fixed && !curr.fixed) return best;
    if (curr.pinned && !best.pinned) return curr;
    if (best.pinned && !curr.pinned) return best;
    const bestPrio = best.priority ?? 0;
    const currPrio = curr.priority ?? 0;
    if (currPrio > bestPrio) return curr;
    if (currPrio < bestPrio) return best;
    // Same priority - use lower originalY (higher on screen)
    return curr.originalY < best.originalY ? curr : best;
  });

  // Anchor stays at original position
  anchor.adjustedY = anchor.originalY;

  // Split into above and below anchor (by originalY)
  const above: T[] = [];
  const below: T[] = [];

  for (const label of cluster) {
    if (label === anchor) continue;
    if (label.originalY < anchor.originalY) {
      above.push(label);
    } else {
      below.push(label);
    }
  }

  // Sort above by originalY descending (closest to anchor first)
  above.sort((a, b) => b.originalY - a.originalY);

  // Sort below by originalY ascending (closest to anchor first)
  below.sort((a, b) => a.originalY - b.originalY);

  // Stack above (going upward from anchor)
  let currentTop = anchor.adjustedY - anchor.height / 2;
  for (const label of above) {
    label.adjustedY = currentTop - label.height / 2;
    currentTop = label.adjustedY - label.height / 2;
  }

  // Stack below (going downward from anchor)
  let currentBottom = anchor.adjustedY + anchor.height / 2;
  for (const label of below) {
    label.adjustedY = currentBottom + label.height / 2;
    currentBottom = label.adjustedY + label.height / 2;
  }
}

/**
 * Check if two labels overlap (more than just touching)
 * Uses tiny epsilon for floating-point precision
 */
function overlapsAdjusted(a: LabelBounds, b: LabelBounds): boolean {
  const epsilon = 0.1; // Tiny tolerance for floating-point
  const aTop = a.adjustedY - a.height / 2;
  const aBottom = a.adjustedY + a.height / 2;
  const bTop = b.adjustedY - b.height / 2;
  const bBottom = b.adjustedY + b.height / 2;
  // Overlap if labels are more than epsilon into each other's space
  return aBottom > bTop + epsilon && aTop < bBottom - epsilon;
}

/**
 * Check if any labels in array overlap with each other
 */
function hasAnyOverlaps<T extends LabelBounds>(labels: T[]): boolean {
  if (labels.length < 2) return false;

  // Sort by adjustedY for efficient adjacent checking
  const sorted = [...labels].sort((a, b) => a.adjustedY - b.adjustedY);

  for (let i = 0; i < sorted.length - 1; i++) {
    if (overlapsAdjusted(sorted[i], sorted[i + 1])) {
      return true;
    }
  }
  return false;
}

/**
 * Enforce monotonic ordering: labels sorted by originalY must have non-decreasing adjustedY.
 * When de-overlap pushes labels around, two labels can swap relative positions.
 * This pass detects inversions and re-stacks to fix them while maintaining no-overlap.
 */
function enforceOrdering<T extends LabelBounds>(labels: T[]): void {
  if (labels.length < 2) return;

  // Sort by originalY to get the "correct" ordering
  const sorted = [...labels].sort((a, b) => a.originalY - b.originalY);

  // Find inversions and fix by re-stacking downward
  for (let iter = 0; iter < labels.length; iter++) {
    let fixed = false;

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];

      // Inversion: prev should be above (lower adjustedY) but isn't
      if (prev.adjustedY > curr.adjustedY) {
        let moved = true;
        if (prev.fixed && !curr.fixed) {
          curr.adjustedY = prev.adjustedY + prev.height / 2 + curr.height / 2;
        } else if (curr.fixed && !prev.fixed) {
          prev.adjustedY = curr.adjustedY - curr.height / 2 - prev.height / 2;
        } else if (!prev.fixed && !curr.fixed) {
          const tmp = prev.adjustedY;
          prev.adjustedY = curr.adjustedY;
          curr.adjustedY = tmp;
        } else {
          moved = false;
        }
        fixed ||= moved;
      }

      // Also fix overlaps while maintaining order
      const prevBottom = prev.adjustedY + prev.height / 2;
      const currTop = curr.adjustedY - curr.height / 2;
      if (prevBottom > currTop + 0.1) {
        let moved = true;
        if (curr.fixed && !prev.fixed) {
          prev.adjustedY = curr.adjustedY - curr.height / 2 - prev.height / 2;
        } else if (!curr.fixed) {
          curr.adjustedY = prevBottom + curr.height / 2;
        } else {
          moved = false;
        }
        fixed ||= moved;
      }
    }

    if (!fixed) break;
  }
}

/**
 * Push every movable label clear of the fixed ones, cascading outward.
 *
 * A fixed label is the last-trade tag and it is never overlapped. When the
 * stack no longer fits its band something has to leave, and it is the movable
 * labels: they keep stacking past the band edge, where the caller's off-screen
 * filter drops them.
 */
function evictOverlapsWithFixed<T extends LabelBounds>(labels: T[]): void {
  const anchors = labels.filter((label) => label.fixed);
  if (anchors.length === 0) return;
  const movable = labels.filter((label) => !label.fixed);
  if (movable.length === 0) return;

  for (const anchor of anchors) {
    const above = movable
      .filter((label) => label.originalY < anchor.originalY)
      .sort((a, b) => b.originalY - a.originalY);
    const below = movable
      .filter((label) => label.originalY >= anchor.originalY)
      .sort((a, b) => a.originalY - b.originalY);

    let ceiling = anchor.adjustedY - anchor.height / 2;
    for (const label of above) {
      if (label.adjustedY + label.height / 2 > ceiling) {
        label.adjustedY = ceiling - label.height / 2;
      }
      ceiling = Math.min(ceiling, label.adjustedY - label.height / 2);
    }

    let floor = anchor.adjustedY + anchor.height / 2;
    for (const label of below) {
      if (label.adjustedY - label.height / 2 < floor) {
        label.adjustedY = floor + label.height / 2;
      }
      floor = Math.max(floor, label.adjustedY + label.height / 2);
    }
  }
}

/**
 * Prune old entries from cache
 */
function pruneCache(): void {
  if (collisionCache.size <= CACHE_MAX_SIZE) return;

  const now = Date.now();
  const toDelete: string[] = [];

  collisionCache.forEach((entry, key) => {
    if (now - entry.timestamp > CACHE_TTL_MS) {
      toDelete.push(key);
    }
  });

  toDelete.forEach((key) => {
    collisionCache.delete(key);
  });

  // If still too large, delete oldest entries
  if (collisionCache.size > CACHE_MAX_SIZE) {
    const entries = Array.from(collisionCache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp);

    const deleteCount = collisionCache.size - CACHE_MAX_SIZE + 10;
    for (let i = 0; i < deleteCount && i < entries.length; i++) {
      collisionCache.delete(entries[i][0]);
    }
  }
}

/**
 * Resolve label collisions using cluster-based stacking
 *
 * @param labels - Array of labels with originalY, height, and optional priority
 * @returns The same array with adjustedY set to non-overlapping positions
 */
export function resolveLabelCollisions<T extends LabelBounds>(labels: T[]): T[] {
  if (labels.length === 0) return labels;
  if (labels.length === 1) {
    labels[0].adjustedY = labels[0].originalY;
    return labels;
  }

  // Check memoization cache
  const cacheKey = getCacheKey(labels);
  const now = Date.now();
  const cached = collisionCache.get(cacheKey);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    // Apply cached adjustedY values by ID when possible, fall back to index
    if (labels.every((l) => l.id)) {
      const cachedMap = new Map<string, number>();
      for (const r of cached.result) {
        if (r.id) cachedMap.set(r.id, r.adjustedY);
      }
      for (const label of labels) {
        const cachedY = cachedMap.get(label.id!);
        if (cachedY !== undefined) label.adjustedY = cachedY;
        else label.adjustedY = label.originalY;
      }
    } else {
      // Fallback to index-based for labels without IDs
      for (let i = 0; i < labels.length && i < cached.result.length; i++) {
        labels[i].adjustedY = cached.result[i].adjustedY;
      }
    }
    return labels;
  }

  // Phase 1: Build clusters of overlapping labels (based on original positions)
  // O(n log n) - sort + linear scan
  const clusters = buildClusters(labels);

  // Phase 2: Stack each cluster from its anchor
  for (const cluster of clusters) {
    stackCluster(cluster);
  }

  // Enforce ordering after cluster stacking (clusters can also produce inversions)
  enforceOrdering(labels);

  // Early exit: if no overlaps after cluster stacking, skip Phase 3
  if (!hasAnyOverlaps(labels)) {
    evictOverlapsWithFixed(labels);
    // Cache the result
    pruneCache();
    collisionCache.set(cacheKey, {
      result: labels.map((l) => ({ ...l })),
      timestamp: now,
    });
    return labels;
  }

  // Phase 3: Place labels by fixed status, then priority, highest first
  // Locked labels never move, lower priority labels adjust around them
  const byPriorityDesc = [...labels].sort((a, b) => {
    if (a.fixed !== b.fixed) return a.fixed ? -1 : 1;
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const aPrio = a.priority ?? 0;
    const bPrio = b.priority ?? 0;
    if (bPrio !== aPrio) return bPrio - aPrio;
    return a.adjustedY - b.adjustedY;
  });

  // Use sorted array for efficient overlap detection
  const locked: T[] = [];

  for (const label of byPriorityDesc) {
    // Find overlapping locked labels - check from closest first
    let minTop = Infinity;
    let maxBottom = -Infinity;
    let hasOverlap = false;

    for (const l of locked) {
      if (overlapsAdjusted(label, l)) {
        hasOverlap = true;
        const top = l.adjustedY - l.height / 2;
        const bottom = l.adjustedY + l.height / 2;
        if (top < minTop) minTop = top;
        if (bottom > maxBottom) maxBottom = bottom;
      }
    }

    if (hasOverlap && !label.fixed) {
      // Try placing above or below the group
      const abovePos = minTop - label.height / 2;
      const belowPos = maxBottom + label.height / 2;

      // Pick whichever is closer to original position
      const aboveDist = Math.abs(abovePos - label.originalY);
      const belowDist = Math.abs(belowPos - label.originalY);

      label.adjustedY = aboveDist <= belowDist ? abovePos : belowPos;

      // Check if new position overlaps with OTHER locked labels, keep pushing same direction
      const goingUp = label.adjustedY < label.originalY;
      for (let iter = 0; iter < 20; iter++) {
        let stillOverlapping: T | undefined;
        for (const l of locked) {
          if (overlapsAdjusted(label, l)) {
            stillOverlapping = l;
            break;
          }
        }
        if (!stillOverlapping) break;

        // Keep pushing in same direction
        if (goingUp) {
          label.adjustedY = stillOverlapping.adjustedY - stillOverlapping.height / 2 - label.height / 2;
        } else {
          label.adjustedY = stillOverlapping.adjustedY + stillOverlapping.height / 2 + label.height / 2;
        }
      }
    }

    locked.push(label);
  }

  // Phase 4: Enforce monotonic ordering
  // Labels sorted by originalY must have non-decreasing adjustedY.
  // Phase 3 can violate this when pushing labels by "closest to original" direction.
  enforceOrdering(labels);
  evictOverlapsWithFixed(labels);

  // Cache the result
  pruneCache();
  collisionCache.set(cacheKey, {
    result: labels.map((l) => ({ ...l })),
    timestamp: now,
  });

  return labels;
}

/**
 * Resolve label collisions and keep the resulting stack inside a vertical band.
 *
 * Callers should use this instead of resolving first and then clamping each
 * label independently. Per-label clamps can collapse an already de-overlapped
 * stack back onto the same top/bottom edge.
 */
export function resolveLabelCollisionsWithinBounds<T extends LabelBounds>(
  labels: T[],
  minY: number,
  maxY: number,
): T[] {
  resolveLabelCollisions(labels);
  if (labels.length === 0) return labels;

  const boundedMin = Math.min(minY, maxY);
  const boundedMax = Math.max(minY, maxY);

  for (let pass = 0; pass < labels.length + 2; pass += 1) {
    let changed = false;
    const sorted = [...labels].sort((a, b) => a.adjustedY - b.adjustedY);

    for (let index = 0; index < sorted.length; index += 1) {
      const current = sorted[index];
      if (current.fixed) continue;

      const previous = sorted[index - 1];
      const minCenter = Math.max(
        boundedMin + current.height / 2,
        previous ? previous.adjustedY + previous.height / 2 + current.height / 2 : -Infinity,
      );

      if (current.adjustedY < minCenter) {
        current.adjustedY = minCenter;
        changed = true;
      }
    }

    for (let index = sorted.length - 1; index >= 0; index -= 1) {
      const current = sorted[index];
      if (current.fixed) continue;

      const next = sorted[index + 1];
      const maxCenter = Math.min(
        boundedMax - current.height / 2,
        next ? next.adjustedY - next.height / 2 - current.height / 2 : Infinity,
      );

      if (current.adjustedY > maxCenter) {
        current.adjustedY = maxCenter;
        changed = true;
      }
    }

    if (!changed) break;
  }

  // The band clamp can only trade overlap for overflow, and when the stack no
  // longer fits it parks a label on the fixed tag. Fixed wins over the band.
  evictOverlapsWithFixed(labels);

  return labels;
}

/**
 * Like `resolveLabelCollisionsWithinBounds`, but a stack taller than its band is
 * squeezed evenly into it, in price order, instead of running past an edge. For
 * labels that must all stay on screen: an order label past the pane has no
 * reachable controls. Squeezed labels overlap; a stack that fits is unchanged.
 * Not for stacks with fixed labels, which the band clamp evicts by design.
 */
export function fitLabelStackWithinBounds<T extends LabelBounds>(labels: T[], minY: number, maxY: number): T[] {
  resolveLabelCollisionsWithinBounds(labels, minY, maxY);
  const top = Math.min(minY, maxY);
  const bandHeight = Math.abs(maxY - minY);
  const stackHeight = labels.reduce((total, label) => total + label.height, 0);
  if (stackHeight <= bandHeight) return labels;

  // Each centre-to-centre gap (two adjacent half heights) shrinks by the same ratio,
  // and the end labels sit flush with the band edges, as the band clamp puts them.
  const sorted = [...labels].sort((a, b) => a.originalY - b.originalY);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const naturalSpan = stackHeight - first.height / 2 - last.height / 2;
  const fittedSpan = bandHeight - first.height / 2 - last.height / 2;
  // A lone label, or a band shorter than its end labels, collapses onto the top.
  const ratio = naturalSpan > 0 ? Math.max(0, fittedSpan / naturalSpan) : 0;
  let centre = top + first.height / 2;
  sorted.forEach((label, index) => {
    if (index > 0) centre += ((sorted[index - 1].height + label.height) / 2) * ratio;
    label.adjustedY = centre;
  });
  return labels;
}
