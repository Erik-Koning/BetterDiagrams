import { describe, expect, it } from "vitest";
import { lintTemplate } from "./index";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { scopedView } from "./scope";
import { hasThreats, lineThreats, listThreats, threatLegend, threatMark, threatMarks, threatRowMembers, threatsCsv, threatsMarkdown, threatsOf, usualThreats, validateThreats } from "./threats";

const doc = (nodes: object[], edges: object[] = [], settings?: object) =>
  validateTemplate({ version: 1, nodes: nodes.map((n) => ({ kind: "service", ...n })), edges, ...(settings ? { settings } : {}) } as never) as DiagramTemplate;
const everything = (d: DiagramTemplate) => new Set(d.nodes.map((n) => n.id));
const OPEN = { type: "tampering", text: "A price is changed on its way" };
const SETTLED = { type: "spoofing", status: "mitigated", answer: "Keys are pinned" };

describe("what is stored", () => {
  it("reads STRIDE by its other names, and a word of the author's as it was written", () => {
    expect(validateThreats([{ type: "T" }, { type: "DoS" }, { type: "Information Disclosure" }, { type: "Linkability" }, "spoofing"])).toEqual([
      { type: "tampering" }, { type: "denial-of-service" }, { type: "information-disclosure" }, { type: "Linkability" }, { type: "spoofing" },
    ]);
  });

  it("keeps a severity and a status it knows, by the words other tools use for them", () => {
    expect(validateThreats([{ type: "spoofing", severity: "HIGH", status: "Closed", answer: " done " }])).toEqual([{ type: "spoofing", severity: "high", status: "mitigated", answer: "done" }]);
    expect(validateThreats([{ type: "spoofing", severity: "awful", status: "maybe" }])).toEqual([{ type: "spoofing" }]);
    // Words every object answers to are not among them.
    expect(validateThreats([{ type: "constructor", status: "toString" }])).toEqual([{ type: "constructor" }]);
  });

  it("drops what says nothing, and a second that says the same", () => {
    expect(validateThreats([{}, null, 4, { text: "Lost laptop" }, { text: "Lost laptop" }])).toEqual([{ type: "Other", text: "Lost laptop" }]);
    expect(validateThreats([])).toBeUndefined();
    expect(validateThreats("tampering")).toBeUndefined();
  });

  it("is kept on a box and a line by a round trip, and reads STRIDE's tags beside it", () => {
    const d = doc([{ id: "a", threats: [OPEN], tags: ["tampering", "spoofing", "pci"] }, { id: "b" }], [{ id: "l", source: "a", target: "b", threats: [SETTLED] }]);
    expect(validateTemplate(JSON.parse(JSON.stringify(d)))).toEqual(d);
    // The tag its list already speaks of isn't a second threat.
    expect(threatsOf(d.nodes[0]!)).toEqual([OPEN, { type: "spoofing" }]);
    expect(hasThreats(d)).toBe(true);
    expect(hasThreats(doc([{ id: "a", tags: ["pci"] }]))).toBe(false);
  });

  it("asks of data what is usual for data", () => {
    expect(usualThreats("dfd-entity")).toEqual(["spoofing", "repudiation"]);
    expect(usualThreats("line")).not.toContain("spoofing");
    expect(usualThreats("dfd-process")).toHaveLength(6);
  });
});

describe("the marks", () => {
  it("count what is open, and turn when nothing is", () => {
    expect(threatMark({ threats: [OPEN as never] })?.text).toBe("1 threat open");
    expect(threatMark({ threats: [OPEN, SETTLED] as never })?.text).toBe("1 of 2 threats open");
    const done = threatMark({ threats: [SETTLED as never] })!;
    expect(done.text).toBe("1 threat settled");
    expect(done.color).not.toBe(threatMark({ threats: [OPEN as never] })!.color);
    expect(threatMark({})).toBeUndefined();
  });

  const nested = () =>
    doc(
      [{ id: "shop", kind: "system" }, { id: "vault", parentId: "shop", threats: [OPEN] }, { id: "api", parentId: "shop" }, { id: "bank" }],
      [{ id: "in", source: "api", target: "vault", threats: [SETTLED] }, { id: "out", source: "vault", target: "bank", threats: [{ type: "repudiation" }] }],
    );

  it("a closed box speaks for what is inside it, its inner lines too, and an open one doesn't", () => {
    const d = nested();
    const closed = threatMarks(d, new Set(["shop", "bank"]));
    expect(closed.nodes.get("shop")?.text).toBe("1 of 2 threats open");
    expect([...closed.edges.keys()]).toEqual(["out"]);
    const open = threatMarks(d, everything(d));
    expect([...open.nodes.keys()]).toEqual(["vault"]);
    expect([...open.edges.keys()].sort()).toEqual(["in", "out"]);
  });

  it("are left off when the document or a reader says so, and can be asked for all the same", () => {
    const d = doc([{ id: "a", threats: [OPEN] }], [], { threats: "hide" });
    expect(d.settings?.threats).toBe("hide");
    expect(threatMarks(d, everything(d)).nodes.size).toBe(0);
    expect(threatMarks(d, everything(d), true).nodes.size).toBe(1);
    expect(doc([{ id: "a" }], [], { threats: "show" }).settings).toBeUndefined();
  });

  it("are explained by a legend row each, which knows its boxes and lines", () => {
    const d = nested();
    const marks = threatMarks(d, everything(d));
    expect(threatLegend(marks).map((row) => [row.label, row.count])).toEqual([["Open threats", 2], ["Settled threats", 1]]);
    expect(threatRowMembers(marks, "threats:open")).toEqual({ nodes: new Set(["vault"]), edges: new Set(["out"]) });
    expect(threatRowMembers(marks, "threats:settled")).toEqual({ nodes: new Set(), edges: new Set(["in"]) });
    expect(threatRowMembers(marks, "rule-1")).toBeNull();
  });

  it("a line that stands for others says what threatens them", () => {
    expect(lineThreats({ threats: [SETTLED as never], under: [{ threats: [OPEN] }, {}] })).toHaveLength(2);
    // On a level made from the one above, too.
    const level = scopedView(nested(), "shop");
    expect(level.edges.some((e) => lineThreats(e).some((t) => t.type === "repudiation"))).toBe(true);
  });
});

describe("the list", () => {
  const d = doc(
    [{ id: "a", label: "Till", threats: [{ type: "spoofing", severity: "low" }, { ...SETTLED, text: "A copied key", severity: "critical" }] }, { id: "b", label: "Bank", tags: ["repudiation"] }],
    [{ id: "l", source: "a", target: "b", label: "Card details", threats: [{ ...OPEN, severity: "critical" }] }],
  );

  it("has the open ones first and the worst of them at the top, and says where each is", () => {
    expect(listThreats(d).map((t) => [t.where, t.type, t.index])).toEqual([
      ["Card details (Till → Bank)", "tampering", 0], ["Till", "spoofing", 0], ["Bank", "repudiation", -1], ["Till", "spoofing", 1],
    ]);
  });

  it("goes out as a table no cell of which breaks", () => {
    const nasty = doc([{ id: "a", label: 'Till, "front"', threats: [{ type: "tampering", text: "=1+1 | *all*" }] }]);
    expect(threatsCsv(nasty)).toBe('Where,Threat,What could happen,Severity,Status,Answer,Id\n"Till, ""front""",Tampering,\'=1+1 | *all*,,Open,,a\n');
    expect(threatsMarkdown(nasty)).toContain("=1+1 \\| \\*all\\*");
    expect(threatsMarkdown(doc([{ id: "a" }]))).toBe("");
  });
});

describe("the checks", () => {
  const rules = (d: DiagramTemplate) => lintTemplate(d).filter((f) => f.rule.startsWith("threat-")).map((f) => [f.rule, f.message]);
  it("name what is open, and what was settled without a word", () => {
    const found = rules(doc([{ id: "a", label: "Till", kind: "dfd-process", threats: [OPEN, { type: "spoofing", status: "accepted" }] }]));
    expect(found.map(([rule]) => rule).sort()).toEqual(["threat-answer", "threat-open"]);
    expect(found.every(([, message]) => message!.includes("Till"))).toBe(true);
    expect(rules(doc([{ id: "a", threats: [SETTLED] }]))).toEqual([]);
  });
});
