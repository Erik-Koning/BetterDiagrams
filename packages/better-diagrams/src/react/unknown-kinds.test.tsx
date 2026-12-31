/**
 * @vitest-environment jsdom
 *
 * A document made with another editor's kinds: opened, edited and saved here
 * without losing one of them.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { createRegistry } from "./create-registry";
import { renderTemplateToSvg } from "./exporters";
import { documentOptions, kindDef, knowsKind, learnKinds, registryValidateOptions } from "./registry-types";
import { ownVocabulary, validateTemplate, type DiagramTemplate } from "../contract/schema";
import { validateTemplateReport } from "../contract/validation-report";

const FOREIGN = {
  version: 1,
  nodes: [
    { id: "robot", label: "Arm", kind: "robot-arm", icon: "gripper", x: 60, y: 60, w: 180, h: 80 },
    { id: "cell", label: "Cell", kind: "work-cell", outline: "solid", x: 320, y: 40, w: 320, h: 220 },
    { id: "inside", label: "Belt", kind: "service", parentId: "cell", x: 40, y: 60, w: 160, h: 70 },
    { id: "slip", label: "Orders", kind: "databse", x: 60, y: 300, w: 180, h: 80 },
  ],
  edges: [{ id: "e", source: "robot", target: "inside", label: "feeds" }],
} as unknown as DiagramTemplate;

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
}

describe("a registry", () => {
  it("draws a kind it doesn't have as a plain card with the kind's own name", () => {
    const registry = createRegistry();
    expect(kindDef(registry, "robot-arm")).toMatchObject({ label: "robot-arm", icon: "none" });
    expect(kindDef(registry, "robot-arm")).toBe(kindDef(registry, "robot-arm"));
    expect(kindDef(registry, "toString").label).toBe("toString");
    expect(knowsKind(registry, "robot-arm")).toBe(false);
    expect(knowsKind(registry, "service")).toBe(true);
  });

  it("learns a document's frames, and never offers them", () => {
    const registry = createRegistry();
    learnKinds(registry, ownVocabulary(FOREIGN));
    expect(registry.containerKinds).toContain("work-cell");
    expect(registry.kindOrder).not.toContain("work-cell");
    expect(knowsKind(registry, "work-cell")).toBe(false);
    expect(createRegistry().containerKinds).not.toContain("work-cell");
  });

  it("reads a document with its unknown words kept", () => {
    const doc = validateTemplate(FOREIGN, documentOptions(createRegistry()));
    expect(doc.nodes.map((n) => n.kind)).toEqual(["robot-arm", "work-cell", "service", "databse"]);
    expect(doc.nodes[0]!.icon).toBe("gripper");
    expect(doc.nodes[1]).toMatchObject({ outline: "solid" });
  });

  it("has them reported and replaced where a host checks a document with its registry", () => {
    const { template, issues } = validateTemplateReport(FOREIGN, registryValidateOptions(createRegistry()));
    expect(new Set(template.nodes.map((n) => n.kind))).toEqual(new Set(["service"]));
    expect(issues.filter((issue) => issue.code === "unknown-value").map((issue) => issue.message).join(" ")).toMatch(/databse/);
  });
});

describe("a picture", () => {
  it("draws an unknown frame as a frame, whoever hands over the registry", () => {
    const registry = createRegistry();
    const doc = validateTemplate(FOREIGN, documentOptions(registry));
    const learned = { ...createRegistry() };
    learnKinds(learned, ownVocabulary(FOREIGN));
    expect(renderTemplateToSvg(doc, registry)).toBe(renderTemplateToSvg(doc, learned));
    // The one given is left as it was.
    expect(registry.containerKinds).not.toContain("work-cell");
  });
});

describe("the editor", () => {
  it("keeps unknown kinds through an edit, and draws an unknown frame around its boxes", async () => {
    let studio: StudioHandle | null = null;
    const changes: DiagramTemplate[] = [];
    const { container } = mount(<ArchitectureStudio defaultValue={FOREIGN} onChange={(t) => changes.push(t)} ref={(h) => void (studio = h)} />);
    await waitFor(() => expect(container.querySelector('.react-flow__node[data-id="robot"]')).toHaveTextContent(/robot-arm/i));
    // Inside the frame, not on a level of its own.
    expect(container.querySelector('.react-flow__node[data-id="inside"]')).toBeInTheDocument();
    studio!.update((doc) => ({ ...doc, nodes: doc.nodes.map((n) => (n.id === "inside" ? { ...n, label: "Conveyor" } : n)) }));
    await waitFor(() => expect(changes.length).toBeGreaterThan(0));
    const saved = changes.at(-1)!;
    const node = (id: string) => saved.nodes.find((n) => n.id === id);
    expect(node("robot")).toMatchObject({ kind: "robot-arm", icon: "gripper" });
    expect(node("cell")).toMatchObject({ kind: "work-cell", outline: "solid" });
    expect(node("inside")).toMatchObject({ kind: "service", parentId: "cell", label: "Conveyor" });
    expect(node("slip")).toMatchObject({ kind: "databse" });
  });

  it("lists them in Checks, and puts a misspelt one right", async () => {
    const user = userEvent.setup();
    const changes: DiagramTemplate[] = [];
    mount(<ArchitectureStudio defaultValue={FOREIGN} onChange={(t) => changes.push(t)} />);
    await user.click(screen.getByRole("button", { name: /^Checks/ }));
    await user.click(screen.getByRole("menuitem", { name: /Show all/ }));
    const panel = await screen.findByRole("region", { name: "Checks" });
    const list = within(panel).getByRole("list", { name: "Kind or icon this editor doesn't have" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent).join("\n")).toMatch(/"databse".*Did you mean "database"\?/);
    fireEvent.click(within(list).getByRole("button", { name: "Fix" }));
    await waitFor(() => expect(changes.at(-1)?.nodes.find((n) => n.id === "slip")).toMatchObject({ kind: "database" }));
    // The others are another editor's own: said, and left alone.
    expect(changes.at(-1)!.nodes.find((n) => n.id === "robot")!.kind).toBe("robot-arm");
  });
});
