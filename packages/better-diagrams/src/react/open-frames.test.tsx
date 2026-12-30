/**
 * @vitest-environment jsdom
 *
 * An element drawn open: in the editor (its menu, its key, its fold button,
 * the port on its edge) and in what leaves it (pictures, Mermaid, PlantUML).
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { createRegistry } from "./create-registry";
import { emitTemplate, type DrawCmd } from "./draw";
import { renderTemplateToC4Puml, renderTemplateToMermaid } from "./exporters";
import { kindDef } from "./registry-types";
import { OPENING_KINDS, frameKindOf } from "../contract/open-frames";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: () => <textarea aria-label="Diagram JSON" />,
}));

const registry = createRegistry();
const box = (id: string, kind: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, label: id, kind, x, y, w: 180, h: 80, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = []) => validateTemplate({ version: 1, nodes, edges } as never) as DiagramTemplate;
const servers = () =>
  doc(
    [box("Web", "uml-node", 0, 0), box("Data", "uml-node", 420, 0), box("orders", "uml-artifact", 30, 40, { parentId: "Data" }), box("Pump", "sysml-block", 420, 300)],
    [{ id: "e", source: "Web", target: "Data" }],
  );

function mount(template: DiagramTemplate) {
  const onChange = vi.fn();
  const { container } = render(<ArchitectureStudio defaultValue={template} onChange={onChange} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  const latest = () => onChange.mock.calls.at(-1)![0] as DiagramTemplate;
  return { container, node, latest, kind: (id: string) => latest().nodes.find((n) => n.id === id)!.kind };
}

describe("in the editor", () => {
  it("opens from the box's menu, and closes from the button in its title", async () => {
    const user = userEvent.setup();
    const studio = mount(servers());
    await waitFor(() => expect(studio.node("Data")).toBeTruthy());
    fireEvent.contextMenu(studio.node("Data").querySelector(".as-node")!);
    await user.click(await screen.findByRole("menuitem", { name: /Open in place/ }));
    await waitFor(() => expect(studio.kind("Data")).toBe("uml-node-frame"));
    const frame = studio.node("Data").querySelector<HTMLElement>(".as-group")!;
    expect(frame.classList.contains("as-group--own")).toBe(true);
    expect(frame.querySelector(".as-group__outline-body")).toBeTruthy();
    expect(studio.node("orders")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close Data" }));
    await waitFor(() => expect(studio.kind("Data")).toBe("uml-node"));
    expect(studio.latest().nodes.find((n) => n.id === "orders")!.parentId).toBe("Data");
  });

  it("offers a port on a block and none on an artifact", async () => {
    const user = userEvent.setup();
    const studio = mount(servers());
    await waitFor(() => expect(studio.node("Pump")).toBeTruthy());
    fireEvent.contextMenu(studio.node("Web").querySelector(".as-node")!);
    await screen.findByRole("menuitem", { name: /Open in place/ });
    expect(screen.queryByRole("menuitem", { name: "Port" })).toBeNull();
    await user.keyboard("{Escape}");
    fireEvent.contextMenu(studio.node("Pump").querySelector(".as-node")!);
    await user.click(await screen.findByRole("menuitem", { name: "Port" }));
    await waitFor(() => expect(studio.latest().nodes.find((n) => n.attached)).toMatchObject({ kind: "sysml-port", attached: { to: "Pump", side: "right" } }));
  });
});

describe("in the registry", () => {
  it("every frame is a container that says which kind it closes to", () => {
    for (const kind of OPENING_KINDS) {
      const def = kindDef(registry, frameKindOf(kind)!);
      expect(def.container).toBe(true);
      expect(def.frameOf).toBe(kind);
      expect(def.accent).toBe(kindDef(registry, kind).accent);
    }
  });
});

describe("in what leaves the editor", () => {
  const open = () =>
    doc(
      [
        box("app", "uml-node-frame", 0, 0, { w: 320, h: 240, label: "Application server" }),
        box("shop", "uml-artifact", 40, 90, { parentId: "app", label: "shop.jar" }),
        box("spare", "uml-node-frame", 420, 0, { w: 280, h: 180, label: "Standby" }),
      ],
      [{ id: "e", source: "shop", target: "spare", label: "HTTP" }],
    );
  type PathCmd = Extract<DrawCmd, { op: "path" }>;
  const own = (t: DiagramTemplate, id: string) => (emitTemplate(t, registry).cmds as DrawCmd[]).filter((c) => (c.tag as { id?: string } | undefined)?.id === `node:${id}`);

  it("a picture has its outline, solid, with the edges a cube has, and its name under the lid", () => {
    const cmds = own(open(), "app");
    const [body, edges] = cmds.filter((c): c is PathCmd => c.op === "path");
    expect(body!.dash).toBeUndefined();
    expect(body!.fillAlpha).toBeLessThan(0.2);
    expect(edges!.fill).toBeUndefined();
    const name = cmds.find((c): c is Extract<DrawCmd, { op: "text" }> => c.op === "text" && c.text === "Application server")!;
    expect(name.y).toBeGreaterThan(20);
  });

  it("an element's symbol is in the far corner, and «block» before a block's name", () => {
    const t = doc([box("p", "archimate-business-process-frame", 0, 0, { w: 300, h: 200 }), box("b", "sysml-block-frame", 400, 0, { w: 300, h: 200 })]);
    const icon = own(t, "p").find((c): c is PathCmd => c.op === "path" && !!c.transform)!;
    expect(icon.transform!.tx).toBeGreaterThan(260);
    expect(own(t, "b").some((c) => c.op === "text" && c.text === "«block»")).toBe(true);
  });

  it("Mermaid nests what is inside, and draws an empty one as a box", () => {
    const said = renderTemplateToMermaid(open());
    expect(said).toContain('subgraph app["Application server"]');
    expect(said).toMatch(/subgraph app.*\n\s+shop\[.*\n\s+end/);
    expect(said).not.toContain("subgraph spare");
    expect(said).toMatch(/spare\[/);
  });

  it("PlantUML deploys what is on a node", () => {
    const said = renderTemplateToC4Puml(open());
    expect(said).toContain("C4_Deployment.puml");
    expect(said).toContain('Deployment_Node(app, "Application server") {');
    expect(said).toMatch(/Container\(spare, "Standby"\)/);
  });

  it("junctions and ports have names in no text format, and still join their lines", () => {
    const t = doc(
      [box("ask", "archimate-process", 0, 0), { ...box("either", "archimate-or-junction", 240, 30), label: "" }, box("pay", "archimate-process", 360, 0)],
      [{ id: "1", source: "ask", target: "either", relation: "archimate-triggering" }, { id: "2", source: "either", target: "pay", relation: "archimate-triggering" }],
    );
    const said = renderTemplateToMermaid(t);
    expect(said).toContain('either((" "))');
    expect(said).toMatch(/either .*--> pay/);
  });
});
