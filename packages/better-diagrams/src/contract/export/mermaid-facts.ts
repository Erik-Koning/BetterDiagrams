/**
 * export/mermaid-facts.ts — the remarks a Mermaid text needs so that it reads
 * back as the diagram it was made of.
 *
 * It doesn't work them out from what each of Mermaid's types can and can't
 * say: it reads the text, as anybody opening the file would, sees what came
 * back otherwise, and says that. So the reader and the writer can't drift
 * apart, and a form that says it all gets no remarks.
 */
import type { ImportedDiagram } from "../import/imported";
import { importMermaid } from "../import/mermaid";
import { DIAGRAM_SETTINGS, DIAGRAM_WORDS, EDGE_FACTS, NODE_FACTS, ROW_FACTS, endsOf, plainValues, sayBox, sayFacts, sayInside, sayLine, sayNo, sayOfDiagram, sayRow, sayRows, saySetting } from "../mermaid-remarks";
import type { DiagramNode, DiagramTemplate } from "../schema";

type Facts = Record<string, unknown>;
const words = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim();
/** Names as they compare when a form has changed their punctuation. */
const bare = (text: unknown) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** A value as it is compared: nothing is nothing however it is said, and a place is the same to a hundredth. */
function plain(value: unknown): string {
  if (value === undefined || value === null || value === false || value === "" || (Array.isArray(value) && !value.length) || (typeof value === "object" && !Object.keys(value).length)) return "";
  if (typeof value === "string") return words(value);
  return JSON.stringify(value, (_, v: unknown) => {
    if (typeof v === "number") return Math.round(v * 100) / 100;
    // The same named values in another order are the same.
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : v;
  });
}

const RINGED: ReadonlySet<string> = new Set(["group", "lane"]);

export interface FactsOf {
  alias?: (id: string) => string;
  inside?: ReadonlyArray<{ label: string; names: readonly string[] }>;
  /** For a language other than Mermaid: how it is read, and the text with some remarks in it, each written as Mermaid's. */
  read?: (text: string) => ImportedDiagram;
  whole?: (remarks: readonly string[]) => string;
}

/**
 * `text` with the remarks it needs under it. `nodes` and `edges` are what it
 * was made of: all that the picture has, and nothing it leaves out. `alias`
 * is what a box is called in the text, where the form has names for boxes.
 */
export function withFacts(text: string, { meta, nodes, edges, settings }: Pick<DiagramTemplate, "meta" | "nodes" | "edges" | "settings">, { alias, inside = [], read: readText = importMermaid, whole: wholeOf }: FactsOf = {}): string {
  const indent = /(?:^|\n)([ \t]{2,})\S[^\n]*$/.exec(text)?.[1]?.slice(0, 4) ?? "  ";
  const remarks: string[] = [];
  const written = wholeOf ?? ((said: readonly string[]) => [text, ...said.map((r) => `${indent}${r}`)].join("\n"));
  const whole = () => written(remarks);
  const names = new Map<string, string>();
  const unsaid = new Set<string>();

  // Mostly one time is enough. A box whose kind was wrong can come back with that kind's own icon: said the next time.
  for (let time = 0; time < 4; time++) {
    let back: Pick<DiagramTemplate, "meta" | "nodes" | "edges" | "settings">;
    try {
      const read = readText(whole());
      if (read.kind !== "architecture") return whole();
      back = read.doc;
    } catch {
      // A text this can't read is still a good one for Mermaid.
      return written(inside.map((i) => sayInside(i.label, i.names)));
    }
    const said = remarks.length;
    /** One that is there already and made no difference would make none again. */
    const say = (...lines: string[]) => remarks.push(...lines.filter((l) => !remarks.includes(l)));
    const theirs = new Map(back.nodes.map((n) => [n.id, n]));

    if (!time) {
      const free = new Set(theirs.keys());
      const take = (n: DiagramNode, id: string) => {
        names.set(n.id, id);
        free.delete(id);
      };
      for (const n of nodes) {
        const id = alias?.(n.id);
        if (id !== undefined && free.has(id)) take(n, id);
      }
      // Otherwise by name, a frame for a frame, in the order both have them; then whatever is left of the same kind.
      // A wrong guess costs a remark more: what is said of a box is always what is so.
      for (const how of ["name", "letters", "kind"]) {
        for (const n of nodes) {
          if (names.has(n.id)) continue;
          const like = [...free].find((id) => {
            const t = theirs.get(id)!;
            if (how === "kind") return t.kind === n.kind && t.kind !== "group";
            return how === "name" ? words(t.label) === words(n.label) && t.kind === n.kind : bare(t.label) === bare(n.label) && RINGED.has(t.kind) === RINGED.has(n.kind);
          });
          if (like !== undefined) take(n, like);
        }
      }
      const taken = new Set(theirs.keys());
      for (const n of nodes) {
        if (names.has(n.id)) continue;
        const base = (alias?.(n.id) ?? n.id).replace(/[^\p{L}\p{N}_.-]+/gu, "_") || "box";
        let id = base;
        for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
        taken.add(id);
        names.set(n.id, id);
        remarks.push(sayBox(id, n.label));
      }
      remarks.push(...sayNo("box", [...free]));
      // What was read of the boxes that go would only be in the way.
      if (remarks.length > said) continue;
    }

    for (const key of DIAGRAM_WORDS) {
      const mine = meta?.[key];
      if (typeof mine === "string" && plain(mine) && plain(mine) !== plain(back.meta?.[key])) say(sayOfDiagram(key, mine));
    }

    for (const key of DIAGRAM_SETTINGS) {
      let mine: unknown = settings?.[key];
      // The box a context map is of goes by what it is called here.
      if (key === "contextMap" && settings?.contextMap?.hub) mine = { ...settings.contextMap, hub: names.get(settings.contextMap.hub) ?? settings.contextMap.hub };
      // A chart always reads one way or another: that a document leaves it open isn't worth a line.
      if (mine === undefined && key === "layout") continue;
      if (plain(mine) !== plain(back.settings?.[key])) say(saySetting(key, mine));
    }

    const nodeFacts: Parameters<typeof sayFacts>[0][number][] = [];
    const rowsSaid: string[] = [];
    for (const n of nodes) {
      const id = names.get(n.id)!;
      const t = theirs.get(id);
      if (!t) continue;
      const mine = { ...n, ...(n.attached ? { attached: { ...n.attached, to: names.get(n.attached.to) ?? n.attached.to } } : {}) } as unknown as Facts;
      const parent = n.parentId ? (names.get(n.parentId) ?? null) : null;
      if ((t.parentId ?? null) !== parent) nodeFacts.push({ of: id, fact: "group", value: parent, form: "words" });
      for (const [fact, form] of Object.entries(NODE_FACTS)) {
        const [a, b] = [mine[fact], (t as unknown as Facts)[fact]].map((v) => (fact === "data" && v ? plainValues(v as Facts) : v));
        // A kind brings its own icon: whether that is the one is seen when it has come back as that kind.
        // Which edge of its frame a box stands on is said of one that is in the frame.
        if (fact === "outside" && !n.parentId) continue;
        const later = fact === "icon" && (mine.kind !== t.kind || ((a === "none" || a === undefined) && (b === "none" || b === undefined)));
        if (!later && plain(a) !== plain(b)) nodeFacts.push({ of: id, fact, value: a, form });
      }
      const [rows, read] = [n.fields ?? [], t.fields ?? []];
      rows.forEach((row, i) => {
        const [a, b] = [row as unknown as Facts, (read[i] ?? {}) as unknown as Facts];
        if (!read[i] || Object.keys(ROW_FACTS).some((fact) => plain(a[fact]) !== plain(b[fact]))) rowsSaid.push(sayRow(id, i + 1, a));
      });
      if (read.length > rows.length) rowsSaid.push(sayRows(id, rows.length));
    }
    say(...sayFacts(nodeFacts), ...rowsSaid);

    // Lines: each of ours is the first of theirs with the same ends that nobody has.
    const ends = endsOf(back.edges as unknown as Array<{ source: string; target: string }>);
    const left = [...back.edges];
    const edgeFacts: Parameters<typeof sayFacts>[0][number][] = [];
    const missing: string[] = [];
    const between = new Map<string, number>();
    /** A row goes by the id it comes back with, which is made of its name. */
    const rowOf = (box: string, id: unknown): unknown => {
      const at = nodes.find((n) => n.id === box)?.fields?.findIndex((f) => f.id === id) ?? -1;
      return theirs.get(names.get(box)!)?.fields?.[at]?.id ?? id;
    };
    for (const e of edges) {
      const [source, target] = [names.get(e.source), names.get(e.target)];
      if (!source || !target) continue;
      const here = left.filter((t) => t.source === source && t.target === target);
      // The one that says the same, or else the first.
      const like = here.find((t) => words(t.label) === words(e.label) && (t.relation ?? "") === (e.relation ?? "")) ?? here.find((t) => words(t.label) === words(e.label)) ?? here[0];
      const key = `${source} -> ${target}`;
      const n = (between.get(key) ?? 0) + 1;
      between.set(key, n);
      if (!like) {
        const had = back.edges.filter((t) => t.source === source && t.target === target).length;
        const nth = had + missing.filter((m) => m.startsWith(`%% line ${key}:`) || m.startsWith(`%% line ${key} #`)).length + 1;
        const line = sayLine(nth > 1 ? `${key} #${nth}` : key, e.label);
        if (!unsaid.has(line)) missing.push(line);
        unsaid.add(line);
        continue;
      }
      left.splice(left.indexOf(like), 1);
      for (const [fact, form] of Object.entries(EDGE_FACTS)) {
        // A relation brings its own look, in the same way.
        if ((e.relation ?? "") !== (like.relation ?? "") && /^(?:style|direction|startHead|endHead)$/.test(fact)) continue;
        const mine = fact === "startField" ? rowOf(e.source, e.startField) : fact === "endField" ? rowOf(e.target, e.endField) : (e as unknown as Facts)[fact];
        const [a, b] = [mine, (like as unknown as Facts)[fact]].map((v) => (fact === "data" && v ? plainValues(v as Facts) : v));
        if (plain(a) !== plain(b)) edgeFacts.push({ of: ends(like as unknown as { source: string; target: string }), fact, value: a, form });
      }
    }
    say(...sayNo("line", left.map((t) => ends(t as unknown as { source: string; target: string }))), ...missing, ...sayFacts(edgeFacts));
    if (remarks.length === said) break;
  }
  remarks.push(...inside.map((i) => sayInside(i.label, i.names)));
  return whole();
}
