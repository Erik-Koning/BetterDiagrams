import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hotspotCsv, hotspotHeadline, hotspotView } from "./hotspots";
import { applyNumbers, isNumberTable, numbersAllRead, numbersNotes, readNumbers } from "./import/numbers-csv";
import { diagramFormatOf } from "./import/read";
import { lintTemplate } from "./lint";
import { applyLintFix } from "./lint-fix";
import { documentNumbers, togetherFor, unitInLabel } from "./numbers";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { shadeLegend, shadeMarks, withShade } from "./shade";
import { validateTemplateReport } from "./validation-report";

type Extra = Partial<DiagramTemplate["nodes"][number]>;
const box = (id: string, label: string, extra: Extra = {}) => ({ id, label, kind: "service", x: 0, y: 0, ...extra });
const doc = (nodes: object[], rest: object = {}) => validateTemplate({ version: 1, nodes, edges: [], ...rest } as never);
const SHOP = doc([
  box("shop", "Web shop"),
  box("pay", "Payments"),
  box("ledger", "Ledger", { parentId: "pay", data: { incidents: 9, coverage: 60 } }),
  box("cards", "Card tokens", { parentId: "pay" }),
  box("vault", "Vault", { parentId: "cards", data: { incidents: 1, coverage: 90 } }),
  box("audit", "Audit", { parentId: "cards", data: { incidents: 2, coverage: 99 } }),
  box("mail", "Worker"),
  box("img", "Worker"),
]);
const settings = (t: DiagramTemplate, more: object): DiagramTemplate => ({ ...t, settings: { ...t.settings, ...more } });

describe("a box with no number of its own", () => {
  const numbers = documentNumbers(SHOP);
  it("has its parts' total, however deep they are", () => {
    expect(numbers.of("data.incidents", "pay", "total")).toEqual({ value: 12, parts: 3 });
    expect(numbers.of("data.incidents", "ledger", "total")).toEqual({ value: 9 });
    expect(numbers.of("data.incidents", "shop", "total")).toBeUndefined();
  });
  it("has the average of all its parts, not of their averages", () => {
    expect(numbers.of("data.coverage", "pay", "average")).toEqual({ value: 83, parts: 3 });
  });
  it("keeps the one it was given", () => {
    const own = doc(SHOP.nodes.map((n) => (n.id === "cards" ? { ...n, data: { incidents: 20 } } : n)));
    expect(documentNumbers(own).of("data.incidents", "cards", "total")).toEqual({ value: 20 });
    expect(documentNumbers(own).of("data.incidents", "pay", "total")).toEqual({ value: 29, parts: 2 });
  });
  it("adds up amounts, and averages shares, ages and scores", () => {
    expect([togetherFor("data.cost", "Monthly cost"), togetherFor("data.cov", "Coverage"), togetherFor("data.x", "Errors %"), togetherFor("data.age", "Age"), togetherFor("data.pages", "Pages")]).toEqual(["total", "average", "average", "average", "total"]);
  });
  it("reads a unit out of a name", () => {
    expect([unitInLabel("Test coverage %"), unitInLabel("Cost ($)"), unitInLabel("Incidents")]).toEqual([{ name: "Test coverage", unit: "%" }, { name: "Cost", unit: "$" }, { name: "Incidents" }]);
  });
  it("is ranked, and says so", () => {
    const wired = { ...SHOP, edges: doc([box("shop", "Shop"), box("pay", "Pay"), box("mail", "Mail")], { edges: [{ id: "e", source: "shop", target: "pay" }] }).edges };
    const other = { ...wired, nodes: wired.nodes.map((n) => (n.id === "mail" ? { ...n, data: { incidents: 1 } } : n)) };
    const view = hotspotView(settings(other, { shade: { by: "data.incidents" } }));
    expect(view.rows[0]).toMatchObject({ id: "pay", value: 12, of: 3, rank: 1 });
    expect(hotspotHeadline(view)).toContain("incidents 12 across its parts");
    expect(hotspotCsv(view).split(/\r?\n/)[1]).toContain("total of 3 parts,pay");
  });
});

describe("the example with numbers only on its innermost boxes", () => {
  it("says at the top where to start", () => {
    const text = readFileSync(resolve(process.cwd(), "../../templates/examples/numbers-inside.json"), "utf8");
    const example = validateTemplate(JSON.parse(text));
    expect(example.nodes.filter((n) => example.nodes.some((c) => c.parentId === n.id)).every((n) => !n.data)).toBe(true);
    expect(hotspotHeadline(hotspotView(example))).toMatch(/^Start with Catalogue: incidents 12 across its parts/);
  });
});

describe("a spreadsheet of numbers", () => {
  const read = (text: string, on = SHOP) => readNumbers(text, on)!;
  it("finds the boxes by id, then by name, whatever the column is called", () => {
    const { columns, matched, rows } = read("Where,Incidents,Cost\nledger,3,$10\nCARD-TOKENS,4,\"$1,250\"\nweb  shop,5,$7\n");
    expect([matched, rows]).toEqual([3, 3]);
    expect(columns.map((c) => [c.label, c.id, Object.fromEntries(c.values)])).toEqual([
      ["Incidents", "data.incidents", { ledger: 3, cards: 4, shop: 5 }],
      ["Cost ($)", undefined, { ledger: 10, cards: 1250, shop: 7 }],
    ]);
  });
  it("says what it could not place, by name", () => {
    const found = read("Name,Incidents\nLedger,3\nLedgr,4\nWorker,5\nVault,many\nVault,6\nAudit,7\nCard tokens,8\n");
    expect(numbersAllRead(found)).toBe(false);
    expect(numbersNotes(found)).toEqual([
      'No box here is called "Ledgr".',
      "More than one box is called \"Worker\": give the row the box's id.",
      '"Vault" has more than one row: the last one counts.',
      'Not a number, under Incidents: "many".',
    ]);
  });
  it("reads the semicolons and commas of a spreadsheet from another country", () => {
    expect(Object.fromEntries(read("Naam;Kosten\nLedger;1.200,50\nVault;3,5\n").columns[0]!.values)).toEqual({ ledger: 1200.5, vault: 3.5 });
  });
  it("leaves blanks alone, and every number that is in no column", () => {
    const { template } = applyNumbers(SHOP, read("Name,Incidents\nLedger,-\nVault,n/a\nAudit,5\n"));
    expect(Object.fromEntries(template.nodes.filter((n) => n.data).map((n) => [n.id, n.data]))).toEqual({ ledger: { incidents: 9, coverage: 60 }, vault: { incidents: 1, coverage: 90 }, audit: { incidents: 5, coverage: 99 } });
  });
  it("declares a new number, so that people can edit it, and brings in the columns picked", () => {
    const { template, ids } = applyNumbers(SHOP, read("Name,Cost,Incidents\nLedger,5,1\n"), (c) => c.label === "Cost");
    expect(ids).toEqual(["data.cost"]);
    expect(template.settings?.dataFields).toEqual([{ key: "cost", label: "Cost", type: "number" }]);
    expect(template.nodes.find((n) => n.id === "ledger")!.data).toEqual({ incidents: 9, coverage: 60, cost: 5 });
  });
  it("takes our own ranking back, and none of what it worked out", () => {
    const again = read(hotspotCsv(hotspotView(SHOP, { focusId: "pay", number: "data.incidents" })));
    expect(again.columns.map((c) => [c.id, c.changes, [...c.values.keys()]])).toEqual([["data.incidents", 0, ["ledger"]]]);
  });
  it("is told from a list, a task list and prose", () => {
    expect(isNumberTable("Service,Uptime\nPay,99\n")).toBe(true);
    expect([isNumberTable("- Fix login, 3 bugs\n- Ship, 2 days\n"), isNumberTable("a,b\nc,d\n"), isNumberTable("Milk, 3\nEggs, 4\n"), isNumberTable('{"a":1}')]).toEqual([false, false, false, false]);
    expect(diagramFormatOf("Service,Uptime\nPay,99\n", "x.csv")).toBeNull();
    expect(diagramFormatOf("Name,Points\nPay,3\n", "x.csv")).toBe("tasks");
    expect(diagramFormatOf("Task,Cost\nPay,3\n", "x.csv")).toBe("tasks");
  });
});

describe("shading", () => {
  const drawn = new Set(["shop", "pay", "mail"]);
  const marks = (shade: object, boxes: ReadonlySet<string> = drawn, on = SHOP) => shadeMarks(settings(on, { shade }), boxes);
  it("is off until a document asks", () => {
    expect(shadeMarks(SHOP, drawn).nodes.size).toBe(0);
  });
  it("darkens the worst, and marks a total as one", () => {
    const on = doc(SHOP.nodes.map((n) => (n.id === "shop" ? { ...n, data: { incidents: 1, coverage: 95 } } : n)));
    const by = marks({ by: "data.incidents" }, drawn, on).nodes;
    expect([by.get("pay")!.text, by.get("shop")!.text]).toEqual(["12 total", "1"]);
    expect(by.get("pay")!.opacity).toBeGreaterThan(by.get("shop")!.opacity);
    // Coverage is worse when it is low; the document may say otherwise.
    const coverage = marks({ by: "data.coverage" }, drawn, on).nodes;
    expect(coverage.get("pay")!.text).toBe("83 average");
    expect(coverage.get("pay")!.opacity).toBeGreaterThan(coverage.get("shop")!.opacity);
    const turned = marks({ by: "data.coverage", worse: "high" }, drawn, on).nodes;
    expect(turned.get("pay")!.opacity).toBeLessThan(turned.get("shop")!.opacity);
  });
  it("shades the parts of an open box, and not the box round them", () => {
    expect([...marks({ by: "data.incidents" }, new Set(["pay", "ledger", "cards"])).nodes.keys()]).toEqual(["ledger", "cards"]);
  });
  it("has steps a person would pick, no more than five", () => {
    for (const values of [[0, 1], [1, 2, 3], [0, 7, 34], [120, 4000, 90000], [0.1, 0.35], [-4, 6], [5, 5]]) {
      const on = doc(values.map((v, i) => box(`n${i}`, `N${i}`, { data: { x: v } })));
      const { steps, nodes } = marks({ by: "data.x" }, new Set(on.nodes.map((n) => n.id)), on);
      expect(steps.length, String(values)).toBeLessThanOrEqual(5);
      expect(steps.flatMap((s) => s.nodes).sort(), String(values)).toEqual([...nodes.keys()].sort());
    }
  });
  it("puts its key and its badge beside what the rules say", () => {
    const m = marks({ by: "data.incidents" });
    expect(shadeLegend(m, true)[0]!.label).toBe("12");
    expect(shadeLegend(m)[0]!.label).toBe("Incidents 12");
    const ruled = withShade({ nodes: new Map([["pay", { badges: [{ text: "Live", rule: "live" }], rules: ["live"], ring: "#123456" }]]), edges: new Map() } as never, m).nodes.get("pay")!;
    expect(ruled).toMatchObject({ ring: "#123456", rules: ["live"] });
    expect(ruled.badges.map((b) => b.text)).toEqual(["12 total", "Live"]);
  });
  it("is read from a bare name, and what can't be read is reported", () => {
    expect(validateTemplate({ version: 1, nodes: [box("a", "A")], edges: [], settings: { shade: "incidents" } } as never).settings?.shade).toEqual({ by: "data.incidents" });
    const { issues } = validateTemplateReport({ version: 1, nodes: [box("a", "A")], edges: [], settings: { shade: { by: "data.x", worse: "up", colour: "red" } } });
    expect(issues.map((i) => i.path)).toEqual(["/settings/shade/colour", "/settings/shade/worse"]);
    expect(validateTemplateReport({ version: 1, nodes: [box("a", "A")], edges: [], settings: { shade: 5 } }).issues.map((i) => i.path)).toEqual(["/settings/shade"]);
  });
  it("by a number nothing has is a finding, with the number that was meant", () => {
    const wrong = settings(SHOP, { shade: { by: "data.incident", worse: "high" } });
    const [found] = lintTemplate(wrong).filter((f) => f.rule === "shade-number");
    expect(found!.message).toBe('The boxes are to be shaded by "incident", and none has that number. Did you mean "incidents"?');
    expect(applyLintFix(wrong, found!.fix!).settings?.shade).toEqual({ by: "data.incidents", worse: "high" });
    const none = settings(SHOP, { shade: { by: "data.zzzzzzzzz" } });
    expect(applyLintFix(none, lintTemplate(none).find((f) => f.rule === "shade-number")!.fix!).settings).not.toHaveProperty("shade");
  });
});
