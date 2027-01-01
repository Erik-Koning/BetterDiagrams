// @vitest-environment jsdom
/** What the editor says of a diagram as it opens, and of an empty box the first time one is opened by accident. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArchitectureStudio, type ArchitectureStudioProps } from "./ArchitectureStudio";
import { arrangeOffer, openedOver, wasAnswered } from "./arrange-offer";
import { arrangeBest } from "../contract/arrange";
import { lintLayout } from "../contract/layout-lint";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

const box = (id: string, x: number, y: number, more: object = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...more });
/** Boxes in a pile, as a model that can't see them leaves them. */
const PILE = validateTemplate({
  version: 1,
  nodes: ["web", "api", "db", "mail", "jobs"].map((id, i) => box(id, i * 40, i * 25)),
  edges: [["web", "api"], ["api", "db"], ["api", "mail"], ["jobs", "db"]].map(([source, target]) => ({ id: `${source}-${target}`, source, target, label: "" })),
});
const TIDY = validateTemplate({ version: 1, nodes: [box("web", 0, 0), box("api", 320, 0)], edges: [{ id: "e", source: "web", target: "api", label: "" }] });

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const open = (doc: DiagramTemplate, props: Partial<ArchitectureStudioProps> = {}) => {
  const onChange = vi.fn();
  render(
    <div style={{ width: 1200, height: 800 }}>
      <ArchitectureStudio defaultValue={doc} onChange={onChange} {...props} />
    </div>,
  );
  return { onChange, latest: () => onChange.mock.calls.at(-1)?.[0] as DiagramTemplate };
};
const offer = () => screen.queryByText(/Arrange it\?/);
const settle = () => new Promise((done) => setTimeout(done, 750));

describe("the offer to arrange", () => {
  it("is for a picture whose names are covered, and no other", () => {
    expect(arrangeOffer(PILE, {})).toEqual({ piled: true, why: "Boxes and lines cover some names." });
    expect(arrangeOffer(TIDY, {})).toBeNull();
    // Lines over names alone: only where arranging can be counted on to clear them.
    const across = (extra: number) =>
      validateTemplate({
        version: 1,
        nodes: [...["a", "b", "c", "d", "e", "f"].map((id, i) => box(id, i * 220, 0)), ...Array.from({ length: extra }, (_, i) => box(`x${i}`, (i % 10) * 260, 400 + Math.floor(i / 10) * 160))],
        edges: [["a", "f"], ["b", "e"], ["a", "e"], ["b", "f"], ["a", "d"], ["c", "f"], ["b", "d"], ["c", "e"]].map(([source, target]) => ({ id: `${source}${target}`, source, target, label: "said", start: { side: "right" }, end: { side: "left" } })),
      });
    expect(arrangeOffer(across(0), {})).toEqual({ piled: false, why: "Lines cover some names." });
    expect(arrangeOffer(across(60), {})).toBeNull();
    // By date, a bar belongs where it is.
    expect(arrangeOffer({ ...PILE, settings: { arrange: "roadmap" } }, {})).toBeNull();
  });

  it("changes nothing until it is taken, and then in one undo step", async () => {
    const { latest, onChange } = open(PILE);
    await waitFor(() => expect(offer()).toBeTruthy(), { timeout: 3000 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(offer()!.parentElement!).getByRole("button", { name: "Arrange" }));
    await waitFor(() => expect(lintLayout(latest()).counts["box-overlap"] ?? 0).toBe(0));
    // Laid out, not a pile pulled apart.
    expect(lintLayout(latest()).score).toBeGreaterThanOrEqual(95);
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(latest().nodes.map((n) => [n.x, n.y])).toEqual(PILE.nodes.map((n) => [n.x, n.y])));
    // It was said once.
    expect(offer()).toBeNull();
    expect(wasAnswered(PILE)).toBe(false);
  });

  it("takes no for an answer: the same arrangement isn't asked about again, and another is", async () => {
    // A pile of its own: what is answered is remembered for as long as the page is.
    const mine = validateTemplate({ ...PILE, nodes: PILE.nodes.map((n) => ({ ...n, x: n.x + 7 })) });
    open(mine);
    await waitFor(() => expect(offer()).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Leave the arrangement as it is" }));
    cleanup();
    open(mine);
    await settle();
    expect(offer()).toBeNull();
    cleanup();
    open(validateTemplate({ ...mine, nodes: mine.nodes.map((n, i) => (i ? n : { ...n, x: n.x + 9 })) }));
    await waitFor(() => expect(offer()).toBeTruthy(), { timeout: 3000 });
  });

  it("isn't made to a reader, of a clean picture, or where Arrange is hidden", async () => {
    for (const [doc, props] of [[PILE, { readOnly: true }], [TIDY, {}], [PILE, { controls: { arrange: false } }]] as const) {
      open(doc, props as Partial<ArchitectureStudioProps>);
      await settle();
      expect(offer()).toBeNull();
      cleanup();
    }
  });
});

describe("the tip about F2", () => {
  const opened = async (id: string) => {
    fireEvent.doubleClick(document.querySelector(`[data-id="${id}"] .as-node`)!);
    await screen.findByRole("button", { name: "Exit focus" });
  };

  it("is told the first time a double-click opens an empty box, and not again", async () => {
    open(TIDY);
    await waitFor(() => expect(document.querySelector('[data-id="web"] .as-node')).toBeTruthy());
    await opened("web");
    expect(await screen.findByText(/press F2/)).toBeTruthy();
    cleanup();
    // Another diagram, the same browser.
    open(TIDY);
    await waitFor(() => expect(document.querySelector('[data-id="api"] .as-node')).toBeTruthy());
    await opened("api");
    expect(screen.queryByText(/press F2/)).toBeNull();
  });
});

describe("a trust boundary", () => {
  const model = (more: object = {}) =>
    validateTemplate({
      version: 1,
      nodes: [box("user", 0, 0, { kind: "dfd-entity" }), { ...box("office", 300, 0, { kind: "group", w: 400, h: 260 }), ...more }, box("pay", 40, 80, { kind: "dfd-process", parentId: "office" })],
      edges: [{ id: "e", source: "user", target: "pay", label: "Card" }],
    });
  const pick = async () => {
    const frame = await waitFor(() => {
      const found = document.querySelector('.react-flow__node[data-id="office"]');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(frame);
    return screen.findByRole("checkbox", { name: "Trust boundary" });
  };

  it("is a switch on a group of a threat model, which dresses it as one and takes that back", async () => {
    const user = userEvent.setup();
    const { latest } = open(model());
    await user.click(await pick());
    const office = () => latest().nodes.find((n) => n.id === "office")!;
    await waitFor(() => expect(office()).toMatchObject({ trustBoundary: true, color: "#fb7185", fill: false }));
    await user.click(screen.getByRole("checkbox", { name: "Trust boundary" }));
    await waitFor(() => expect(office().trustBoundary).toBeUndefined());
    expect([office().color, office().fill]).toEqual([undefined, undefined]);
  });

  it("leaves a group its own colour", async () => {
    const user = userEvent.setup();
    const { latest } = open(model({ color: "#22c55e" }));
    await user.click(await pick());
    await waitFor(() => expect(latest().nodes.find((n) => n.id === "office")).toMatchObject({ trustBoundary: true, color: "#22c55e" }));
    expect(latest().nodes.find((n) => n.id === "office")!.fill).toBeUndefined();
  });

  it("isn't offered where no check would read it", async () => {
    open(validateTemplate({ version: 1, nodes: [box("g", 0, 0, { kind: "group", w: 400, h: 260 }), box("a", 40, 80, { parentId: "g" })], edges: [] }));
    fireEvent.click(await waitFor(() => document.querySelector('.react-flow__node[data-id="g"]')!));
    expect(await screen.findByRole("checkbox", { name: "Fill" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Trust boundary" })).toBeNull();
  });
});

describe("the offer to fold", () => {
  /** Six groups of six, each box joined to two others in its group and each group to the next: more than can be read. */
  const CROWDED = validateTemplate({
    version: 1,
    nodes: Array.from({ length: 6 }, (_, g) => [
      { id: `g${g}`, label: `Group ${g}`, kind: "group", x: (g % 3) * 1100, y: Math.floor(g / 3) * 900, w: 960, h: 760 },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `g${g}n${i}`, label: `Box ${g}.${i}`, kind: "service", parentId: `g${g}`, x: 40 + (i % 3) * 300, y: 60 + Math.floor(i / 3) * 200, w: 170, h: 76 })),
    ]).flat(),
    edges: Array.from({ length: 6 }, (_, g) => [
      ...[1, 2].flatMap((k) => Array.from({ length: 6 }, (_, i) => ({ id: `i${g}-${i}-${k}`, source: `g${g}n${i}`, target: `g${g}n${(i + k) % 6}`, label: "" }))),
      ...Array.from({ length: 2 + g }, (_, k) => ({ id: `a${g}-${k}`, source: `g${g}n${k % 6}`, target: `g${(g + 1) % 6}n0`, label: "" })),
    ]).flat(),
  });
  const fold = () => screen.queryByText(/more than can be read at once\. Fold/);
  const press = (name: string) => fireEvent.click(within(fold()!.parentElement!).getByRole("button", { name }));
  const folded = (doc: DiagramTemplate) => doc.nodes.filter((n) => n.collapsed).map((n) => n.id);

  it("names the busiest group, folds it in one undo step, and goes on to the next until the level can be read", async () => {
    const { latest, onChange } = open(CROWDED);
    await waitFor(() => expect(fold()?.textContent).toContain("Fold “Group 5”?"), { timeout: 3000 });
    expect(onChange).not.toHaveBeenCalled();
    press("Fold");
    await waitFor(() => expect(folded(latest())).toEqual(["g5"]));
    fireEvent.click(screen.getByRole("button", { name: /^Undo: Folded “Group 5”/ }));
    await waitFor(() => expect(folded(latest())).toEqual([]));
    for (let i = 0; i < 6 && fold(); i++) {
      const before = folded(latest()).length;
      press("Fold");
      await waitFor(() => expect(folded(latest())).toHaveLength(before + 1));
      await settle();
    }
    expect(fold()).toBeNull();
    expect(folded(latest()).length).toBeLessThan(5);
    // What was folded left room: closing it up is what makes the names larger.
    const across = (doc: DiagramTemplate) => Math.max(...doc.nodes.filter((n) => !n.parentId).map((n) => n.x + (n.collapsed ? 180 : n.w))) - Math.min(...doc.nodes.filter((n) => !n.parentId).map((n) => n.x));
    const wide = across(latest());
    const gaps = () => screen.queryByText(/With the gaps closed/);
    fireEvent.click(within(gaps()!.parentElement!).getByRole("button", { name: "Arrange" }));
    await waitFor(() => expect(across(latest())).toBeLessThan(wide));
    expect(gaps()).toBeNull();
    // Opened again, one would lie over what has moved up: the next test.
    const shut = folded(latest());
    expect(shut).toEqual(["g3", "g4", "g5"]);
    expect(openedOver({ ...latest(), nodes: latest().nodes.map((n) => (n.id === shut[0] ? { ...n, collapsed: false } : n)) }, new Set(shut))).toMatchObject({ id: shut[0] });
  });

  it("offers room, once, for a group opened over what moved up while it was closed, and the group closed again needs none", async () => {
    // As the test before leaves it: three groups folded, and the gaps closed.
    const shut = ["g3", "g4", "g5"];
    const closed = arrangeBest(validateTemplate({ ...CROWDED, nodes: CROWDED.nodes.map((n) => (shut.includes(n.id) ? { ...n, collapsed: true } : n)) })).template;
    const { latest } = open(closed);
    const over = () => screen.queryByText(/opens over what is beside it/);
    const name = closed.nodes.find((n) => n.id === shut[0])!.label;
    const chevron = (to: string) => fireEvent.click(screen.getByRole("button", { name: `${to} ${name}` }));
    await settle();
    expect(over()).toBeNull();
    chevron("Expand");
    await waitFor(() => expect(over()?.textContent).toContain(`“${name}”`));
    chevron("Collapse");
    await waitFor(() => expect(over()).toBeNull());
    chevron("Expand");
    await waitFor(() => expect(over()).toBeTruthy());
    fireEvent.click(within(over()!.parentElement!).getByRole("button", { name: "Arrange" }));
    await waitFor(() => expect(over()).toBeNull());
    expect(openedOver(latest(), new Set(shut))).toBeNull();
    expect(folded(latest())).toEqual(shut.slice(1));
  });

  it("takes no for an answer, and stays in Checks", async () => {
    open(CROWDED);
    await waitFor(() => expect(fold()).toBeTruthy(), { timeout: 3000 });
    press("Leave this level as it is");
    expect(fold()).toBeNull();
    expect(wasAnswered(CROWDED, null)).toBe(true);
    cleanup();
    open(CROWDED);
    await settle();
    expect(fold()).toBeNull();
    expect(screen.getByRole("button", { name: /Checks/ }).textContent).toMatch(/[1-9]/);
  });

  it("isn't made to a viewer, who has no way to open it again, nor where the check is taken away", async () => {
    // One of its own: what is answered is remembered for as long as the page is.
    const mine = validateTemplate({ ...CROWDED, nodes: CROWDED.nodes.map((n) => ({ ...n, id: `v${n.id}`, parentId: n.parentId && `v${n.parentId}` })), edges: CROWDED.edges.map((e) => ({ ...e, source: `v${e.source}`, target: `v${e.target}` })) });
    open(mine, { readOnly: true });
    await settle();
    expect(fold()).toBeNull();
    cleanup();
    open(mine, { registry: { lintRules: { "crowded-level": null } } });
    await settle();
    expect(fold()).toBeNull();
  });
});
