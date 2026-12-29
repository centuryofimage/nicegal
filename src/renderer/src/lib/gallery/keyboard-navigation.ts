import type { GalleryLayout } from "./types";

export type ArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export function isArrowKey(key: string): key is ArrowKey {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
}

/** The candidate whose centre is nearest `center` along one axis. */
function nearest(
  layout: GalleryLayout,
  candidates: Iterable<number>,
  center: number,
  axis: "x" | "y",
): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const index of candidates) {
    const position = layout.positions[index];
    const size = axis === "x" ? position.width : position.height;
    const distance = Math.abs(position[axis] + size / 2 - center);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The item an arrow key reaches from `index`, or null at the edge of the gallery. Rows read left
 * to right and wrap onto the next row; Up and Down go to the nearest tile in the adjacent row.
 * Masonry has no rows, so Up and Down follow the column and Left and Right change column.
 */
export function arrowTarget(layout: GalleryLayout, index: number, key: ArrowKey): number | null {
  const from = layout.positions[index];
  if (!from) return null;
  const forward = key === "ArrowRight" || key === "ArrowDown";
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  const step = forward ? 1 : -1;

  if (layout.columns.length) {
    const at = layout.columns.findIndex((column) => column.indices.includes(index));
    if (at < 0) return null;
    const { indices } = layout.columns[at];
    if (vertical) return indices[indices.indexOf(index) + step] ?? null;
    const adjacent = layout.columns[at + step];
    return adjacent ? nearest(layout, adjacent.indices, from.y + from.height / 2, "y") : null;
  }

  if (!vertical) return layout.positions[index + step] ? index + step : null;
  const row =
    layout.rows[layout.rows.findIndex(({ start, end }) => index >= start && index < end) + step];
  if (!row) return null;
  const candidates = Array.from({ length: row.end - row.start }, (_, offset) => row.start + offset);
  return nearest(layout, candidates, from.x + from.width / 2, "x");
}
