/**
 * @vitest-environment jsdom
 *
 * ⇧+click takes in everything of one kind between the last click and this
 * one. The gesture is tested against a stand-in canvas, as the Select tool's
 * band is (tools.test.tsx): jsdom lays nothing out, so a real <ReactFlow>
 * measures every box as 0×0 and draws no lines at all.
 */
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Edge, Node } from "@xyflow/react";
import {
  boxesOnSegment,
  holdSelected,
  linesOnSegment,
  segmentDistance,
  segmentHitsRect,
  useLineSweep,
  type SweepLine,
} from "./line-sweep";
import { DRAG_THRESHOLD } from "./marquee";
import type { MarqueeFlow } from "./marquee";

describe("the geometry", () => {
  const box = { x: 100, y: 100, width: 50, height: 50 };

  it("knows when a segment touches a box", () => {
    expect(segmentHitsRect({ x: 0, y: 125 }, { x: 300, y: 125 }, box)).toBe(true); // straight through
    expect(segmentHitsRect({ x: 0, y: 0 }, { x: 300, y: 300 }, box)).toBe(true); // corner to corner
    expect(segmentHitsRect({ x: 120, y: 120 }, { x: 130, y: 130 }, box)).toBe(true); // wholly inside
    expect(segmentHitsRect({ x: 0, y: 125 }, { x: 90, y: 125 }, box)).toBe(false); // stops short
    expect(segmentHitsRect({ x: 0, y: 90 }, { x: 300, y: 90 }, box)).toBe(false); // passes above
    expect(segmentHitsRect({ x: 0, y: 160 }, { x: 160, y: 300 }, box)).toBe(false); // misses the corner
    expect(segmentHitsRect({ x: 125, y: 125 }, { x: 125, y: 125 }, box)).toBe(true); // a point inside
  });

  it("measures how far apart two segments are", () => {
    expect(segmentDistance({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(0);
    expect(segmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 3 }, { x: 10, y: 3 })).toBe(3);
    expect(segmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 14, y: -5 }, { x: 14, y: 5 })).toBe(4);
  });

  it("takes the innermost of nested boxes", () => {
    const frames = [
      { id: "outer", x: 0, y: 0, width: 1000, height: 200 },
      { id: "left", parentId: "outer", x: 20, y: 20, width: 200, height: 100 },
      { id: "middle", parentId: "outer", x: 300, y: 20, width: 200, height: 100 },
      { id: "right", parentId: "outer", x: 600, y: 20, width: 200, height: 100 },
    ];
    // Both clicks are inside "outer": the run is the frames it holds.
    expect(boxesOnSegment({ x: 100, y: 50 }, { x: 700, y: 50 }, frames)).toEqual(["left", "middle", "right"]);
  });

  it("takes a line the segment crosses, and not one it only comes near", () => {
    const lines: SweepLine[] = [
      { id: "crossed", points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] },
      { id: "bent", points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 80 }] },
      { id: "near", points: [{ x: 55, y: 0 }, { x: 55, y: 18 }] },
    ];
    expect(linesOnSegment({ x: 50, y: 20 }, { x: 50, y: 90 }, lines)).toEqual(["crossed"]);
    expect(linesOnSegment({ x: 0, y: 40 }, { x: 100, y: 40 }, lines)).toEqual(["bent"]);
  });

  it("sets exactly the given ids, and hands back the same array when nothing changes", () => {
    const items = [{ id: "a", selected: true }, { id: "b" }];
    expect(holdSelected(items, new Set(["a"]))).toBe(items);
    expect(holdSelected(items, new Set(["b"]))).toEqual([{ id: "a", selected: false }, { id: "b", selected: true }]);
  });
});

// ── The gesture ─────────────────────────────────────────────────────────────

/**
 * A row of boxes, a frame behind the middle two, one box below the row, and
 * a stack of level lines under it all. Screen and flow coordinates are the
 * same here, so a click's client point reads straight off this layout.
 */
const NODES: Node[] = [
  { id: "frame", type: "group", position: { x: 180, y: -20 }, data: {}, measured: { width: 340, height: 100 } },
  { id: "a", type: "shape", position: { x: 0, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "b", type: "shape", parentId: "frame", position: { x: 200, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "c", type: "shape", parentId: "frame", position: { x: 400, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "d", type: "shape", position: { x: 600, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "below", type: "shape", position: { x: 200, y: 400 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "fixed", type: "shape", selectable: false, position: { x: 800, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
  { id: "note", type: "annotation", position: { x: 900, y: 0 }, data: {}, measured: { width: 100, height: 60 } },
];

const level = (id: string, y: number): SweepLine => ({ id, points: [{ x: 0, y }, { x: 700, y }] });
const LINES: SweepLine[] = [
  level("l1", 200),
  level("l2", 240),
  level("hidden", 260),
  level("l3", 280),
  level("l4", 320),
  // Ends a few pixels from where l1 is clicked, and never crosses the run.
  { id: "stub", points: [{ x: 355, y: 100 }, { x: 355, y: 196 }] },
];
const EDGES: Edge[] = LINES.map((line) => ({
  id: line.id,
  source: "a",
  target: "d",
  ...(line.id === "hidden" ? { hidden: true } : {}),
}));

/**
 * React Flow's ⇧ band, as the Cursor tool has it: on from the first pixel the
 * pointer moves with the button down, wherever the press landed.
 */
const flowBand = { on: false, dismissed: 0 };
beforeEach(() => {
  flowBand.on = false;
  flowBand.dismissed = 0;
});

function Board() {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [nodes, setNodes] = useState<Node[]>(NODES);
  const [edges, setEdges] = useState<Edge[]>(EDGES);
  const live = useRef({ nodes, edges });
  live.current = { nodes, edges };
  const flow = useRef<Pick<MarqueeFlow, "getNodes" | "getEdges" | "getInternalNode" | "screenToFlowPosition">>({
    getNodes: () => live.current.nodes,
    getEdges: () => live.current.edges,
    getInternalNode: (id) => {
      const found = live.current.nodes.find((n) => n.id === id);
      return found ? { internals: { positionAbsolute: found.position } } : undefined;
    },
    screenToFlowPosition: (point) => ({ ...point }),
  }).current;
  const sweep = useLineSweep({
    enabled: true,
    surfaceRef,
    flow,
    setNodes,
    setEdges,
    lines: (_surface, ids) => LINES.filter((line) => ids.has(line.id)),
    band: { active: () => flowBand.on, dismiss: () => void flowBand.dismissed++ },
  });

  // React Flow's own click handling, as it runs before the sweep: a plain
  // click selects the one element, a modifier-click toggles it, a click on
  // bare canvas empties the selection.
  const pick = (kind: "node" | "edge", id: string) => (event: React.MouseEvent) => {
    const multi = event.shiftKey || event.metaKey || event.ctrlKey;
    const toggle = <T extends { id: string; selected?: boolean }>(items: T[], mine: boolean) =>
      items.map((item) => {
        if (mine && item.id === id) return { ...item, selected: multi ? !item.selected : true };
        return multi ? item : { ...item, selected: false };
      });
    setNodes((current) => toggle(current, kind === "node"));
    setEdges((current) => toggle(current, kind === "edge"));
  };
  // The band itself: the selection replaced by what the pointer is over.
  const bandCatch = (event: React.PointerEvent) => {
    if (!flowBand.on) return;
    const caught = (event.target as Element).closest("[data-id]")?.getAttribute("data-id");
    setNodes((current) => current.map((n) => ({ ...n, selected: n.id === caught })));
    setEdges((current) => current.map((e) => ({ ...e, selected: e.id === caught })));
  };
  const clear = (event: React.MouseEvent) => {
    if (event.target !== event.currentTarget) return;
    setNodes((current) => current.map((n) => ({ ...n, selected: false })));
    setEdges((current) => current.map((e) => ({ ...e, selected: false })));
  };

  return (
    <div
      ref={surfaceRef}
      onPointerDownCapture={sweep.onPointerDownCapture}
      onPointerUpCapture={sweep.onPointerUpCapture}
      onPointerUp={sweep.onPointerUp}
      onClick={sweep.onClick}
    >
      <div className="react-flow__pane" data-testid="pane" onClick={clear} onPointerMove={bandCatch}>
        {nodes.map((n) => (
          <div
            key={n.id}
            className="react-flow__node"
            data-id={n.id}
            data-testid={n.id}
            {...(n.selectable === false ? {} : { onClick: pick("node", n.id) })}
          >
            <button type="button" data-testid={`${n.id}-button`}>
              a control in the box
            </button>
          </div>
        ))}
        <svg>
          {edges
            .filter((e) => !e.hidden)
            .map((e) => (
              <g key={e.id} className="react-flow__edge" data-id={e.id} data-testid={e.id} onClick={pick("edge", e.id)} />
            ))}
        </svg>
        {/* A line's words, in a layer of their own outside the line's
            element (edges.tsx). React Flow takes a click there as one on the
            line: the portal bubbles through React's tree to the line. */}
        {edges
          .filter((e) => !e.hidden)
          .map((e) => (
            <svg key={e.id} data-edge-id={e.id} onClick={pick("edge", e.id)}>
              <text data-testid={`${e.id}-caption`}>{e.id}</text>
            </svg>
          ))}
      </div>
      {/* Selection from outside the canvas — a search jump, a host. */}
      <button
        type="button"
        data-testid="jump"
        onClick={() => {
          setNodes((current) => current.map((n) => ({ ...n, selected: n.id === "d" })));
          setEdges((current) => current.map((e) => ({ ...e, selected: false })));
        }}
      >
        jump to d
      </button>
      <output data-testid="selected">
        {[...nodes, ...edges]
          .filter((item) => item.selected)
          .map((item) => item.id)
          .join(",")}
      </output>
    </div>
  );
}

type Keys = { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean };

/** Press and release at one point, then the click the browser makes of it. */
function clickAt(testId: string, x: number, y: number, keys: Keys = {}, release: [number, number] = [x, y]) {
  const el = screen.getByTestId(testId);
  fireEvent.pointerDown(el, { clientX: x, clientY: y, button: 0, isPrimary: true, pointerId: 1, ...keys });
  fireEvent.click(el, { clientX: release[0], clientY: release[1], button: 0, ...keys });
}

const selected = () => screen.getByTestId("selected").textContent!.split(",").filter(Boolean).sort();

/**
 * A ⇧-press that moves `drift` pixels before it lets go, under React Flow's
 * band: the band starts on the first pixel and swallows the click.
 */
function shiftPressAndDrift(testId: string, x: number, y: number, drift: number) {
  const el = screen.getByTestId(testId);
  const at = (px: number) => ({ clientX: px, clientY: y, button: 0, isPrimary: true, pointerId: 1, shiftKey: true });
  fireEvent.pointerDown(el, at(x));
  flowBand.on = true;
  fireEvent.pointerMove(el, at(x + drift));
  fireEvent.pointerUp(el, at(x + drift));
  flowBand.on = false;
}

describe("⇧+click", () => {
  it("takes in every line between the last click and this one, and nothing else", () => {
    render(<Board />);
    clickAt("l1", 350, 202);
    expect(selected()).toEqual(["l1"]);

    clickAt("l4", 350, 318, { shiftKey: true });
    // l2 and l3 lie between; the hidden line is not on screen to be taken;
    // the stub ends beside l1 without crossing the run; no box is a line.
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
  });

  it("runs on from the last ⇧+click, in the same kind", () => {
    render(<Board />);
    clickAt("l1", 350, 202);
    clickAt("l2", 350, 241, { shiftKey: true });
    expect(selected()).toEqual(["l1", "l2"]);
    // Down to l4 from l2, not from l1 — and through the pane on the way.
    clickAt("l4", 600, 321, { shiftKey: true });
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
  });

  it("starts a run of boxes from a ⌘+click, keeping the lines already selected", () => {
    render(<Board />);
    clickAt("l1", 350, 202);
    clickAt("l2", 350, 241, { shiftKey: true });

    clickAt("a", 50, 30, { metaKey: true });
    expect(selected()).toEqual(["a", "l1", "l2"]);
    clickAt("d", 650, 30, { shiftKey: true });
    // b and c are on the way; the frame they sit in is not a box, and "below"
    // is off the line.
    expect(selected()).toEqual(["a", "b", "c", "d", "l1", "l2"]);
  });

  it("adds an element of another kind on its own, and runs on from it", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    // On the frame's own floor, past "c". The frame is what was clicked, so
    // the frame is what goes in — not the boxes on the way to it.
    clickAt("frame", 510, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "frame"]);
    // The run is of frames now, so a box is the other kind in its turn: "d"
    // goes in alone, without "b" and "c" on the way back from the frame.
    clickAt("d", 650, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "d", "frame"]);
  });

  it("changes nothing on bare canvas, with ⇧ or with ⌘, and keeps the run", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    clickAt("l1", 350, 202, { metaKey: true });
    expect(selected()).toEqual(["a", "l1"]);
    // The pane's own click has emptied the selection by the time the sweep
    // sees each of these, as React Flow's does. Twice over, as a double-click
    // is; and on the way from "l1", where a run to here would cross "l2".
    clickAt("pane", 750, 250, { shiftKey: true });
    expect(selected()).toEqual(["a", "l1"]);
    clickAt("pane", 750, 250, { shiftKey: true });
    expect(selected()).toEqual(["a", "l1"]);
    clickAt("pane", 750, 250, { metaKey: true });
    expect(selected()).toEqual(["a", "l1"]);
    // The run from "l1" is still going: this is not a fresh start at "l3".
    clickAt("l3", 350, 281, { shiftKey: true });
    expect(selected()).toEqual(["a", "l1", "l2", "l3"]);
  });

  it("never takes out, run or no run — ⌘+click does that", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    clickAt("b", 250, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "b"]);
    // React Flow's toggle takes "b" out; a run puts it straight back.
    clickAt("b", 260, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "b"]);
    clickAt("b", 260, 30, { metaKey: true });
    expect(selected()).toEqual(["a"]);
    // No run now — "b", where one would start, has just left the selection —
    // and still React Flow's toggle does not get to take "a" out.
    clickAt("a", 50, 30, { shiftKey: true });
    expect(selected()).toEqual(["a"]);
  });

  it("adds what it lands on when there is nothing to run from, and starts a run there", () => {
    render(<Board />);
    clickAt("b", 250, 30, { shiftKey: true });
    expect(selected()).toEqual(["b"]);
    // …and that first ⇧+click is where the run starts.
    clickAt("d", 650, 30, { shiftKey: true });
    expect(selected()).toEqual(["b", "c", "d"]);
  });

  it("forgets the anchor on a plain click on bare canvas", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    clickAt("pane", 50, 150);
    expect(selected()).toEqual([]);
    clickAt("d", 650, 30, { shiftKey: true });
    expect(selected()).toEqual(["d"]);
  });

  it("ends a run when what it runs from leaves the selection", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    fireEvent.click(screen.getByTestId("jump"));
    expect(selected()).toEqual(["d"]);
    clickAt("c", 450, 30, { shiftKey: true });
    // Not a run from "a" through "b": "c" goes in alone, and a run starts there.
    expect(selected()).toEqual(["c", "d"]);
  });

  it("is not set off by the click that ends a drag", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    // Pressed on "d" and let go well away: a drag, whatever the browser calls the release.
    clickAt("d", 650, 30, { shiftKey: true }, [650, 130]);
    expect(selected()).toEqual(["a", "d"]);
  });

  it("leaves a control inside a box to itself", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    clickAt("d-button", 650, 30, { shiftKey: true });
    // Only the stand-in's toggle ran: no run through b and c.
    expect(selected()).toEqual(["a", "d"]);
  });

  it("keeps notes and boxes apart", () => {
    render(<Board />);
    clickAt("note", 950, 30);
    // A box after a note is the other kind: it goes in alone, with no run of
    // notes — or of boxes — along the row between the two.
    clickAt("a", 50, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "note"]);
  });

  it("takes a click on a line's words as a click on the line", () => {
    render(<Board />);
    clickAt("l1-caption", 350, 196);
    expect(selected()).toEqual(["l1"]);
    // The words set the anchor, and the words end the run.
    clickAt("l4-caption", 350, 312, { shiftKey: true });
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
    // And ⇧ on the words of a line already in keeps it in.
    clickAt("l2-caption", 350, 235, { shiftKey: true });
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
  });
});

describe("⇧+click when the pointer drifts and React Flow bands it", () => {
  it("is still the click: the run from the last click", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    shiftPressAndDrift("d", 650, 30, 2);
    // The band had "d" alone; the release puts back "a" and runs through b, c.
    expect(selected()).toEqual(["a", "b", "c", "d"]);
    // A click is not drawn round with React Flow's band box.
    expect(flowBand.dismissed).toBe(1);
  });

  it("runs lines as well", () => {
    render(<Board />);
    clickAt("l1", 350, 202);
    shiftPressAndDrift("l4", 350, 318, DRAG_THRESHOLD);
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
  });

  it("runs from a line's words to a line's words", () => {
    render(<Board />);
    clickAt("l1-caption", 350, 196);
    shiftPressAndDrift("l4-caption", 350, 312, 2);
    expect(selected()).toEqual(["l1", "l2", "l3", "l4"]);
  });

  it("adds what it lands on when there is no run, as a click does", () => {
    render(<Board />);
    fireEvent.click(screen.getByTestId("jump"));
    shiftPressAndDrift("b", 250, 30, 2);
    expect(selected()).toEqual(["b", "d"]);
    // …and that started a run, from "b".
    clickAt("c", 450, 30, { shiftKey: true });
    expect(selected()).toEqual(["b", "c", "d"]);
  });

  it("never takes out either, and adds another kind on its own", () => {
    render(<Board />);
    fireEvent.click(screen.getByTestId("jump"));
    // No run, and "d" is already in: it stays in.
    shiftPressAndDrift("d", 650, 30, 2);
    expect(selected()).toEqual(["d"]);
    // A frame after a box: the frame alone, not the boxes back along the row.
    shiftPressAndDrift("frame", 510, 30, 2);
    expect(selected()).toEqual(["d", "frame"]);
  });

  it("on bare canvas, puts the selection back and keeps the run", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    shiftPressAndDrift("pane", 750, 150, 2);
    // The band emptied it; the release restores it, and sweeps nothing.
    expect(selected()).toEqual(["a"]);
    clickAt("d", 650, 30, { shiftKey: true });
    expect(selected()).toEqual(["a", "b", "c", "d"]);
  });

  it("leaves a real band alone, and ends the run", () => {
    render(<Board />);
    clickAt("a", 50, 30);
    clickAt("l1", 350, 202, { metaKey: true });
    shiftPressAndDrift("d", 650, 30, DRAG_THRESHOLD + 30);
    // The band's own catch stands; the sweep did nothing.
    expect(selected()).toEqual(["d"]);
    expect(flowBand.dismissed).toBe(0);
    // The band ended the run from l1 (and swallowed its click): "l4" goes in
    // alone, not as a run down through l2 and l3.
    clickAt("l4", 350, 318, { shiftKey: true });
    expect(selected()).toEqual(["d", "l4"]);
  });
});
