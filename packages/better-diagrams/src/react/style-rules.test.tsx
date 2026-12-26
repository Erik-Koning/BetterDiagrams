/**
 * @vitest-environment jsdom
 *
 * Style rules on the canvas: a card, a frame and a line wear what the
 * document's `settings.styleRules` (and a host's `styleRules`) say; the
 * legend's Styles section counts and focuses; `settings.dataFields` puts the
 * document's own fields in the inspector, and changing one restyles the card.
 * And the picture exports draw the same look.
 */
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { createRegistry } from "./create-registry";
import { emitTemplate, LIGHT_EXPORT_PALETTE } from "./draw";
import { renderTemplateToSvg } from "./exporters";
import { validateStyleRules } from "../contract/style-rules";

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

const rfNode = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
const card = (container: HTMLElement, id: string) => rfNode(container, id).querySelector<HTMLElement>(".as-node")!;
const find = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id);

/** A small agent factory: two tasks an agent did, one a person has validated. */
const factory = (): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [
      { id: "phase", label: "Build", kind: "group", x: 0, y: 0, w: 700, h: 260, data: { phase: "active" } },
      { id: "api", label: "API", kind: "task", parentId: "phase", x: 30, y: 60, data: { agentValidated: true, status: "passed" } },
      { id: "ui", label: "UI", kind: "task", parentId: "phase", x: 330, y: 60, data: { status: "passed" } },
      { id: "svc", label: "Service", kind: "service", x: 900, y: 60 },
    ],
    edges: [
      { id: "api-ui", source: "api", target: "ui" },
      { id: "ui-svc", source: "ui", target: "svc" },
    ],
    settings: {
      dataFields: [{ key: "agentValidated", label: "Validated", type: "checkbox", kinds: ["task"] }],
      styleRules: [
        {
          id: "needs-review",
          label: "Needs review",
          kinds: ["task"],
          when: { field: "data.agentValidated", notEquals: true },
          style: { border: "amber", borderStyle: "dashed", borderWidth: 2, badge: "Needs review" },
        },
        {
          id: "validated",
          label: "Validated",
          kinds: ["task"],
          when: { field: "data.agentValidated", equals: true },
          style: { fill: "green", ring: "#16a34a", badge: "Validated", icon: "check" },
        },
        { id: "phase", kinds: ["group"], when: { field: "data.phase", equals: "active" }, style: { border: "sky", badge: "Active" } },
        {
          id: "unverified",
          label: "Unverified handoff",
          target: "edge",
          when: { not: { field: "source.data.agentValidated", equals: true } },
          style: { color: "#d97706", style: "dotted", width: 3, opacity: 0.8, animated: true },
        },
      ],
    },
  });

beforeEach(() => clearWelcomeSuppression());

describe("style rules on the canvas", () => {
  it("dresses each card in what its rules say — and only the cards they match", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={factory()} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "api")).toBeTruthy());

    const api = card(container, "api");
    expect(api.classList.contains("as-node--ruled")).toBe(true);
    expect(api.classList.contains("as-node--rule-fill")).toBe(true);
    expect(api.classList.contains("as-node--rule-ring")).toBe(true);
    expect(api.style.getPropertyValue("--as-rule-fill")).toBe("#16a34a");
    expect(api.style.getPropertyValue("--as-rule-ring")).toBe("#16a34a");
    expect(within(rfNode(container, "api")).getByText("Validated").classList.contains("as-node__rulebadge")).toBe(true);

    const ui = card(container, "ui");
    expect(ui.classList.contains("as-node--rule-border")).toBe(true);
    expect(ui.classList.contains("as-node--rule-dashed")).toBe(true);
    expect(ui.style.getPropertyValue("--as-rule-border")).toBe("#d97706");
    expect(ui.style.getPropertyValue("--as-rule-border-width")).toBe("2px");
    expect(within(rfNode(container, "ui")).getByText("Needs review")).toBeTruthy();

    // A service no rule names is left exactly as it was.
    const svc = card(container, "svc");
    expect(svc.classList.contains("as-node--ruled")).toBe(false);
    expect(rfNode(container, "svc").querySelector(".as-node__rulebadges")).toBeNull();
  });

  it("dresses a frame through its own variables, badge on the right", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={factory()} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "phase")).toBeTruthy());
    const frame = rfNode(container, "phase").querySelector<HTMLElement>(".as-group")!;
    expect(frame.classList.contains("as-group--ruled")).toBe(true);
    expect(frame.style.getPropertyValue("--as-group-ink")).toBe("#0284c7");
    expect(within(frame).getByText("Active")).toBeTruthy();
  });

  it("restyles a line: colour inline (over the palette class), dash, width, fade and flow", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={factory()} welcome={false} />);
    await waitFor(() => expect(container.querySelector('.react-flow__edge[data-id="ui-svc"] .as-edge__stroke')).toBeTruthy());
    const stroke = container.querySelector<SVGPathElement>('.react-flow__edge[data-id="ui-svc"] .as-edge__stroke')!;
    expect(stroke.style.stroke).toBe("rgb(217, 119, 6)");
    expect(stroke.getAttribute("stroke-dasharray")).toBe("2 4");
    expect(stroke.getAttribute("stroke-width")).toBe("3");
    expect(stroke.classList.contains("as-edge__stroke--rule-flow")).toBe(true);
    // From a validated task, the handoff is an ordinary line.
    const plain = container.querySelector<SVGPathElement>('.react-flow__edge[data-id="api-ui"] .as-edge__stroke')!;
    expect(plain.style.stroke).toBe("");
    expect(plain.classList.contains("as-edge__stroke--rule-flow")).toBe(false);
  });

  it("ticking a document field in the inspector restyles the card, the line and the counts", async () => {
    const ref = createRef<StudioHandle>();
    const { container } = mount(<ArchitectureStudio ref={ref} defaultValue={factory()} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "ui")).toBeTruthy());
    const legend = () => screen.getByRole("group", { name: "Styles" });
    expect(within(legend()).getByRole("button", { name: /Validated/ }).textContent).toContain("1");

    act(() => ref.current!.select({ nodes: ["ui"] }));
    const data = await screen.findByRole("group", { name: "Data" });
    expect(within(screen.getByRole("group", { name: "Style rules" })).getByText("Needs review")).toBeTruthy();
    fireEvent.click(within(data).getByLabelText("Validated"));

    await waitFor(() => expect(find(ref.current!.getTemplate(), "ui")?.data).toEqual({ status: "passed", agentValidated: true }));
    await waitFor(() => expect(card(container, "ui").classList.contains("as-node--rule-fill")).toBe(true));
    expect(card(container, "ui").classList.contains("as-node--rule-dashed")).toBe(false);
    expect(within(legend()).getByRole("button", { name: /Validated/ }).textContent).toContain("2");
    const stroke = container.querySelector<SVGPathElement>('.react-flow__edge[data-id="ui-svc"] .as-edge__stroke')!;
    expect(stroke.style.stroke).toBe("");

    // Unticked, the key leaves the bag: absent is "not validated".
    fireEvent.click(within(screen.getByRole("group", { name: "Data" })).getByLabelText("Validated"));
    await waitFor(() => expect(find(ref.current!.getTemplate(), "ui")?.data).toEqual({ status: "passed" }));
  });

  it("a multi-selection validates every selected task at once", async () => {
    const ref = createRef<StudioHandle>();
    const start = factory();
    const twoOpen = { ...start, nodes: start.nodes.map((n) => (n.id === "api" ? { ...n, data: { status: "passed" } } : n)) };
    const { container } = mount(<ArchitectureStudio ref={ref} defaultValue={twoOpen} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "api")).toBeTruthy());
    act(() => ref.current!.select({ nodes: ["api", "ui"] }));
    const data = await screen.findByRole("group", { name: "Data" });
    fireEvent.click(within(data).getByLabelText("Validated"));
    await waitFor(() => {
      const t = ref.current!.getTemplate();
      expect([find(t, "api")?.data?.agentValidated, find(t, "ui")?.data?.agentValidated]).toEqual([true, true]);
    });
    await waitFor(() => expect(card(container, "ui").classList.contains("as-node--rule-fill")).toBe(true));
    expect(card(container, "api").classList.contains("as-node--rule-fill")).toBe(true);
  });

  it("the legend's row focuses what its rule marks, and the highlight strip clears it", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={factory()} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "ui")).toBeTruthy());
    const row = within(screen.getByRole("group", { name: "Styles" })).getByRole("button", { name: /Validated/ });
    fireEvent.click(row);
    await waitFor(() => expect(card(container, "ui").classList.contains("as-node--dimmed")).toBe(true));
    expect(card(container, "api").classList.contains("as-node--dimmed")).toBe(false);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(row);
    await waitFor(() => expect(card(container, "ui").classList.contains("as-node--dimmed")).toBe(false));
  });

  it("a host's rules apply after the document's, and win", async () => {
    const hostRules = [{ id: "host", kinds: ["task"], style: { ring: "#7c3aed" } }];
    const { container } = mount(<ArchitectureStudio defaultValue={factory()} styleRules={hostRules} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "api")).toBeTruthy());
    expect(card(container, "api").style.getPropertyValue("--as-rule-ring")).toBe("#7c3aed");
    expect(card(container, "ui").style.getPropertyValue("--as-rule-ring")).toBe("#7c3aed");
  });

  it("a hostile document's style is text and checked values, never markup or CSS", async () => {
    const hostile = validateTemplate({
      version: 1,
      nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }],
      edges: [],
      settings: {
        styleRules: [
          {
            label: "<img src=x onerror=alert(1)>",
            style: { badge: "<script>alert(1)</script>", fill: "red; background:url(https://evil.example/x)", ring: "url(x)", border: "#dc2626" },
          },
        ],
      },
    });
    const { container } = mount(<ArchitectureStudio defaultValue={hostile} welcome={false} />);
    await waitFor(() => expect(rfNode(container, "a")).toBeTruthy());
    expect(container.querySelector("script, img[src='x']")).toBeNull();
    expect(container.innerHTML).not.toContain("evil.example");
    const a = card(container, "a");
    expect(a.style.getPropertyValue("--as-rule-fill")).toBe("");
    expect(a.style.getPropertyValue("--as-rule-ring")).toBe("");
    expect(a.style.getPropertyValue("--as-rule-border")).toBe("#dc2626");
    // The badge is drawn as the characters it is (24 at most).
    expect(within(rfNode(container, "a")).getByText("<script>alert(1)</script>".slice(0, 24))).toBeTruthy();
  });
});

describe("style rules in the picture exports", () => {
  const registry = createRegistry();

  it("draws the rule's wash, outline, ring and badges, and a STYLES key", () => {
    const svg = renderTemplateToSvg(factory(), registry, LIGHT_EXPORT_PALETTE);
    expect(svg).toContain(">Validated</text>");
    expect(svg).toContain(">Needs review</text>");
    expect(svg).toContain(">STYLES</text>");
    expect(svg).toContain(">Unverified handoff</text>");
    expect(svg).toContain('stroke="#16a34a"');
    expect(svg).toContain('stroke="#d97706"');
    expect(svg).toContain('fill="#16a34a"');
  });

  it("a line keeps its own look when no rule matches it", () => {
    const doc = factory();
    const cmds = emitTemplate(doc, registry).cmds;
    const ruled = cmds.filter((c) => c.tag?.id === "edge:ui-svc" && c.op === "path" && "stroke" in c && c.stroke === "#d97706");
    expect(ruled.length).toBeGreaterThan(0);
    const plain = cmds.filter((c) => c.tag?.id === "edge:api-ui" && c.op === "path" && "stroke" in c && c.stroke === "#d97706");
    expect(plain).toHaveLength(0);
  });

  it("host rules reach the picture too", () => {
    const svg = renderTemplateToSvg(factory(), registry, {}, { styleRules: validateStyleRules([{ style: { badge: "From host" } }]) });
    expect(svg).toContain(">From host</text>");
  });

  it("a drilled level of the HTML page wears the document's rules too", async () => {
    const { exportHtmlPage } = await import("./html-pipeline");
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "api", label: "API", kind: "service", x: 0, y: 0 },
        // Drill detail: drawn only on the API's own level.
        { id: "auth", label: "Auth module", kind: "service", parentId: "api", x: 0, y: 0, data: { agentValidated: true } },
      ],
      edges: [],
      settings: { styleRules: [{ label: "Validated", when: { field: "data.agentValidated", equals: true }, style: { badge: "Checked by Ana" } }] },
    });
    const page = await exportHtmlPage({ template: doc, registry, filename: "drill" }).blob.text();
    expect(page).toContain("Checked by Ana");
  });

  it("a drilled level judges its rules on the whole document, as the canvas does", async () => {
    const { exportHtmlPage } = await import("./html-pipeline");
    const { scopedView } = await import("../contract/scope");
    // A level's view drops the children's parent, the grandchildren and the
    // lines that leave it — each rule below reads one of those.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "plat", label: "Platform", kind: "service", x: 0, y: 0, data: { owner: "core" } },
        // Wide enough that its three badges draw whole, not shrunk to fit.
        { id: "api", label: "API", kind: "service", parentId: "plat", x: 0, y: 0, w: 380 },
        { id: "auth", label: "Auth", kind: "service", parentId: "api", x: 0, y: 0 },
        { id: "db", label: "DB", kind: "database", x: 600, y: 0 },
      ],
      edges: [{ id: "api-db", source: "api", target: "db" }],
      settings: {
        styleRules: [
          { label: "Core", when: { field: "parent.data.owner", equals: "core" }, style: { badge: "Core team" } },
          { label: "Has parts", when: { field: "$children", gte: 1 }, style: { badge: "Has parts" } },
          { label: "Talks out", when: { field: "$out", gte: 1 }, style: { badge: "Talks out" } },
        ],
      },
    });
    const level = scopedView(doc, "plat", { containerKinds: registry.containerKinds });
    const judgedOnView = renderTemplateToSvg(level, registry);
    expect(judgedOnView).not.toContain(">Core team</text>");
    const judgedOnDoc = renderTemplateToSvg(level, registry, {}, { wholeDocument: doc });
    for (const badge of ["Core team", "Has parts", "Talks out"]) expect(judgedOnDoc).toContain(`>${badge}</text>`);
    // The page's level is drawn that way too.
    const page = await exportHtmlPage({ template: doc, registry, filename: "drill" }).blob.text();
    expect(page).toContain("Core team");
  });

  it("dresses a neighbour on a drilled level as where it lives, and counts it in the key", async () => {
    const { scopedView } = await import("../contract/scope");
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "crm", label: "CRM", kind: "external", x: 0, y: 0 },
        { id: "app", label: "App", kind: "service", x: 400, y: 0 },
        { id: "part", label: "Part", kind: "service", parentId: "app", x: 0, y: 0 },
      ],
      edges: [{ id: "feeds", source: "crm", target: "app" }],
      settings: { inferBoundary: true, styleRules: [{ label: "Outside us", when: { field: "kind", equals: "external" }, style: { badge: "Theirs" } }] },
    });
    const cmds = emitTemplate(scopedView(doc, "app", { containerKinds: registry.containerKinds }), registry, {}, { wholeDocument: doc }).cmds;
    const texts = cmds.flatMap((c) => (c.op === "text" ? [c.text] : []));
    expect(texts).toContain("Theirs");
    expect(texts[texts.indexOf("Outside us") + 1]).toBe("1");
  });

  it("a picture of part of the document counts only what it draws", () => {
    const doc = factory();
    const part = { ...doc, nodes: doc.nodes.filter((n) => n.id !== "ui"), edges: [] };
    const cmds = emitTemplate(part, registry, {}, { wholeDocument: doc }).cmds;
    const texts = cmds.flatMap((c) => (c.op === "text" ? [c.text] : []));
    // Needs review marks "ui" in the document (1) — not drawn here, so 0.
    const at = texts.indexOf("Needs review");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(texts[at + 1]).toBe("0");
    const whole = emitTemplate(doc, registry).cmds.flatMap((c) => (c.op === "text" ? [c.text] : []));
    expect(whole[whole.lastIndexOf("Needs review") + 1]).toBe("1");
  });

  it("escapes a badge's text", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }],
      edges: [],
      settings: { styleRules: [{ label: "</text><script>", style: { badge: "<b>&x</b>", ring: "red" } }] },
    });
    const svg = renderTemplateToSvg(doc, registry);
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;&amp;x&lt;/b&gt;");
  });

  it("a document without rules exports exactly as before", () => {
    const plain = validateTemplate({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }], edges: [] });
    const withEmpty = { ...plain, settings: { styleRules: [] } } as DiagramTemplate;
    expect(renderTemplateToSvg(withEmpty, registry)).toBe(renderTemplateToSvg(plain, registry));
  });
});

describe("rule badges in a picture", () => {
  it("shrink together to stay clear of a task's check and link", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        {
          id: "t",
          label: "Build",
          kind: "task",
          x: 0,
          y: 0,
          w: 220,
          h: 96,
          url: "https://example.com/pr/1",
          data: { a: 1 },
        },
      ],
      edges: [],
      settings: {
        styleRules: [
          { id: "one", label: "One", when: { field: "data.a", equals: 1 }, style: { badge: "Running a long while" } },
          { id: "two", label: "Two", when: { field: "data.a", equals: 1 }, style: { badge: "Stalled for a day" } },
          { id: "three", label: "Three", when: { field: "data.a", equals: 1 }, style: { badge: "Attempt number 3" } },
        ],
      },
    });
    const registry = createRegistry();
    const cmds = emitTemplate(doc, registry, LIGHT_EXPORT_PALETTE, { links: true }).cmds;
    // The badge pills: rounded paths across the top edge (y below the card's top).
    const tops = cmds.filter((c): c is Extract<typeof c, { op: "path" }> => c.op === "path" && "fillAlpha" in c && c.fillAlpha === 0.16);
    expect(tops).toHaveLength(3);
    const right = Math.max(...tops.map((c) => Math.max(...[...c.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])))));
    // Clear of the check (the right 32px) and the link beside it (the next 30).
    expect(right).toBeLessThanOrEqual(220 - 62 + 0.5);
  });
});
