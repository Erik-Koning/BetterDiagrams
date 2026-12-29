/**
 * An arrangement said in rows: what is written stands where it says, nothing
 * overlaps for it, and what can't be done is said, all of it, in words whoever
 * wrote the rows can act on.
 */
import { describe, expect, it } from "vitest";
import { ARRANGE_FIXTURES } from "./arrange.fixtures";
import { lintLayout } from "./layout-lint";
import { absolutePosition, validateTemplate, type DiagramTemplate } from "./schema";
import { SketchError, parseSketch, sketchLayout } from "./sketch";

const service = (id: string, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", ...more });
const line = (source: string, target: string, more: Record<string, unknown> = {}) => ({ id: `${source}-${target}`, source, target, label: "", ...more });
const doc = (nodes: unknown[], edges: unknown[] = [], more: Record<string, unknown> = {}): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...more });

/** Each box where it stands on the canvas, by its middle. */
const spots = (t: DiagramTemplate) => {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  return new Map(
    t.nodes.map((n) => {
      const at = absolutePosition(n, byId);
      return [n.id, { x: at.x + n.w / 2, y: at.y + n.h / 2, left: at.x, top: at.y, right: at.x + n.w, bottom: at.y + n.h }];
    }),
  );
};
const problems = (t: DiagramTemplate, sketch: string): readonly string[] => {
  try {
    sketchLayout(t, parseSketch(sketch));
  } catch (error) {
    if (error instanceof SketchError) return error.problems;
    throw error;
  }
  return [];
};

const shop = (more: Record<string, unknown> = {}) =>
  doc(
    [service("web"), service("api"), { id: "core", label: "Core", kind: "group" }, service("orders", { parentId: "core" }), service("billing", { parentId: "core" }), service("ledger", { parentId: "core" }), service("mail")],
    [line("web", "api"), line("api", "orders"), line("orders", "billing"), line("billing", "ledger", { label: "writes every entry" }), line("api", "mail")],
    more,
  );
const ROWS = `
# the way in, then what does the work
web  api  mail
core core core

[core]
orders billing
.      ledger
`;

describe("parseSketch", () => {
  it("reads rows, empty cells, frames and comments", () => {
    expect(parseSketch(ROWS)).toEqual({ "": [["web", "api", "mail"], ["core", "core", "core"]], core: [["orders", "billing"], [null, "ledger"]] });
    expect(parseSketch("a ... b\r\n[ g ]\r\nc")).toEqual({ "": [["a", null, "b"]], g: [["c"]] });
  });

  it("says everything wrong at once", () => {
    const parse = (text: string) => {
      try {
        return parseSketch(text);
      } catch (error) {
        return (error as SketchError).problems;
      }
    };
    expect(parse("a\n[g]\nb\n[g]\nc\n[h]")).toEqual(["[g] is there twice: give a frame one grid.", "[h] has no rows under it."]);
    expect(parse("# nothing")).toEqual(["The sketch is empty: give it a row of box ids."]);
  });
});

describe("sketchLayout", () => {
  it("puts boxes in the rows and columns they are written in", () => {
    const { template, left } = sketchLayout(shop(), parseSketch(ROWS));
    const at = spots(template);
    const get = (id: string) => at.get(id)!;
    expect(left).toEqual([]);
    expect(get("web").y).toBe(get("api").y);
    expect(get("api").y).toBe(get("mail").y);
    expect(get("web").right).toBeLessThan(get("api").left);
    expect(get("api").right).toBeLessThan(get("mail").left);
    expect(get("core").top).toBeGreaterThan(get("web").bottom);
    expect(get("orders").y).toBe(get("billing").y);
    expect(get("ledger").x).toBeCloseTo(get("billing").x, 0);
    // Inside its frame, all of it.
    for (const id of ["orders", "billing", "ledger"]) {
      expect(get(id).left).toBeGreaterThan(get("core").left);
      expect(get(id).bottom).toBeLessThan(get("core").bottom);
    }
    // Room for the words of the line that runs down between two of them.
    expect(lintLayout(template, { frames: "all" }).findings.filter((f) => f.severity === "error")).toEqual([]);
  });

  it("answers the same for the same rows, wherever the boxes were, and touches neither", () => {
    const from = shop();
    const before = JSON.stringify(from);
    const once = sketchLayout(from, parseSketch(ROWS)).template;
    expect(JSON.stringify(from)).toBe(before);
    expect(spots(sketchLayout(once, parseSketch(ROWS)).template)).toEqual(spots(once));
  });

  it("a name written across cells spans them", () => {
    const at = spots(sketchLayout(doc([service("a"), service("b"), service("top")], [line("top", "a"), line("top", "b")]), parseSketch("top top\na b")).template);
    expect(at.get("top")!.x).toBeCloseTo((at.get("a")!.x + at.get("b")!.x) / 2, 0);
  });

  it("draws zones, and the inside of a box, by their ids", () => {
    const t = doc(
      [service("user"), service("fn", { zoneId: "aws" }), service("db", { zoneId: "aws" }), service("part", { parentId: "user" }), service("other", { parentId: "user" })],
      [line("user", "fn"), line("fn", "db"), line("part", "other")],
      { zones: [{ id: "aws", label: "AWS", shape: "rect", x: 0, y: 0, w: 400, h: 300, providers: ["aws"] }] },
    );
    const { template } = sketchLayout(t, parseSketch("user aws\n[aws]\nfn\ndb\n[user]\nother part"));
    const at = spots(template);
    const zone = template.zones![0]!;
    expect(at.get("user")!.right).toBeLessThan(zone.x);
    expect(at.get("fn")!.x).toBe(at.get("db")!.x);
    expect(at.get("fn")!.bottom).toBeLessThan(at.get("db")!.top);
    for (const id of ["fn", "db"]) expect(at.get(id)!.left > zone.x && at.get(id)!.right < zone.x + zone.w).toBe(true);
    expect(at.get("other")!.right).toBeLessThan(at.get("part")!.left);
  });

  it("places a box the rows leave out beside what it is wired to", () => {
    const { template, left } = sketchLayout(shop(), parseSketch("web api\ncore core"));
    expect(left).toEqual(["mail"]);
    expect(lintLayout(template, { frames: "all" }).counts["box-overlap"] ?? 0).toBe(0);
  });

  it("a frame without rows keeps the arrangement it had", () => {
    const placed = sketchLayout(shop(), parseSketch(ROWS)).template;
    const apart = (t: DiagramTemplate) => {
      const at = spots(t);
      return [at.get("billing")!.x - at.get("orders")!.x, at.get("ledger")!.y - at.get("billing")!.y].map(Math.round);
    };
    expect(apart(sketchLayout(placed, parseSketch("core web\ncore api\ncore mail")).template)).toEqual(apart(placed));
  });

  it("moves nothing locked", () => {
    const t = doc([service("a", { x: 700, y: 400, locked: true }), service("b", { x: 0, y: 0 }), service("c", { x: 300, y: 0 })], [line("a", "b"), line("b", "c")]);
    const { template, locked } = sketchLayout(t, parseSketch("a b\n. c"));
    const a = template.nodes.find((n) => n.id === "a")!;
    expect([a.x, a.y]).toEqual([700, 400]);
    expect(locked).toEqual(["a"]);
    expect(lintLayout(template).counts["box-overlap"] ?? 0).toBe(0);
  });

  it("says what doesn't fit the diagram, all of it, and where it goes instead", () => {
    expect(problems(shop(), "web api orders\nnowhere web .\n[core]\nmail core\n[web]\nx\n[gone]\ny")).toEqual([
      "web is in cells of the canvas's rows that don't make one rectangle: repeat its name in every cell it covers, and nowhere else.",
      "orders is in [core], not in the canvas's rows: move its name there.",
      "There's no box nowhere, in the canvas's rows. An empty cell is a dot.",
      "mail is in the canvas, before any [frame], not in [core]: move its name there.",
      "core is [core] itself: its rows name what is inside it.",
      "[web] is a box with nothing inside it, so it takes no rows.",
      "There's no frame gone: [ ] takes the id of a group, a zone, or a box with an inside.",
    ]);
  });

  it.each(Object.entries(ARRANGE_FIXTURES))("covers nothing in %s, however plain the rows", (_name, make) => {
    const t = make();
    // Everything on the canvas in rows of four, in the order it is written.
    const zoned = new Set((t.zones ?? []).map((z) => z.id));
    const top = [...t.nodes.filter((n) => !n.parentId && !n.locked && !(n.zoneId && zoned.has(n.zoneId))).map((n) => n.id), ...zoned];
    if (!top.length) return;
    const rows = Array.from({ length: Math.ceil(top.length / 4) }, (_, i) => top.slice(i * 4, i * 4 + 4).join(" ")).join("\n");
    const counts = lintLayout(sketchLayout(t, parseSketch(rows), { frames: "all" }).template).counts;
    expect([counts["box-overlap"] ?? 0, counts["outside-container"] ?? 0]).toEqual([0, 0]);
  });
});

describe("rows on a diagram with swimlanes", () => {
  const box = (id: string, kind: string, parentId: string | null = null) => ({ id, label: id, kind, parentId });
  const pools = () =>
    doc(
      [box("customer", "group"), box("order", "process", "customer"), box("shop", "group"), box("sales", "lane", "shop"), box("stock", "lane", "shop"), box("take", "process", "sales"), box("ship", "process", "stock")],
      [line("order", "take"), line("take", "ship")],
    );

  it("moves a pool whole, and stands its lanes in the order written", () => {
    const { template } = sketchLayout(pools(), parseSketch("shop\ncustomer\n\n[shop]\nstock\nsales\n"));
    const at = spots(template);
    expect(at.get("shop")!.bottom).toBeLessThanOrEqual(at.get("customer")!.top);
    expect(at.get("stock")!.bottom).toBeLessThanOrEqual(at.get("sales")!.top);
    // The lanes still meet, and hold their steps.
    expect(at.get("sales")!.top - at.get("stock")!.bottom).toBeLessThanOrEqual(1);
    for (const [step, lane] of [["take", "sales"], ["ship", "stock"]] as const) {
      expect(at.get(step)!.top).toBeGreaterThanOrEqual(at.get(lane)!.top);
      expect(at.get(step)!.bottom).toBeLessThanOrEqual(at.get(lane)!.bottom);
    }
    expect(lintLayout(template).counts["box-overlap"] ?? 0).toBe(0);
  });

  it("says a lane takes no rows", () => {
    expect(problems(pools(), "customer\nshop\n\n[sales]\ntake\n").join()).toMatch(/\[sales\] is a lane, and a lane takes no rows/);
  });

  it("orders lanes that stand on the canvas itself", () => {
    const loose = doc([box("a", "lane"), box("b", "lane"), box("one", "process", "a"), box("two", "process", "b")], [line("one", "two")]);
    const at = spots(sketchLayout(loose, parseSketch("b\na\n")).template);
    expect(at.get("b")!.bottom).toBeLessThanOrEqual(at.get("a")!.top);
  });
});
