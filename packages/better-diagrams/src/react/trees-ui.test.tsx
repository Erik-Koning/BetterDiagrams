/**
 * @vitest-environment jsdom
 *
 * Mind maps and fishbones in the editor: started from the Insert menu, grown
 * from the keyboard, pasted as a list, folded, turned into each other. And as
 * Mermaid writes them.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { renderTemplateToMermaid } from "./exporters";
import { treesOf } from "../contract/trees";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: () => <textarea aria-label="Diagram JSON" />,
}));

const topic = (id: string, extra: object = {}) => ({ id, label: id, kind: "mind-topic", ...extra });
const branch = (source: string, target: string) => ({ id: `${source}>${target}`, source, target, relation: "mind-branch" });
const doc = (nodes: unknown[], edges: unknown[] = []) => validateTemplate({ version: 1, nodes, edges } as never) as DiagramTemplate;
const plan = (extra: object = {}) => doc([topic("Plan"), topic("Costs", extra), topic("Dates"), topic("Fees")], [branch("Plan", "Costs"), branch("Plan", "Dates"), branch("Costs", "Fees")]);
const example = (name: string) => validateTemplate(JSON.parse(readFileSync(resolve(process.cwd(), `../../templates/examples/methods/${name}.json`), "utf8")));

function mount(template: DiagramTemplate, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const { container } = render(<ArchitectureStudio defaultValue={template} onChange={onChange} {...props} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  const latest = () => onChange.mock.calls.at(-1)?.[0] as DiagramTemplate;
  return { container, node, latest, onChange };
}
/** Who is under whom, by name. */
const under = (t: DiagramTemplate) => {
  const name = new Map(t.nodes.map((n) => [n.id, n.label]));
  return Object.fromEntries(treesOf(t.nodes, t.edges).flatMap((tree) => [...tree.children].map(([id, kids]) => [name.get(id), kids.map((k) => name.get(k))])));
};

describe("in the editor", () => {
  it.each([["Mind map", "mind-topic", 5], ["Fishbone", "fish-cause", 7]])("starts a %s from the Insert menu", async (name, kind, count) => {
    const user = userEvent.setup();
    const studio = mount(doc([]));
    await user.click(screen.getAllByRole("button", { name: /^Insert/ })[0]!);
    await user.click((await screen.findAllByRole("menuitem", { name: new RegExp(`^${name}`) }))[0]!);
    await waitFor(() => expect(studio.latest()?.nodes.filter((n) => n.kind === kind)).toHaveLength(count));
    expect(treesOf(studio.latest().nodes, studio.latest().edges)).toHaveLength(1);
  });

  it("grows by typing: Tab for a topic under, Enter for the next", async () => {
    const user = userEvent.setup();
    const studio = mount(plan());
    await waitFor(() => expect(studio.node("Dates")).toBeTruthy());
    fireEvent.click(studio.node("Dates"));
    await waitFor(() => expect(studio.node("Dates").className).toContain("selected"));
    fireEvent.keyDown(studio.node("Dates"), { key: "Tab" });
    const field = async () =>
      waitFor(() => {
        const input = studio.container.querySelector<HTMLInputElement>(".react-flow__node input, .react-flow__node textarea");
        expect(input).toBeTruthy();
        return input!;
      });
    let input = await field();
    await user.clear(input);
    await user.type(input, "Spring{Enter}");
    await waitFor(() => expect(under(studio.latest()).Dates).toEqual(["Spring"]));
    const spring = studio.latest().nodes.find((n) => n.label === "Spring")!.id;
    fireEvent.keyDown(studio.node(spring), { key: "Enter" });
    input = await field();
    await user.clear(input);
    await user.type(input, "Autumn{Enter}");
    await waitFor(() => expect(under(studio.latest()).Dates).toEqual(["Spring", "Autumn"]));
  });

  it("folds a branch and shows how many are under it", async () => {
    const studio = mount(plan({ collapsed: true }));
    await waitFor(() => expect(studio.node("Costs")).toBeTruthy());
    expect(studio.node("Fees")).toBeNull();
    const chip = studio.node("Costs").querySelector<HTMLElement>("button[aria-expanded]")!;
    expect(chip.textContent).toContain("1");
    fireEvent.click(chip);
    await waitFor(() => expect(studio.node("Fees")).toBeTruthy());
  });

  it("turns into a fishbone from its menu, and the words stay", async () => {
    const user = userEvent.setup();
    const studio = mount(plan());
    await waitFor(() => expect(studio.node("Plan")).toBeTruthy());
    fireEvent.contextMenu(studio.node("Plan").querySelector(".as-node")!);
    await user.click(await screen.findByRole("menuitem", { name: /fishbone/i }));
    await waitFor(() => expect(studio.latest().nodes.map((n) => n.kind)).toEqual(Array(4).fill("fish-cause")));
    expect(under(studio.latest())).toEqual({ Plan: ["Costs", "Dates"], Costs: ["Fees"] });
  });

  it("a reader can't add to it", async () => {
    const studio = mount(plan(), { readOnly: true });
    await waitFor(() => expect(studio.node("Dates")).toBeTruthy());
    fireEvent.click(studio.node("Dates"));
    fireEvent.keyDown(studio.node("Dates"), { key: "Tab" });
    expect(studio.container.querySelector(".react-flow__node input")).toBeNull();
    expect(studio.onChange).not.toHaveBeenCalled();
  });

  it("a reader folds a branch for themselves, and the document stays as it is", async () => {
    const studio = mount(plan(), { readOnly: true });
    await waitFor(() => expect(studio.node("Fees")).toBeTruthy());
    fireEvent.click(studio.node("Costs").querySelector("button[aria-expanded]")!);
    await waitFor(() => expect(studio.node("Fees")).toBeNull());
    fireEvent.click(studio.node("Costs").querySelector("button[aria-expanded]")!);
    await waitFor(() => expect(studio.node("Fees")).toBeTruthy());
    expect(studio.onChange).not.toHaveBeenCalled();
  });
});

describe("in Mermaid", () => {
  it("a mind map is a mindmap, indented, with odd words in quotes and links as comments", () => {
    const text = renderTemplateToMermaid(
      doc([topic("Plan"), topic("a", { label: "Beds (cedar #2;)" }), topic("b", { label: "Water", description: "From the roof" }), topic("c", { label: 'The "big" one' })], [branch("Plan", "a"), branch("Plan", "b"), branch("a", "c"), { id: "l", source: "c", target: "b", label: "needs", relation: "mind-link" }]),
    );
    expect(text.split("\n")).toEqual(["mindmap", '  root(("Plan"))', '    t1["Beds (cedar no. 2;)"]', `      t2["The 'big' one"]`, "    Water", "  %% Water: From the roof", `  %% The "big" one -> Water: needs`, "  %% label of beds-cedar-no-2: Beds (cedar #35;2;)", '  %% label of the-big-one: The "big" one']);
  });

  it("a fishbone is an ishikawa, folded parts and all", () => {
    const lines = renderTemplateToMermaid(example("fishbone")).split("\n");
    expect(lines.slice(0, 4)).toEqual(["ishikawa-beta", "  Bread comes out dense", "    People", "      New baker each week"]);
    const folded = plan({ collapsed: true });
    expect(renderTemplateToMermaid(folded)).toContain("Fees");
  });

  it("a map with other boxes beside it stays a flowchart", () => {
    const text = renderTemplateToMermaid(doc([topic("Plan"), topic("Costs"), { id: "api", label: "API", kind: "service", x: 0, y: 400 }], [branch("Plan", "Costs")]));
    expect(text).toMatch(/^flowchart/);
    expect(text).toContain("Costs");
  });
});
