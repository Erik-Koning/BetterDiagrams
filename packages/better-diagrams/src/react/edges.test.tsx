/**
 * @vitest-environment jsdom
 *
 * Direct-manipulation gestures on the labeled edge: drag-to-bend, waypoint
 * editing, endpoint pinning and re-attachment.
 *
 * Mounted in a bare React Flow — identity viewport, no fitView — rather than
 * the full studio, so client coordinates ARE flow coordinates and each
 * assertion can say exactly where things land. The full studio wiring
 * (routing pickers, inspector) is covered by ArchitectureStudio.test.tsx.
 */
import { EDGE_COLOR_HEX } from "../contract/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { ConnectionMode, ReactFlow, useReactFlow, type ReactFlowInstance } from "@xyflow/react";
import { EDGE_TYPES } from "./edges";
import { ConnectHandles } from "./nodes";
import { DiffCanvas } from "./DiffCanvas";
import { StudioContext, type StudioContextValue } from "./context";
import { createRegistry } from "./create-registry";
import { diffTemplates } from "../contract/diff";
import {
  MAX_EDGE_POINTS,
  validateTemplate,
  type DiagramEdgeData,
  type DiagramTemplate,
} from "../contract/schema";

/** A box with the four handles React Flow needs before it will draw an edge. */
function PlainNode() {
  return (
    <div style={{ width: "100%", height: "100%" }}>
      <ConnectHandles hidden={false} />
    </div>
  );
}

const NODE = (id: string, x: number, y: number, data: Record<string, unknown> = {}) => ({
  id,
  type: "plain",
  position: { x, y },
  width: 100,
  height: 50,
  style: { width: 100, height: 50 },
  data,
});

const edgeData = (over: Partial<DiagramEdgeData> = {}): DiagramEdgeData => ({
  label: "",
  labelT: 0.5,
  style: "solid",
  color: "slate",
  routingResolved: "curved",
  ...over,
});

let flow: ReactFlowInstance | null = null;
function Probe() {
  flow = useReactFlow();
  return null;
}

const requestCommit = vi.fn();

/** A fresh editable studio, as every test below gets it. */
const studioContext = (): StudioContextValue => ({
  registry: createRegistry(),
  readOnly: false,
  mode: "technical",
  tagFilter: [],
  showTeams: true,
  showLinks: true,
  requestCommit,
  beginZoneResize: () => {},
  endZoneResize: () => {},
  focus: null,
  drillInto: () => {},
  toggleOpen: () => {},
  changeChartBands: () => {},
  addOnChart: () => {},
  navigateToNode: () => {},
  childCounts: new Map(),
  renamingId: null,
  setRenamingId: () => {},
  showToast: () => {},
    pinnedFields: new Set<string>(),
    highlightFields: new Set<string>(),
    dimmedIds: null,
  notation: "both",
});

function mountEdge(
  data: DiagramEdgeData = edgeData(),
  {
    selected = true,
    targetData = {} as Record<string, unknown>,
    extraEdges = [] as Array<Record<string, unknown>>,
    selfLoop = false,
    ctx = {} as Partial<StudioContextValue>,
  } = {},
) {
  const utils = render(
    <StudioContext.Provider value={{ ...studioContext(), ...ctx }}>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow
          defaultNodes={[NODE("a", 0, 0), NODE("b", 300, 0, targetData), NODE("c", 300, 300)]}
          defaultEdges={
            [
              { id: "e1", source: "a", target: selfLoop ? "a" : "b", type: "labeled", data, selected },
              ...extraEdges,
            ] as never[]
          }
          nodeTypes={{ plain: PlainNode }}
          edgeTypes={EDGE_TYPES}
          // The studio's mode: source handles double as targets, so an edge
          // renders without the nodes declaring dedicated target handles.
          connectionMode={ConnectionMode.Loose}
        >
          <Probe />
        </ReactFlow>
      </div>
    </StudioContext.Provider>,
  );
  return utils;
}

const theEdge = () =>
  flow!.getEdges()[0] as unknown as { source: string; target: string; data: DiagramEdgeData };

beforeEach(() => {
  flow = null;
  requestCommit.mockClear();
});

describe("drag-to-bend", () => {
  it("births a waypoint under the pointer and drags it in one gesture", async () => {
    const { container } = mountEdge();
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 200, clientY: 120 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 210, clientY: 140 });
    fireEvent.pointerUp(hit, { pointerId: 1 });

    expect(theEdge().data.points).toEqual([[210, 140]]);
    expect(requestCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps a plain click a click — below the threshold nothing bends", async () => {
    const { container } = mountEdge();
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 201, clientY: 26 });
    fireEvent.pointerUp(hit, { pointerId: 1 });

    expect(theEdge().data.points).toBeUndefined();
    expect(requestCommit).not.toHaveBeenCalled();
  });

  it("orders a second bend among the stored waypoints by position along the curve", async () => {
    const { container } = mountEdge(edgeData({ points: [[200, 120]] }));
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    // Grab near the source, well before the existing waypoint.
    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 120, clientY: 40, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 130, clientY: 90 });
    fireEvent.pointerUp(hit, { pointerId: 1 });

    expect(theEdge().data.points).toEqual([
      [130, 90],
      [200, 120],
    ]);
  });

  it("leaves click-to-select intact — the grab gesture must not eat the click", async () => {
    const { container } = mountEdge(edgeData(), { selected: false });
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    // The real sequence a click produces: down, up, click.
    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerUp(hit, { pointerId: 1 });
    fireEvent.click(hit, { clientX: 200, clientY: 25 });

    await waitFor(() => expect(flow!.getEdges()[0].selected).toBe(true));
  });

  it("refuses to bend past the validation cap — a 17th point would be lost on round-trip", async () => {
    const full = Array.from({ length: MAX_EDGE_POINTS }, (_, i) => [150 + i, 100] as [number, number]);
    const { container } = mountEdge(edgeData({ points: full }));
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 200, clientY: 120 });
    fireEvent.pointerUp(hit, { pointerId: 1 });
    fireEvent.doubleClick(hit, { clientX: 200, clientY: 25 });

    expect(theEdge().data.points).toHaveLength(MAX_EDGE_POINTS);
    expect(requestCommit).not.toHaveBeenCalled();
  });

  it("snaps a dragged bend onto the endpoints' reference lines", async () => {
    const { container } = mountEdge();
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    // Both attachments sit at y=25; releasing 4px off snaps level with them,
    // and the guide line shows while the snap holds.
    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 200, clientY: 120 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 210, clientY: 29 });
    expect(container.querySelector(".as-edge__guide")).toBeTruthy();
    fireEvent.pointerUp(hit, { pointerId: 1 });

    expect(theEdge().data.points).toEqual([[210, 25]]);
    expect(container.querySelector(".as-edge__guide")).toBeNull();
  });

  it("double-click edits the label inline — bending is the drag gesture", async () => {
    const { container } = mountEdge();
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;

    fireEvent.doubleClick(hit, { clientX: 200, clientY: 25 });
    // No waypoint was born — the editor was.
    expect(theEdge().data.points).toBeUndefined();
    const input = container.querySelector(".as-edge__labeledit") as HTMLInputElement;
    expect(input).toBeTruthy();

    fireEvent.change(input, { target: { value: "publishes" } });
    fireEvent.blur(input);

    expect(theEdge().data.label).toBe("publishes");
    expect(requestCommit).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".as-edge__labeledit")).toBeNull();
  });
});

describe("label layer", () => {
  it("renders edge text into the viewport portal, above the node layer", async () => {
    const { container } = mountEdge(edgeData({ label: "calls", startLabel: "1", endLabel: "0..*" }));
    await waitFor(() => expect(container.querySelector(".as-edge__label")).toBeTruthy());

    const portal = container.querySelector(".react-flow__viewport-portal")!;
    expect(portal.querySelector(".as-edge__label")).toBeTruthy();
    expect(portal.querySelectorAll(".as-edge__endlabel")).toHaveLength(2);
    // The line itself stays where it was — under the cards, by design.
    const edgeLayer = container.querySelector(".react-flow__edges")!;
    expect(edgeLayer.querySelector(".as-edge__stroke")).toBeTruthy();
    expect(edgeLayer.querySelector(".as-edge__label")).toBeNull();
  });

  it("still selects its edge when the label is clicked", async () => {
    // Non-obvious and load-bearing: a React portal bubbles events through the
    // REACT tree, not the DOM one, so the click still reaches React Flow's
    // edge wrapper even though the label is rendered outside it.
    const { container } = mountEdge(edgeData({ label: "calls" }), { selected: false });
    await waitFor(() => expect(container.querySelector(".as-edge__label")).toBeTruthy());
    expect(flow!.getEdges()[0].selected).toBe(false);
    fireEvent.click(container.querySelector(".as-edge__label")!);
    expect(flow!.getEdges()[0].selected).toBe(true);
  });

  it("fades with its line when the timeline puts the edge in the future", async () => {
    // CSS does NOT follow the portal: `.as-future` on the edge wrapper dims
    // the line, and the label has to be told separately.
    const { container } = mountEdge(edgeData({ label: "calls", future: true }));
    await waitFor(() => expect(container.querySelector(".as-edge__labellayer")).toBeTruthy());
    expect(container.querySelector(".as-edge__labellayer")!.classList).toContain("as-future");

    const { container: present } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(present.querySelector(".as-edge__labellayer")).toBeTruthy());
    expect(present.querySelector(".as-edge__labellayer")!.classList).not.toContain("as-future");
  });

  it("gives the label layer a real size — a 0×0 svg paints nothing", async () => {
    // This layer went invisible in a browser once and no DOM test could see
    // it: jsdom has no paint, so the labels were present, correct, and blank
    // on screen. Chrome renders NOTHING from an outermost svg sized 0×0,
    // `overflow: visible` or not. The geometry is inline for exactly this
    // reason — so the invariant is assertable here.
    const { container } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(container.querySelector(".as-edge__labellayer")).toBeTruthy());
    const layer = container.querySelector(".as-edge__labellayer") as SVGElement;
    expect(layer.style.width).toBe("100%");
    expect(layer.style.height).toBe("100%");
    expect(layer.style.overflow).toBe("visible");
    // …and it must not become a hit target at that size.
    expect(layer.style.pointerEvents).toBe("none");
  });

  it("adds nothing to the portal for an edge that carries no text", async () => {
    const { container } = mountEdge();
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    expect(container.querySelector(".as-edge__labellayer")).toBeNull();
  });

  it("holds its place in the portal across an inline edit", async () => {
    // Where two labels overlap, DOM order in the portal IS which one wins:
    // children stack in insertion order, and a sibling portal is its own
    // React tree, so a layer that unmounts is appended at the END when it
    // comes back. Tearing the layer down for the edit therefore promoted the
    // edited label over every other one, for the rest of the session.
    const { container } = mountEdge(edgeData({ label: "calls" }), {
      extraEdges: [
        { id: "e2", source: "a", target: "c", type: "labeled", data: edgeData({ label: "writes" }) },
      ],
    });
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__labellayer")).toHaveLength(2),
    );
    const stack = () =>
      Array.from(container.querySelectorAll(".as-edge__labellayer")).map((l) => l.textContent);
    expect(stack()).toEqual(["calls", "writes"]);

    const hit = container.querySelector('[data-id="e1"] .as-edge__hit')!;
    fireEvent.doubleClick(hit, { clientX: 200, clientY: 25 });
    const input = container.querySelector(".as-edge__labeledit") as HTMLInputElement;
    // Emptying it mid-edit is the sharp case: the layer has nothing left to
    // draw and still must not leave the container.
    fireEvent.change(input, { target: { value: "" } });
    expect(stack()).toEqual(["", "writes"]);
    fireEvent.change(input, { target: { value: "publishes" } });
    fireEvent.blur(input);

    expect(stack()).toEqual(["publishes", "writes"]);
  });

  it("hands the static text back when read-only arrives mid-edit", async () => {
    // A host owns `readOnly` and can flip it from anywhere — an edit lock
    // lost, a viewer joining. The field is unmounted for it, and read-only
    // then refuses the double-click that would re-open it, so a gate keyed to
    // the raw open/closed state would leave that label invisible for good.
    const ctx = studioContext();
    const Tree = ({ readOnly }: { readOnly: boolean }) => (
      <StudioContext.Provider value={{ ...ctx, readOnly }}>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow
            defaultNodes={[NODE("a", 0, 0), NODE("b", 300, 0)]}
            defaultEdges={
              [
                {
                  id: "e1",
                  source: "a",
                  target: "b",
                  type: "labeled",
                  data: edgeData({ label: "calls" }),
                  selected: true,
                },
              ] as never[]
            }
            nodeTypes={{ plain: PlainNode }}
            edgeTypes={EDGE_TYPES}
            connectionMode={ConnectionMode.Loose}
          />
        </div>
      </StudioContext.Provider>
    );
    const { container, rerender } = render(<Tree readOnly={false} />);
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());

    fireEvent.doubleClick(container.querySelector(".as-edge__hit")!, { clientX: 200, clientY: 25 });
    expect(container.querySelector(".as-edge__labeledit")).toBeTruthy();
    expect(container.querySelector(".as-edge__label")).toBeNull();

    rerender(<Tree readOnly />);
    expect(container.querySelector(".as-edge__labeledit")).toBeNull();
    expect(container.querySelector(".as-edge__label")!.textContent).toBe("calls");
  });
});

describe("dragging the label", () => {
  /** The label group: pointer events on the text bubble to its handler. */
  const labelOf = (container: HTMLElement) => container.querySelector(".as-edge__label")!;

  it("slides the label along the line without bending it", async () => {
    const { container } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);

    // Grabbed on the text (5px above the line) and moved ALONG it.
    fireEvent.pointerDown(label, { pointerId: 1, clientX: 200, clientY: 20, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 250, clientY: 20 });
    fireEvent.pointerUp(label, { pointerId: 1 });

    expect(theEdge().data.points).toBeUndefined();
    expect(theEdge().data.labelT).toBeGreaterThan(0.5);
  });

  it("bends the line when the label is dragged away from it", async () => {
    const { container } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);

    fireEvent.pointerDown(label, { pointerId: 1, clientX: 200, clientY: 20, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 200, clientY: 100 });
    fireEvent.pointerUp(label, { pointerId: 1 });

    // The line passes through the pointer MINUS the grab offset: the text was
    // held 5px above the line, so the line lands 5px below the pointer —
    // where the words themselves are.
    expect(theEdge().data.points).toEqual([[200, 105]]);
    expect(requestCommit).toHaveBeenCalled();
  });

  it("takes a deliberate pull to mint a dot — a small wobble does not", async () => {
    const { container } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);

    // 12px off the line: enough to have bent it before, not any more.
    fireEvent.pointerDown(label, { pointerId: 1, clientX: 200, clientY: 20, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 200, clientY: 32 });
    fireEvent.pointerUp(label, { pointerId: 1 });
    expect(theEdge().data.points).toBeUndefined();

    // …and the label still slid along the line while it refused to bend.
    expect(theEdge().data.labelT).toBeCloseTo(0.5, 1);
  });

  it("moves the dot the line already has, wherever on the line it sits", async () => {
    // The line's shape is already someone's decision — a nudge by the label
    // should move THAT dot, not leave a second one beside it.
    const { container } = mountEdge(edgeData({ label: "calls", points: [[120, 60]] }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);
    const at = { x: Number(label.getAttribute("x")), y: Number(label.getAttribute("y")) };

    fireEvent.pointerDown(label, { pointerId: 1, clientX: at.x, clientY: at.y, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: at.x, clientY: at.y + 40 });
    fireEvent.pointerUp(label, { pointerId: 1 });

    const points = theEdge().data.points!;
    expect(points).toHaveLength(1);
    // Moved BY the drag, not TO the pointer — a dot elsewhere on the line must
    // not teleport under the text.
    expect(points[0]).toEqual([120, 100]);
  });

  it("ignores the few px the text sits above the line — that is not a bend", async () => {
    const { container } = mountEdge(edgeData({ label: "calls" }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);

    // Straight along, with the same 5px head start the grab had.
    fireEvent.pointerDown(label, { pointerId: 1, clientX: 200, clientY: 20, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 230, clientY: 21 });
    fireEvent.pointerUp(label, { pointerId: 1 });

    expect(theEdge().data.points).toBeUndefined();
  });

  it("keeps moving the same dot on a second drag, not stacking another", async () => {
    const { container } = mountEdge(edgeData({ label: "calls", points: [[200, 105]] }));
    await waitFor(() => expect(labelOf(container)).toBeTruthy());
    const label = labelOf(container);
    // The label now rides the bent line — grab it where it renders.
    const at = { x: Number(label.getAttribute("x")), y: Number(label.getAttribute("y")) };

    fireEvent.pointerDown(label, { pointerId: 1, clientX: at.x, clientY: at.y, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: at.x, clientY: at.y + 60 });
    fireEvent.pointerUp(label, { pointerId: 1 });

    const points = theEdge().data.points!;
    expect(points).toHaveLength(1);
    expect(points[0][1]).toBeGreaterThan(150);
  });

});

describe("endpoint handles", () => {
  it("renders one handle at each end of a selected edge", async () => {
    const { container } = mountEdge();
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
  });

  it("pins the anchor to the nearest perimeter point when released on its own node", async () => {
    const { container } = mountEdge();
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    // Node b is at (300, 0)–(400, 50); release near its bottom-centre.
    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 350, clientY: 45 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    expect(theEdge().data.end).toEqual({ side: "bottom", t: 0.5 });
    expect(theEdge().target).toBe("b");
    expect(requestCommit).toHaveBeenCalledTimes(1);
  });

  it("re-attaches the edge when its end is dropped on another node", async () => {
    const { container } = mountEdge(edgeData({ end: { side: "top", t: 0.25 } }));
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    // Node c is at (300, 300)–(400, 350); drop the end inside it.
    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 320, clientY: 12, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 350, clientY: 330 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    expect(theEdge().target).toBe("c");
    // The old anchor described the box the line left — it does not survive.
    expect(theEdge().data.end).toBeUndefined();
    expect(requestCommit).toHaveBeenCalledTimes(1);
  });

  it("hand-pinning a field-anchored end replaces the row attachment", async () => {
    // With the field reference kept, fieldAnchors would re-aim the pinned
    // fraction back at the row and the drag would appear to do nothing.
    const { container } = mountEdge(edgeData({ endField: "f2" }), {
      targetData: { fields: [{ id: "f1", name: "id" }, { id: "f2", name: "user_id" }] },
    });
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 350, clientY: 45 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    expect(theEdge().data.end).toEqual({ side: "bottom", t: 0.5 });
    expect(theEdge().data.endField).toBeUndefined();
  });

  it("dropping an end on its own source turns the edge into a self-loop", async () => {
    const { container } = mountEdge();
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    // Drop the END handle inside the SOURCE node a at (0, 0)–(100, 50).
    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 50, clientY: 25 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    // A retry arrow: a→a, drawn as a loop. Validation keeps it now.
    expect(theEdge().target).toBe("a");
    expect(theEdge().data.end).toBeUndefined();
    expect(requestCommit).toHaveBeenCalledTimes(1);
  });
});

describe("end glyphs", () => {
  it("draws the chosen glyphs — the arrow filled, hollow ones stroked", async () => {
    // UML aggregation: hollow diamond at the source of a plain forward edge.
    const { container } = mountEdge(edgeData({ startHead: "diamond" }));
    await waitFor(() => expect(container.querySelector(".as-edge__arrow")).toBeTruthy());
    // The default forward arrow still points at the target…
    expect(container.querySelectorAll(".as-edge__arrow")).toHaveLength(1);
    // …and the diamond strokes like the (also hollow) crow's feet.
    expect(container.querySelectorAll(".as-edge__crow")).toHaveLength(1);
  });

  it("stops the stroke inside the arrowhead, so no line shows past its point", async () => {
    // a (0,0)-(100,50) to b (300,0)-(400,50): a level line from x=100 to x=300.
    const { container } = mountEdge(edgeData());
    await waitFor(() => expect(container.querySelector(".as-edge__arrow")).toBeTruthy());
    const lastX = (selector: string) => Number(container.querySelector(selector)!.getAttribute("d")!.trim().split(/[\s,]+/).slice(-2)[0]);
    // The head is drawn from the box back: its point at 300, its base at 291.
    expect(container.querySelector(".as-edge__arrow")!.getAttribute("d")).toBe("M 300 25 L 291 20.5 L 291 29.5 Z");
    // The stroke ends between the two, where the head is wider than the line.
    expect(lastX(".as-edge__stroke")).toBeGreaterThan(291);
    expect(lastX(".as-edge__stroke")).toBeLessThan(300 - 3.4);
    // What a pointer grabs is still the whole line.
    expect(lastX(".as-edge__hit")).toBe(300);
    expect(container.querySelector(".as-edge__stroke")!.getAttribute("d")!.startsWith("M 100 25 ")).toBe(true);
  });

  it("stops the stroke at the back of a hollow glyph, and runs it to the box where there is none", async () => {
    const firstX = (root: HTMLElement) => Number(root.querySelector(".as-edge__stroke")!.getAttribute("d")!.split(" ")[1]);
    // An aggregation's diamond is 12 long from the source's edge at x=100, and empty.
    const hollow = mountEdge(edgeData({ startHead: "diamond" }));
    await waitFor(() => expect(hollow.container.querySelector(".as-edge__crow")).toBeTruthy());
    expect(firstX(hollow.container)).toBeCloseTo(112, 1);
    hollow.unmount();
    // No glyph at either end: the stroke is the line.
    const bare = mountEdge(edgeData({ direction: "none" }));
    await waitFor(() => expect(bare.container.querySelector(".as-edge__stroke")).toBeTruthy());
    expect(bare.container.querySelector(".as-edge__stroke")!.getAttribute("d")).toBe(
      bare.container.querySelector(".as-edge__hit")!.getAttribute("d"),
    );
    bare.unmount();
    // A crow's foot is drawn on the line, which still reaches the box.
    const foot = mountEdge(edgeData({ direction: "none", endLabel: "0..*" }));
    await waitFor(() => expect(foot.container.querySelector(".as-edge__crow")).toBeTruthy());
    expect(foot.container.querySelector(".as-edge__stroke")!.getAttribute("d")).toBe(
      foot.container.querySelector(".as-edge__hit")!.getAttribute("d"),
    );
  });

  it("renders a self-loop with its arrowhead", async () => {
    const { container } = mountEdge(edgeData(), { selfLoop: true });
    await waitFor(() => expect(container.querySelector(".as-edge__stroke")).toBeTruthy());
    expect(container.querySelectorAll(".as-edge__arrow")).toHaveLength(1);
    const d = container.querySelector(".as-edge__stroke")!.getAttribute("d")!;
    // Out the right face of node a (0,0)-(100,50), back into its top: round
    // the corner between them, a loop's reach along each side.
    expect(d.startsWith("M 100 22 ")).toBe(true);
  });
});

describe("dangling ends (point nodes)", () => {
  it("dragging a point-backed end through space moves the dot itself", async () => {
    const { container } = mountEdge(edgeData(), { targetData: { kind: "point" } });
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 500, clientY: 200 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    // The dot (100×50 in this harness) is re-centred on the release point —
    // no anchor is pinned, because on a dot an anchor fraction means nothing.
    const b = flow!.getNodes().find((n) => n.id === "b")!;
    expect(b.position).toEqual({ x: 450, y: 175 });
    expect(theEdge().data.end).toBeUndefined();
    expect(requestCommit).toHaveBeenCalledTimes(1);
  });

  it("re-attaching a dangling end onto a real node sweeps the stranded dot", async () => {
    const { container } = mountEdge(edgeData(), { targetData: { kind: "point" } });
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 350, clientY: 330 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    expect(theEdge().target).toBe("c");
    expect(flow!.getNodes().some((n) => n.id === "b")).toBe(false);
  });

  it("keeps the dot when another edge still holds it", async () => {
    const { container } = mountEdge(edgeData(), {
      targetData: { kind: "point" },
      extraEdges: [{ id: "e2", source: "c", target: "b", type: "labeled", data: edgeData() }],
    });
    await waitFor(() =>
      expect(container.querySelectorAll(".as-edge__endpoint")).toHaveLength(2),
    );
    const endHandle = container.querySelectorAll(".as-edge__endpoint")[1];

    fireEvent.pointerDown(endHandle, { pointerId: 1, clientX: 300, clientY: 25, button: 0 });
    fireEvent.pointerMove(endHandle, { pointerId: 1, clientX: 350, clientY: 330 });
    fireEvent.pointerUp(endHandle, { pointerId: 1 });

    expect(theEdge().target).toBe("c");
    // e2 still ends on the dot — it is not stranded, so it stays.
    expect(flow!.getNodes().some((n) => n.id === "b")).toBe(true);
  });
});

describe("compare overlay", () => {
  it("its edges cannot be bent, even while the surrounding editor is editable", async () => {
    const doc: DiagramTemplate = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 100, h: 50 },
        { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, x: 300, y: 0, w: 100, h: 50 },
      ],
      edges: [{ id: "e1", source: "a", target: "b", label: "calls", style: "solid", color: "slate" }],
    });
    const ctx: StudioContextValue = {
      registry: createRegistry(),
      readOnly: false, // the editor around the overlay IS editable
      mode: "technical",
      tagFilter: [],
      showTeams: true,
      showLinks: true,
      requestCommit,
      beginZoneResize: () => {},
      endZoneResize: () => {},
      focus: null,
      drillInto: () => {},
  toggleOpen: () => {},
  changeChartBands: () => {},
  addOnChart: () => {},
      navigateToNode: () => {},
      childCounts: new Map(),
      renamingId: null,
      setRenamingId: () => {},
      showToast: () => {},
    pinnedFields: new Set<string>(),
    highlightFields: new Set<string>(),
    dimmedIds: null,
  notation: "both",
    };
    const { container } = render(
      <StudioContext.Provider value={ctx}>
        <div style={{ width: 800, height: 600 }}>
          <DiffCanvas base={doc} current={doc} diff={diffTemplates(doc, doc)} />
        </div>
      </StudioContext.Provider>,
    );
    await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
    const hit = container.querySelector(".as-edge__hit")!;
    const before = container.querySelector(".as-edge__stroke")!.getAttribute("d");

    fireEvent.pointerDown(hit, { pointerId: 1, clientX: 200, clientY: 25, button: 0 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 200, clientY: 120 });
    fireEvent.pointerUp(hit, { pointerId: 1 });
    fireEvent.doubleClick(hit, { clientX: 200, clientY: 25 });

    // Nor through its label, which on a live edge is a handle on the line.
    const label = container.querySelector(".as-edge__label")!;
    fireEvent.pointerDown(label, { pointerId: 2, clientX: 200, clientY: 20, button: 0 });
    fireEvent.pointerMove(label, { pointerId: 2, clientX: 200, clientY: 120 });
    fireEvent.pointerUp(label, { pointerId: 2 });

    expect(container.querySelector(".as-edge__stroke")!.getAttribute("d")).toBe(before);
    expect(requestCommit).not.toHaveBeenCalled();
  });
});

describe("a lit path", () => {
  it("draws a halo and a dash flow under the line, reversed when walked against the arrow", async () => {
    const { container } = mountEdge(
      edgeData({ color: "rose", pathGlow: [{ pathId: "p", color: "violet", step: 1, steps: 3, reversed: true }] }),
      { selected: false },
    );
    await waitFor(() => expect(container.querySelector(".as-edge__glow")).not.toBeNull());
    const glow = container.querySelector<SVGPathElement>(".as-edge__glow")!;
    const flow = container.querySelector<SVGPathElement>(".as-edge__flow")!;
    const stroke = container.querySelector<SVGPathElement>(".as-edge__stroke")!;
    // The PATH's colour, not the edge's own — as a hex attribute and a themable class.
    expect(glow.getAttribute("stroke")).toBe(EDGE_COLOR_HEX.violet);
    expect(glow.classList.contains("as-edge--c-violet")).toBe(true);
    expect(stroke.getAttribute("stroke")).toBe(EDGE_COLOR_HEX.rose);
    expect(flow.classList.contains("as-edge__flow--reverse")).toBe(true);
    // The line's own geometry, painted before the line so it sits underneath:
    // the halo the whole of it, box to box, the dashes what is stroked.
    expect(glow.getAttribute("d")).toBe(container.querySelector(".as-edge__hit")!.getAttribute("d"));
    expect(flow.getAttribute("d")).toBe(stroke.getAttribute("d"));
    expect(glow.compareDocumentPosition(stroke) & 4).toBeTruthy(); // DOCUMENT_POSITION_FOLLOWING
    // Placed in the pulse that travels the path.
    const group = glow.parentElement as HTMLElement;
    expect(group.style.getPropertyValue("--as-path-step")).toBe("1");
    expect(group.style.getPropertyValue("--as-path-steps")).toBe("3");
    // The arrowhead reads the path's ink from the edge's root group.
    const root = group.parentElement as HTMLElement;
    expect(root.style.getPropertyValue("--as-path-ink")).toBe("var(--as-edge-violet)");
    // Not the path that moves: a still halo and a still dash pattern.
    expect(group.classList.contains("as-edge__pathglow--animate")).toBe(false);
  });

  it("pulses and flows only on the path marked as the one that moves", async () => {
    const { container } = mountEdge(
      edgeData({
        pathGlow: [
          { pathId: "still", color: "violet", step: 1, steps: 3 },
          { pathId: "moving", color: "sky", step: 1, steps: 2, animate: true },
        ],
      }),
      { selected: false },
    );
    await waitFor(() => expect(container.querySelectorAll(".as-edge__pathglow")).toHaveLength(2));
    const groups = [...container.querySelectorAll(".as-edge__pathglow")];
    expect(groups.map((g) => g.classList.contains("as-edge__pathglow--animate"))).toEqual([false, true]);
  });

  it("draws nothing extra on an ordinary edge", async () => {
    const { container } = mountEdge(edgeData(), { selected: false });
    await waitFor(() => expect(container.querySelector(".as-edge__stroke")).not.toBeNull());
    expect(container.querySelector(".as-edge__glow")).toBeNull();
    expect(container.querySelector(".as-edge__flow")).toBeNull();
  });
});

describe("notation", () => {
  // A composition: filled diamond at the whole, `*` → `1`.
  const composition = () => edgeData({ endHead: "diamond-filled", startLabel: "*", endLabel: "1" });

  it("draws both the symbol and the number by default, and the symbol takes the glyph's place", async () => {
    const { container } = mountEdge(composition());
    await waitFor(() => expect(container.querySelectorAll(".as-edge__crow")).toHaveLength(2));
    expect(container.querySelectorAll(".as-edge__arrow")).toHaveLength(0);
    expect([...container.querySelectorAll(".as-edge__endlabel")].map((t) => t.textContent)).toEqual(["*", "1"]);
  });

  it("UML: no symbols, the numbers stay, and the end glyphs get their point back", async () => {
    const { container } = mountEdge(composition(), { ctx: { notation: "uml" } });
    // The filled diamond at the target, in place of the arrow, and nothing at the part.
    await waitFor(() => expect(container.querySelectorAll(".as-edge__arrow")).toHaveLength(1));
    expect(container.querySelectorAll(".as-edge__crow")).toHaveLength(0);
    expect([...container.querySelectorAll(".as-edge__endlabel")].map((t) => t.textContent)).toEqual(["*", "1"]);
  });

  it("crow's foot: the symbols alone, while role text still prints", async () => {
    const { container } = mountEdge(edgeData({ startLabel: "*", endLabel: "owns" }), { ctx: { notation: "crowsfoot" } });
    await waitFor(() => expect(container.querySelectorAll(".as-edge__crow")).toHaveLength(1));
    expect([...container.querySelectorAll(".as-edge__endlabel")].map((t) => t.textContent)).toEqual(["owns"]);
  });
});
