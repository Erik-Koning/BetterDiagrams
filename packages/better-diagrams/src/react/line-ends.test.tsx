/**
 * @vitest-environment jsdom
 *
 * Badges and words at a line's ends, and the context map, as somebody meets
 * them: set in the inspector, carried through a reversal and an undo, drawn
 * the same on the canvas, in a picture and in PowerPoint.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { buildDeck } from "../pptx/deck";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { createRegistry } from "./create-registry";
import { renderTemplateToSvg } from "./exporters";
import { clearWelcomeSuppression } from "./WelcomeModal";

const registry = createRegistry();
const doc = (partial: Record<string, unknown>): DiagramTemplate => validateTemplate({ version: 1, nodes: [], edges: [], ...partial });
const latest = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls.at(-1)![0] as DiagramTemplate;
const mount = (ui: React.ReactElement) =>
  render(ui, { container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }) });

const TWO = (edge: Record<string, unknown> = {}) =>
  doc({
    nodes: [
      { id: "a", label: "Alpha", kind: "service", x: 0, y: 0, w: 170, h: 76 },
      { id: "b", label: "Bravo", kind: "service", x: 520, y: 0, w: 170, h: 76 },
    ],
    edges: [{ id: "e", source: "a", target: "b", label: "Customer records", ...edge }],
  });
const S = { text: "S", shape: "circle", fill: "solid" } as const;

beforeEach(() => clearWelcomeSuppression());

async function openLine(container: HTMLElement) {
  await waitFor(() => expect(container.querySelector(".as-edge__hit")).toBeTruthy());
  fireEvent.click(container.querySelector(".as-edge__hit")!);
  return screen.findByRole("group", { name: "Badges" });
}

describe("the inspector", () => {
  it("puts a word in a shape at an end, and takes it off again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={TWO()} onChange={onChange} />);
    const badges = await openLine(container);

    await user.type(within(badges).getByLabelText("Badge text at the target end"), "ACL");
    await waitFor(() => expect(latest(onChange).edges[0]!.endBadge).toEqual({ text: "ACL" }));
    expect(container.querySelector(".as-edge__badgetext")).toHaveTextContent("ACL");

    fireEvent.click(within(badges).getByRole("checkbox", { name: /Solid/ }));
    await waitFor(() => expect(latest(onChange).edges[0]!.endBadge).toEqual({ text: "ACL", fill: "solid" }));
    fireEvent.click(within(badges).getByRole("checkbox", { name: /Solid/ }));
    await waitFor(() => expect(latest(onChange).edges[0]!.endBadge).toEqual({ text: "ACL" }));

    await user.clear(within(badges).getByLabelText("Badge text at the target end"));
    await waitFor(() => expect(latest(onChange).edges[0]).not.toHaveProperty("endBadge"));
  });

  it("turns badges and words round with the line", async () => {
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={TWO({ startBadge: S, endBadge: { text: "ACL" }, labelAlign: "end" })} onChange={onChange} />);
    await openLine(container);
    fireEvent.click(screen.getByRole("button", { name: "Reverse this connection" }));
    await waitFor(() => expect(latest(onChange).edges[0]).toMatchObject({ source: "b", target: "a", startBadge: { text: "ACL" }, endBadge: S, labelAlign: "start" }));
  });
});

describe("the Arrange menu", () => {
  const MAP = doc({
    nodes: ["hub", "src", "api"].map((id, i) => ({ id, label: id, kind: "service", x: i * 10, y: i * 10 })).concat({ id: "db", label: "db", kind: "database", x: 40, y: 40 }),
    edges: [["src", "hub"], ["hub", "api"], ["hub", "db"]].map(([source, target]) => ({ id: `${source}-${target}`, source, target })),
  });
  const at = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;

  it("arranges a context map, says what it is of, and goes round another box when asked", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={MAP} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("radio", { name: "Context map" }));
    await screen.findByText(/Arranged around “hub”/);
    let t = latest(onChange);
    expect(t.settings).toEqual({ arrange: "context-map" });
    expect(at(t, "src").x).toBeLessThan(at(t, "hub").x);
    expect(at(t, "api").x).toBeGreaterThan(at(t, "hub").x);
    expect(at(t, "db").y).toBeGreaterThan(at(t, "hub").y);

    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Around" }), "src");
    await screen.findByText(/Arranged around “src”/);
    t = latest(onChange);
    expect(t.settings).toEqual({ arrange: "context-map", contextMap: { hub: "src" } });
    expect(at(t, "hub").x).toBeGreaterThan(at(t, "src").x);

    await user.selectOptions(screen.getByRole("combobox", { name: "Around" }), "");
    await waitFor(() => expect(latest(onChange).settings).toEqual({ arrange: "context-map" }));
  });
});

describe("a picture", () => {
  const t = TWO({ startBadge: S, endBadge: { text: "ACL" }, labelAlign: "end", tech: "Bulk" });

  it("draws each badge and its word, and no arrowhead under them", () => {
    const svg = renderTemplateToSvg(t, registry);
    const plain = renderTemplateToSvg(TWO(), registry);
    expect(svg).toMatch(/>S<\/text>/);
    expect(svg).toMatch(/>ACL<\/text>/);
    expect(plain).not.toMatch(/>ACL<\/text>/);
    expect(svg).toMatch(/text-anchor="end"[^>]*>Customer records</);
  });

  it("explains the badges in the legend once they have a meaning", () => {
    const explained = { ...t, settings: { legend: { symbols: "show" as const, badges: { S: "Supplier" } } } };
    expect(renderTemplateToSvg(explained, registry)).toContain("Supplier");
  });

  it("has room for words at the end of the outermost line", () => {
    // The line comes into the top of the box on the right, and its words stand beside it.
    const wide = doc({
      nodes: [
        { id: "a", label: "Alpha", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "Bravo", kind: "service", x: 300, y: 300, w: 60, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", label: "Customer records", labelAlign: "end", start: { side: "right" }, end: { side: "top" } }],
    });
    const svg = renderTemplateToSvg(wide, registry);
    const width = Number(svg.match(/<svg[^>]* width="([\d.]+)"/)![1]);
    const without = Number(renderTemplateToSvg({ ...wide, edges: [{ ...wide.edges[0]!, label: "" }] }, registry).match(/<svg[^>]* width="([\d.]+)"/)![1]);
    expect(width).toBeGreaterThan(without + 40);
  });

  it("draws every shape", () => {
    const outlines = ["squircle", "circle", "oval", "square", "rectangle", "triangle"].map((shape) => renderTemplateToSvg(TWO({ endBadge: { text: "OK", shape } }), registry));
    expect(new Set(outlines).size).toBe(6);
    for (const svg of outlines) expect(svg).toMatch(/>OK<\/text>/);
  });

  it("is in PowerPoint as shapes that say the same", () => {
    const deck = buildDeck(t, registry, {}, { titleSlide: false });
    const text = new TextDecoder("latin1").decode(deck.bytes);
    expect(text).toMatch(/<a:t>ACL<\/a:t>/);
    expect(text).toMatch(/<a:t>S<\/a:t>/);
  });

  it("is a rounded rectangle and an oval of PowerPoint's own, and a ring has no dot beside it", () => {
    const ring = doc({
      nodes: [
        { id: "a", label: "Alpha", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "p", label: "", kind: "point", x: 520, y: 30, w: 16, h: 16 },
      ],
      edges: [{ id: "e", source: "a", target: "p", label: "Search", startBadge: { text: "OHS" }, endBadge: { shape: "circle" } }],
    });
    const slide = new TextDecoder("latin1").decode(buildDeck(ring, registry, {}, { titleSlide: false }).bytes);
    const shapes = [...slide.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map((m) => m[0]);
    const named = shapes.filter((s) => /<a:t>OHS<\/a:t>/.test(s) || /prst="(roundRect|ellipse)"/.test(s));
    expect(slide).not.toMatch(/<a:custGeom>/);
    expect(named.some((s) => s.includes('prst="roundRect"'))).toBe(true);
    const seen = shapes.filter((s) => s.includes('prst="ellipse"') && !/<\/a:prstGeom><a:noFill\/><a:ln><a:noFill\/>/.test(s));
    expect(seen).toHaveLength(1);
  });
});
