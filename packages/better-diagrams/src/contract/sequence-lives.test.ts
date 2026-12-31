/** Participants made and ended part way, and references to other sequences: the document, its rows, its checks and its edits. */
import { describe, expect, it } from "vitest";
import { applySequenceFixes, lintSequence } from "./sequence-lint";
import { lifeChoices, restyleMessage, setLife } from "./sequence-edit";
import { CROSS_R, HEADER_H, HEADER_W, lifelineX } from "./sequence-layout";
import { activationRowsAt, fragmentRowsAt, sequenceRows } from "./sequence-rows";
import { activationBox, fragmentBox, moveMessage, removeMessages, toSequenceFlow, validateSequence, validateSequenceReport, type SequenceTemplate } from "./sequence";

/** A worker made for one request, with a file of its own, and a sign-in told elsewhere. */
const doc = (over: Partial<Record<keyof SequenceTemplate, unknown>> = {}): SequenceTemplate =>
  validateSequence({
    participants: [
      { id: "user", label: "Customer", kind: "actor" },
      { id: "api", label: "API" },
      { id: "worker", label: "Worker", from: "start", to: "done" },
      { id: "file", label: "File", kind: "database", from: "create", to: "delete" },
    ],
    messages: [
      { id: "sign", from: "user", to: "api", label: "Sign in", style: "ref", url: "file:Sign in" },
      { id: "ask", from: "user", to: "api", label: "Resize this" },
      { id: "start", from: "api", to: "worker", label: "start one for this picture" },
      { id: "create", from: "worker", to: "file", label: "create" },
      { id: "delete", from: "worker", to: "file", label: "delete" },
      { id: "done", from: "worker", to: "api", label: "done", style: "reply" },
      { id: "answer", from: "api", to: "user", label: "Here it is", style: "reply" },
    ],
    activations: [{ id: "bar", participant: "worker", from: "start", to: "done" }],
    ...over,
  });
const issuesOf = (raw: unknown) => validateSequenceReport(raw).issues.map((i) => i.path);
const person = (t: SequenceTemplate, id: string) => t.participants.find((p) => p.id === id)!;
const rules = (t: SequenceTemplate) => lintSequence(t).map((f) => f.rule);

describe("the document", () => {
  it("keeps who a message makes and ends, and where a reference is", () => {
    const t = doc();
    expect(person(t, "worker")).toMatchObject({ from: "start", to: "done" });
    expect(t.messages[0]).toMatchObject({ style: "ref", url: "file:Sign in" });
    expect(validateSequence(t)).toEqual(t);
  });

  it("says so of a message that can't make somebody, or end them", () => {
    const base = { participants: [{ id: "a" }, { id: "b" }], messages: [{ id: "m1", from: "a", to: "b", label: "" }, { id: "m2", from: "a", to: "a", label: "" }] };
    const one = (life: object) => ({ ...base, participants: [{ id: "a" }, { id: "b", ...life }] });
    expect(issuesOf(one({ from: "m1", to: "m1" }))).toEqual(["/participants/1/to"]);
    expect(issuesOf(one({ from: "nowhere" }))).toEqual(["/participants/1/from"]);
    expect(issuesOf(one({ to: "m2" }))).toEqual(["/participants/1/to"]);
    expect(issuesOf({ ...base, participants: [{ id: "a", from: "m2" }, { id: "b" }] })).toEqual(["/participants/0/from"]);
  });

  it("a reference has no technology, a message no link, and a script is no link", () => {
    const read = (m: object) => validateSequence({ participants: [{ id: "a" }, { id: "b" }], messages: [{ id: "m", from: "a", to: "b", label: "x", ...m }] }).messages[0]!;
    expect(read({ style: "ref", tech: "HTTP" })).not.toHaveProperty("tech");
    expect(read({ url: "https://example.com" })).not.toHaveProperty("url");
    expect(read({ style: "ref", url: "javascript:alert(1)" })).not.toHaveProperty("url");
    // Told one end, it is over that one.
    expect(read({ style: "ref", to: null })).toMatchObject({ from: "a", to: "a" });
  });

  it("goes on being made by a message that is moved, and is there throughout when that is deleted", () => {
    const t = doc();
    expect(person(moveMessage(t, "start", 1), "worker").from).toBe("start");
    const less = removeMessages(t, ["start"]);
    expect(person(less, "worker").from).not.toBe("start");
    expect(validateSequenceReport(less).issues).toEqual([]);
  });
});

describe("a bar and the messages it starts and ends with", () => {
  const spans = (t: SequenceTemplate) => t.activations!.map((a) => `${a.from}-${a.to}`);

  it("starts with the message that set it to work, moved up and back again", () => {
    const up = moveMessage(doc(), "start", 1);
    expect(spans(up)).toEqual(["start-done"]);
    expect(spans(moveMessage(up, "start", 2))).toEqual(["start-done"]);
    expect(spans(moveMessage(doc(), "done", 6))).toEqual(["start-done"]);
  });

  it("lets go of one that is moved past the rest of it, or that isn't its participant's", () => {
    expect(spans(moveMessage(doc(), "start", 5))).toEqual(["create-done"]);
    const over = doc({ activations: [{ id: "bar", participant: "api", from: "create", to: "answer" }] });
    expect(spans(moveMessage(over, "create", 0))).toEqual(["delete-answer"]);
  });
});

describe("its rows", () => {
  const t = doc();
  const rows = sequenceRows(t);
  const at = (id: string) => rows.y[t.messages.findIndex((m) => m.id === id)]!;

  it("the box stands level with the message that makes it, which ends at the box", () => {
    const head = rows.heads.get("worker")!;
    expect(head.y + HEADER_H / 2).toBe(at("start"));
    expect(rows.stops.get("start")).toBe(HEADER_W / 2);
    expect(rows.heads.get("api")).toMatchObject({ y: 0, row: -1, ended: false, lifeEnd: rows.end });
  });

  it("the lifeline stops at a cross: on the message it is told by, or under its own last", () => {
    expect(rows.heads.get("file")).toMatchObject({ ended: true, lifeEnd: at("delete") });
    expect(rows.stops.get("delete")).toBe(CROSS_R + 1);
    expect(rows.heads.get("worker")!.lifeEnd).toBeGreaterThan(at("done"));
  });

  it("nothing stands on anything: no two of the boxes, crosses and references meet", () => {
    for (const [i, a] of rows.blocks.entries()) {
      for (const b of rows.blocks.slice(i + 1)) {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, JSON.stringify([a, b])).toBe(true);
      }
    }
  });

  it("a bar starts under the box and stops at the cross, and let go where it is changes nothing", () => {
    const bar = activationBox(t, t.activations![0]!, rows)!;
    const head = rows.heads.get("worker")!;
    expect(bar.y).toBeGreaterThanOrEqual(head.y + head.h);
    expect(bar.y + bar.h).toBeLessThanOrEqual(head.lifeEnd);
    expect(activationRowsAt(t, "worker", bar.y, bar.y + bar.h, rows)).toEqual({ from: 2, to: 5 });
  });

  it("two frames one after the other stand apart, and one in another ends above it", () => {
    const framed = doc({
      participants: [{ id: "a" }, { id: "b" }],
      messages: ["m1", "m2", "m3", "m4"].map((id) => ({ id, from: "a", to: "b", label: id })),
      activations: [],
      fragments: [{ id: "one", kind: "opt", label: "", from: "m1", to: "m2" }, { id: "in", kind: "loop", label: "", from: "m2", to: "m2" }, { id: "two", kind: "opt", label: "", from: "m3", to: "m4" }],
    });
    const index = new Map(framed.messages.map((m, i) => [m.id, i]));
    const all = sequenceRows(framed);
    const box = (id: string) => fragmentBox(framed, framed.fragments!.find((f) => f.id === id)!, all)!;
    const foot = (id: string) => box(id).y + box(id).h;
    expect(box("two").y).toBeGreaterThan(foot("one"));
    expect(foot("one")).toBeGreaterThan(foot("in"));
    for (const id of ["one", "in", "two"]) {
      const frag = framed.fragments!.find((f) => f.id === id)!;
      expect(fragmentRowsAt(framed, frag, box(id), all)).toEqual({ from: index.get(frag.from), to: index.get(frag.to) });
    }
  });

  it("a reference is a box from the first lifeline it is over to the last", () => {
    const ref = rows.refs.get("sign")!;
    expect(ref.x).toBeLessThan(lifelineX(0));
    expect(ref.x + ref.w).toBeGreaterThan(lifelineX(1));
    expect(ref.lines).toEqual(["Sign in"]);
  });

  it("the canvas has each box where the rows say, and keeps the numbers clear of references", () => {
    const { nodes, edges } = toSequenceFlow(doc({ meta: { autonumber: true } }));
    expect(nodes.find((n) => n.id === "worker")!.position.y).toBe(rows.heads.get("worker")!.y);
    expect(edges.map((e) => (e.data as { number?: number }).number)).toEqual([undefined, 1, 2, 3, 4, 5, 6]);
  });
});

describe("its checks", () => {
  it("has nothing to say of one that is right", () => {
    expect(rules(doc())).toEqual([]);
  });

  it("finds a message to somebody who isn't made yet, or has ended, and puts it right", () => {
    const t = doc();
    const early = validateSequence({ ...t, messages: [t.messages[1]!, { id: "soon", from: "api", to: "worker", label: "wake up", style: "sync" }, ...t.messages.slice(2)] });
    const late = validateSequence({ ...t, messages: [...t.messages, { id: "again", from: "api", to: "file", label: "read it", style: "sync" }] });
    for (const [bad, fixed] of [[early, { worker: "soon" }], [late, { file: "again" }]] as const) {
      const found = lintSequence(bad).filter((f) => f.rule === "seq-not-there");
      expect(found).toHaveLength(1);
      const good = applySequenceFixes(bad).doc;
      const [[id, message]] = Object.entries(fixed) as [[string, string]];
      expect(Object.values(person(good, id))).toContain(message);
      expect(rules(good)).not.toContain("seq-not-there");
    }
  });

  it("asks a reference for its name", () => {
    const t = doc();
    expect(rules(validateSequence({ ...t, messages: t.messages.map((m) => (m.style === "ref" ? { ...m, label: " " } : m)) }))).toEqual(["seq-unnamed-ref"]);
  });
});

describe("its edits", () => {
  it("offers what could make a participant and what could end it, and sets it", () => {
    const t = doc();
    expect(lifeChoices(t, "worker").makes.map((m) => m.id)).toEqual(["start"]);
    expect(lifeChoices(t, "worker").ends.map((m) => m.id)).toEqual(["create", "delete", "done"]);
    expect(person(setLife(t, "worker", "from", null), "worker")).not.toHaveProperty("from");
    expect(person(setLife(t, "worker", "to", "delete"), "worker").to).toBe("delete");
    // One that can't changes nothing.
    expect(setLife(t, "api", "from", "done")).not.toBe(t);
    expect(setLife(t, "api", "from", "sign")).toBe(t);
  });

  it("a message becomes a reference and back, without what only the other has", () => {
    const call = { id: "m", from: "a", to: "b", label: "x", style: "sync" as const, tech: "HTTP" };
    const ref = restyleMessage(call, "ref");
    expect(ref).toEqual({ id: "m", from: "a", to: "b", label: "x", style: "ref" });
    expect(restyleMessage({ ...ref, url: "file:Y" }, "reply")).toEqual({ ...ref, style: "reply" });
  });
});
