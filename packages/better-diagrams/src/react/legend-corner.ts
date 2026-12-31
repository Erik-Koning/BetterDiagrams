/**
 * legend-corner.ts — which corner of the canvas the legend stands in.
 *
 * It is a panel over the drawing, and a picture that fills the canvas has a
 * box under one corner or another. The legend takes the first corner with none
 * under it; where every corner has one, the fit leaves it room instead.
 */

/** Best first: the inspector opens along the bottom. The fourth corner is the canvas's own controls'. */
export const LEGEND_CORNERS = ["top-right", "top-left", "bottom-right"] as const;
export type LegendCorner = (typeof LEGEND_CORNERS)[number];

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far from the canvas's edges a corner panel stands (React Flow's own margin), and the gap it keeps from a box. */
const PANEL_MARGIN = 15;
const CLEARANCE = 6;

/** Where a legend of this size is, in a corner of a canvas; `top` is what already stands along its top edge. */
export function cornerRect(corner: LegendCorner, pane: { w: number; h: number }, legend: { w: number; h: number }, top = 0): ScreenRect {
  return {
    x: corner === "top-left" ? PANEL_MARGIN : pane.w - PANEL_MARGIN - legend.w,
    y: corner === "bottom-right" ? pane.h - PANEL_MARGIN - legend.h : PANEL_MARGIN + top,
    ...legend,
  };
}

/** How much of `rect` the boxes are under. */
const covered = (rect: ScreenRect, boxes: readonly ScreenRect[]) =>
  boxes.reduce((sum, b) => {
    const w = Math.min(rect.x + rect.w + CLEARANCE, b.x + b.w) - Math.max(rect.x - CLEARANCE, b.x);
    const h = Math.min(rect.y + rect.h + CLEARANCE, b.y + b.h) - Math.max(rect.y - CLEARANCE, b.y);
    return w > 0 && h > 0 ? sum + w * h : sum;
  }, 0);

/**
 * The corner to stand in: the one it is in while no box is under it there, so
 * it doesn't wander, else the first that is free. `clear` is false when none
 * is, and then the corner is the one with the least under it.
 */
export function legendCorner(
  { pane, legend, boxes, taken = [], current, top = 0 }: {
    pane: { w: number; h: number };
    legend: { w: number; h: number };
    /** The boxes as they are on the canvas, in its pixels. */
    boxes: readonly ScreenRect[];
    /** Corners something else stands in. */
    taken?: readonly string[];
    current?: LegendCorner;
    top?: number;
  },
): { corner: LegendCorner; clear: boolean } {
  const open = LEGEND_CORNERS.filter((corner) => !taken.includes(corner));
  const tried = [...new Set([...(current && open.includes(current) ? [current] : []), ...open])];
  const under = tried.map((corner) => ({ corner, area: covered(cornerRect(corner, pane, legend, top), boxes) }));
  const best = under.find(({ area }) => area === 0) ?? under.reduce<(typeof under)[number] | undefined>((least, at) => (!least || at.area < least.area ? at : least), undefined);
  return best ? { corner: best.corner, clear: best.area === 0 } : { corner: "top-right", clear: false };
}
