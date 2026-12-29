// @vitest-environment jsdom
/** What the editor says of a diagram as it opens, and of an empty box the first time one is opened by accident. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArchitectureStudio, type ArchitectureStudioProps } from "./ArchitectureStudio";
import { arrangeOffer, wasAnswered } from "./arrange-offer";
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
