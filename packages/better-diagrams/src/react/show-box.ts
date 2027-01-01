/**
 * show-box.ts — take the canvas to something, and leave it where it can be
 * seen: clear of a panel docked over the canvas's left edge, and of the
 * inspector that comes up under a selection.
 */
import type { ReactFlowInstance } from "@xyflow/react";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Room kept round it, in pixels; more under it, where the inspector floats. */
const ROOM = 48;
const ROOM_UNDER = 140;
/** What is gone to is read at this zoom at least, unless it takes a smaller one to see all of it. */
const READABLE = 0.9;
/** Smaller than this and nothing in it can be read: `first` alone is shown instead. */
const LEAST = 0.45;

/** Where to put the canvas to show `box` in `room`, whose left `covered` pixels a panel is over. */
export function viewOf(box: Box, room: { width: number; height: number }, covered: number, zoom: number): { x: number; y: number; zoom: number; fits: boolean } {
  // A panel over most of a narrow canvas leaves nothing to aim for beside it.
  const left = room.width - covered < 240 ? 0 : covered;
  const under = Math.min(ROOM_UNDER, room.height / 3);
  const width = Math.max(room.width - left - 2 * ROOM, 1);
  const height = Math.max(room.height - under - ROOM, 1);
  const whole = Math.min(width / Math.max(box.width, 1), height / Math.max(box.height, 1));
  const at = Math.max(LEAST, Math.min(Math.max(zoom, READABLE), whole));
  return {
    x: left + ROOM + width / 2 - (box.x + box.width / 2) * at,
    y: ROOM + height / 2 - (box.y + box.height / 2) * at,
    zoom: at,
    fits: whole >= LEAST,
  };
}

/** Go to all of `box`, or to `first` when showing all of it would make it too small to read. */
export function showBox(flow: Pick<ReactFlowInstance, "getViewport" | "setViewport" | "setCenter">, canvas: Element | null | undefined, box: Box, first: Box = box): void {
  const { zoom } = flow.getViewport();
  const room = canvas?.getBoundingClientRect();
  // Nothing is laid out (a test without a layout engine).
  if (!room?.width || !room.height) {
    void flow.setCenter(first.x + first.width / 2, first.y + first.height / 2, { zoom: Math.max(zoom || 1, READABLE) });
    return;
  }
  const covered = canvas!.querySelector<HTMLElement>(".as-panel")?.offsetWidth ?? 0;
  const { fits, ...all } = viewOf(box, room, covered, zoom);
  if (fits) void flow.setViewport(all, { duration: 300 });
  else {
    const { fits: _, ...one } = viewOf(first, room, covered, zoom);
    void flow.setViewport(one, { duration: 300 });
  }
}

/** The box round several. */
export function around(boxes: readonly Box[]): Box {
  const [left, top] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x: left, y: top, width: Math.max(...boxes.map((b) => b.x + b.width)) - left, height: Math.max(...boxes.map((b) => b.y + b.height)) - top };
}
