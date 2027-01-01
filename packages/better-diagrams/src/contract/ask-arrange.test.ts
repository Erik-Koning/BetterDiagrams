import { describe, expect, it, vi } from "vitest";

import { ARRANGE_PROMPT, arrangementBrief, askForArrangement, readArrangement, rowsInReply } from "./ask-arrange";
import type { DiagramGenerator, GenerateRequest } from "./llm";
import { validateTemplate, type DiagramTemplate } from "./schema";

const node = (id: string, more: object = {}) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: "service", x: 0, y: 0, w: 180, h: 72, ...more });
const line = (source: string, target: string, more: object = {}) => ({ id: `${source}-${target}`, source, target, ...more });

const shop = (more: object = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    meta: { title: "A shop" },
    nodes: [
      node("app", { kind: "client", description: "What a customer\nholds" }),
      node("core", { kind: "group", w: 600, h: 400 }),
      node("orders", { parentId: "core" }),
      node("ledger", { parentId: "core", kind: "database" }),
      node("mail", { kind: "external" }),
    ],
    edges: [line("app", "orders", { label: "places" }), line("orders", "ledger"), line("orders", "mail")],
    ...more,
  });

const ROWS = "# The customer first, then what answers.\napp app\ncore mail\n[core]\norders\nledger";
const at = (doc: DiagramTemplate, id: string) => doc.nodes.find((n) => n.id === id)!;
const never = new AbortController().signal;
/** A model that gives these answers in turn, and what it was asked. */
const model = (...replies: Array<string | DiagramTemplate>) => {
  const asked: GenerateRequest[] = [];
  const generate: DiagramGenerator = async (request) => {
    asked.push(request);
    return replies[asked.length - 1]!;
  };
  return { generate, asked };
};

describe("what a model is told", () => {
  it("lists every frame's boxes, and the lines between what is drawn", () => {
    const { text, boxes, lines } = arrangementBrief(shop());
    expect(text).toContain('"A shop".');
    expect(text).toContain("- app = App (client): What a customer holds");
    expect(text).toMatch(/- core = Core \(group, holds 2\)/);
    expect(text).toMatch(/In \[core\]:\n- orders = Orders \(service\)\n- ledger = Ledger/);
    expect(text).toContain("- app -> orders: places");
    expect([boxes, lines]).toEqual([5, 3]);
  });

  it("gives an id with a space in it a name that a row can hold", () => {
    const doc = shop({ nodes: [node("the app"), node("box-1")], edges: [line("the app", "box-1")] });
    const { text, names } = arrangementBrief(doc);
    const name = names.get("the app")!;
    expect(name).toMatch(/^box-\d+$/);
    expect(name).not.toBe("box-1");
    expect(text).toContain(`- ${name} -> box-1`);
    const { template } = readArrangement(`${name}\nbox-1`, doc);
    expect(at(template, "box-1").y).toBeGreaterThan(at(template, "the app").y);
  });

  it("says only what is on the level on screen", () => {
    const doc = shop({
      nodes: [node("app"), node("api"), node("router", { parentId: "api" }), node("store", { parentId: "api" })],
      edges: [line("app", "api"), line("router", "store")],
    });
    const inside = arrangementBrief(doc, { frame: "api" });
    expect(inside.text).toContain('The inside of "Api".');
    expect(inside.text).not.toContain("- app =");
    expect(inside.boxes).toBe(2);
    // From above, the box is one box.
    expect(arrangementBrief(doc).boxes).toBe(2);
  });

  it("leaves dependencies between tasks and what a tree places out", () => {
    const doc = shop({ nodes: [node("a", { kind: "task" }), node("b", { kind: "task" })], edges: [line("a", "b", { relation: "blocks" })] });
    expect(arrangementBrief(doc).boxes).toBe(2);
  });
});

describe("reading what a model answers", () => {
  it("takes the rows out of whatever they came in", () => {
    for (const reply of [ROWS, `Sure, here it is:\n\n\`\`\`text\n${ROWS}\n\`\`\`\nHope that helps!`]) {
      const { rows, idea } = rowsInReply(reply);
      expect(idea).toBe("The customer first, then what answers.");
      expect(rows).toBe("app app\ncore mail\n[core]\norders\nledger");
    }
  });

  it("arranges the document that way", () => {
    const { template, left, idea } = readArrangement(ROWS, shop());
    expect(left).toEqual([]);
    expect(idea).toContain("customer");
    expect(at(template, "core").y).toBeGreaterThan(at(template, "app").y);
    expect(at(template, "mail").x).toBeGreaterThan(at(template, "core").x);
    expect(at(template, "ledger").y).toBeGreaterThan(at(template, "orders").y);
  });

  it("puts a row in the order that crosses fewest lines, and keeps what stands over what", () => {
    const names = ["a", "b", "c", "d"];
    const doc = shop({
      nodes: [...names.map((n) => node(n)), ...names.map((n) => node(`${n}2`))],
      edges: names.map((n) => line(n, `${n}2`)),
    });
    const order = (reply: string, options = {}) => {
      const { template } = readArrangement(reply, doc, {}, options);
      const row = (ids: string[]) => [...ids].sort((a, b) => at(template, a).x - at(template, b).x).join(" ");
      for (const n of names) expect(at(template, `${n}2`).y).toBeGreaterThan(at(template, n).y);
      return [row(names), row(names.map((n) => `${n}2`)).replaceAll("2", "")];
    };
    const [top, foot] = order("a b c d\nd2 c2 b2 a2");
    expect(foot).toBe(top);
    // Asked for: with a mark on the row, or by somebody who said what they wanted.
    expect(order("> a b c d\n> d2 c2 b2 a2")).toEqual(["a b c d", "d c b a"]);
    expect(order("a b c d\nd2 c2 b2 a2", { keepOrder: true })).toEqual(["a b c d", "d c b a"]);
  });

  it("never moves the groups about: they are the shape that was asked for", () => {
    const doc = shop({
      nodes: [node("one", { kind: "group" }), node("two", { kind: "group" }), node("a", { parentId: "one" }), node("b", { parentId: "one" }), node("c", { parentId: "two" }), node("d", { parentId: "two" })],
      edges: [line("c", "b"), line("d", "a")],
    });
    const { template } = readArrangement("one two\n[one]\na b\n[two]\nc d", doc);
    expect(at(template, "one").x + at(template, "one").w).toBeLessThan(at(template, "two").x);
    expect(at(template, "one").y).toBeLessThan(at(template, "two").y + at(template, "two").h);
  });

  it("reads the first rows as the level that was asked about", () => {
    const doc = shop({
      // Nearly in line, as somebody left them: not this level's to put right.
      nodes: [node("app"), node("api", { x: 300, y: 9 }), node("router", { parentId: "api" }), node("store", { parentId: "api", x: 400 })],
      edges: [line("app", "api"), line("router", "store")],
    });
    const { template } = readArrangement("router\nstore", doc, { frame: "api" });
    expect(at(template, "store").y).toBeGreaterThan(at(template, "router").y);
    for (const id of ["app", "api"]) expect(at(template, id)).toMatchObject({ x: at(doc, id).x, y: at(doc, id).y });

    // Nor does a locked box somewhere make it everybody's business.
    const held = { ...doc, nodes: doc.nodes.map((n) => (n.id === "app" ? { ...n, locked: true } : n)) };
    expect(at(readArrangement("router\nstore", held, { frame: "api" }).template, "api")).toMatchObject({ x: 300, y: 9 });
  });
});

describe("asking for an arrangement", () => {
  it("goes through the host's generator, with a prompt of its own", async () => {
    const { generate, asked } = model(ROWS);
    const answer = await askForArrangement(generate, shop(), { wish: "Customer on top", model: "m" }, never);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ mode: "arrange", systemPrompt: ARRANGE_PROMPT, model: "m" });
    expect(asked[0]!.input).toMatch(/Customer on top$/);
    expect(asked[0]!.history).toBeUndefined();
    expect(answer.history).toEqual([{ role: "user", content: "Customer on top" }, { role: "assistant", content: answer.rows }]);
  });

  it("sends rows that don't fit back once, saying what is wrong", async () => {
    const { generate, asked } = model("app nowhere\n[core]\norders", ROWS);
    const { template } = await askForArrangement(generate, shop(), {}, never);
    expect(asked).toHaveLength(2);
    expect(asked[1]!.input).toContain("nowhere");
    expect(asked[1]!.history!.at(-1)).toEqual({ role: "assistant", content: "app nowhere\n[core]\norders" });
    expect(at(template, "core").y).toBeGreaterThan(at(template, "app").y);
  });

  it("gives up after that, changing nothing", async () => {
    const { generate, asked } = model("nowhere", "nowhere");
    await expect(askForArrangement(generate, shop(), {}, never)).rejects.toThrow(/didn't fit this diagram, so nothing was changed/);
    expect(asked).toHaveLength(2);
  });

  it("says so when a host reads every reply as a diagram", async () => {
    await expect(askForArrangement(model(shop()).generate, shop(), {}, never)).rejects.toThrow(/answered with a diagram/);
  });

  it("carries the conversation on, without the diagram in it", async () => {
    const first = await askForArrangement(model(ROWS).generate, shop(), { wish: "Customer on top" }, never);
    const { generate, asked } = model(ROWS);
    const next = await askForArrangement(generate, shop(), { wish: "Now the mail on the left", history: first.history }, never);
    expect(asked[0]!.history).toEqual(first.history);
    expect(next.history).toHaveLength(4);
    expect(JSON.stringify(next.history)).not.toContain("In [core]");
  });

  it("stops when it is stopped", async () => {
    const controller = new AbortController();
    const generate = vi.fn<DiagramGenerator>(async () => {
      controller.abort();
      return "nowhere";
    });
    await expect(askForArrangement(generate, shop(), {}, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
