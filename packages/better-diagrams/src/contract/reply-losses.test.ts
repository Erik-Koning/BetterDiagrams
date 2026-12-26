import { describe, expect, it } from "vitest";
import { sequenceReplyLosses, templateReplyLosses } from "./reply-losses";
import { EXAMPLE_TEMPLATE } from "./schema";
import { EXAMPLE_SEQUENCE, parseLlmSequenceReport } from "./sequence";
import { parseLlmTemplateReport } from "./validation-report";

const box = (id: string, more: object = {}) => ({ id, label: id, kind: "service", ...more });
const line = (source: string, target: string, more: object = {}) => ({ id: `${source}-${target}`, source, target, ...more });

describe("templateReplyLosses", () => {
  const losses = (doc: object, before?: string[], note = "Here it is.") => {
    const text = `${note}\n\`\`\`json\n${JSON.stringify({ version: 1, edges: [], ...doc })}\n\`\`\``;
    return templateReplyLosses(text, parseLlmTemplateReport(text), before);
  };

  it("says nothing of a sound reply, or of a repair that isn't seen on the canvas", () => {
    expect(losses(EXAMPLE_TEMPLATE)).toEqual([]);
    expect(losses({ nodes: [box("a", { colour: "red", opacity: 0.4, icon: "hsm-mark", date: "soon" }), box("a")], edges: [line("a", "a_2", { style: "wavy" })] })).toEqual([]);
  });

  it("says which line isn't there, and why", () => {
    const nodes = [box("a"), box("b")];
    expect(losses({ nodes, edges: [line("a", "paymnts")] })).toEqual(['1 line left out: there\'s no box "paymnts" for it to join.']);
    expect(losses({ nodes, edges: [line("a", "x"), line("y", "b"), line("x", "b")] })).toEqual(['3 lines left out: there\'s no box "x" or "y" for them to join.']);
    expect(losses({ nodes, edges: [1, 2, 3, 4, 5].map((i) => line("a", `x${i}`)) })).toEqual(['5 lines left out: there\'s no box "x1", "x2" or 3 others for them to join.']);
    expect(losses({ nodes, edges: [{ id: "e", source: "a" }] })).toEqual(["1 line left out: it has an end missing."]);
  });

  it("says nothing of the lines of a box this turn removed", () => {
    const nodes = [box("a")];
    expect(losses({ nodes, edges: [line("a", "cache"), line("cache", "a")] }, ["a", "cache"])).toEqual([]);
    expect(losses({ nodes, edges: [line("a", "cache"), line("a", "cahce")] }, ["a", "cache"])).toEqual(['1 line left out: there\'s no box "cahce" for it to join.']);
    expect(losses({ nodes: [box("a", { parentId: "core" })] }, ["a", "core"])).toEqual([]);
  });

  it("says what became something else, or stands somewhere else", () => {
    expect(losses({ nodes: [box("a", { kind: "robot" })] })).toEqual(['1 box drawn as a plain service: there\'s no kind "robot".']);
    expect(losses({ nodes: [box("a", { kind: "robot" }), box("b", { kind: "drone" })] })).toEqual(['2 boxes drawn as a plain service: there\'s no kind "robot" or "drone".']);
    expect(losses({ nodes: [box("a", { parentId: "core" }), { label: "No id" }], zones: [{ label: "No id" }] })).toEqual([
      "1 box left out: the reply gave it no id.",
      "1 zone left out: the reply gave it no id.",
      '1 box left at the top level: there\'s no "core" to put it in.',
    ]);
    expect(losses({ nodes: [box("a", { parentId: "b" }), box("b", { parentId: "a" })] })).toEqual(["1 box left at the top level: it was put inside itself."]);
  });

  it("reads a document a host has parsed already", () => {
    const doc = { version: 1, nodes: [box("a")], edges: [line("a", "gone")] };
    expect(templateReplyLosses(doc, parseLlmTemplateReport(JSON.stringify(doc)))).toHaveLength(1);
  });
});

describe("sequenceReplyLosses", () => {
  const losses = (change: (doc: typeof EXAMPLE_SEQUENCE) => void, before?: string[]) => {
    const doc = structuredClone(EXAMPLE_SEQUENCE);
    change(doc);
    const text = JSON.stringify(doc);
    return sequenceReplyLosses(text, parseLlmSequenceReport(text), before);
  };
  const as = <T,>(value: unknown) => value as T;

  it("says nothing of a sound reply", () => {
    expect(losses(() => {})).toEqual([]);
  });

  it("says what was left out and what is drawn as something else", () => {
    expect(losses((doc) => void doc.messages.push({ id: "m10", from: "api", to: "paymnts", label: "", style: "sync" }))).toEqual([
      '1 message left out: there\'s no participant "paymnts" for it to join.',
    ]);
    expect(
      losses((doc) => {
        doc.participants[0]!.kind = as("robot");
        doc.messages[0]!.style = as("wavy");
        doc.fragments![0]!.kind = as("maybe");
        doc.notes = [{ id: "n9", text: "x", side: "left", participant: "nobody" }];
        doc.messages.push({ id: "m10", from: null, to: null, label: "", style: "sync" });
      }),
    ).toEqual([
      "1 message left out: it has no participant at either end.",
      '1 participant drawn as a service: there\'s no kind "robot".',
      '1 message drawn as a call: there\'s no style "wavy".',
      '1 frame drawn as an opt: there\'s no kind "maybe".',
      "1 note left out: what it belongs to isn't there.",
    ]);
  });

  it("says nothing of what hung on a participant this turn removed", () => {
    const before = [...EXAMPLE_SEQUENCE.participants, ...EXAMPLE_SEQUENCE.messages].map((el) => el.id);
    const withoutPay = (doc: typeof EXAMPLE_SEQUENCE) => void (doc.participants = doc.participants.filter((p) => p.id !== "pay"));
    expect(losses(withoutPay, before)).toEqual([]);
    expect(losses(withoutPay)).not.toEqual([]);
  });
});
