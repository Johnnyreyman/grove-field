import type { StepNode } from "./types.ts";

/** Canvas card width in CSS pixels; matches `.node` in Grove Studio. */
export const NODE_WIDTH = 248;
/** Conservative fallback height when real layout size can't be measured. */
export const NODE_FALLBACK_HEIGHT = 160;
/** Grid the canvas snaps to when placing or separating cards. */
export const LAYOUT_GRID = 8;

export interface NodeSize {
  w: number;
  h: number;
}

/** Returns the physical size of a node on the canvas. */
export type SizeOf = (node: StepNode) => NodeSize;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** True when two rectangles share any area. Touching edges is not an overlap. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function expandRect(rect: Rect, gap: number): Rect {
  if (!gap) return rect;
  return { x: rect.x - gap, y: rect.y - gap, w: rect.w + gap * 2, h: rect.h + gap * 2 };
}

/**
 * Best-effort physical size of a canvas card without a DOM. The canvas passes
 * measured sizes at runtime; this conservative estimate covers everything else.
 */
export function estimatedNodeSize(node: StepNode): NodeSize {
  const title = (node.title || "Untitled").trim();
  const titleLines = Math.max(1, Math.ceil(title.length / 24));
  let h = 58 + titleLines * 21 + 16; // kicker + title + meta + padding
  if (node.noteLine.trim()) h += 8 + 17 + Math.ceil(node.noteLine.trim().length / 42) * 17;
  if (node.exits.length) {
    h += 1;
    for (const exit of node.exits) {
      h += 33 + Math.max(0, Math.ceil((exit.label || "Branch").trim().length / 20) - 1) * 16;
    }
  }
  return { w: NODE_WIDTH, h: Math.max(NODE_FALLBACK_HEIGHT - 8, h) };
}

export function nodeSize(node: StepNode, sizeOf: SizeOf = estimatedNodeSize): NodeSize {
  const size = sizeOf(node);
  const w = Number.isFinite(size.w) && size.w > 0 ? size.w : NODE_WIDTH;
  const h = Number.isFinite(size.h) && size.h > 0 ? size.h : estimatedNodeSize(node).h;
  return { w, h };
}

/** Physical rectangle a node occupies on the canvas. */
export function nodeRect(node: StepNode, sizeOf: SizeOf = estimatedNodeSize): Rect {
  const size = nodeSize(node, sizeOf);
  return { x: node.x, y: node.y, w: size.w, h: size.h };
}

/** True when `a` and `b` physically overlap on the canvas. */
export function nodesOverlap(a: StepNode, b: StepNode, sizeOf: SizeOf = estimatedNodeSize): boolean {
  if (a.id === b.id) return false;
  return rectsOverlap(nodeRect(a, sizeOf), nodeRect(b, sizeOf));
}

/** True when `nodes` contains any physically overlapping pair. */
export function anyNodesOverlap(nodes: StepNode[], sizeOf: SizeOf = estimatedNodeSize): boolean {
  const rects = nodes.map((node) => nodeRect(node, sizeOf));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      if (a && b && rectsOverlap(a, b)) return true;
    }
  }
  return false;
}

/** True when placing `id` (or a new card) at `x,y` would not overlap any other node. */
export function isFreeSpot(
  nodes: StepNode[],
  x: number,
  y: number,
  size: NodeSize,
  sizeOf: SizeOf = estimatedNodeSize,
  ignoreId?: string,
  gap = 0,
): boolean {
  const rect: Rect = { x, y, w: size.w, h: size.h };
  return !nodes.some((node) => node.id !== ignoreId && rectsOverlap(rect, expandRect(nodeRect(node, sizeOf), gap)));
}

function snapToGrid(value: number, grid: number): number {
  if (!grid || !Number.isFinite(grid)) return Math.round(value);
  return Math.round(value / grid) * grid;
}

/**
 * Nearest grid position to `desired` that doesn't overlap any occupied node.
 * Scans downward in the same column; always terminates on free space.
 */
export function findFreePosition(
  nodes: StepNode[],
  desired: { x: number; y: number },
  size: NodeSize,
  sizeOf: SizeOf = estimatedNodeSize,
  ignoreId?: string,
  grid = LAYOUT_GRID,
): { x: number; y: number } {
  const w = Number.isFinite(size.w) && size.w > 0 ? size.w : NODE_WIDTH;
  const h = Number.isFinite(size.h) && size.h > 0 ? size.h : NODE_FALLBACK_HEIGHT;
  const occupied = nodes.filter((node) => node.id !== ignoreId).map((node) => nodeRect(node, sizeOf));
  const step = Math.max(1, grid);
  const x = snapToGrid(Number.isFinite(desired.x) ? desired.x : 0, step);
  let y = snapToGrid(Number.isFinite(desired.y) ? desired.y : 0, step);
  const free = (cx: number, cy: number) =>
    !occupied.some((rect) => rectsOverlap({ x: cx, y: cy, w, h }, rect));
  if (free(x, y)) return { x, y };
  // Walk down until clear of every occupied rectangle; occupied space is finite.
  let guard = 0;
  const limit = occupied.reduce((max, rect) => Math.max(max, rect.y + rect.h), y) + h + step;
  while (!free(x, y) && guard++ < 10000) {
    y += step;
    if (y > limit && free(x, y)) break;
  }
  return { x, y };
}

/**
 * Resolve every physical overlap by pushing later cards straight down until
 * nothing intersects. Earlier cards in `nodes` keep their place. Returns the
 * original array (and node objects) untouched when nothing overlaps.
 */
export function separateNodes(
  nodes: StepNode[],
  sizeOf: SizeOf = estimatedNodeSize,
  gap = 0,
): StepNode[] {
  const result: StepNode[] = nodes.slice();
  const placed: Rect[] = [];
  let changed = false;
  for (let i = 0; i < nodes.length; i++) {
    const original = nodes[i];
    if (!original) continue;
    const size = nodeSize(original, sizeOf);
    let x = Number.isFinite(original.x) ? original.x : 0;
    let y = Number.isFinite(original.y) ? original.y : 0;
    // Push down below any placed card we intersect; recheck since cascades are possible.
    let guard = 0;
    const limit = placed.length * 4 + 16;
    for (;;) {
      if (guard++ > limit) break;
      const rect: Rect = { x, y, w: size.w, h: size.h };
      let hit: Rect | null = null;
      for (const other of placed) {
        if (rectsOverlap(rect, expandRect(other, gap))) {
          hit = other;
          break;
        }
      }
      if (!hit) break;
      const nextY = hit.y + hit.h + gap;
      if (nextY <= y + 0.0001) break; // safety; can't happen for real overlaps
      y = nextY;
    }
    // Push straight down; never round a card back up into a neighbour.
    if (y !== (Number.isFinite(original.y) ? original.y : 0)) y = Math.ceil(y + 1e-6);
    if (x !== original.x || y !== original.y) {
      result[i] = { ...original, x, y };
      changed = true;
    }
    placed.push({ x, y, w: size.w, h: size.h });
  }
  return changed ? result : nodes;
}
