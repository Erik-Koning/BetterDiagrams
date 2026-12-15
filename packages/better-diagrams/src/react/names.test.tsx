/**
 * @vitest-environment jsdom
 *
 * The View menu's settings for names: "Show assignees" (`settings.assignees`)
 * and "Fit boxes to names" (`settings.nodeLabels`) — each a document edit for
 * an editor, the first a view of its own for a read-only reader — and what
 * the picture exports make of them.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { scopedView } from "../contract/scope";
import { createRegistry } from "./create-registry";
import { renderTemplateToSvg } from "./exporters";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: ({ value, ariaLabel }: { value: string; ariaLabel?: string }) => (
    <textarea aria-label={ariaLabel ?? "Diagram JSON"} value={value} readOnly />
  ),
}));

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const task = (id: string, label: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, label, kind: "task", icon: "none", description: "", parentId: null, x, y: 0, w: 200, h: 84, ...extra,
});
const plan = (settings?: Record<string, unknown>): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [task("a", "Write the RFC", 0, { assignees: ["Ana"] }), task("b", "Schema migration and backfill", 300, { assignees: ["Ravi"] })],
    edges: [{ id: "ab", source: "a", target: "b" }],
    ...(settings ? { settings } : {}),
  });
const latest = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls.at(-1)![0] as DiagramTemplate;
const openView = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: /^View/ }));

beforeEach(() => clearWelcomeSuppression());

describe("Show assignees", () => {
  it("takes the names off every card as one undoable edit, and puts them back", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={plan()} onChange={onChange} welcome={false} />);
    await waitFor(() => expect(container.querySelectorAll(".as-node__assignees")).toHaveLength(2));

    await openView(user);
    const toggle = screen.getByRole("checkbox", { name: "Show assignees" });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(container.querySelectorAll(".as-node__assignees")).toHaveLength(0);
    expect(latest(onChange).settings).toEqual({ assignees: "hide" });
    // Still offered while hidden, so there is a way back.
    expect(screen.getByRole("checkbox", { name: "Show assignees" })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(container.querySelectorAll(".as-node__assignees")).toHaveLength(2));
  });

  it("is a reader's own view when the diagram can't be edited", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={plan()} onChange={onChange} readOnly welcome={false} />);
    await waitFor(() => expect(container.querySelectorAll(".as-node__assignees")).toHaveLength(2));
    await openView(user);
    await user.click(screen.getByRole("checkbox", { name: "Show assignees" }));
    expect(container.querySelectorAll(".as-node__assignees")).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("isn't offered on a diagram nobody is assigned in", async () => {
    const user = userEvent.setup();
    mount(<ArchitectureStudio defaultValue={validateTemplate({ version: 1, nodes: [task("a", "A", 0)], edges: [] })} welcome={false} />);
    await openView(user);
    expect(screen.queryByRole("checkbox", { name: "Show assignees" })).toBeNull();
  });
});

describe("Fit boxes to names", () => {
  it("is on by default; off keeps the sizes; back on grows what cuts its name off", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const kept = plan({ nodeLabels: "truncate" });
    expect(kept.nodes.find((n) => n.id === "b")!.w).toBe(200);
    mount(<ArchitectureStudio defaultValue={kept} onChange={onChange} welcome={false} />);

    await openView(user);
    const toggle = screen.getByRole("checkbox", { name: "Fit boxes to names" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    const grown = latest(onChange);
    expect(grown.settings).toBeUndefined();
    expect(grown.nodes.find((n) => n.id === "b")!.w).toBeGreaterThan(200);

    await user.click(screen.getByRole("checkbox", { name: "Fit boxes to names" }));
    const off = latest(onChange);
    expect(off.settings).toEqual({ nodeLabels: "truncate" });
    // Off keeps the sizes boxes have now: nothing shrinks back.
    expect(off.nodes.find((n) => n.id === "b")!.w).toBe(grown.nodes.find((n) => n.id === "b")!.w);
  });

  it("isn't offered to a reader who can't edit", async () => {
    const user = userEvent.setup();
    mount(<ArchitectureStudio defaultValue={plan()} readOnly welcome={false} />);
    await openView(user);
    expect(screen.queryByRole("checkbox", { name: "Fit boxes to names" })).toBeNull();
  });

  it("grows a box renamed longer, and moves along what it grows into", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const doc = plan();
    mount(<ArchitectureStudio defaultValue={doc} onChange={onChange} welcome={false} />);
    await user.click(screen.getByText("Write the RFC"));
    const name = await screen.findByLabelText("Node label");
    await user.clear(name);
    await user.type(name, "Write the request for comments and circulate it");
    await user.tab();
    await waitFor(() => expect(latest(onChange).nodes.find((n) => n.id === "a")!.w).toBeGreaterThan(200));
    const after = latest(onChange);
    const grew = after.nodes.find((n) => n.id === "a")!.w - 200;
    expect(after.nodes.find((n) => n.id === "b")!.x).toBe(doc.nodes.find((n) => n.id === "b")!.x + grew);
    // Forty-six keystrokes into the whole studio: past the default 5s on a busy CI runner.
  }, 15_000);
});

describe("in the picture exports", () => {
  const registry = createRegistry();

  it("draws no name tabs when the document hides them — on a drilled level too", () => {
    const shown = renderTemplateToSvg(plan(), registry);
    expect(shown).toContain(">Ravi</text>");
    // Only the People legend's row is left.
    const count = (svg: string) => svg.split(">Ravi</text>").length - 1;
    const hidden = plan({ assignees: "hide" });
    expect(count(renderTemplateToSvg(hidden, registry))).toBe(count(shown) - 1);

    const nested = validateTemplate({
      ...hidden,
      nodes: [{ ...hidden.nodes[0]!, id: "phase", kind: "group", w: 600, h: 300, assignees: undefined }, { ...hidden.nodes[1]!, parentId: "phase", x: 20, y: 60 }],
      edges: [],
    });
    const level = scopedView(nested, "phase", { containerKinds: registry.containerKinds });
    // A level's view has no settings of its own: the whole document's are read.
    expect(level.settings).toBeUndefined();
    const levelShown = renderTemplateToSvg(level, registry, {}, { wholeDocument: { ...nested, settings: undefined } });
    const levelHidden = renderTemplateToSvg(level, registry, {}, { wholeDocument: nested });
    expect(count(levelHidden)).toBe(count(levelShown) - 1);
  });
});
