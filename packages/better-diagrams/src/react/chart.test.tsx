/**
 * @vitest-environment jsdom
 *
 * Charts: in the editor (adding one, its columns, a value typed in the
 * inspector, the menu that turns a lane-drawn Wardley map into one) and in what
 * leaves it (pictures, Mermaid).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { createRegistry } from "./create-registry";
import { emitTemplate, type DrawCmd } from "./draw";
import { renderTemplateToC4Puml, renderTemplateToMermaid } from "./exporters";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: () => <textarea aria-label="Diagram JSON" />,
}));

const registry = createRegistry();
const doc = (nodes: unknown[], edges: unknown[] = []) => validateTemplate({ version: 1, nodes, edges } as never) as DiagramTemplate;
const example = (name: string) => validateTemplate(JSON.parse(readFileSync(resolve(process.cwd(), `../../templates/examples/methods/${name}.json`), "utf8")));
const chart = (axes: unknown, label = "Chart") => ({ id: "c", kind: "chart", label, axes });
const on = (id: string, x: unknown, y: unknown, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "chart-point", parentId: "c", at: { x, y }, ...extra });

function mount(template: DiagramTemplate, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const { container } = render(<ArchitectureStudio defaultValue={template} onChange={onChange} {...props} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  const latest = () => onChange.mock.calls.at(-1)![0] as DiagramTemplate;
  return { container, node, latest, onChange };
}
const bands = (t: DiagramTemplate, which: "x" | "y" = "x") => t.nodes.find((n) => n.id === "c")!.axes![which].bands!.map((b) => b.name);

describe("in the editor", () => {
  it("starts each of the four from the Insert menu", async () => {
    const user = userEvent.setup();
    const studio = mount(doc([]));
    for (const [name, use] of [["Quadrant", "quadrant"], ["Wardley map", "wardley"], ["Journey map", "journey"], ["Service blueprint", "blueprint"]]) {
      await user.click(screen.getAllByRole("button", { name: /^Insert/ })[0]!);
      await user.click(await screen.findByRole("menuitem", { name: new RegExp(`^${name}`) }));
      await waitFor(() => expect(studio.latest().nodes.map((n) => n.axes?.use)).toContain(use));
    }
  });

  it("draws its axes, says itself to a screen reader, and adds a column with its button", async () => {
    const user = userEvent.setup();
    const studio = mount(doc([chart({ x: { bands: ["One", "Two"] }, y: { bands: ["Top", "Foot"] } }), on("a", "Two", "Foot", { kind: "chart-note" })]));
    await waitFor(() => expect(studio.node("c")).toBeTruthy());
    const frame = studio.node("c");
    for (const name of ["One", "Two", "Top", "Foot"]) expect(within(frame).getAllByText(name).length).toBeGreaterThan(0);
    await user.click(within(frame).getByRole("button", { name: /Add a column/ }));
    await waitFor(() => expect(bands(studio.latest())).toHaveLength(3));
    expect(studio.latest().nodes.find((n) => n.id === "a")!.at).toEqual({ x: "Two", y: "Foot" });
  });

  it("a note on a chart is renamed by a double-click, and has no level to open", async () => {
    const user = userEvent.setup();
    const studio = mount(doc([chart({ x: { bands: ["One"] }, y: { bands: ["Top"] } }), on("a", "One", "Top", { kind: "chart-note" })]));
    await waitFor(() => expect(studio.node("a")).toBeTruthy());
    fireEvent.doubleClick(studio.node("a").querySelector(".as-node")!);
    const field = await waitFor(() => {
      const input = studio.node("a").querySelector<HTMLInputElement>("input, textarea");
      expect(input).toBeTruthy();
      return input!;
    });
    await user.clear(field);
    await user.type(field, "Books a seat{Enter}");
    await waitFor(() => expect(studio.latest().nodes.find((n) => n.id === "a")!.label).toBe("Books a seat"));
    expect(studio.node("c")).toBeTruthy();
  });

  it("offers a lane of a lane-drawn Wardley map the chart", async () => {
    const user = userEvent.setup();
    const lane = (id: string, label: string, x: number) => ({ id, label, kind: "lane", x, y: 0, w: 220, h: 500 });
    const studio = mount(
      doc([lane("s1", "Genesis", 0), lane("s2", "Custom built", 220), lane("s3", "Product (+rental)", 440), lane("s4", "Commodity (+utility)", 660), { id: "p", label: "Power", kind: "wardley-component", parentId: "s4", x: 90, y: 400 }]),
    );
    await waitFor(() => expect(studio.node("s1")).toBeTruthy());
    fireEvent.contextMenu(studio.node("s1").querySelector(".as-group")!);
    await user.click(await screen.findByRole("menuitem", { name: /Turn into a chart/ }));
    await waitFor(() => expect(studio.latest().nodes.map((n) => n.kind)).toEqual(["chart", "wardley-component"]));
  });

  it("a reader sees the chart and no way to change it", async () => {
    const studio = mount(doc([chart("journey")]), { readOnly: true });
    await waitFor(() => expect(studio.node("c")).toBeTruthy());
    expect(within(studio.node("c")).queryByRole("button", { name: /Add a/ })).toBeNull();
  });
});

describe("in a picture", () => {
  const words = (t: DiagramTemplate) => (emitTemplate(t, registry).cmds as DrawCmd[]).flatMap((c) => (c.op === "text" ? [c.text] : []));

  it("has the axes' words, the names of columns and rows, the corners and the named lines", () => {
    expect(words(example("quadrant"))).toEqual(expect.arrayContaining(["Effort", "Value", "Low", "High", "Do first", "Plan", "Fill in", "Leave"]));
    expect(words(example("service-blueprint"))).toEqual(expect.arrayContaining(["Drop off", "Evidence", "Support", "Line of visibility"]));
    expect(words(example("wardley-map"))).toEqual(expect.arrayContaining(["Genesis", "Commodity (+utility)", "Evolution"]));
  });
});

describe("in Mermaid and PlantUML", () => {
  it("a quadrant is a quadrantChart, its corners in Mermaid's order and its values from 0 to 1", () => {
    const text = renderTemplateToMermaid(doc([chart({ use: "quadrant", x: { label: "Cost", from: "Low", to: "High", min: 0, max: 200 }, quadrants: ["TL", "TR", "BL", "BR"] }, "Bets"), on("a", 50, 0.75), on('Say "hi": now', 200, 0), on("title", 0, 1)]));
    expect(text.split("\n").map((l) => l.trim())).toEqual([
      "quadrantChart",
      "title Bets",
      "x-axis Low cost --> High cost",
      "y-axis Low --> High",
      "quadrant-1 TR",
      "quadrant-2 TL",
      "quadrant-3 BL",
      "quadrant-4 BR",
      "a: [0.25, 0.75]",
      `"Say 'hi': now": [1, 0]`,
      '"title": [0, 1]',
      // The scale it was given, and a name's own quotes, for reading it back.
      expect.stringMatching(/^%% axes of chart: #123;"use":"quadrant",.*"max":200/),
      "%% at of a: x=50; y=0.75",
      '%% label of say-hi-now: Say "hi": now',
      "%% at of say-hi-now: x=200; y=0",
    ]);
  });

  it("a journey is a journey: each stage a section, scored by the feeling, the rest in comments", () => {
    const text = renderTemplateToMermaid(example("journey-map"));
    expect(text).toMatch(/^journey\n {4}title Borrowing a first e-book from the library/);
    expect(text).toContain("    section Join\n      Types in a card number: 2\n      Asks for a new PIN: 2\n");
    expect(text).toContain("%% Feeling: Annoyed");
    expect(text).toContain("%% Ideas: Sign in with a link by email");
  });

  it("a Wardley map is a wardley map: visibility first, the stages where they end, what moves as a move", () => {
    const text = renderTemplateToMermaid(example("wardley-map"));
    expect(text).toMatch(/^wardley-beta\n/);
    expect(text).toContain('evolution Genesis@0.175 -> Custom built@0.4 -> "Product (+rental)"@0.7 -> "Commodity (+utility)"@1.0');
    expect(text).toContain("anchor Public [0.94, 0.62]");
    expect(text).toContain("Cup of tea -> Hot water");
    expect(text).toContain("evolve Kettle 0.57");
    expect(text.replace(/%%.*/g, "")).not.toContain("Electric kettle");
    expect(text).toContain("%% label of kettle-next: Electric kettle");
  });

  it("any other chart is a flowchart, a subgraph to a row; and so is a quadrant beside something else", () => {
    const text = renderTemplateToMermaid(example("service-blueprint"));
    expect(text).toMatch(/^flowchart/);
    expect(text).toContain('["Back of stage"]');
    expect(text).toContain('checks["Pharmacist checks it against the record<br/><small>Step: Check</small>"]');
    const both = renderTemplateToMermaid(doc([chart("quadrant"), on("a", 0.5, 0.5), { id: "s", label: "S", kind: "service" }]));
    expect(both).toMatch(/^flowchart/);
    expect(renderTemplateToC4Puml(example("quadrant"))).toContain('"What to build next"');
  });
});
