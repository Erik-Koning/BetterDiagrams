/**
 * c4.test.ts — which C4 level a canvas shows: what the document states, else
 * what its top canvas holds, and every drill counted on from there.
 */
import { describe, expect, it } from "vitest";
import { asC4Level, c4LevelMismatches, drillDepth, levelAt, levelLabelAt, setTopLevel, topLevel } from "./c4";
import { diffTemplates } from "./diff";
import { scopedView } from "./scope";
import { sequenceFromTemplate } from "./sequence";
import { lintTemplate } from "./lint";
import { DIAGRAM_SYSTEM_PROMPT, KIND_SHAPES, NODE_KINDS, buildSystemPrompt, validateTemplate } from "./schema";
import { validateTemplateReport } from "./validation-report";

const node = (id: string, kind: string, parentId: string | null = null) => ({ id, label: id, kind, parentId, x: 0, y: 0 });
const doc = (nodes: ReturnType<typeof node>[], meta?: Record<string, unknown>) =>
  validateTemplate({ version: 1, ...(meta ? { meta } : {}), nodes, edges: [] });

describe("topLevel", () => {
  it("is what the document states", () => {
    const stated = doc([node("api", "service"), node("db", "database")], { level: "component" });
    expect(topLevel(stated)).toEqual({ level: "component", stated: true });
  });

  it("is the container level when the top canvas holds a container", () => {
    for (const kind of ["database", "queue", "gateway", "llm", "aws-lambda"]) {
      expect(topLevel(doc([node("api", "service"), node("x", kind)]))).toEqual({ level: "container", stated: false });
    }
  });

  it("is the context level for people, systems and plain boxes, as it always was", () => {
    expect(topLevel(doc([node("user", "actor"), node("shop", "system"), node("bank", "external")])).level).toBe("context");
    expect(topLevel(doc([node("web", "service"), node("pay", "service")])).level).toBe("context");
    expect(topLevel(doc([])).level).toBe("context");
  });

  it("reads the top canvas only: what is a drill down doesn't count, what is in a frame does", () => {
    // A database INSIDE a system is one drill down — the top canvas is still the context.
    expect(topLevel(doc([node("shop", "system"), node("db", "database", "shop")])).level).toBe("context");
    // A group is a frame on the same canvas, so its database is on the top canvas.
    expect(topLevel(doc([node("tier", "group"), node("db", "database", "tier")])).level).toBe("container");
  });

  it("has none for a plan, a process or a data model", () => {
    expect(topLevel(doc([node("a", "task"), node("b", "task"), node("m", "milestone")])).level).toBeNull();
    expect(topLevel(doc([node("s", "start"), node("p", "process"), node("d", "decision")])).level).toBeNull();
    expect(topLevel(doc([node("orders", "table"), node("lines", "table")])).level).toBeNull();
    // Notes and frames are neither: one service among annotations is still an architecture.
    expect(topLevel(doc([node("api", "service"), node("note", "text"), node("g", "group")])).level).toBe("context");
  });
});

describe("a client: an application beside an actor, its user without one", () => {
  const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });
  const withUser = validateTemplate({
    version: 1,
    nodes: [node("u", "actor"), node("web", "client"), node("api", "service")],
    edges: [edge("u", "web"), edge("web", "api")],
  });
  const alone = validateTemplate({ version: 1, nodes: [node("web", "client"), node("api", "service")], edges: [edge("web", "api")] });

  it("makes the canvas the container level beside an actor, and leaves it the context without one", () => {
    expect(topLevel(withUser)).toEqual({ level: "container", stated: false });
    expect(topLevel(alone)).toEqual({ level: "context", stated: false });
  });

  it("is a participant of its own in a derived sequence beside an actor, and the actor without one", () => {
    const kinds = (t: typeof withUser) => Object.fromEntries(sequenceFromTemplate(t).participants.map((p) => [p.id, p.kind]));
    expect(kinds(withUser)).toEqual({ u: "actor", web: "service", api: "service" });
    expect(kinds(alone)).toEqual({ web: "actor", api: "service" });
  });
});

describe("levelAt and levelLabelAt", () => {
  it("count each drill on from the top level", () => {
    const context = doc([node("shop", "system")], { level: "context" });
    expect([0, 1, 2, 3, 4].map((d) => levelLabelAt(context, d))).toEqual([
      "C1 · Context",
      "C2 · Containers",
      "C3 · Components",
      "C4 · Code",
      "C4+ · Code",
    ]);
    expect(levelAt(context, 9)).toBe("code");
  });

  it("name the inside of a container components when the document opens on its containers", () => {
    const containers = doc([node("api", "service"), node("db", "database"), node("handler", "service", "api")]);
    expect(levelLabelAt(containers, 0)).toBe("C2 · Containers");
    expect(levelLabelAt(containers, 1)).toBe("C3 · Components");
    expect(levelAt(containers, 1)).toBe("component");
  });

  it("number the levels of a document that has no C4 level", () => {
    const plan = doc([node("a", "task"), node("b", "task")]);
    expect(levelLabelAt(plan, 0)).toBe("Level 1");
    expect(levelLabelAt(plan, 2)).toBe("Level 3");
    expect(levelAt(plan, 1)).toBeNull();
  });
});

describe("setTopLevel", () => {
  it("states the level, keeps what else meta holds, and takes it back", () => {
    const base = doc([node("api", "service")], { title: "Shop", versionTag: "v2" });
    const stated = setTopLevel(base, "container");
    expect(stated.meta).toEqual({ title: "Shop", versionTag: "v2", level: "container" });
    expect(validateTemplate(stated).meta).toEqual(stated.meta);
    expect(setTopLevel(stated, "container")).toBe(stated);
    expect(setTopLevel(stated, null).meta).toEqual(base.meta);
    expect(setTopLevel(base, null)).toBe(base);
  });

  it("keeps a document's per-level views last, where validation keeps them", () => {
    const views = { api: { nodes: { "ghost:db": { x: 1, y: 2 } } } } as never;
    const stated = setTopLevel({ ...doc([node("api", "service")]), meta: { title: "Shop", views } }, "context");
    expect(Object.keys(stated.meta!)).toEqual(["title", "level", "views"]);
  });

  it("leaves no empty meta behind", () => {
    const bare = doc([node("api", "service")]);
    expect("meta" in setTopLevel(setTopLevel(bare, "context"), null)).toBe(false);
  });
});

describe("meta.level in a document", () => {
  it("is kept when it is a level and dropped, with a note, when it isn't", () => {
    expect(doc([], { level: "container" }).meta?.level).toBe("container");
    expect(asC4Level("landscape")).toBeUndefined();
    const { template, issues } = validateTemplateReport({ version: 1, meta: { level: "landscape" }, nodes: [], edges: [] });
    expect(template.meta?.level).toBeUndefined();
    expect(issues.some((i) => i.path === "/meta/level")).toBe(true);
  });

  it("reads a level as a person writes it — the pill's own words typed back — and says so", () => {
    for (const [written, level] of [["C2", "container"], ["Containers", "container"], [2, "container"], ["System context", "context"], ["c3", "component"], ["C4", "code"]] as const) {
      const { template, issues } = validateTemplateReport({ version: 1, meta: { title: "x", level: written }, nodes: [], edges: [] });
      expect(template.meta).toEqual({ title: "x", level });
      expect(issues.map((i) => i.message)).toEqual([`${JSON.stringify(written)} was read as the level "${level}".`]);
    }
    // The word itself, as it should be: nothing to say.
    expect(validateTemplateReport({ version: 1, meta: { level: "container" }, nodes: [], edges: [] }).issues).toEqual([]);
  });
});

describe("c4LevelMismatches", () => {
  it("says nothing about a document that states no level", () => {
    expect(c4LevelMismatches(doc([node("user", "actor"), node("db", "database")]))).toEqual([]);
  });

  it("finds a container on a stated context level", () => {
    const mixed = doc([node("user", "actor"), node("shop", "system"), node("db", "database")], { level: "context" });
    const found = c4LevelMismatches(mixed);
    expect(found.map((m) => m.nodeId)).toEqual(["db"]);
    expect(found[0].message).toContain("an application or a data store on a context diagram");
    expect(lintTemplate(mixed).filter((f) => f.rule === "c4-level").map((f) => f.nodeIds)).toEqual([["db"]]);
  });

  it("finds an application on a context canvas too, as the prompt says there are none", () => {
    const apps = doc([node("shop", "system"), node("api", "service"), node("web", "client"), node("bank", "external")], { level: "context" });
    expect(c4LevelMismatches(apps).map((m) => m.nodeId)).toEqual(["api", "web"]);
  });

  it("looks through a frame, which is the same canvas, and stops at a box, which is a level in", () => {
    const framed = doc([node("acme", "group"), node("db", "database", "acme")], { level: "context" });
    expect(c4LevelMismatches(framed).map((m) => m.nodeId)).toEqual(["db"]);
    // The shape the prompt asks for: a system's containers are its children.
    const nested = doc([node("shop", "system"), node("api", "service", "shop"), node("db", "database", "shop")], { level: "context" });
    expect(c4LevelMismatches(nested)).toEqual([]);
  });

  it("says nothing of the people and neighbouring systems a container or component diagram shows", () => {
    // C4's own component diagram: the user, the UI, the service, the database, the system next door.
    for (const level of ["container", "component"]) {
      const flat = doc(
        [node("user", "actor"), node("ui", "client"), node("api", "service"), node("db", "database"), node("crm", "system"), node("bank", "external")],
        { level },
      );
      expect(c4LevelMismatches(flat), level).toEqual([]);
    }
    const drilled = doc(
      [node("shop", "system"), node("api", "service", "shop"), node("user", "actor", "shop"), node("admin", "actor", "api"), node("crm", "system", "api")],
      { level: "context" },
    );
    expect(c4LevelMismatches(drilled)).toEqual([]);
  });

  it("is quiet for a node that asks to be left alone", () => {
    const ignored = validateTemplate({
      version: 1,
      meta: { level: "context" },
      nodes: [{ ...node("db", "database"), tags: ["lint-ignore"] }],
      edges: [],
    });
    expect(lintTemplate(ignored).filter((f) => f.rule === "c4-level")).toEqual([]);
  });
});

describe("the actor, icon and system kinds", () => {
  it("are built in, an actor and an icon as their icon alone", () => {
    for (const kind of ["actor", "icon", "system"]) expect(NODE_KINDS).toContain(kind);
    expect(KIND_SHAPES.actor).toBe("icon");
    expect(KIND_SHAPES.icon).toBe("icon");
    expect(KIND_SHAPES.system).toBeUndefined();
    const [actor, icon] = doc([
      { id: "p", label: "Patient", kind: "actor", parentId: null } as never,
      { id: "l", label: "Field laptop", kind: "icon", icon: "laptop", parentId: null } as never,
    ]).nodes;
    // The box is the icon's size: twice an icon in a card, unless the document says.
    expect([actor.w, actor.h]).toEqual([48, 48]);
    expect([icon.w, icon.h, icon.icon]).toEqual([48, 48, "laptop"]);
  });

  it("leave a document's own \"person\" kind the card it was", () => {
    // An org chart's cards, a "Customers" box: not ours to redraw.
    expect(NODE_KINDS).not.toContain("person");
    expect(KIND_SHAPES.person).toBeUndefined();
    const [person] = doc([{ id: "ceo", label: "CEO", kind: "person", parentId: null } as never]).nodes;
    expect([person.w, person.h]).toEqual([170, 76]);
  });

  it("are not asked for an owning team like a component, in an actor's case", () => {
    const owned = validateTemplate({
      version: 1,
      nodes: [
        { ...node("api", "service"), team: "Platform" },
        node("user", "actor"),
      ],
      edges: [{ id: "e", source: "user", target: "api" }],
    });
    expect(lintTemplate(owned).filter((f) => f.rule === "missing-owner")).toEqual([]);
  });
});

describe("the system prompt", () => {
  it("offers the level in meta and says how people, systems and levels work", () => {
    expect(DIAGRAM_SYSTEM_PROMPT).toContain('"level":"context|container|component|code"');
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("PEOPLE AND C4 LEVELS");
    expect(DIAGRAM_SYSTEM_PROMPT).toContain('"client" is a client APPLICATION');
    expect(DIAGRAM_SYSTEM_PROMPT).toMatch(/actor\|icon\|system/);
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("ICONS ON THEIR OWN");
  });

  it("names all four levels by their number, and says what each one holds", () => {
    for (const [level, number] of [["context", "C1"], ["container", "C2"], ["component", "C3"], ["code", "C4"]]) {
      expect(DIAGRAM_SYSTEM_PROMPT).toContain(`"${level}" (${number}) = `);
    }
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("the level the user names when they ask for a C1, C2, C3 or C4");
    // A neighbouring system is one box either way: a third party's, or one of the organisation's own.
    expect(DIAGRAM_SYSTEM_PROMPT).toContain('"external" for a third party\'s, "system" for another of the organisation\'s own');
  });

  it("has a simple request drawn as one canvas, at whichever level its boxes are", () => {
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("otherwise the ONE level that fits what the boxes are");
    expect(DIAGRAM_SYSTEM_PROMPT).toContain('"component" when they are the parts of a single application');
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("ONE canvas at that level with no box given children of its own, unless the user asks for several levels");
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("a \"group\" framing boxes is not a level, and stays");
  });
});

describe("drillDepth: one count of how far in a canvas is", () => {
  const nested = doc(
    [node("backend", "group"), node("api", "service", "backend"), node("handler", "service", "api"), node("fn", "service", "handler")],
    { level: "container" },
  );

  it("counts the boxes opened, and never a frame", () => {
    expect(drillDepth(nested, null)).toBe(0);
    expect(drillDepth(nested, "missing")).toBe(0);
    // Inside the group is still the canvas the group sits on.
    expect(drillDepth(nested, "backend")).toBe(0);
    // Inside `api` is one level in, whether or not the group was opened on the way.
    expect(drillDepth(nested, "api")).toBe(1);
    expect(drillDepth(nested, "handler")).toBe(2);
    expect(levelLabelAt(nested, drillDepth(nested, "api"))).toBe("C3 · Components");
    expect(levelLabelAt(nested, drillDepth(nested, "backend"))).toBe("C2 · Containers");
  });

  it("takes a host's own frame kinds", () => {
    const zoned = validateTemplate(
      { version: 1, meta: { level: "container" }, nodes: [node("eu", "region"), node("api", "service", "eu")], edges: [] },
      { knownKinds: ["region"] },
    );
    // To a host that never said `region` frames its contents, it is a box.
    expect(drillDepth(zoned, "api")).toBe(2);
    expect(drillDepth(zoned, "api", { containerKinds: ["group", "region"] })).toBe(1);
  });

  it("is what a level's own view states, so an export of it is the diagram on screen", () => {
    const model = doc([node("shop", "system"), node("api", "service", "shop"), node("ctl", "service", "api")], { level: "context" });
    expect(scopedView(model, "shop").meta?.level).toBe("container");
    expect(scopedView(model, "api").meta?.level).toBe("component");
    expect(topLevel(scopedView(model, "shop"))).toEqual({ level: "container", stated: true });
    // A document that states no level states none in its views either.
    expect(scopedView(doc([node("api", "service"), node("ctl", "service", "api")]), "api").meta?.level).toBeUndefined();
  });
});

describe("a data model in a host's own kinds", () => {
  it("has no C4 level once the host says which kinds hold rows", () => {
    const entities = validateTemplate(
      { version: 1, nodes: [node("customer", "entity"), node("order", "entity"), node("line", "entity")], edges: [] },
      { knownKinds: ["entity", "view"] },
    );
    // Unknown kinds are boxes, and boxes are an architecture.
    expect(topLevel(entities).level).toBe("context");
    const opts = { recordKinds: ["entity", "view"] };
    expect(topLevel(entities, opts).level).toBeNull();
    expect(levelLabelAt(entities, 1, opts)).toBe("Level 2");
  });
});

describe("checks that are not about people or things", () => {
  it("do not call a person in a loop a dependency cycle", () => {
    const context = validateTemplate({
      version: 1,
      nodes: [node("customer", "actor"), node("bank", "system"), node("email", "external")],
      edges: [
        { id: "e1", source: "customer", target: "bank" },
        { id: "e2", source: "bank", target: "email" },
        { id: "e3", source: "email", target: "customer" },
      ],
    });
    expect(lintTemplate(context).filter((f) => f.rule === "no-cycles")).toEqual([]);
    // Software calling itself in a ring is still one.
    const ring = validateTemplate({
      version: 1,
      nodes: [node("a", "service"), node("b", "service")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "a" },
      ],
    });
    expect(lintTemplate(ring).filter((f) => f.rule === "no-cycles")).toHaveLength(1);
  });

  it("do not ask which team owns a truck", () => {
    const owned = validateTemplate({
      version: 1,
      nodes: [{ ...node("api", "service"), team: "Platform" }, node("truck", "icon"), node("driver", "actor")],
      edges: [],
    });
    expect(lintTemplate(owned).filter((f) => f.rule === "missing-owner")).toEqual([]);
  });
});

describe("what the validation report says about a legend", () => {
  const issues = (legend: unknown) =>
    validateTemplateReport({ version: 1, nodes: [], edges: [], settings: { legend } }).issues.map((i) => i.path);

  it("is silent for one that is kept whole", () => {
    expect(issues({ symbols: "show", lineStyles: { dashed: "Events" }, lineColors: { amber: "Data" } })).toEqual([]);
  });

  it("names everything it dropped or cut", () => {
    expect(issues("show")).toEqual(["/settings/legend"]);
    expect(issues({ lineColors: { red: "Errors" } })).toEqual(["/settings/legend/lineColors/red"]);
    expect(issues({ lineColors: { sky: 5 } })).toEqual(["/settings/legend/lineColors/sky"]);
    expect(issues({ lineStyles: { dashed: "x".repeat(80) } })).toEqual(["/settings/legend/lineStyles/dashed"]);
    expect(issues({ symbols: "show", key: true })).toEqual(["/settings/legend/key"]);
    expect(issues({ lineStyles: ["dashed"] })).toEqual(["/settings/legend/lineStyles"]);
  });
});

describe("the prompt, where it used to contradict itself", () => {
  it("gives an icon a size only when placement is the model's to give", () => {
    expect(buildSystemPrompt()).toContain('"w" and "h", equal, are its size');
    const content = buildSystemPrompt({ geometry: false });
    expect(content).toContain("ICONS ON THEIR OWN");
    expect(content).toContain("NEVER emit x/y/w/h on nodes");
    expect(content).not.toContain('"w" and "h", equal, are its size');
  });

  it("no longer tells a model to leave settings out and to write a legend into it", () => {
    expect(DIAGRAM_SYSTEM_PROMPT).not.toContain('omit the "settings" key otherwise');
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("settings.legend is the key to the diagram's notation");
  });
});

describe("which side an icon's name is on", () => {
  it("is placement, not architecture: moving it is not a change to review", () => {
    const before = doc([node("user", "actor")]);
    const after = validateTemplate({ ...before, nodes: [{ ...before.nodes[0], captionSide: "right" }] });
    expect(after.nodes[0].captionSide).toBe("right");
    const diff = diffTemplates(before, after);
    expect(diff.nodes.changed).toEqual([]);
  });
});
