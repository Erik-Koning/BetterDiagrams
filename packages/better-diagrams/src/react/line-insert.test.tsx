/**
 * @vitest-environment jsdom
 *
 * Setting a box into a line from its right-click menu: the rows the menu
 * offers, and what picking one does to the document.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { createRegistry } from "./create-registry";
import { lineInsertChoices } from "./line-insert";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: () => <textarea aria-label="Diagram JSON" />,
}));

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const latest = (onChange: ReturnType<typeof vi.fn>): DiagramTemplate =>
  onChange.mock.calls.at(-1)![0] as DiagramTemplate;

describe("what a line offers to set into it", () => {
  const registry = createRegistry();
  const kinds = (...ends: string[]) => lineInsertChoices(ends.map((kind) => ({ kind })), registry).map((c) => c.kind);

  it("leads with a box like the ones it joins", () => {
    expect(kinds("task", "task")[0]).toBe("task");
    expect(kinds("table", "table")[0]).toBe("table");
    expect(kinds("service", "database")[0]).toBe("service");
  });

  it("passes over a decision, an event or a frame for the other end, then a step or a node", () => {
    expect(kinds("decision", "process")[0]).toBe("process");
    expect(kinds("start", "exclusive")[0]).toBe("process");
    expect(kinds("group", "text")[0]).toBe("service");
  });

  it("offers a decision on a process, and a group and a junction everywhere", () => {
    expect(kinds("process", "process")).toEqual(["process", "decision", "group", "point"]);
    expect(kinds("service", "service")).toEqual(["service", "group", "point"]);
  });
});

describe("inserting on a line from its menu", () => {
  /** Two boxes a rank gap apart: no room between them until the layout opens. */
  const doc: DiagramTemplate = validateTemplate({
    version: 1,
    nodes: [
      { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
      { id: "b", label: "B", kind: "service", x: 266, y: 0, w: 170, h: 76 },
      { id: "c", label: "C", kind: "service", x: 266, y: 200, w: 170, h: 76 },
    ],
    edges: [
      { id: "ab", source: "a", target: "b", label: "calls" },
      { id: "bc", source: "b", target: "c" },
    ],
  });

  it("splits the line round a new box, makes room, and one undo takes it all back", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSelectionChange = vi.fn();
    const { container } = mount(
      <ArchitectureStudio value={doc} onChange={onChange} onSelectionChange={onSelectionChange} welcome={false} />,
    );

    const line = '.react-flow__edge[data-id="ab"]';
    await waitFor(() => expect(container.querySelector(line)).toBeTruthy());
    fireEvent.contextMenu(container.querySelector(line)!);
    expect(await screen.findByText("Insert on this line")).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: /^Service/ }));

    await waitFor(() => expect(latest(onChange).nodes).toHaveLength(4));
    const next = latest(onChange);
    const fresh = next.nodes.find((n) => !["a", "b", "c"].includes(n.id))!;
    expect(fresh.kind).toBe("service");
    // The line is now two, through the new box; the first keeps its label.
    expect(next.edges.find((e) => e.id === "ab")).toMatchObject({ source: "a", target: fresh.id, label: "calls" });
    expect(next.edges.some((e) => e.source === fresh.id && e.target === "b")).toBe(true);
    // Between the two, level with them, and B's column moved along to make room.
    expect(fresh.y).toBe(0);
    expect(fresh.x).toBeGreaterThan(170);
    const b = next.nodes.find((n) => n.id === "b")!;
    expect(b.x).toBeGreaterThanOrEqual(fresh.x + fresh.w);
    expect(next.nodes.find((n) => n.id === "c")!.x).toBe(b.x);
    // The new box is what is selected now, not the line the menu was opened on.
    await waitFor(() => expect(onSelectionChange.mock.calls.at(-1)![0]).toMatchObject({ nodes: [fresh.id], edges: [] }));

    const calls = onChange.mock.calls.length;
    fireEvent.keyDown(document, { key: "z", metaKey: true });
    await waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(calls));
    const back = latest(onChange);
    expect(back.nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
    expect(back.edges.find((e) => e.id === "ab")).toMatchObject({ source: "a", target: "b" });
    expect(back.nodes.find((n) => n.id === "b")!.x).toBe(266);
  });

  it("selects a duplicate as it lands, for the inspector as well as the canvas", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSelectionChange = vi.fn();
    const { container } = mount(
      <ArchitectureStudio value={doc} onChange={onChange} onSelectionChange={onSelectionChange} welcome={false} />,
    );
    const box = '.react-flow__node[data-id="a"]';
    await waitFor(() => expect(container.querySelector(box)).toBeTruthy());
    fireEvent.contextMenu(container.querySelector(box)!);
    await user.click(await screen.findByRole("menuitem", { name: /^Duplicate/ }));
    await waitFor(() => expect(latest(onChange).nodes).toHaveLength(4));
    const copy = latest(onChange).nodes.find((n) => !["a", "b", "c"].includes(n.id))!;
    await waitFor(() => expect(onSelectionChange.mock.calls.at(-1)![0]).toMatchObject({ nodes: [copy.id], edges: [] }));
  });

  it("is not offered on a node's menu", async () => {
    const { container } = mount(<ArchitectureStudio value={doc} welcome={false} />);
    const box = '.react-flow__node[data-id="a"]';
    await waitFor(() => expect(container.querySelector(box)).toBeTruthy());
    fireEvent.contextMenu(container.querySelector(box)!);
    await screen.findByRole("menu", { name: "Actions" });
    expect(screen.queryByText("Insert on this line")).toBeNull();
  });
});
