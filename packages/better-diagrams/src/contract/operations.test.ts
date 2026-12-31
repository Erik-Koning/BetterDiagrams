/**
 * A class's rows: which are operations, the rule between them and the
 * attributes, a box wide enough for the longest, and a requirement's text.
 */
import { describe, expect, it } from "vitest";
import { HOST } from "../agent/host.fixture";
import { drawDiagram } from "../agent/render";
import { FIT_WIDEST_ROW } from "./fit-labels";
import { lintLayout } from "./layout-lint";
import { isOperation, operationsFrom } from "./operations";
import { fieldRowT, validateTemplate, type DiagramTemplate } from "./schema";

const rows = (...names: string[]) => names.map((name, i) => ({ id: `r${i}`, name }));
const doc = (nodes: unknown[], edges: unknown[] = [], settings?: unknown): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...(settings ? { settings } : {}) } as never);
const RENEW = "+ renew(borrower: Borrower, until: Date, reason: RenewalReason)";

describe("operations", () => {
  it("are told by their brackets, which a column's unit isn't", () => {
    expect(["+ total()", "pay(method)", "List<T>(items)"].every((name) => isOperation({ name }))).toBe(true);
    expect(["total", "price (USD)", "- hash: string"].some((name) => isOperation({ name }))).toBe(false);
  });

  it("are parted from the attributes only where they come after them all", () => {
    expect(operationsFrom(rows("a", "b", "c()", "d()"))).toBe(2);
    expect(operationsFrom(rows("a", "b()", "c"))).toBeNull();
    expect(operationsFrom(rows("a()", "b"))).toBeNull();
    expect(operationsFrom(rows("a()"))).toBeNull();
    expect(operationsFrom(rows("a"))).toBeNull();
    expect(operationsFrom(undefined)).toBeNull();
  });

  it("get a rule over the first in a picture", () => {
    const draw = (...names: string[]) => drawDiagram(HOST, "a.json", JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "uml-class", fields: rows(...names) }], edges: [] })) as { svg: string };
    const rules = (svg: string) => [...svg.matchAll(/<path d="M [\d.]+ ([\d.]+) L [\d.]+ \1"/g)].length;
    expect(rules(draw("a", "b()").svg)).toBe(rules(draw("a", "b").svg) + 1);
  });
});

describe("a class", () => {
  const classed = (name: string, extra: object = {}) => doc([{ id: "loan", label: "Loan", kind: "uml-class", x: 0, y: 0, w: 220, h: 96, fields: rows("- dueOn", name), ...extra }, { id: "copy", label: "Copy", kind: "uml-class", x: 300, y: 0, w: 220, h: 96, fields: rows("barcode") }]);

  it("widens to its longest row, and what is beside it makes room", () => {
    const [loan, copy] = classed(RENEW).nodes;
    expect(loan!.w).toBeGreaterThan(400);
    expect(loan!.w).toBeLessThanOrEqual(FIT_WIDEST_ROW);
    expect(copy).toMatchObject({ x: 300 + loan!.w - 220, w: 220 });
    // Settled once, it is settled.
    expect(classed(RENEW, { w: loan!.w }).nodes[0]!.w).toBe(loan!.w);
  });

  it("goes no wider than a class should, keeps the size it was locked at, and is let be by a document that cuts names", () => {
    expect(classed(`+ ${"a".repeat(200)}()`).nodes[0]!.w).toBe(FIT_WIDEST_ROW);
    expect(classed(RENEW, { locked: true }).nodes[0]!.w).toBe(220);
    expect(doc([{ id: "a", label: "A", kind: "uml-class", x: 0, y: 0, w: 220, h: 96, fields: rows(RENEW) }], [], { nodeLabels: "truncate" }).nodes[0]!.w).toBe(220);
  });

  it("keeps its own size where nothing is placed yet, and a table keeps the one it had", () => {
    const loose = doc([{ id: "a", label: "A", kind: "uml-class", fields: rows(RENEW) }, { id: "b", label: "B", kind: "uml-class", fields: rows("x") }]);
    expect(loose.nodes[1]!.w).toBe(220);
    const long = "a_column_with_a_name_that_is_longer_than_its_table_is_wide";
    expect(doc([{ id: "t", label: "T", kind: "table", x: 0, y: 0, w: 200, h: 96, fields: rows(long) }]).nodes[0]!.w).toBe(200);
  });
});

describe("the ends of a UML line", () => {
  const joined = (relation: string, gap: number, settings?: unknown) =>
    doc(
      [{ id: "a", label: "A", kind: "uml-class", x: 0, y: 0, w: 200, h: 96 }, { id: "b", label: "B", kind: "uml-class", x: 200 + gap, y: 0, w: 200, h: 96 }],
      [{ id: "e", source: "a", target: "b", relation, label: "takes out", startLabel: "1", endLabel: "0..*" }],
      settings,
    );
  const drawn = (t: DiagramTemplate) => (drawDiagram(HOST, "a.json", JSON.stringify(t)) as { svg: string }).svg;

  it("print their numbers with no crow's foot, unless the document asks for one", () => {
    const paths = (t: DiagramTemplate) => drawn(t).split("<path").length;
    expect(paths(joined("uml-association", 300))).toBeLessThan(paths(joined("association", 300)));
    expect(drawn(joined("uml-association", 300))).toContain(">0..*<");
    expect(paths(joined("uml-association", 300, { notation: "crowsfoot" }))).toBeGreaterThan(paths(joined("uml-association", 300)));
  });

  it("are told of when the line's own words sit on them", () => {
    const said = (gap: number) => lintLayout(joined("uml-association", gap)).findings.filter((f) => f.message.includes("sit on what is said at an end"));
    expect(said(90)).toHaveLength(1);
    expect(said(300)).toEqual([]);
  });
});

describe("a requirement", () => {
  const TEXT = "The kettle shall bring one litre of water at 15 degrees to the boil in no more than three minutes at sea level.";
  const requirement = (extra: object = {}) => doc([{ id: "r", label: "Boil time", kind: "sysml-requirement", x: 0, y: 0, w: 230, h: 96, description: TEXT, fields: [{ id: "id", name: "id", type: "R1" }], ...extra }]);

  it("grows to show all of its text, under a row that hasn't moved for it", () => {
    const [box] = requirement().nodes;
    expect(box!.h).toBeGreaterThan(120);
    expect(requirement({ h: box!.h }).nodes[0]!.h).toBe(box!.h);
    expect(fieldRowT(box!, "id")! * box!.h).toBeCloseTo(fieldRowT({ ...box!, description: "" }, "id")! * box!.h, 5);
    const { svg } = drawDiagram(HOST, "a.json", JSON.stringify(requirement())) as { svg: string };
    expect([...svg.matchAll(/>([^<]+)<\/text>/g)].map((m) => m[1]).join(" ")).toContain(TEXT);
  });

  it("prints what its rows hold in both looks", () => {
    for (const look of ["technical", "marketing"] as const) expect((drawDiagram(HOST, "a.json", JSON.stringify(requirement()), { look }) as { svg: string }).svg).toContain(">R1</text>");
  });

  it("wraps its text when it has no rows, and only when two lines don't hold it", () => {
    expect(requirement({ fields: undefined }).nodes[0]).toMatchObject({ wrap: true });
    expect(requirement({ fields: undefined, description: "Carry 2 kg." }).nodes[0]!.wrap).toBeUndefined();
  });
});
