/** One diagram arranged several ways: what is on the sheet, and that the one picked is the one drawn. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ARRANGE_FIXTURES } from "../contract/arrange.fixtures";
import { arrangeDiagram } from "./arrange";
import { compareLayouts, optionLines } from "./compare";
import { HOST } from "./host.fixture";
// @ts-expect-error -- a command's own script, which ships as it is, with no types
import { EXTENSION, vscodeLink } from "../../bin/open-in-vscode.mjs";

const box = (id: string, rest: Record<string, unknown> = {}) => ({ id, label: `Box ${id}`, kind: "service", ...rest });
const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, label: "" });
const doc = (nodes: unknown[], edges: unknown[] = [], rest = {}) => JSON.stringify({ version: 1, nodes, edges, ...rest });
const SHOP = [box("web"), box("api"), { id: "core", label: "Core", kind: "group" }, box("orders", { parentId: "core" }), box("stock", { parentId: "core" }), box("mail")];
const LINES = [line("web", "api"), line("api", "orders"), line("orders", "stock"), line("api", "mail"), line("stock", "mail")];
const ROWS = "web api mail\ncore core core\n[core]\norders stock";

const compare = async (text: string, request?: Parameters<typeof compareLayouts>[3]) => {
  const sheet = await compareLayouts(HOST, "a.json", text, request);
  if ("report" in sheet) throw new Error(sheet.report);
  return sheet;
};

describe("compareLayouts", () => {
  it("puts the rows first, then the diagram as it stands, then the editor's best, four at most", async () => {
    const spread = SHOP.map((n, i) => ({ ...n, x: i * 60, y: (i % 2) * 40, ...(n.id === "core" ? { w: 500, h: 300 } : {}) }));
    const sheet = await compare(doc(spread, LINES), { rows: ROWS });
    expect(sheet.options.map((o) => o.letter).join("")).toBe("ABCD".slice(0, sheet.options.length));
    expect(sheet.options.slice(0, 2).map((o) => o.name)).toEqual(["Your rows", "As it is now"]);
    expect(sheet.options[1]!.text).toBe(doc(spread, LINES));
    expect(sheet.options[1]!.wrong.length).toBeGreaterThan(0);
    expect(sheet.options.length).toBeLessThanOrEqual(4);
    for (const { name } of sheet.options) expect(sheet.svg).toContain(`>${name}<`);
    expect(sheet.svg.match(/<svg /g)).toHaveLength(sheet.options.length + 1);
    // Several pictures in one page, none taking another's fills.
    const ids = [...sheet.svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shows the rows untangled as well, where that crosses fewer lines", async () => {
    const names = ["a", "b", "c", "d"];
    const text = doc([...names, ...names.map((n) => `${n}2`)].map((id) => box(id)), names.map((n) => line(n, `${n}2`)));
    const { options } = await compare(text, { rows: "a b c d\nd2 c2 b2 a2" });
    expect(options.slice(0, 2).map((o) => o.name)).toEqual(["Your rows", "Your rows, untangled"]);
    expect(options[1]!.pick).toEqual({ rows: "a b c d\nd2 c2 b2 a2", untangle: true });
    expect(options[1]!.score).toBeGreaterThan(options[0]!.score);
    // Rows whose order was asked for are left in it.
    const kept = await compare(text, { rows: "> a b c d\n> d2 c2 b2 a2" });
    expect(kept.options.map((o) => o.name)).not.toContain("Your rows, untangled");
  });

  it("draws what the arrange tool then does", async () => {
    const text = JSON.stringify({ ...ARRANGE_FIXTURES.webApp!(), settings: {} });
    const { options } = await compare(text);
    expect(options.length).toBeGreaterThan(1);
    for (const { pick, text: drawn } of options.filter((o) => o.pick)) {
      const done = await arrangeDiagram(HOST, "a.json", text, { scope: "all", presentation: "marketing", ...pick });
      expect(done.text ?? text).toBe(drawn);
    }
  });

  it("offers no arrangement twice, and none as it is where nothing is placed", async () => {
    const { options } = await compare(doc([box("a"), box("b")], [line("a", "b")]));
    expect(options.some((o) => o.name === "As it is now")).toBe(false);
    const places = options.map((o) => JSON.stringify(JSON.parse(o.text).nodes.map((n: { x: number; y: number }) => [n.x, n.y])));
    expect(new Set(places).size).toBe(places.length);
  });

  it("says what is wrong with the rows instead", async () => {
    await expect(compare(doc(SHOP, LINES), { rows: "web api shelf" })).rejects.toThrow("a.json wasn't arranged: one thing in the rows doesn't fit it.\n- There's no box shelf");
    await expect(compare(JSON.stringify({ participants: [{ id: "a" }], messages: [] }))).rejects.toThrow("sequence diagram");
  });

  it("says how each measures, and how to get it", async () => {
    const { options } = await compare(doc(SHOP, LINES), { rows: ROWS });
    const lines = optionLines(options, ({ letter }) => `--pick ${letter}`);
    expect(lines[0]).toMatch(/^A\. Your rows: \d+ × \d+, score \d+.*\. --pick A$/);
    expect(lines).toHaveLength(options.length);
  });

  it("names what the rows leave out, what is wrong with them, and a size nobody can read", async () => {
    const wide = Array.from({ length: 16 }, (_, i) => `n${i}`);
    const across = await compare(doc(wide.map((id) => box(id)), wide.slice(1).map((id, i) => line(wide[i]!, id))), { rows: wide.join(" ") });
    expect(optionLines(across.options, () => "")[0]).toContain("too small to read");

    // Boxes in one row, with a line from the first to the last running behind the two between.
    const row = await compare(doc([box("a"), box("b"), box("c"), box("d"), box("e")], [line("a", "d"), line("d", "e")]), { rows: "a b c d" });
    const lines = optionLines(row.options, () => "");
    expect(lines[1]).toBe("   The rows leave out e, placed beside what it is wired to.");
    expect(row.options[0]!.left).toEqual(["e"]);
    expect(lines.filter((l) => l.startsWith("   - "))).toHaveLength(row.options[0]!.wrong.length);
  });

  it("calls the arrangement that is there, polished, by that name and not Best fit", async () => {
    const placed = JSON.parse((await arrangeDiagram(HOST, "a.json", doc(SHOP, LINES), { rows: ROWS })).text!);
    placed.nodes[0].x += 5;
    const { options } = await compare(JSON.stringify(placed));
    expect(options.map((o) => o.name)).not.toContain("Best fit");
    const polished = options.findIndex((o) => o.name === "As it is now, polished");
    expect(polished === -1 || polished === options.length - 1).toBe(true);
  });
});

describe("arranging in rows", () => {
  const ask = (request: object) => arrangeDiagram(HOST, "a.json", doc(SHOP, LINES), request);

  it("writes the diagram so, and says what the rows left out", async () => {
    const done = await ask({ rows: "web api\ncore core" });
    expect(done.report).toContain("Arranged a.json in the rows you gave. Placed mail, which the rows leave out, beside what it's wired to.");
    expect(JSON.parse(done.text!).nodes.every((n: { x?: number }) => typeof n.x === "number")).toBe(true);
  });

  it("takes no other way of arranging beside them", async () => {
    expect((await ask({ rows: ROWS, mode: "directed" })).report).toContain("they take no mode");
    expect((await arrangeDiagram(HOST, "a.json", doc(SHOP.map((n, i) => ({ ...n, x: i * 300, y: 0 })), LINES), { rows: ROWS, scope: "polish" })).report).toContain('they go with scope "all"');
  });
});

describe("better-diagrams <file> --vscode", () => {
  const homes: string[] = [];
  afterEach(() => homes.splice(0).forEach((home) => rmSync(home, { recursive: true, force: true })));
  const home = (folders: Record<string, string[]>) => {
    const at = mkdtempSync(join(tmpdir(), "bd-vscode-"));
    homes.push(at);
    for (const [folder, events] of Object.entries(folders)) {
      const dir = join(at, folder, "extensions", `${EXTENSION}-0.10.0`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ activationEvents: events }));
    }
    return at;
  };
  const link = (folders: Record<string, string[]>, env = {}) => vscodeLink("/repo/docs/a & b.json", { home: home(folders), env });

  it("links to the extension, in the editor it was started from", () => {
    expect(link({ ".vscode": ["onUri"] })).toEqual({ editor: "VS Code", url: "vscode://mosphere.better-diagrams-vscode/open?path=%2Frepo%2Fdocs%2Fa%20%26%20b.json" });
    const both = { ".vscode": ["onUri"], ".cursor": ["onUri"] };
    expect(link(both).editor).toBe("VS Code");
    expect(link(both, { VSCODE_GIT_ASKPASS_NODE: "/Applications/Cursor.app/Contents/x" }).editor).toBe("Cursor");
    expect(link({ ".vscode-insiders": ["onUri"] }).url).toMatch(/^vscode-insiders:/);
  });

  it("links to the editor that was named, and to no other", () => {
    const both = home({ ".vscode": ["onUri"], ".cursor": ["onUri"] });
    const inApp = (app: string) => vscodeLink("/a.json", { home: both, env: {}, app });
    expect(inApp("Visual Studio Code").url).toMatch(/^vscode:/);
    expect(inApp("Cursor").url).toMatch(/^cursor:/);
    expect(inApp("Visual Studio Code - Insiders").url).toBeUndefined();
    expect(inApp("Claude").url).toBeUndefined();
  });

  it("says what is missing where there is no extension to answer", () => {
    expect(link({}).error).toContain("code --install-extension mosphere.better-diagrams-vscode");
    expect(link({ ".vscode": ["onLanguage:json"] }).error).toContain("update it");
  });
});
