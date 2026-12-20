/**
 * @vitest-environment jsdom
 *
 * hierarchy-view.test.tsx — the level drawn as a hierarchy: the toolbar's
 * toggle, the two readings of a level, stepping in to what is a level down
 * or folded away, and that none of it edits the document.
 */
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { HierarchyCanvas, actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath } from "./HierarchyCanvas";
import { createRegistry } from "./create-registry";
import { hierarchyView } from "../contract/hierarchy";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { symbolsShown } from "../contract/legend";
import type { ExportContext } from "./registry-types";

afterEach(cleanup);

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const node = (id: string, label: string, kind = "service", extra: Record<string, unknown> = {}) => ({ id, label, kind, x: 0, y: 0, ...extra });
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });

/** A user, three layers, a card with a level of its own, a note and a stray box. */
const LAYERS: DiagramTemplate = validateTemplate({
  version: 1,
  meta: { title: "Layers" },
  nodes: [
    node("user", "User", "actor"),
    node("web", "Web App", "client", { icon: "window" }),
    node("api", "Public API"),
    node("store", "Store", "database"),
    node("rules", "Rules", "service", { parentId: "api" }),
    node("cache", "Cache", "database", { parentId: "api" }),
    node("note", "Reviewed in March", "text"),
    node("stray", "Old importer"),
  ],
  edges: [edge("user", "web"), edge("web", "api"), edge("api", "store"), edge("rules", "cache")],
});

/** Three services with thirty tables each: more than a level shows at once. */
const FAN: DiagramTemplate = validateTemplate({
  version: 1,
  nodes: [
    node("gw", "Gateway", "gateway"),
    ...[0, 1, 2].flatMap((s) => [node(`s${s}`, `Service ${s}`), ...Array.from({ length: 30 }, (_, t) => node(`s${s}t${t}`, `Table ${s}.${t}`, "database"))]),
  ],
  edges: [0, 1, 2].flatMap((s) => [edge("gw", `s${s}`), ...Array.from({ length: 30 }, (_, t) => edge(`s${s}`, `s${s}t${t}`))]),
});

const canvas = () => screen.queryByTestId("hierarchy-canvas");
/** The level's own cells: not what stands outside it, in grey. */
const cells = () => [...document.querySelectorAll(".as-hier__cell:not(.as-hier__cell--context) .as-hier__name")].map((el) => el.textContent);
const outside = () => [...document.querySelectorAll(".as-hier__cell--context .as-hier__name")].map((el) => el.textContent);
const toggle = () => screen.getByRole("button", { name: "Hierarchy" });
const press = (el: Element) => act(() => void fireEvent.click(el));
const key = (name: string) => act(() => void fireEvent.keyDown(window, { key: name }));

describe("the hierarchy view", () => {
  it("is a press away, shows a cell for each element that shapes the level, and edits nothing", () => {
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} onChange={onChange} onViewChange={onViewChange} />);
    expect(canvas()).toBeNull();
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    onChange.mockClear();

    press(toggle());
    expect(canvas()).not.toBeNull();
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(onViewChange).toHaveBeenLastCalledWith("hierarchy");
    expect(cells().sort()).toEqual(["Public API", "Store", "Web App"]);
    expect(document.querySelector(".as-hier__actor")?.textContent).toBe("User");
    // One line for each connection of the level.
    expect(document.querySelectorAll(".as-hier__link")).toHaveLength(3);
    // The diagram's own canvas stands down while the hierarchy has the room.
    expect(document.querySelector(".as-canvas--hierarchy")).not.toBeNull();

    press(toggle());
    expect(canvas()).toBeNull();
    expect(onViewChange).toHaveBeenLastCalledWith("diagram");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says what a reading left out, and shows it when asked", () => {
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    expect(canvas()).not.toBeNull();
    const note = document.querySelector(".as-hier__note")!;
    expect(note.textContent).toContain("1 not connected · 1 note");

    const showAll = screen.getAllByRole("button", { name: "Show all" });
    // On the toolbar beside the toggle, and on the note that says what is left out.
    expect(showAll).toHaveLength(2);
    press(showAll[0]);
    expect(cells()).toContain("Old importer");
    expect(cells()).toContain("Reviewed in March");
    expect(document.querySelectorAll(".as-hier__cell--loose")).toHaveLength(2);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("Showing everything on this level");

    press(screen.getByRole("button", { name: "Show less" }));
    expect(cells()).not.toContain("Old importer");
  });

  it("opens a card's own level from its badge, on the breadcrumbs the diagram uses, and Escape steps back", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    press(screen.getByRole("button", { name: /Open Public API — 2 inside/ }));
    expect(handle.current!.getFocus()).toEqual(["api"]);
    expect(cells().sort()).toEqual(["Cache", "Rules"]);
    // What the card is between, in grey round a frame of it.
    expect(outside().sort()).toEqual(["Store", "Web App"]);
    expect(document.querySelector(".as-hier__frame--boundary")?.textContent).toBe("Public API");
    const crumbs = screen.getByRole("navigation", { name: "Diagram level" });
    expect(within(crumbs).getByText("Public API")).toBeTruthy();

    key("Escape");
    expect(handle.current!.getFocus()).toEqual([]);
    expect(cells()).toContain("Public API");
    // The view outlives the drill: still the hierarchy.
    expect(handle.current!.getView()).toBe("hierarchy");
  });

  it("folds a level too big to read, and steps into a fold and back out", () => {
    mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("90 folded away");

    press(screen.getByRole("button", { name: /Show what is under Service 1 — 30 more/ }));
    expect(cells()).toHaveLength(31);
    expect(cells()).toContain("Table 1.7");
    expect(cells()).not.toContain("Gateway");
    expect(outside()).toEqual(["Gateway"]);
    const crumbs = screen.getByRole("navigation", { name: "Diagram level" });
    expect(within(crumbs).getByText("Under Service 1")).toBeTruthy();

    key("Escape");
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
    expect(screen.queryByRole("navigation", { name: "Diagram level" })).toBeNull();
  });

  it("finds an element in the hierarchy: into the fold it is under, and rings it until Escape", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.navigateTo("s2t11"));
    expect(cells()).toContain("Table 2.11");
    expect(cells()).not.toContain("Gateway");
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Table 2.11");
    expect(handle.current!.getView()).toBe("hierarchy");
    key("Escape");
    expect(document.querySelector(".as-hier__cell--marked")).toBeNull();
    key("Escape");
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
  });

  it("finds what this reading left out by showing everything, and what is a level down by opening it", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.navigateTo("stray"));
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Old importer");
    expect(screen.getAllByRole("button", { name: "Show all" })[0].getAttribute("aria-pressed")).toBe("true");
    act(() => handle.current!.navigateTo("cache"));
    expect(handle.current!.getFocus()).toEqual(["api"]);
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Cache");
  });

  it("finds a search hit in the hierarchy rather than on the diagram behind it", () => {
    mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    const search = screen.getByRole("textbox", { name: "Search nodes and fields" });
    act(() => void fireEvent.change(search, { target: { value: "Table 0.3" } }));
    act(() => void fireEvent.keyDown(search, { key: "Enter" }));
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Table 0.3");
  });

  it("puts away the controls that act on the diagram's own canvas", () => {
    const planned = validateTemplate({
      ...LAYERS,
      nodes: LAYERS.nodes.map((n) => (n.id === "store" ? { ...n, date: "2026-03-01" } : n)),
      paths: [{ id: "p", title: "Sign in", steps: ["web", "api", "store"] }],
    });
    mount(<ArchitectureStudio defaultValue={planned} welcome={false} />);
    expect(screen.queryByRole("button", { name: /^Paths/ })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Timeline/ })).not.toBeNull();
    press(toggle());
    expect(screen.queryByRole("button", { name: /^Paths/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Timeline/ })).toBeNull();
    press(toggle());
    expect(screen.queryByRole("button", { name: /^Paths/ })).not.toBeNull();
  });

  it("goes to an element outside the level that is double-clicked, in the hierarchy", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.drillTo(["api"]));
    const web = [...document.querySelectorAll(".as-hier__cell--context")].find((el) => el.textContent?.includes("Web App"))!;
    expect(web.getAttribute("title")).toMatch(/Outside this level — this sends into it/);
    act(() => void fireEvent.doubleClick(web));
    expect(handle.current!.getFocus()).toEqual([]);
    expect(handle.current!.getView()).toBe("hierarchy");
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Web App");
  });

  it("goes back to the diagram at an element that is double-clicked", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    const store = [...document.querySelectorAll(".as-hier__cell")].find((el) => el.textContent?.includes("Store"))!;
    act(() => void fireEvent.doubleClick(store));
    expect(handle.current!.getView()).toBe("diagram");
    expect(canvas()).toBeNull();
  });

  it("is the host's to set: a controlled view, the ref, and no toggle when its control is off", () => {
    const handle = createRef<StudioHandle>();
    const onViewChange = vi.fn();
    const { rerender } = mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} view="hierarchy" onViewChange={onViewChange} />);
    expect(canvas()).not.toBeNull();
    // Controlled: the press asks, and the view stays until the host answers.
    press(toggle());
    expect(onViewChange).toHaveBeenCalledWith("diagram");
    expect(canvas()).not.toBeNull();
    rerender(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} view="diagram" onViewChange={onViewChange} />);
    expect(canvas()).toBeNull();
    expect(handle.current!.getView()).toBe("diagram");
    cleanup();

    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} controls={{ hierarchy: false }} />);
    expect(screen.queryByRole("button", { name: "Hierarchy" })).toBeNull();
    // Its own control: the View menu beside it stays.
    expect(screen.getByRole("button", { name: "View", exact: true } as never)).toBeTruthy();
    act(() => handle.current!.setView("hierarchy"));
    expect(handle.current!.getView()).toBe("hierarchy");
    expect(canvas()).not.toBeNull();
    // The reader can't change the reading or leave it: no Show all, and a double-click stays put.
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("1 not connected · 1 note");
    const store = [...document.querySelectorAll(".as-hier__cell")].find((el) => el.textContent?.includes("Store"))!;
    act(() => void fireEvent.doubleClick(store));
    expect(handle.current!.getView()).toBe("hierarchy");
    cleanup();

    // The View controls off leave the Hierarchy button where it is.
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} controls={{ view: false }} />);
    expect(screen.queryByRole("button", { name: "View", exact: true } as never)).toBeNull();
    expect(toggle()).toBeTruthy();
  });

  it("lets the host start in Show all, hold it, and hear when it changes", () => {
    const handle = createRef<StudioHandle>();
    const onShowAll = vi.fn();
    mount(
      <ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" defaultHierarchyShowAll onHierarchyShowAllChange={onShowAll} />,
    );
    expect(cells()).toContain("Old importer");
    expect(handle.current!.getHierarchyShowAll()).toBe(true);
    press(screen.getByRole("button", { name: "Show less" }));
    expect(onShowAll).toHaveBeenLastCalledWith(false);
    expect(cells()).not.toContain("Old importer");
    act(() => handle.current!.setHierarchyShowAll(true));
    expect(onShowAll).toHaveBeenLastCalledWith(true);
    expect(cells()).toContain("Old importer");
    cleanup();

    // Controlled: a press asks, and the reading stays until the host answers.
    onShowAll.mockClear();
    const held = (showAll: boolean) => (
      <ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" hierarchyShowAll={showAll} onHierarchyShowAllChange={onShowAll} />
    );
    const { rerender } = mount(held(false));
    press(screen.getAllByRole("button", { name: "Show all" })[0]);
    expect(onShowAll).toHaveBeenCalledWith(true);
    expect(cells()).not.toContain("Old importer");
    rerender(held(true));
    expect(cells()).toContain("Old importer");
    expect(handle.current!.getHierarchyShowAll()).toBe(true);
    // A search that finds an element left out asks for everything, too.
    rerender(held(false));
    onShowAll.mockClear();
    act(() => handle.current!.navigateTo("stray"));
    expect(onShowAll).toHaveBeenCalledWith(true);
  });

  it("folds at the host's threshold, or never", () => {
    const { rerender } = mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" hierarchyMaxCells={Infinity} />);
    expect(cells()).toHaveLength(94);
    expect(document.querySelector(".as-hier__note")).toBeNull();
    // Every branch folds alike, so all ninety tables go behind their services' ▾.
    rerender(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" hierarchyMaxCells={93} />);
    expect(cells()).toHaveLength(4);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("90 folded away");
  });

  it("gives way to Compare, which has the canvas while it is on", () => {
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} defaultView="hierarchy" diffBase={LAYERS} />);
    expect(canvas()).toBeNull();
    expect(screen.queryByRole("button", { name: "Hierarchy" })).toBeNull();
  });

  it("doesn't let a key edit what the view isn't showing", () => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} onChange={onChange} />);
    // Selected on the diagram: a box inside the API's card, which the top level doesn't draw.
    act(() => handle.current!.select({ nodes: ["rules"] }));
    act(() => handle.current!.setView("hierarchy"));
    onChange.mockClear();
    // The pointer is over the editor, so the key is the editor's to answer.
    act(() => void fireEvent.pointerMove(document.querySelector(".as-root")!));
    key("Delete");
    key("Backspace");
    // Nor cut or duplicated, and no inspector offers to delete what the view isn't drawing.
    act(() => void fireEvent.keyDown(window, { key: "x", metaKey: true }));
    act(() => void fireEvent.keyDown(window, { key: "d", metaKey: true }));
    expect(screen.queryByRole("region", { name: "Selection inspector" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.current!.getTemplate().nodes.some((n) => n.id === "rules")).toBe(true);
  });

  it("deletes the box it shows picked, with its lines, as one undoable edit", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} />);
    act(() => handle.current!.select({ nodes: ["store"] }));
    act(() => handle.current!.setView("hierarchy"));
    act(() => void fireEvent.pointerMove(document.querySelector(".as-root")!));
    key("Delete");
    expect(handle.current!.getTemplate().nodes.some((n) => n.id === "store")).toBe(false);
    expect(handle.current!.getTemplate().edges.some((e) => e.target === "store")).toBe(false);
    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    expect(handle.current!.getTemplate().nodes.some((n) => n.id === "store")).toBe(true);
  });
});

describe("editing from the hierarchy", () => {
  const cell = (name: string) => [...document.querySelectorAll(".as-hier__cell")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;
  const picked = () => document.querySelector(".as-hier__cell--selected .as-hier__name")?.textContent ?? null;
  const studio = (props: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" onChange={onChange} {...props} />);
    onChange.mockClear();
    return { handle, onChange, doc: () => handle.current!.getTemplate() };
  };

  it("picks a box with one press — the editor's selection — and Escape drops it", () => {
    const { handle } = studio();
    press(cell("Public API"));
    expect(picked()).toBe("Public API");
    expect(handle.current!.getSelection().nodes).toEqual(["api"]);
    press(cell("Store"));
    expect(picked()).toBe("Store");
    key("Escape");
    expect(picked()).toBeNull();
    expect(handle.current!.getSelection().nodes).toEqual([]);
  });

  it("adds a box below a picked one, wired from it, picked and open for its name — and one ⌘Z takes it back", async () => {
    const { handle, onChange, doc } = studio();
    press(cell("Store"));
    press(screen.getByRole("button", { name: /Add a box below Store/ }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(added).toBeDefined();
    expect(doc().edges.some((e) => e.source === "store" && e.target === added.id)).toBe(true);
    expect(onChange).toHaveBeenCalled();
    expect(handle.current!.getSelection().nodes).toEqual([added.id]);

    const field = screen.getByRole("textbox", { name: "Name" });
    act(() => void fireEvent.change(field, { target: { value: "Archive" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(doc().nodes.find((n) => n.id === added.id)?.label).toBe("Archive");
    expect(cells()).toContain("Archive");

    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    expect(doc().nodes.some((n) => n.id === added.id)).toBe(false);
    expect(handle.current!.getSelection().nodes).toEqual([]);
  });

  it("adds a box above a picked one: one that leads into it", () => {
    const { doc } = studio();
    press(cell("Store"));
    press(screen.getByRole("button", { name: /Add a box above Store/ }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(doc().edges.some((e) => e.source === added.id && e.target === "store")).toBe(true);
  });

  it("shows a box it adds that the fold or level would hide, and opens it for its name", () => {
    const fan = (more: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) => {
      const handle = createRef<StudioHandle>();
      mount(<ArchitectureStudio ref={handle} defaultValue={FAN} welcome={false} defaultView="hierarchy" {...more} />);
      const added = () => handle.current!.getTemplate().nodes.find((n) => !FAN.nodes.some((m) => m.id === n.id))!;
      return { added };
    };
    /** The name field open on the new box, drawn as one of the level's own cells — not in grey outside it. */
    const expectNaming = (label: string) => {
      const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
      expect(field.value).toBe(label);
      const drawn = field.closest(".as-hier__cell");
      expect(drawn).not.toBeNull();
      expect(drawn!.classList.contains("as-hier__cell--context")).toBe(false);
    };
    // Above a box inside a fold: the new box leads into it from outside the fold.
    const inFold = fan();
    press(screen.getByRole("button", { name: /Show what is under Service 1 — 30 more/ }));
    press(cell("Table 1.7"));
    press(screen.getByRole("button", { name: /Add a box above Table 1.7/ }));
    expectNaming(inFold.added().label);
    cleanup();
    // Below a box whose level is folded: it would be folded away with the rest.
    const below = fan();
    press(cell("Service 0"));
    press(screen.getByRole("button", { name: /Add a box below Service 0/ }));
    expectNaming(below.added().label);
  });

  it("offers no + on a line into a card's inside, which no box can go into from here", () => {
    const carded = validateTemplate({
      version: 1,
      nodes: [node("a", "A"), node("c", "Card"), node("x", "X", "service", { parentId: "c" }), node("b", "B")],
      edges: [edge("a", "x"), edge("a", "b")],
    });
    mount(<ArchitectureStudio defaultValue={carded} welcome={false} defaultView="hierarchy" />);
    expect(screen.queryByRole("button", { name: "Add a box on the line from A to Card" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add a box on the line from A to B" })).toBeTruthy();
  });

  it("sets a box into a line from the + on it", () => {
    const { doc } = studio();
    press(screen.getByRole("button", { name: "Add a box on the line from Public API to Store" }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(added.kind).toBe("service");
    const ends = doc().edges.map((e) => `${e.source}>${e.target}`);
    expect(ends).toContain(`api>${added.id}`);
    expect(ends).toContain(`${added.id}>store`);
    expect(ends).not.toContain("api>store");
    expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
  });

  it("renames the picked box with F2, as on the canvas", () => {
    const { doc } = studio();
    press(cell("Store"));
    key("F2");
    const field = screen.getByRole("textbox", { name: "Name" });
    act(() => void fireEvent.change(field, { target: { value: "Ledger" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(doc().nodes.find((n) => n.id === "store")?.label).toBe("Ledger");
  });

  it("only picks, read-only: no box to add and no line to set one into", () => {
    const { onChange } = studio({ readOnly: true });
    press(cell("Store"));
    expect(picked()).toBe("Store");
    expect(screen.queryByRole("button", { name: /Add a box/ })).toBeNull();
    act(() => void fireEvent.mouseEnter(flowNode("Public API")));
    expect(screen.queryByRole("button", { name: /Add a box/ })).toBeNull();
    key("F2");
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

/** The React Flow node a cell is drawn in: what the pointer enters and leaves. */
const flowNode = (name: string) =>
  [...document.querySelectorAll(".react-flow__node")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;

describe("building in the hierarchy: above, below and beside", () => {
  const cell = (name: string) => [...document.querySelectorAll(".as-hier__cell")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;
  const studio = (value: DiagramTemplate = LAYERS) => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={value} welcome={false} defaultView="hierarchy" onChange={onChange} />);
    onChange.mockClear();
    const doc = () => handle.current!.getTemplate();
    const added = () => doc().nodes.find((n) => !value.nodes.some((m) => m.id === n.id))!;
    return { handle, onChange, doc, added };
  };
  const handles = () => screen.queryAllByRole("button", { name: /^Add a box (above|below|beside)/ }).map((b) => b.getAttribute("data-place"));

  it("shows a box's handles while the pointer is on it, without picking it, and puts them away after it leaves", async () => {
    const { handle } = studio();
    act(() => void fireEvent.mouseEnter(flowNode("Public API")));
    expect(handles().sort()).toEqual(["above", "below", "left", "right"]);
    expect(handle.current!.getSelection().nodes).toEqual([]);
    act(() => void fireEvent.mouseLeave(flowNode("Public API")));
    // A moment to cross to a handle, then gone.
    expect(handles()).toHaveLength(4);
    await waitFor(() => expect(handles()).toEqual([]));
  });

  it("adds a box beside one, fed by what feeds it: on the row beside it, under the box above spanning both — one ⌘Z takes it back", () => {
    const { doc, added, onChange } = studio();
    press(cell("Public API"));
    press(screen.getByRole("button", { name: /Add a box beside Public API, on its right/ }));
    const sibling = added();
    expect(doc().edges.filter((e) => e.target === sibling.id).map((e) => e.source)).toEqual(["web"]);
    expect(onChange).toHaveBeenCalledTimes(1);
    // Picked and open for its name, on the row of the box it was added beside.
    const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(field.value).toBe(sibling.label);
    const view = hierarchyView(doc());
    const at = (id: string) => view.cells.find((c) => c.id === id)!;
    expect(at(sibling.id).y).toBe(at("api").y);
    expect(at(sibling.id).x).toBeGreaterThan(at("api").x);
    expect(at("web").x).toBeLessThanOrEqual(at("api").x);
    expect(at("web").x + at("web").w).toBeGreaterThanOrEqual(at(sibling.id).x + at(sibling.id).w);
    act(() => void fireEvent.keyDown(field, { key: "Escape" }));
    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    expect(doc().nodes.some((n) => n.id === sibling.id)).toBe(false);
    expect(doc().edges.some((e) => e.target === sibling.id)).toBe(false);
  });

  it("adds beside on the left, before it", () => {
    const { doc, added } = studio();
    press(cell("Public API"));
    press(screen.getByRole("button", { name: /Add a box beside Public API, on its left/ }));
    const view = hierarchyView(doc());
    const at = (id: string) => view.cells.find((c) => c.id === id)!;
    expect(at(added().id).x).toBeLessThan(at("api").x);
  });

  it("beside a box nothing leads into adds another top box, kept in view though nothing connects it yet", () => {
    const { added, doc } = studio(FAN);
    act(() => void fireEvent.mouseEnter(flowNode("Gateway")));
    expect(handles().sort()).toEqual(["above", "below", "left", "right"]);
    press(screen.getByRole("button", { name: /Add a box beside Gateway, on its right/ }));
    const top = added();
    expect(doc().edges.some((e) => e.source === top.id || e.target === top.id)).toBe(false);
    // Drawn as a cell of the level, open for its name — not left out as unconnected.
    const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(field.value).toBe(top.label);
    expect(field.closest(".as-hier__cell")?.classList.contains("as-hier__cell--loose")).toBe(false);
  });

  it("shows where the box will stand while its handle is pointed at, and lights what it will hang from", () => {
    studio();
    press(cell("Public API"));
    const right = screen.getByRole("button", { name: /Add a box beside Public API, on its right/ });
    act(() => void fireEvent.pointerEnter(right));
    expect(document.querySelector(".as-hier__ghost, .as-hier__ghostbar")).not.toBeNull();
    expect(document.querySelector(".as-hier__cell--feeding .as-hier__name")?.textContent).toBe("Web App");
    act(() => void fireEvent.pointerLeave(right));
    expect(document.querySelector(".as-hier__ghost, .as-hier__ghostbar")).toBeNull();
    expect(document.querySelector(".as-hier__cell--feeding")).toBeNull();
  });

  it("builds from the keyboard: ⌥ and an arrow adds above, below or beside the picked box", () => {
    const { doc, handle } = studio();
    const fresh = (seen: readonly string[]) => doc().nodes.filter((n) => !seen.includes(n.id)).map((n) => n.id);
    press(cell("Store"));
    const first = doc().nodes.map((n) => n.id);
    act(() => void fireEvent.keyDown(window, { key: "ArrowRight", altKey: true }));
    const [sibling] = fresh(first);
    expect(sibling).toBeDefined();
    expect(doc().edges.filter((e) => e.target === sibling).map((e) => e.source)).toEqual(["api"]);
    act(() => void fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" }));
    // The new box is picked: a box below it next.
    expect(handle.current!.getSelection().nodes).toEqual([sibling]);
    const second = doc().nodes.map((n) => n.id);
    act(() => void fireEvent.keyDown(window, { key: "ArrowDown", altKey: true }));
    const [child] = fresh(second);
    expect(doc().edges.filter((e) => e.target === child).map((e) => e.source)).toEqual([sibling]);
  });
});

describe("exporting from the hierarchy", () => {
  /** Two exporters of the whole document: a page that draws it, and a file that stores it. */
  function exporting(props: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) {
    const seen: Record<string, ExportContext> = {};
    const run = (key: string) => (ctx: ExportContext) => void (seen[key] = ctx);
    const ref = createRef<StudioHandle>();
    mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={LAYERS}
        registry={{
          exporters: {
            page: { label: "Page", fullDocument: true, dressed: true, run: run("page") },
            file: { label: "File", fullDocument: true, run: run("file") },
          },
        }}
        {...props}
      />,
    );
    return { ref, seen };
  }

  it("tells an exporter which way the screen draws the level", async () => {
    const { ref, seen } = exporting();
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.view).toBe("diagram");
    await press(toggle());
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.view).toBe("hierarchy");
    expect(seen.page!.hierarchy).toBeUndefined();
  });

  it("says the hierarchy is off where the host has switched it off", async () => {
    const { ref, seen } = exporting({ controls: { hierarchy: false } });
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.hierarchy).toBe(false);
  });

  it("dresses a page of the whole document as the screen is dressed, and never a stored file", async () => {
    const { ref, seen } = exporting({ legend: "symbols" });
    await act(() => ref.current!.exportAs("page", { download: false }));
    await act(() => ref.current!.exportAs("file", { download: false }));
    expect(symbolsShown(seen.page!.template.settings)).toBe(true);
    expect(symbolsShown(seen.file!.template.settings)).toBe(false);
  });
});

describe("HierarchyCanvas on its own", () => {
  it("draws a view with the built-in registry, with nothing to press where nothing was asked for", () => {
    mount(<HierarchyCanvas view={hierarchyView(LAYERS)} />);
    expect(cells().sort()).toEqual(["Public API", "Store", "Web App"]);
    // No way in was given, so no badge offers one.
    expect(screen.queryByRole("button", { name: /Open Public API/ })).toBeNull();
    expect(document.querySelector(".as-hier__cell--pressable")).toBeNull();
    expect(document.querySelector(".as-hier__notebtn")).toBeNull();
    // Nor a box to add, a line to set one into, or a pick.
    press(document.querySelector(".as-hier__cell")!);
    expect(screen.queryByRole("button", { name: /Add a box/ })).toBeNull();
    expect(document.querySelector(".as-hier__cell--selected")).toBeNull();
  });

  it("draws a group as a frame with its name, under what it holds", () => {
    const grouped = validateTemplate({
      version: 1,
      nodes: [node("core", "Core", "group", { w: 500, h: 300 }), node("a", "A", "service", { parentId: "core" }), node("b", "B", "service", { parentId: "core" })],
      edges: [edge("a", "b")],
    });
    mount(<HierarchyCanvas view={hierarchyView(grouped)} />);
    expect(document.querySelector(".as-hier__framename")?.textContent).toBe("Core");
    expect(cells().sort()).toEqual(["A", "B"]);
  });

  it("opens a cell's name where the host says, and hands back the name typed", () => {
    const onRename = vi.fn();
    const onRenamingChange = vi.fn();
    mount(<HierarchyCanvas view={hierarchyView(LAYERS)} onRename={onRename} renamingId="store" onRenamingChange={onRenamingChange} />);
    const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(field.value).toBe("Store");
    act(() => void fireEvent.change(field, { target: { value: "Orders store" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(onRename).toHaveBeenCalledWith("store", "Orders store");
    expect(onRenamingChange).toHaveBeenCalledWith(null);
  });

  it("says so when a level has nothing to lay out", () => {
    mount(<HierarchyCanvas view={hierarchyView(validateTemplate({ version: 1, nodes: [], edges: [] }))} />);
    expect(document.querySelector(".as-hier__empty")?.textContent).toContain("Nothing on this level");
  });
});

describe("the hierarchy view's helpers", () => {
  it("takes a registry's person-shaped kinds for people", () => {
    expect(actorKindsOf(createRegistry())).toEqual(["actor"]);
    const custom = createRegistry({
      nodeKinds: { auditor: { label: "Auditor", fill: "#000000", accent: "#ffffff", text: "#ffffff", icon: "user", shape: "person" } },
    });
    expect(actorKindsOf(custom).sort()).toEqual(["actor", "auditor"]);
  });

  it("draws a line straight, bent with rounded corners, or bowed", () => {
    expect(hierarchyLinkPath({ points: [[10, 0], [10, 28]] })).toBe("M10,0 L10,28");
    const bent = hierarchyLinkPath({ points: [[0, 10], [20, 10], [20, 50], [40, 50]] });
    expect(bent.startsWith("M0,10 L12,10 Q20,10 20,18")).toBe(true);
    expect(bent.endsWith("L40,50")).toBe(true);
    expect(hierarchyLinkPath({ points: [[0, 0], [30, 10], [60, 0]], curve: true })).toBe("M0,0 Q30,10 60,0");
    expect(hierarchyLinkPath({ points: [[0, 0]] })).toBe("");
  });

  it("wraps a name onto the lines its cell is tall enough for, keeping one for a description", () => {
    // A plain cell (56 high) holds two lines of name, or one and a line of description.
    expect(hierarchyCellLines(56, false, "Check if extra insurance is necessary", "", 200).name).toBe(2);
    expect(hierarchyCellLines(56, false, "Check if extra insurance is necessary", "Ask the carrier", 200)).toEqual({ name: 1, desc: 1 });
    // A cell grown tall gives the name its lines and the description what the name leaves.
    const tall = hierarchyCellLines(250, true, "Assign a carrier and prepare paperwork", "Pick the cheapest quote and print the forms", 120);
    expect(tall.name).toBeGreaterThan(5);
    expect(tall.desc).toBeGreaterThan(3);
    expect(hierarchyCellLines(250, true, "A very long name ".repeat(20), "d", 120).desc).toBeGreaterThanOrEqual(1);
    // Never less than a line, however little room there is.
    expect(hierarchyCellLines(10, false, "x", "", 50)).toEqual({ name: 1, desc: 0 });
  });

  it("puts what was left out into words, and nothing when nothing was", () => {
    expect(hierarchyLeftOut({ hidden: { notes: [], unconnected: [], folded: 0, edges: [], outside: [] } })).toBeNull();
    expect(hierarchyLeftOut({ hidden: { notes: ["n"], unconnected: ["a", "b"], folded: 12, edges: ["e"], outside: [] } })).toBe(
      "12 folded away · 2 not connected · 1 note · 1 line",
    );
  });
});

describe("building a hierarchy from nothing, and the rest of what the view edits", () => {
  const cell = (name: string) => [...document.querySelectorAll(".as-hier__cell")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;
  const studio = (value: DiagramTemplate) => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={value} welcome={false} defaultView="hierarchy" onChange={onChange} />);
    onChange.mockClear();
    return { handle, onChange, doc: () => handle.current!.getTemplate() };
  };
  const pointer = () => act(() => void fireEvent.pointerMove(document.querySelector(".as-root")!));
  const typeName = (name: string) => {
    const field = screen.getByRole("textbox", { name: "Name" });
    act(() => void fireEvent.change(field, { target: { value: name } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
  };
  const EMPTY = validateTemplate({ version: 1, nodes: [], edges: [] });
  /** A gateway over a row of three, left to right. */
  const ROW = validateTemplate({
    version: 1,
    nodes: [node("gw", "Gateway", "service", { x: 0, y: 120 }), node("a", "A", "service", { x: 300, y: 0 }), node("b", "B", "service", { x: 300, y: 120 }), node("c", "C", "service", { x: 300, y: 240 })],
    edges: [edge("gw", "a"), edge("gw", "b"), edge("gw", "c")],
  });
  /** The paste event ⌘V fires, with what the system clipboard held. */
  const paste = (text: string) =>
    act(() => void fireEvent.paste(window, { clipboardData: { getData: (type: string) => (type === "text/plain" ? text : "") } }));
  const nameNext = (name: string) => {
    const field = screen.getByRole("textbox", { name: /^Name of the next box/ });
    act(() => void fireEvent.change(field, { target: { value: name } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
  };

  it("draws an empty level's first box ready to press, and puts it in the document only when pressed", () => {
    const { doc, onChange } = studio(EMPTY);
    const first = screen.getByRole("button", { name: "Add the first box on this level" });
    expect(doc().nodes).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    press(first);
    expect(doc().nodes).toHaveLength(1);
    typeName("Storefront");
    expect(cells()).toEqual(["Storefront"]);
    // And then build on from it: a second box beside the first, at the top.
    act(() => void fireEvent.mouseEnter(flowNode("Storefront")));
    press(screen.getByRole("button", { name: /Add a box beside Storefront, on its right/ }));
    typeName("Back office");
    expect(cells().sort()).toEqual(["Back office", "Storefront"]);
  });

  it("starts a box's inside from its inspector: an empty level, and its first box inside the box", () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    press(screen.getByRole("button", { name: "Start inside" }));
    press(screen.getByRole("button", { name: "Add the first box on this level" }));
    const inside = doc().nodes.filter((n) => n.parentId === "store");
    expect(inside).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
  });

  it("picks a line with a press on it, and Delete takes the line out", () => {
    const { doc } = studio(LAYERS);
    const line = document.querySelector('.as-hier__spot[data-edge="api>store"] .as-hier__spothit')!;
    press(line);
    expect(document.querySelector(".as-hier__link--selected")).not.toBeNull();
    pointer();
    key("Delete");
    expect(doc().edges.some((e) => e.id === "api>store")).toBe(false);
    expect(doc().nodes.some((n) => n.id === "store")).toBe(true);
  });

  it("duplicates the picked box beside it with ⌘D, copies it with ⌘C and pastes it under another with ⌘V", () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    pointer();
    const before = doc().nodes.length;
    act(() => void fireEvent.keyDown(window, { key: "d", metaKey: true }));
    expect(doc().nodes).toHaveLength(before + 1);
    const copy = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(copy).toMatchObject({ label: "Store", kind: "database" });
    expect(doc().edges.some((e) => e.source === "api" && e.target === copy.id)).toBe(true);
    act(() => void fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" }));

    press(cell("Web App"));
    act(() => void fireEvent.keyDown(window, { key: "c", metaKey: true }));
    press(cell("Store"));
    const seen = doc().nodes.map((n) => n.id);
    // ⌘V leaves its default be, and the paste event it fires pastes — here
    // from the editor's own copy, the system clipboard having nothing.
    act(() => void fireEvent.keyDown(window, { key: "v", metaKey: true }));
    expect(doc().nodes).toHaveLength(seen.length);
    paste("");
    const pasted = doc().nodes.find((n) => !seen.includes(n.id))!;
    expect(pasted).toMatchObject({ label: "Web App", kind: "client" });
    expect(doc().edges.some((e) => e.source === "store" && e.target === pasted.id)).toBe(true);
  });

  it("pastes with ⌘V alone where no paste event comes, as Safari sends none outside a field", async () => {
    const { doc } = studio(LAYERS);
    press(cell("Web App"));
    pointer();
    act(() => void fireEvent.keyDown(window, { key: "c", metaKey: true }));
    press(cell("Store"));
    const seen = doc().nodes.map((n) => n.id);
    act(() => void fireEvent.keyDown(window, { key: "v", metaKey: true }));
    await waitFor(() => expect(doc().nodes).toHaveLength(seen.length + 1));
    const pasted = doc().nodes.find((n) => !seen.includes(n.id))!;
    expect(doc().edges.some((e) => e.source === "store" && e.target === pasted.id)).toBe(true);
  });

  it("pastes text as an outline under the picked box: a box a line, each under the line it is indented under", () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    pointer();
    paste("- Orders\n  - Lines\n  - Refunds\n- Customers");
    const id = (label: string) => doc().nodes.find((n) => n.label === label)?.id;
    const from = (label: string) => doc().edges.filter((e) => e.target === id(label)).map((e) => e.source);
    expect(from("Orders")).toEqual(["store"]);
    expect(from("Customers")).toEqual(["store"]);
    expect(from("Lines")).toEqual([id("Orders")]);
    expect(from("Refunds")).toEqual([id("Orders")]);
    expect(cells()).toEqual(expect.arrayContaining(["Orders", "Lines", "Refunds", "Customers"]));
    // One line: one box, named by it — at the top, with nothing picked.
    act(() => void fireEvent.click(document.querySelector(".react-flow__pane")!));
    paste("Audit log");
    expect(id("Audit log")).toBeDefined();
    expect(from("Audit log")).toEqual([]);
    expect(cells()).toContain("Audit log");
  });

  it("shares its clipboard with the diagram: a box copied in the hierarchy pastes on the canvas", async () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    pointer();
    act(() => void fireEvent.keyDown(window, { key: "c", metaKey: true }));
    press(screen.getByRole("button", { name: "Hierarchy" }));
    expect(canvas()).toBeNull();
    const seen = doc().nodes.map((n) => n.id);
    await act(async () => void fireEvent.keyDown(window, { key: "v", metaKey: true }));
    await waitFor(() => expect(doc().nodes).toHaveLength(seen.length + 1));
    expect(doc().nodes.find((n) => !seen.includes(n.id))).toMatchObject({ label: "Store", kind: "database" });
  });

  it("types an outline: Enter on a box just named waits for the next beside it, made only when it is named", () => {
    const { doc } = studio(EMPTY);
    press(screen.getByRole("button", { name: "Add the first box on this level" }));
    typeName("Shop");
    // Not a box yet: a name field where it would stand.
    const next = () => screen.queryByRole("textbox", { name: /^Name of the next box/ });
    expect(next()?.getAttribute("aria-label")).toBe("Name of the next box, beside Shop");
    expect(doc().nodes).toHaveLength(1);
    nameNext("Cart");
    expect(doc().nodes.map((n) => n.label)).toEqual(["Shop", "Cart"]);
    expect(doc().edges).toEqual([]);
    // Tab: a level in, under the box it was beside.
    act(() => void fireEvent.keyDown(next()!, { key: "Tab" }));
    expect(next()?.getAttribute("aria-label")).toBe("Name of the next box, under Cart");
    nameNext("Line items");
    const items = doc().nodes.find((n) => n.label === "Line items")!;
    expect(doc().edges.map((e) => [e.source, e.target])).toEqual([[doc().nodes.find((n) => n.label === "Cart")!.id, items.id]]);
    // ⇧Tab: back out, beside Cart; Escape, and nothing more is made.
    act(() => void fireEvent.keyDown(next()!, { key: "Tab", shiftKey: true }));
    expect(next()?.getAttribute("aria-label")).toBe("Name of the next box, beside Cart");
    act(() => void fireEvent.keyDown(next()!, { key: "Escape" }));
    expect(next()).toBeNull();
    expect(doc().nodes).toHaveLength(3);
  });

  it("renaming a box that was there, Enter only names it; Enter with no name makes nothing", () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    pointer();
    key("Enter");
    typeName("Orders DB");
    expect(screen.queryByRole("textbox", { name: /^Name of the next box/ })).toBeNull();
    expect(doc().nodes.find((n) => n.id === "store")!.label).toBe("Orders DB");
    // A box just added: Enter opens the next; Enter on it empty closes it.
    const before = doc().nodes.length;
    act(() => void fireEvent.keyDown(window, { key: "ArrowRight", altKey: true }));
    typeName("Replica");
    const next = screen.getByRole("textbox", { name: /^Name of the next box/ });
    act(() => void fireEvent.keyDown(next, { key: "Enter" }));
    expect(screen.queryByRole("textbox", { name: /^Name of the next box/ })).toBeNull();
    expect(doc().nodes).toHaveLength(before + 1);
  });

  it("takes the picked box a level in with Tab, under the box before it, and out again with ⇧Tab", () => {
    const { doc, handle } = studio(ROW);
    press(cell("B"));
    pointer();
    const into = (id: string) => doc().edges.filter((e) => e.target === id).map((e) => e.source);
    // From a control, Tab is the focus moving on: the box stays.
    const toolbar = screen.getByRole("button", { name: "Hierarchy" });
    act(() => void fireEvent.keyDown(toolbar, { key: "Tab" }));
    expect(into("b")).toEqual(["gw"]);
    key("Tab");
    expect(into("b")).toEqual(["a"]);
    expect(handle.current!.getSelection().nodes).toEqual(["b"]);
    act(() => void fireEvent.keyDown(window, { key: "Tab", shiftKey: true }));
    expect(into("b")).toEqual(["gw"]);
    // Out once more from under a top box: a top box itself.
    act(() => void fireEvent.keyDown(window, { key: "Tab", shiftKey: true }));
    expect(into("b")).toEqual([]);
    expect(cells()).toContain("B");
  });

  it("picks several boxes with ⇧ and a press: grouped together from the inspector, or deleted together", () => {
    const first = studio(ROW);
    press(cell("A"));
    act(() => void fireEvent.click(cell("B"), { shiftKey: true }));
    expect(first.handle.current!.getSelection().nodes).toEqual(["a", "b"]);
    expect(document.querySelectorAll(".as-hier__cell--selected")).toHaveLength(2);
    press(screen.getByRole("button", { name: "Group them" }));
    const group = first.doc().nodes.find((n) => n.kind === "group")!;
    expect(first.doc().nodes.filter((n) => n.parentId === group.id).map((n) => n.id).sort()).toEqual(["a", "b"]);
    cleanup();

    const second = studio(ROW);
    press(cell("A"));
    act(() => void fireEvent.click(cell("C"), { metaKey: true }));
    // ⌘ and a press on one already picked lets it go again.
    act(() => void fireEvent.click(cell("B"), { metaKey: true }));
    act(() => void fireEvent.click(cell("B"), { metaKey: true }));
    expect(second.handle.current!.getSelection().nodes).toEqual(["a", "c"]);
    pointer();
    key("Delete");
    expect(second.doc().nodes.map((n) => n.id).sort()).toEqual(["b", "gw"]);
  });

  it("picks a line that stands for several connections, and Delete takes them all", () => {
    const twice = validateTemplate({
      version: 1,
      nodes: [node("a", "A"), node("b", "B")],
      edges: [{ id: "reads", source: "a", target: "b" }, { id: "writes", source: "a", target: "b" }],
    });
    const { doc, handle } = studio(twice);
    const spot = document.querySelector('.as-hier__spot[data-edge="reads"]')!;
    // No "+" on it: a box goes into one line at a time.
    expect(spot.querySelector(".as-hier__insert")).toBeNull();
    press(spot.querySelector(".as-hier__spothit")!);
    expect(handle.current!.getSelection().edges.sort()).toEqual(["reads", "writes"]);
    pointer();
    key("Delete");
    expect(doc().edges).toEqual([]);
  });

  it("offers Undo in the toast of an edit it can take back", () => {
    const { doc } = studio(LAYERS);
    press(cell("Store"));
    pointer();
    const before = doc().nodes.length;
    act(() => void fireEvent.keyDown(window, { key: "ArrowDown", altKey: true }));
    expect(doc().nodes).toHaveLength(before + 1);
    const toast = document.querySelector(".as-toast")!;
    expect(toast.textContent).not.toMatch(/to undo/);
    act(() => void fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" }));
    press(within(toast as HTMLElement).getByRole("button", { name: /^Undo: Added below/ }));
    expect(doc().nodes).toHaveLength(before);
    expect(document.querySelector(".as-toast")).toBeNull();
  });

  it("walks the hierarchy with the arrows: up to what leads in, down to what it leads to", () => {
    const { handle } = studio(LAYERS);
    press(cell("Public API"));
    pointer();
    key("ArrowDown");
    expect(handle.current!.getSelection().nodes).toEqual(["store"]);
    key("ArrowUp");
    expect(handle.current!.getSelection().nodes).toEqual(["api"]);
    key("ArrowUp");
    expect(handle.current!.getSelection().nodes).toEqual(["web"]);
  });

  it("opens its inspector small, expands it for every setting, and keeps the choice from box to box", () => {
    studio(LAYERS);
    const inspector = () => screen.getByRole("region", { name: "Selection inspector" });
    press(cell("Public API"));
    expect(within(inspector()).getByLabelText("Node label")).toBeTruthy();
    expect(within(inspector()).queryByRole("group", { name: "Background" })).toBeNull();
    // The optional actions wait in the full form.
    expect(within(inspector()).queryByRole("button", { name: "Add a user" })).toBeNull();
    press(within(inspector()).getByRole("button", { name: /^More:/ }));
    expect(within(inspector()).getByRole("group", { name: "Background" })).toBeTruthy();
    expect(within(inspector()).getByRole("button", { name: "Add a user" })).toBeTruthy();
    // Another box: still every setting.
    press(cell("Store"));
    expect(within(inspector()).getByRole("group", { name: "Background" })).toBeTruthy();
    press(within(inspector()).getByRole("button", { name: /^Less:/ }));
    press(cell("Public API"));
    expect(within(inspector()).queryByRole("group", { name: "Background" })).toBeNull();
  });

  it("adds someone who uses a box, named in place, and frames a row of siblings in a group, from the full inspector", () => {
    const people = studio(LAYERS);
    const inspector = () => screen.getByRole("region", { name: "Selection inspector" });
    press(cell("Store"));
    press(within(inspector()).getByRole("button", { name: /^More:/ }));
    press(within(inspector()).getByRole("button", { name: "Add a user" }));
    const person = people.doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(person.kind).toBe("actor");
    expect(people.doc().edges.some((e) => e.source === person.id && e.target === "store")).toBe(true);
    typeName("Warehouse clerk");
    expect(people.doc().nodes.find((n) => n.id === person.id)?.label).toBe("Warehouse clerk");
    cleanup();

    const { doc } = studio(FAN);
    press(screen.getByRole("button", { name: /Show what is under Service 1 — 30 more/ }));
    press(cell("Table 1.3"));
    if (within(inspector()).queryByRole("button", { name: /^More:/ })) press(within(inspector()).getByRole("button", { name: /^More:/ }));
    press(within(inspector()).getByRole("button", { name: "Group the row" }));
    const group = doc().nodes.find((n) => n.kind === "group")!;
    expect(doc().nodes.filter((n) => n.parentId === group.id).length).toBeGreaterThan(1);
  });
});
