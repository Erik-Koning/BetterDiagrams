/**
 * import/mermaid-state.ts — a Mermaid state diagram, read as a state machine.
 *
 * A state with states of its own is drawn open here too (`state-frame`), its
 * own start and end inside it. States that go on side by side (`--`) are each
 * a group in it.
 */
import { Ids, counted, type ImportedDiagram } from "./imported";
import { DIRECTIONS } from "./mermaid-flow";
import { Looks, madeOf, mermaidWords, rulesOf, type MermaidText } from "./mermaid-text";
import { lookup } from "../lookup";

interface State {
  /** What the file calls it. A start and an end have no name there: one with a space in it, which no state's can have. */
  id: string;
  label?: string;
  description?: string;
  kind: string;
  parentId: string | null;
}

/** Read an opened `stateDiagram`. */
export function readStates(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  const states = new Map<string, State>();
  const lines: Array<{ source: string; target: string; label: string; relation?: string }> = [];
  const looks = new Looks();
  const ids = new Ids();
  let direction = "";
  /** What is open: a state, and which of the parts of it that go on side by side. */
  const open: Array<{ id: string; regions: string[] }> = [];
  const within = () => open[open.length - 1]?.regions[open[open.length - 1]!.regions.length - 1] ?? open[open.length - 1]?.id ?? null;
  const remarks: Array<{ about: string; words: string[] }> = [];
  let remark: { about: string; words: string[] } | undefined;

  const state = (raw: string, here = false): State => {
    const [name = "", ...classes] = raw.trim().split(":::");
    const id = name.replace(/^"(.*)"$/, "$1").trim();
    for (const worn of classes) for (const c of worn.split(/[\s,]+/)) looks.wear(id, c);
    let had = states.get(id);
    if (!had) {
      states.set(id, (had = { id, kind: "state", parentId: within() }));
      ids.take(id);
    } else if (here) had.parentId = within();
    return had;
  };
  /** The dot a level begins at, or ends at: one of each for a level. */
  const dot = (kind: "start" | "end", raw: string): string => {
    const at = within();
    const had = [...states.values()].find((s) => s.kind === kind && s.parentId === at && s.label === "");
    if (had) return had.id;
    const id = `${at ?? ""} ${kind}`;
    states.set(id, { id, kind, label: "", parentId: at });
    for (const c of raw.split(":::").slice(1)) looks.wear(id, c.trim());
    return id;
  };
  const describe = (s: State, words: string) => {
    // The first thing said of a state is its name; what is said after that is about it.
    if (s.label === undefined) s.label = words;
    else s.description = [s.description, words].filter(Boolean).join("\n");
  };

  const rows = text.rows.flatMap(({ text: row, line }) =>
    // "state A { [*] --> b }" on one line is three. A brace in a name is the name's.
    (/^state\b(?:"[^"]*"|[^"{])*\{\s*\S/.test(row) ? row.replace(/^((?:"[^"]*"|[^"{])*)\{/, "$1{\n").replace(/\}\s*$/, "\n}").split("\n") : [row]).map((part) => ({ row: part.trim(), line })).filter((r) => r.row),
  );
  for (const { row: whole, line } of rows) {
    // A remark may follow a statement here, but not words, where it is part of them.
    const row = whole.replace(/^((?:[^:]|:::)*?)\s+%%.*$/, "$1");
    if (remark) {
      if (/^end\s*note$/i.test(row)) remark = undefined;
      else remark.words.push(row);
      continue;
    }
    if (looks.take(row)) continue;
    let m = /^direction\s+(\w+)$/.exec(row);
    if (m) {
      if (open.length) {
        if (direction && m[1] !== direction) notes.add("A state that reads another way than the diagram is laid out with it", line);
      } else direction = m[1]!;
      continue;
    }
    if (row === "}") {
      if (!open.pop()) notes.add("There is a \"}\" with nothing to close", line);
      continue;
    }
    if (row === "--") {
      const at = open[open.length - 1];
      if (!at) {
        notes.add("Only a state's own states can go on side by side", line);
        continue;
      }
      const region = () => {
        const id = ids.take(`${at.id}-part`);
        states.set(id, { id, kind: "group", label: "", parentId: at.id });
        at.regions.push(id);
        return id;
      };
      if (!at.regions.length) {
        // What stood before the first divider is the first part.
        const first = region();
        for (const s of states.values()) if (s.parentId === at.id && s.id !== first) s.parentId = first;
      }
      region();
      continue;
    }
    m = /^note\s+(?:left|right)\s+of\s+([^\s:]+)\s*(?::\s*([\s\S]*))?$/i.exec(row);
    if (m) {
      const about = { about: state(m[1]!).id, words: m[2] === undefined ? [] : [m[2]] };
      remarks.push(about);
      if (m[2] === undefined) remark = about;
      continue;
    }
    m = /^note\s+"([^"]*)"/i.exec(row);
    if (m) {
      remarks.push({ about: "", words: [m[1]!] });
      continue;
    }
    m = /^state\s+(?:"([^"]*)"\s+as\s+)?([^\s{<["]+|"[^"]*")\s*(?:<<(\w+)>>|\[\[(\w+)\]\])?\s*(\{)?$/.exec(row);
    if (m) {
      const s = state(m[2]!, true);
      if (m[1] !== undefined) s.label = mermaidWords(m[1]);
      const what = (m[3] ?? m[4] ?? "").toLowerCase();
      if (what === "choice") s.kind = "exclusive";
      else if (what === "fork" || what === "join") s.kind = "parallel";
      if (["exclusive", "parallel"].includes(s.kind)) s.label ??= "";
      if (m[5]) {
        s.kind = "state-frame";
        open.push({ id: s.id, regions: [] });
      }
      continue;
    }
    m = /^(\S+|"[^"]*")\s*-->\s*([^\s:]+(?::::[\w-]+)?|"[^"]*")\s*(?::\s*([\s\S]*))?$/.exec(row);
    if (m) {
      const source = m[1]!.startsWith("[*]") ? dot("start", m[1]!) : state(m[1]!).id;
      const target = m[2]!.startsWith("[*]") ? dot("end", m[2]!) : state(m[2]!).id;
      lines.push({ source, target, label: mermaidWords(m[3] ?? "").replace(/\n/g, " ") });
      continue;
    }
    m = /^([^\s:]+(?::::[\w-]+)?)\s*:\s*([\s\S]+)$/.exec(row);
    if (m) {
      describe(state(m[1]!), mermaidWords(m[2]!));
      continue;
    }
    if (/^[^\s:]+(?::::[\w-]+)?$/.test(row)) state(row, true);
    else if (/^click\b/.test(row)) {
      m = /^click\s+(\S+)\s+(?:href\s+)?"([^"]*)"/.exec(row);
      if (!m) notes.add("What a click calls in a web page isn't brought in", line);
      else notes.add("A state's link isn't brought in", line);
    } else if (!/^(?:hide empty description|scale\b)/.test(row)) notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  for (const left of open) notes.add(`"${states.get(left.id)?.label ?? left.id}" is never closed`, text.line);
  if (remark) notes.add("A note is never ended", text.line);

  // A start, a choice and a part have no name in Mermaid: ours is in a comment.
  for (const { text: said } of text.comments) {
    const m = /^(start|end|called) (\S+): (.+)$/.exec(said);
    const about = m && (m[1] === "called" ? states.get(m[2]!) : [...states.values()].find((s) => s.kind === m[1] && s.label === "" && s.parentId === (m[2] === "-" ? null : m[2])));
    if (about) about.label = m![3]!;
  }

  // Last, so that a state somebody called "start" keeps its name.
  const called = new Map([...states.keys()].map((id) => [id, / (?:start|end)$/.test(id) ? ids.take(id.trim().replace(" ", "-")) : id]));
  for (const l of lines) [l.source, l.target] = [called.get(l.source)!, called.get(l.target)!];
  const nodes: unknown[] = [...states.values()].map((s) => ({ ...looks.fieldsOf(s.id), ...s, id: called.get(s.id)!, label: s.label ?? s.id }));
  for (const { about, words } of remarks) {
    const id = ids.take("note");
    nodes.push({ id, label: mermaidWords(words.join("<br/>")), kind: "uml-note", parentId: states.get(about)?.parentId ?? null });
    if (about) lines.push({ source: id, target: about, label: "", relation: "uml-anchor" });
  }
  const doc = madeOf(text, {
    nodes,
    edges: lines.map((l, i) => ({ id: `t${i + 1}`, ...l, ...(l.relation ? { style: "dotted", direction: "none" } : {}) })),
    settings: { layout: { direction: lookup(DIRECTIONS, direction) ?? "down" }, ...rulesOf(looks) },
  });
  const real = [...states.values()].filter((s) => s.kind === "state" || s.kind === "state-frame").length;
  return { kind: "architecture", doc, what: "Mermaid state diagram", said: counted(["state", real], ["transition", lines.filter((l) => !l.relation).length], ["note", remarks.length]), notes: notes.list };
}
