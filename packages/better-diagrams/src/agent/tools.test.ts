/** The folder tools on real files, as an agent calls them. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { leaveNote } from "../disk/notes";
import { DOCUMENTS } from "./host.fixture";
import { folderTools, servable } from "./tools";

let base: string;
let root: string;
let home: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "bd-tools-")));
  root = join(base, "repo");
  home = join(base, "home");
  for (const dir of [join(root, "docs"), home]) mkdirSync(dir, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

/** An agent's session: one set of tools, which remembers what it has read. */
function session() {
  const tools = folderTools({ root, home, documents: DOCUMENTS });
  return async (name: string, args: Record<string, unknown> = {}): Promise<string> => {
    const answer = await tools.find((tool) => tool.name === name)!.run(args);
    const said = Array.isArray(answer) ? answer : answer.content;
    return said.map((part) => (part.type === "text" ? part.text : `[${part.mimeType}]`)).join("\n");
  };
}

const box = (id: string, at: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), kind: "service", ...at });
const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });
const shop = (at: Array<Record<string, unknown>> = [{}, {}]) => ({ version: 1, meta: { title: "Shop" }, nodes: [box("web", at[0]), box("api", at[1])], edges: [line("web", "api")] });
const placed = () => shop([{ x: 40, y: 500 }, { x: 640, y: 20 }]);
const put = (name: string, doc: unknown) => writeFileSync(join(root, name), typeof doc === "string" ? doc : JSON.stringify(doc));
const on = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8"));
const spots = (name: string) => Object.fromEntries(on(name).nodes.map((n: any) => [n.id, [n.x, n.y]]));
const commit = () => {
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "all");
};

describe("the folder", () => {
  it("is all the tools reach, by whatever path", async () => {
    writeFileSync(join(base, "outside.json"), JSON.stringify(shop()));
    symlinkSync(join(base, "outside.json"), join(root, "link.json"));
    symlinkSync(base, join(root, "up"));
    const call = session();
    for (const file of ["../outside.json", join(base, "outside.json"), "link.json", "up/outside.json", "docs/../../outside.json"]) {
      await expect(call("read_better_diagram", { file })).rejects.toThrow("is outside");
    }
    for (const file of ["../new.json", "up/new.json", "up/deeper/new.json"]) {
      await expect(call("write_better_diagram", { file, diagram: shop() })).rejects.toThrow("is outside");
    }
    expect(existsSync(join(base, "new.json"))).toBe(false);
    await expect(call("write_better_diagram", { file: "docs/shop.txt", diagram: shop() })).rejects.toThrow("isn't a .json file");
  });

  it("leaves a link to nothing as it is", async () => {
    symlinkSync(join(base, "gone.json"), join(root, "link.json"));
    symlinkSync(join(base, "gone"), join(root, "away"));
    for (const file of ["link.json", "away/new.json"]) {
      await expect(session()("write_better_diagram", { file, diagram: shop() })).rejects.toThrow("a link to something that isn't there");
    }
    expect(readlinkSync(join(root, "link.json"))).toBe(join(base, "gone.json"));
    expect(existsSync(join(base, "gone.json"))).toBe(false);
  });

  it("is listed by its diagrams, and its other JSON is nobody's to read or write over", async () => {
    put("package.json", { name: "repo", private: true });
    put("docs/shop.json", shop());
    const call = session();
    const list = await call("read_better_diagram");
    expect(list).toContain("- docs/shop.json: Shop (2 boxes)");
    expect(list).not.toContain("package.json");
    await expect(call("read_better_diagram", { file: "package.json" })).rejects.toThrow("not a Better Diagrams diagram");
    await expect(call("write_better_diagram", { file: "package.json", diagram: shop() })).rejects.toThrow("isn't a diagram");
    expect(on("package.json").name).toBe("repo");
  });

  it("isn't the whole disk", () => {
    expect(servable(root)).toBe(true);
    expect(servable("/")).toBe(false);
    expect(servable(join(root, "nowhere"))).toBe(false);
  });
});

describe("write_better_diagram", () => {
  it("makes a new file, and says to arrange one with no positions", async () => {
    const said = await session()("write_better_diagram", { file: "docs/new/shop.json", diagram: shop() });
    expect(said).toContain("Wrote docs/new/shop.json, a new file.");
    expect(said).toContain("Next: arrange it.");
    expect(on("docs/new/shop.json").nodes).toHaveLength(2);
  });

  it("puts no new file where programs keep their settings, and goes on with a diagram that is in such a place", async () => {
    const call = session();
    for (const file of [".claude/settings.json", ".mcp.json", "docs/.vscode/tasks.json"]) {
      await expect(call("write_better_diagram", { file, diagram: { ...shop(), hooks: {} } })).rejects.toThrow("hidden");
    }
    mkdirSync(join(root, ".github"));
    put(".github/shop.json", placed());
    expect(await call("read_better_diagram", { file: ".github/shop.json" })).toContain("api");
  });

  it("writes over a diagram only as it was last read", async () => {
    put("docs/shop.json", placed());
    const call = session();
    await expect(call("write_better_diagram", { file: "docs/shop.json", diagram: shop() })).rejects.toThrow("Read it first");
    await call("read_better_diagram", { file: "docs/shop.json" });
    // The person moves a box in the editor meanwhile.
    put("docs/shop.json", shop([{ x: 0, y: 0 }, { x: 900, y: 900 }]));
    await expect(call("write_better_diagram", { file: "docs/shop.json", diagram: shop() })).rejects.toThrow("has changed since you read it");
    expect(spots("docs/shop.json").api).toEqual([900, 900]);
    await call("read_better_diagram", { file: "docs/shop.json" });
    await call("write_better_diagram", { file: "docs/shop.json", diagram: { ...shop(), meta: { title: "Mine" } } });
    expect(on("docs/shop.json").meta.title).toBe("Mine");
  });

  it("must read again after its own arrange, which moved things", async () => {
    const call = session();
    await call("write_better_diagram", { file: "a.json", diagram: shop() });
    await call("arrange_better_diagram", { file: "a.json" });
    await expect(call("write_better_diagram", { file: "a.json", diagram: shop() })).rejects.toThrow("has changed since you read it");
  });

  it("keeps the place of a box that is given none, unless it has a new parent", async () => {
    const group = { id: "g", label: "G", kind: "group", x: 0, y: 700, w: 400, h: 300 };
    put("docs/shop.json", { ...placed(), nodes: [...placed().nodes, group] });
    const call = session();
    await call("read_better_diagram", { file: "docs/shop.json" });
    const next = { ...shop(), nodes: [box("web"), box("api", { parentId: "g" }), { id: "g", label: "G", kind: "group" }, box("db")] };
    const said = await call("write_better_diagram", { file: "docs/shop.json", diagram: next });
    expect(said).toContain("Kept the place of web, g, which you gave none.");
    expect(spots("docs/shop.json")).toEqual({ web: [40, 500], api: [undefined, undefined], g: [0, 700], db: [undefined, undefined] });
    expect(on("docs/shop.json").nodes[2]).toMatchObject({ w: 400, h: 300 });
  });

  it("writes nothing that isn't a diagram", async () => {
    await expect(session()("write_better_diagram", { file: "a.json", diagram: { hello: 1 } })).rejects.toThrow("Nothing was written");
    await expect(session()("write_better_diagram", { file: "a.json", diagram: "{oops" })).rejects.toThrow("isn't valid JSON");
    expect(existsSync(join(root, "a.json"))).toBe(false);
  });
});

describe("arrange_better_diagram", () => {
  it("lays out a new diagram whole, and after that only what was added", async () => {
    const call = session();
    await call("write_better_diagram", { file: "a.json", diagram: shop() });
    expect(await call("arrange_better_diagram", { file: "a.json" })).toContain("Arranged all of a.json");
    const was = spots("a.json");
    const doc = on("a.json");
    put("a.json", { ...doc, nodes: [...doc.nodes, box("db")], edges: [...doc.edges, line("api", "db")] });
    // In another session, too: the note is kept on disk.
    expect(await session()("arrange_better_diagram", { file: "a.json" })).toContain("Placed db in a.json");
    expect(spots("a.json")).toMatchObject(was);
  });

  const guarded = async (file: string, why: string) => {
    const call = session();
    const was = readFileSync(join(root, file), "utf8");
    const asked = await call("arrange_better_diagram", { file, scope: "all", mode: "flow" });
    expect(asked).toContain(`${file} wasn't arranged.`);
    expect(asked).toContain(why);
    expect(asked).toContain("confirmed: true");
    expect(readFileSync(join(root, file), "utf8")).toBe(was);
    expect(await call("arrange_better_diagram", { file, scope: "all", mode: "flow", confirmed: true })).toContain("Arranged all of");
    expect(readFileSync(join(root, file), "utf8")).not.toBe(was);
  };

  it("asks before it lays out again what a person arranged in the browser", async () => {
    put("a.json", placed());
    leaveNote(home, "edited", join(root, "a.json"));
    await guarded("a.json", "A person changed it in the diagram editor on");
  });

  it("asks before it lays out again what is committed", async () => {
    put("a.json", placed());
    commit();
    await guarded("a.json", "It's committed to git");
  });

  it("arranges in rows, given as text or as lines, asking first as for any other arrangement", async () => {
    put("a.json", shop());
    const call = session();
    expect(await call("arrange_better_diagram", { file: "a.json", rows: ["api", "web"] })).toContain("in the rows you gave");
    expect(spots("a.json").api![1]).toBeLessThan(spots("a.json").web![1]!);
    expect(await call("arrange_better_diagram", { file: "a.json", rows: "web nowhere" })).toContain("There's no box nowhere");
    leaveNote(home, "edited", join(root, "a.json"));
    expect(await call("arrange_better_diagram", { file: "a.json", rows: "web api" })).toContain("confirmed: true");
  });

  it("untangles the rows when asked, keeps the order of a row marked for it, and says so without rows", async () => {
    const names = ["a", "b", "c", "d"];
    const node = (id: string) => ({ id, kind: "service", label: id });
    const crossed = { version: 1, meta: { title: "Pairs" }, nodes: [...names, ...names.map((n) => `${n}2`)].map(node), edges: names.map((n) => ({ id: `e${n}`, source: n, target: `${n}2` })) };
    const call = session();
    const order = () => { const at = spots("p.json"); return names.map((n) => `${n}2`).sort((x, y) => at[x]![0] - at[y]![0]).join(" "); };
    const rows = "a b c d\nd2 c2 b2 a2";
    put("p.json", crossed);
    await call("arrange_better_diagram", { file: "p.json", rows });
    expect(order()).toBe("d2 c2 b2 a2");
    put("p.json", crossed);
    expect(await call("arrange_better_diagram", { file: "p.json", rows, untangle: true, confirmed: true })).toContain("the order that crosses fewest lines");
    const at = spots("p.json");
    // Each stands under its own, in whatever order that leaves them.
    for (const n of names) expect(Math.abs(at[n]![0] - at[`${n}2`]![0])).toBeLessThan(60);
    put("p.json", crossed);
    await call("arrange_better_diagram", { file: "p.json", rows: "> a b c d\n> d2 c2 b2 a2", untangle: true, confirmed: true });
    expect(order()).toBe("d2 c2 b2 a2");
    expect(await call("arrange_better_diagram", { file: "p.json", untangle: true, confirmed: true })).toContain("rows");
  });

  it("compares arrangements without choosing one, and says what to ask for to get each", async () => {
    put("a.json", placed());
    const was = readFileSync(join(root, "a.json"), "utf8");
    const said = await session()("compare_better_diagram_layouts", { file: "a.json", rows: "web\napi" });
    expect(said).toMatch(/A\. Your rows: .* arrange_better_diagram with these rows\.\nB\. As it is now: .* Leave it as it is\./);
    expect(said).toMatch(/arrange_better_diagram with mode "\w+"/);
    expect(readFileSync(join(root, "a.json"), "utf8")).toBe(was);
  }, 40_000);

  it("says no to a scope or a mode there isn't", async () => {
    put("a.json", placed());
    await expect(session()("arrange_better_diagram", { file: "a.json", scope: "everything" })).rejects.toThrow("scope is one of all, new, polish");
  });
});

describe("the rest", () => {
  it("builds by id, leaving what is there where it is, and says nothing of an Undo there isn't", async () => {
    put("a.json", placed());
    const said = await session()("build_better_diagram", { file: "a.json", ops: [{ op: "add_below", id: "api", label: "Payments", newId: "pay" }] });
    expect(said).toContain("New boxes: pay.");
    expect(said).not.toContain("Undo");
    expect(spots("a.json")).toMatchObject({ web: [40, 500], api: [640, 20] });
    expect(on("a.json").nodes.map((n: any) => n.id)).toEqual(["web", "api", "pay"]);
  });

  it("checks, and repairs when asked to", async () => {
    put("a.json", { ...placed(), edges: [line("web", "api"), line("web", "gone")] });
    const call = session();
    const was = readFileSync(join(root, "a.json"), "utf8");
    expect(await call("validate_better_diagram", { file: "a.json" })).toContain("would repair or drop 1 thing");
    expect(readFileSync(join(root, "a.json"), "utf8")).toBe(was);
    expect(await call("validate_better_diagram", { file: "a.json", fix: true })).toContain("Repaired a.json");
    expect(on("a.json").edges).toHaveLength(1);
  });

  it("reports progress on one box", async () => {
    put("a.json", placed());
    await session()("update_better_diagram_state", { file: "a.json", patch: { nodes: { api: { data: { status: "live" } } } } });
    expect(on("a.json").nodes[1].data.status).toBe("live");
    expect(spots("a.json").api).toEqual([640, 20]);
  });

  it("gives the format, with the app's own kinds, tailored to a file", async () => {
    put("seq.json", { version: 1, participants: [{ id: "a", label: "A" }], messages: [] });
    const call = session();
    expect(await call("get_better_diagrams_schema")).toContain("vault");
    expect(await call("get_better_diagrams_schema", { file: "seq.json" })).toContain("participants");
    await expect(call("get_better_diagrams_schema", { methods: ["nope"] })).rejects.toThrow("methods is one of bpmn");
  });

  it("takes turns, so two changes at once both land", async () => {
    put("a.json", placed());
    const call = session();
    await Promise.all(["One", "Two", "Three"].map((label) => call("build_better_diagram", { file: "a.json", ops: [{ op: "add_below", id: "api", label }] })));
    expect(on("a.json").nodes.map((n: any) => n.label)).toEqual(["WEB", "API", "One", "Two", "Three"]);
  });

  it("reads what is left out as null as left out", async () => {
    put("a.json", placed());
    const call = session();
    expect(await call("export_better_diagram", { file: "a.json", as: "mermaid", to: null, level: null })).toContain("flowchart");
    expect(await call("import_better_diagram", { text: "- One\n  - Two", file: null, to: "list.json" })).toContain("Wrote list.json");
  });
});

describe("a box its file gives no position", () => {
  // Somewhere a person put things, and one box nobody has placed.
  const waiting = () => ({ ...placed(), nodes: [...placed().nodes, box("late")] });

  it("has none still after a change that wasn't about it", async () => {
    const call = session();
    put("a.json", waiting());
    await call("import_better_diagram", { text: "name,incidents\nWEB,3\nLATE,4", into: "a.json" });
    expect(on("a.json").nodes[2].data.incidents).toBe(4);
    expect(on("a.json").nodes[2]).not.toHaveProperty("x");
    await call("build_better_diagram", { file: "a.json", ops: [{ op: "connect", from: "api", to: "late" }] });
    expect(on("a.json").edges).toHaveLength(2);
    expect(on("a.json").nodes[2]).not.toHaveProperty("x");
    expect(await call("validate_better_diagram", { file: "a.json" })).toContain("late");
    await call("arrange_better_diagram", { file: "a.json", scope: "new" });
    expect(on("a.json").nodes[2].x).toEqual(expect.any(Number));
    expect(spots("a.json").web).toEqual([40, 500]);
  });
});

describe("other formats", () => {
  it("become a file each, whatever they are called", async () => {
    const long = "How a customer's request travels through the gateway and the order service";
    const page = (names: string[]) => names.map((name, i) => `## ${name}\n\n\`\`\`mermaid\nflowchart LR\n  a[Box ${i + 1}] --> b\n\`\`\`\n`).join("\n");
    put("notes.md", page(["C", "C++", "???", "!!!", `${long} today`, `${long} after the change`]));
    const said = await session()("import_better_diagram", { file: "notes.md" });
    const files = [...said.matchAll(/Wrote (\S+\.json)/g)].map((m) => m[1]!);
    expect(files.slice(0, 4)).toEqual(["notes-c.json", "notes-c-2.json", "notes-diagram.json", "notes-diagram-2.json"]);
    expect(new Set(files).size).toBe(6);
    expect(files.map((file) => on(file).nodes[0].label)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Box ${n}`));
  });

  it("are neither read from hidden files nor written to them, or to anything an export isn't", async () => {
    const call = session();
    put("a.json", placed());
    put(".env.demo", "KEY=value\nOTHER=value");
    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    await expect(call("import_better_diagram", { file: ".env.demo", to: "b.json" })).rejects.toThrow("hidden");
    await expect(call("export_better_diagram", { file: "a.json", as: "mermaid", to: ".git/hooks/a.mmd" })).rejects.toThrow("hidden");
    for (const to of ["build.sh", "Makefile", "deck.md", "deck.pptx"]) {
      await expect(call("export_better_diagram", { file: "a.json", as: to === "deck.md" ? "pptx" : "mermaid", to })).rejects.toThrow("isn't a name for");
      expect(existsSync(join(root, to))).toBe(false);
    }
    // One file by two names, where the disk takes no notice of case.
    await expect(call("export_better_diagram", { file: "a.json", as: "mermaid", to: "A.JSON", replace: true })).rejects.toThrow("no format here is one");
    expect(on("a.json").nodes).toHaveLength(2);
  });
});
