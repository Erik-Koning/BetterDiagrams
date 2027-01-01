/**
 * import/mermaid-records.ts — Mermaid's two kinds of boxes with rows in them:
 * a class diagram, read as a UML one, and an entity–relationship diagram, read
 * as tables.
 */
import type { NodeField } from "../schema";
import { RELATION_KINDS, relationDressing } from "../relations";
import { METHOD_RELATION_KINDS } from "../methods";
import { Ids, counted, type ImportedDiagram, type Notes } from "./imported";
import { DIRECTIONS } from "./mermaid-flow";
import { Looks, madeOf, mermaidWords, rulesOf, type MermaidText } from "./mermaid-text";
import { lookup } from "../lookup";

/** Its rows, with what a brace opens on lines of its own. */
function braced(text: MermaidText, opens: RegExp): Array<{ row: string; line: number }> {
  return text.rows.flatMap(({ text: row, line }) => {
    const parts: string[] = [];
    let rest = row;
    while (opens.test(rest) && rest.includes("{")) {
      const at = rest.indexOf("{") + 1;
      parts.push(rest.slice(0, at));
      rest = rest.slice(at).trim();
    }
    const closed = /^(.*?)\s*((?:\}\s*)+)$/.exec(rest);
    if (closed && (parts.length || !closed[1])) parts.push(...closed[1]!.split(/\s*;\s*/), ...closed[2]!.replace(/\s/g, "").split(""));
    else parts.push(rest);
    return parts.map((part) => ({ row: part.trim(), line })).filter((p) => p.row);
  });
}

// ─── Classes ─────────────────────────────────────────────────────────────────

const NAME = "`[^`]+`(?:~[^\\s]+~)?|[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_-]|\\.(?=[\\p{L}_]))*(?:~[^\\s]+~)?";
const RELATION = /* @__PURE__ */ new RegExp(`^(${NAME})(?::::[\\w-]+)?\\s*(?:"([^"]*)")?\\s*(<\\||\\|>|\\*|\\bo|o(?=[-.])|<|>|\\(\\))?(--|\\.\\.)(\\|>|<\\||\\*|o(?![\\p{L}\\p{N}])|>|<|\\(\\))?\\s*(?:"([^"]*)")?\\s*(${NAME})(?::::[\\w-]+)?\\s*(?::\\s*([\\s\\S]*))?$`, "u");
const DECLARED = /* @__PURE__ */ new RegExp(`^class\\s+(${NAME})\\s*(?:\\[\\s*("[^"]*"|[^\\]]*)\\s*\\])?\\s*(?:<<\\s*([^>]+?)\\s*>>)?\\s*(?::::([\\w-]+))?\\s*(?:<<\\s*([^>]+?)\\s*>>)?\\s*(\\{)?$`, "u");

/** `List~List~int~~` as `List<List<int>>`. */
export function generics(text: string): string {
  let depth = 0;
  // A wave between two names opens; any other closes what is open.
  return text.replace(/~/g, (_, at: number) => {
    if (/[\p{L}\p{N}_]/u.test(text[at - 1] ?? "") && /[\p{L}_]/u.test(text[at + 1] ?? "")) {
      depth += 1;
      return "<";
    }
    if (!depth) return "~";
    depth -= 1;
    return ">";
  });
}

/** "+deposit(amount) bool" and "-String name" as a row. */
function member(raw: string): Omit<NodeField, "id"> {
  let text = decode(raw).replace(/;$/, "").trim();
  const tags: string[] = [];
  const mark = /[*$]+$/.exec(text)?.[0] ?? "";
  // The mark may stand after the brackets, with the type behind it: "size()$ int".
  text = text.slice(0, text.length - mark.length).trim();
  const inner = /\)\s*([*$]+)/.exec(text);
  if (inner) text = text.replace(/\)\s*[*$]+/, ")");
  if ((mark + (inner?.[1] ?? "")).includes("$")) tags.push("static");
  if ((mark + (inner?.[1] ?? "")).includes("*")) tags.push("abstract");
  const [, sign = "", rest = ""] = /^([+\-#~]?)\s*([\s\S]*)$/.exec(text)!;
  const said = generics(rest);
  let name = said;
  let type = "";
  const operation = /^([\s\S]*\([\s\S]*\))\s*:?\s*([\s\S]*)$/.exec(said);
  if (operation) [name, type] = [operation[1]!, operation[2]!];
  else {
    const colon = /^(\S+)\s*:\s*([\s\S]+)$/.exec(said);
    const two = /^([\s\S]+)\s+(\S+)$/.exec(said);
    if (colon) [name, type] = [colon[1]!, colon[2]!];
    else if (two) [type, name] = [two[1]!, two[2]!];
  }
  return { name: `${sign ? `${sign} ` : ""}${name.trim()}`, ...(type.trim() ? { type: type.trim() } : {}), ...(tags.length ? { tags } : {}) };
}
const decode = (text: string) => mermaidWords(text).replace(/\n/g, " ");

interface Klass {
  id: string;
  label: string;
  kind: string;
  rows: Array<Omit<NodeField, "id">>;
  tags: string[];
  parentId: string | null;
}

/** Read an opened `classDiagram`. */
export function readClasses(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  const classes = new Map<string, Klass>();
  const spaces = new Map<string, { id: string; label: string; parentId: string | null }>();
  const looks = new Looks();
  const edges: Array<Record<string, unknown>> = [];
  const remarks: Array<{ words: string; about?: string }> = [];
  const urls = new Map<string, string>();
  let direction = "";
  const open: Array<{ space: string } | { klass: Klass }> = [];
  const space = () => [...open].reverse().flatMap((o) => ("space" in o ? [o.space] : []))[0] ?? null;

  const klass = (raw: string, here = false): Klass => {
    const [, ticked, plain = ""] = /^(?:`([^`]+)`|([^~`]+))/.exec(raw.trim()) ?? [];
    const id = ticked ?? plain;
    let had = classes.get(id);
    if (!had) classes.set(id, (had = { id, label: id, kind: "uml-class", rows: [], tags: [], parentId: space() }));
    else if (here && space()) had.parentId = space();
    // The type it is made for is part of how it is shown, and not of its name.
    if (raw.includes("~") && !had.label.includes("<")) had.label = generics(raw.trim().replace(/`/g, ""));
    return had;
  };
  const annotate = (k: Klass, raw: string) => {
    const what = raw.trim().toLowerCase();
    if (what === "interface") k.kind = "uml-interface";
    else if (what === "enumeration" || what === "enum") k.kind = "enum";
    else if (what === "object") k.kind = "uml-object";
    else k.tags.push(what);
  };

  for (const { row, line } of braced(text, /^(?:class|namespace)\b/)) {
    const inside = open[open.length - 1];
    if (row === "}") {
      if (!open.pop()) notes.add("There is a \"}\" with nothing to close", line);
      continue;
    }
    if (inside && "klass" in inside) {
      const over = /^<<\s*(.+?)\s*>>$/.exec(row);
      if (over) annotate(inside.klass, over[1]!);
      else inside.klass.rows.push(member(row));
      continue;
    }
    let m = DECLARED.exec(row);
    if (m) {
      const k = klass(m[1]!, true);
      if (m[2]) k.label = mermaidWords(m[2]);
      if (m[3] ?? m[5]) annotate(k, (m[3] ?? m[5])!);
      if (m[4]) looks.wear(k.id, m[4]);
      if (m[6]) open.push({ klass: k });
      continue;
    }
    if (looks.take(row)) continue;
    m = /^namespace\s+("[^"]*"|`[^`]*`|[^\s{["]+)\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*\{$/.exec(row);
    if (m) {
      // "Company.Engineering" is one inside the other.
      const name = m[1]!.replace(/["`]/g, "");
      const parts = name.split(".");
      let parentId = space();
      parts.forEach((part, i) => {
        const id = `${parentId ? `${parentId}.` : ""}${part}`;
        if (!spaces.has(id)) spaces.set(id, { id, label: part, parentId });
        if (i === parts.length - 1 && m![2]) spaces.get(id)!.label = mermaidWords(m![2]);
        parentId = id;
      });
      open.push({ space: parentId! });
      continue;
    }
    m = /^direction\s+(\w+)$/.exec(row);
    if (m) {
      direction = m[1]!;
      continue;
    }
    m = /^<<\s*(.+?)\s*>>\s*(\S.*)$/.exec(row);
    if (m) {
      annotate(klass(m[2]!), m[1]!);
      continue;
    }
    m = /^note\s+(?:for\s+(`[^`]+`|\S+)\s+)?"([\s\S]*)"$/.exec(row);
    if (m) {
      remarks.push({ words: mermaidWords(m[2]!), ...(m[1] ? { about: klass(m[1]).id } : {}) });
      continue;
    }
    m = /^(?:click|link|callback)\s+(`[^`]+`|\S+)\s+(?:href\s+)?"([^"]*)"/.exec(row);
    if (m) {
      if (/^callback/.test(row)) notes.add("What a click calls in a web page isn't brought in", line);
      else urls.set(klass(m[1]!).id, m[2]!);
      continue;
    }
    if (/^click\b/.test(row)) {
      notes.add("What a click calls in a web page isn't brought in", line);
      continue;
    }
    m = RELATION.exec(row);
    if (m) {
      edges.push(relation(m));
      continue;
    }
    m = /^(`[^`]+`|[^\s:]+)\s*:\s*([\s\S]+)$/.exec(row);
    if (m) {
      klass(m[1]!).rows.push(member(m[2]!));
      continue;
    }
    notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }

  function relation(m: RegExpExecArray): Record<string, unknown> {
    const [, one = "", oneEnd, left = "", stroke, right = "", otherEnd, other = "", words] = m;
    // The end a sign is on is the general class, or the whole: here the line runs to the first and from the second.
    const broken = stroke === "..";
    const sided = (sign: string): string | undefined =>
      ({ "<|": broken ? "uml-realization" : "uml-generalization", "|>": broken ? "uml-realization" : "uml-generalization", "*": "uml-composition", o: "uml-aggregation", "()": "uml-realization" })[sign];
    const [a, b] = [klass(one), klass(other)];
    for (const [sign, end] of [[left, a], [right, b]] as const) if (sign === "()" && end.kind === "uml-class") end.kind = "uml-interface";
    let relation = sided(left) ?? sided(right);
    let flip = false;
    const extra: Record<string, unknown> = {};
    if (left && right && relation) {
      // Both ends have a sign: neither of UML's own lines, so it is drawn as it is written.
      const head = (sign: string) => ({ "<|": "triangle", "|>": "triangle", "*": "diamond-filled", o: "diamond", "<": "open", ">": "open", "()": "circle" })[sign];
      relation = undefined;
      Object.assign(extra, { direction: "none", startHead: head(left), endHead: head(right), style: broken ? "dashed" : "solid" });
    } else if (relation) {
      const signLeft = !!left;
      // From the part to what it is a kind of; from the whole to the part.
      flip = relation === "uml-composition" || relation === "uml-aggregation" ? !signLeft : signLeft;
    } else if (broken && (left || right)) {
      relation = "uml-dependency";
      flip = !!left && !right;
    } else {
      relation = "uml-association";
      if (left || right) {
        flip = !!left && !right;
        Object.assign(extra, { direction: left && right ? "both" : "forward", endHead: "open", ...(left && right ? { startHead: "open" } : {}) });
      }
      if (broken) extra.style = "dashed";
    }
    const [source, target, start, end] = flip ? [b, a, otherEnd, oneEnd] : [a, b, oneEnd, otherEnd];
    const { startLabel: _s, endLabel: _e, ...dress } = relation ? relationDressing(METHOD_RELATION_KINDS[relation]!) : { style: "solid" as const, color: "slate" as const };
    return {
      id: `r${edges.length + 1}`,
      source: source.id,
      target: target.id,
      label: words ? decode(words) : "",
      ...dress,
      ...(relation ? { relation } : {}),
      ...extra,
      ...(start ? { startLabel: mermaidWords(start) } : {}),
      ...(end ? { endLabel: mermaidWords(end) } : {}),
    };
  }

  const ids = new Ids();
  for (const id of classes.keys()) ids.take(id);
  const spaceIds = new Map([...spaces.keys()].map((id) => [id, ids.take(id)]));
  const parent = (id: string | null) => (id ? spaceIds.get(id) ?? null : null);
  const nodes: unknown[] = [
    ...[...spaces.values()].map((s) => ({ id: spaceIds.get(s.id), label: s.label, kind: "uml-package-frame", parentId: parent(s.parentId) })),
    ...[...classes.values()].map((k) => {
      const worn = looks.fieldsOf(k.id);
      const tags = [...new Set([...k.tags, ...(worn.tags ?? [])])];
      return {
        ...worn,
        id: k.id,
        label: k.label,
        kind: k.kind,
        parentId: parent(k.parentId),
        fields: numbered(k.rows),
        ...(tags.length ? { tags } : {}),
        ...(urls.has(k.id) ? { url: urls.get(k.id) } : {}),
      };
    }),
  ];
  for (const { words, about } of remarks) {
    const id = ids.take("note");
    nodes.push({ id, label: words, kind: "uml-note", parentId: about ? parent(classes.get(about)!.parentId) : null });
    if (about) edges.push({ id: `r${edges.length + 1}`, source: id, target: about, label: "", relation: "uml-anchor", style: "dotted", direction: "none" });
  }
  const doc = madeOf(text, {
    nodes,
    edges,
    settings: { notation: "uml", ...(lookup(DIRECTIONS, direction) ? { layout: { direction: lookup(DIRECTIONS, direction) } } : {}), ...rulesOf(looks) },
  });
  return { kind: "architecture", doc, what: "Mermaid class diagram", said: counted(["class", classes.size], ["package", spaces.size], ["relationship", edges.filter((e) => e.relation !== "uml-anchor").length], ["note", remarks.length]), notes: notes.list };
}


/** Rows with an id each: the name, or that with a number after it for an operation that is there twice. */
function numbered(rows: ReadonlyArray<Omit<NodeField, "id">>): NodeField[] {
  const ids = new Ids();
  return rows.map((row) => ({ id: ids.take(row.name), ...row }));
}

// ─── Entities ────────────────────────────────────────────────────────────────

const MANY: Readonly<Record<string, string>> = { one: "1", zeroOne: "0..1", oneMany: "1..*", zeroMany: "0..*" };
const ENDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:\|\||only one|one|1)$/i, MANY.one!],
  [/^(?:\|o|o\||one or zero|zero or one)$/i, MANY.zeroOne!],
  [/^(?:\}\||\|\{|one or more|one or many|many\(1\)|1\+)$/i, MANY.oneMany!],
  [/^(?:\}o|o\{|zero or more|zero or many|many\(0\)|0\+|many)$/i, MANY.zeroMany!],
];
const cardinality = (raw: string) => ENDS.find(([re]) => re.test(raw.trim()))?.[1];
const ENTITY = '"[^"]*"|[\\p{L}\\p{N}_*.-]+';
const WORDS = "one or zero|zero or one|one or more|one or many|many\\(1\\)|1\\+|zero or more|zero or many|many\\(0\\)|0\\+|only one|many|one|1";
const JOINED = /* @__PURE__ */ new RegExp(`^(${ENTITY})(?::::[\\w-]+(?:,[\\w-]+)*)?(?:\\s*(\\|o|o\\||\\|\\||\\}o|o\\{|\\}\\||\\|\\{)\\s*|\\s+(${WORDS})\\s*)(--|\\.\\.|-\\.|\\.-|optionally to\\b|to\\b)(?:\\s*(o\\||\\|o|\\|\\||o\\{|\\}o|\\|\\{|\\}\\|)\\s*|\\s*(${WORDS})\\s+)(${ENTITY})(?::::[\\w-]+(?:,[\\w-]+)*)?\\s*(?::\\s*([\\s\\S]*))?$`, "iu");
const ENTITY_AT = /* @__PURE__ */ new RegExp(`^(${ENTITY})\\s*(?:\\[\\s*("[^"]*"|[^\\]]*)\\s*\\])?((?::::[\\w-]+(?:,[\\w-]+)*)?)\\s*(\\{)?$`, "u");

/** `string? middleName PK, FK "why"` as a row. */
function attribute(raw: string, line: number, notes: Notes): Omit<NodeField, "id"> | undefined {
  const m = /^(\S+)\s+(\S+?)\s*((?:\s(?:PK|FK|UK)\s*,?\s*(?:(?:PK|FK|UK)\s*,?\s*)*)?)\s*(?:"([^"]*)")?$/.exec(raw);
  if (!m) {
    // A name on its own: Mermaid wants a type before it, and a column is one either way.
    const alone = /^([\p{L}_][\p{L}\p{N}_-]*)$/u.exec(raw);
    if (alone) return { name: alone[1]! };
    notes.add(`Couldn't read "${raw.slice(0, 60)}"`, line);
    return undefined;
  }
  const starred = m[2]!.startsWith("*");
  const keys = new Set(m[3]!.toUpperCase().match(/PK|FK|UK/g) ?? []);
  if (starred) keys.add("PK");
  // This package writes "required", "derived" and a row's tags in the one place there is: a comment.
  const said = (m[4] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const flag = (name: string) => said.includes(name) && !!said.splice(said.indexOf(name), 1).length;
  const [required, derived] = [flag("required"), flag("derived")];
  const tags = said.length && said.every((s) => /^[\w-]+$/.test(s) && s === s.toLowerCase()) ? said : undefined;
  return {
    name: m[2]!.replace(/^\*/, ""),
    ...(m[1] ? { type: m[1].replace(/\?$/, "") } : {}),
    ...(keys.has("PK") ? { key: keys.has("FK") ? ("pfk" as const) : ("pk" as const) } : keys.has("FK") ? { key: "fk" as const } : {}),
    ...(required || keys.has("PK") ? { required: true } : {}),
    ...(keys.has("UK") ? { unique: true } : {}),
    ...(derived ? { derived: true } : {}),
    ...(tags ? { tags } : said.length ? { description: said.join(", ") } : {}),
  };
}

/** Read an opened `erDiagram`. */
export function readEntities(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  const entities = new Map<string, { id: string; label: string; rows: Array<Omit<NodeField, "id">>; parentId: string | null }>();
  const groups = new Map<string, { id: string; label: string; parentId: string | null }>();
  const looks = new Looks();
  const edges: Array<Record<string, unknown>> = [];
  let direction = "";
  let inside: { rows: Array<Omit<NodeField, "id">> } | undefined;
  const open: string[] = [];
  const entity = (raw: string, here = false) => {
    const id = mermaidWords(raw);
    let had = entities.get(id);
    if (!had) entities.set(id, (had = { id, label: id, rows: [], parentId: open[open.length - 1] ?? null }));
    else if (here && open.length) had.parentId = open[open.length - 1]!;
    return had;
  };
  const wear = (id: string, raw: string) => raw.replace(/^:::/, "").split(",").forEach((c) => looks.wear(id, c.trim()));

  for (const { row, line } of braced(text, /^(?!subgraph\b)[^|{}]*\{(?!\s*[\p{L}\p{N}_"-]+\s*:|--|\.\.|-\.|\.-)/u)) {
    if (inside) {
      if (row === "}") inside = undefined;
      else {
        const at = attribute(row, line, notes);
        if (at) inside.rows.push(at);
      }
      continue;
    }
    let m = JOINED.exec(row);
    if (m) {
      const [, one, leftSign, leftWords, stroke, rightSign, rightWords, other, words] = m;
      const [a, b] = [groups.has(mermaidWords(one!)) ? { id: mermaidWords(one!) } : entity(one!), groups.has(mermaidWords(other!)) ? { id: mermaidWords(other!) } : entity(other!)];
      for (const [, id, worn] of row.matchAll(/("[^"]*"|[\p{L}\p{N}_*.-]+)(:::[\w,-]+)/gu)) wear(mermaidWords(id!), worn!);
      const loose = /^(?:\.\.|-\.|\.-|optionally to)$/i.test(stroke!);
      const label = words ? mermaidWords(words) : "";
      // "customer_id → id": the columns it joins, which is what this package says of a line with no words.
      const columns = /^(\S+) → (\S+)$/.exec(label);
      const { startLabel: _s, endLabel: _e, ...dress } = loose ? relationDressing(RELATION_KINDS.reference!) : { style: "solid" as const, color: "slate" as const };
      edges.push({
        id: `r${edges.length + 1}`,
        source: a.id,
        target: b.id,
        label: columns || label === "relates" ? "" : label,
        ...dress,
        ...(loose ? { relation: "reference" } : {}),
        startLabel: cardinality(leftSign ?? leftWords ?? "") ?? MANY.one,
        endLabel: cardinality(rightSign ?? rightWords ?? "") ?? MANY.one,
        ...(columns ? { startField: columns[1], endField: columns[2] } : {}),
      });
      continue;
    }
    if (looks.take(row)) continue;
    m = /^direction\s+(\w+)$/.exec(row);
    if (m) {
      if (!open.length) direction = m[1]!;
      continue;
    }
    m = /^subgraph\s+("[^"]*"|[^\s[]+|[^[]+?)\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?$/.exec(row);
    if (m) {
      const id = mermaidWords(m[1]!);
      groups.set(id, { id, label: mermaidWords(m[2] ?? m[1]!), parentId: open[open.length - 1] ?? null });
      open.push(id);
      continue;
    }
    if (row === "end" && open.length) {
      open.pop();
      continue;
    }
    m = /^title\s+(.+)$/.exec(row);
    if (m && !entities.has("title")) {
      text = { ...text, title: text.title ?? mermaidWords(m[1]!) };
      continue;
    }
    m = ENTITY_AT.exec(row);
    if (m) {
      const e = entity(m[1]!, true);
      if (m[2]) e.label = mermaidWords(m[2]);
      if (m[3]) wear(e.id, m[3]);
      if (m[4]) inside = e;
      continue;
    }
    notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  if (inside) notes.add("An entity is never closed", text.line);
  for (const id of groups.keys()) entities.delete(id);

  const nodes = [
    ...[...groups.values()].map((g) => ({ ...g, kind: "group" })),
    ...[...entities.values()].map((e) => ({ ...looks.fieldsOf(e.id), id: e.id, label: e.label, kind: "table", parentId: e.parentId, fields: numbered(e.rows) })),
  ];
  const doc = madeOf(text, {
    nodes,
    edges,
    ...(lookup(DIRECTIONS, direction) || looks.rules().length ? { settings: { ...(lookup(DIRECTIONS, direction) ? { layout: { direction: lookup(DIRECTIONS, direction) } } : {}), ...rulesOf(looks) } } : {}),
  });
  return { kind: "architecture", doc, what: "Mermaid ER diagram", said: counted(["entity", entities.size, "entities"], ["group", groups.size], ["relationship", edges.length]), notes: notes.list };
}
