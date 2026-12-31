/**
 * sequence-text.ts — a sequence diagram as Mermaid and as PlantUML. Both share
 * the sequence schema's model: participants in order, messages in order,
 * fragments as nested blocks. What neither has words for goes under them as
 * comments (`contract/mermaid-remarks.ts`), which the reader here takes back.
 */
import { MESSAGE_FACTS, PARTICIPANT_FACTS, sayFacts, sayOfDiagram } from "../contract/mermaid-remarks";
import { BRANCHING_FRAGMENTS, type SeqFragment, type SeqNote, type SeqParticipant, type SequenceTemplate } from "../contract/sequence";
import { formatDiagramDate } from "../contract/timeline";
import { oneLine, slashed, uniqueAliases } from "./text-level";

// ─── Fragment walking (shared by both text formats) ──────────────────────────

interface FragmentEvents {
  /** Fragments opening at message index i, outermost first. */
  opens: Map<number, SeqFragment[]>;
  /** Fragments closing after message index i, innermost first. */
  closes: Map<number, SeqFragment[]>;
  /** Branch dividers at message index i. */
  branches: Map<number, Array<{ fragment: SeqFragment; label: string }>>;
}

function fragmentEvents(t: SequenceTemplate): FragmentEvents {
  const index = new Map(t.messages.map((m, i) => [m.id, i]));
  const spans = (t.fragments ?? []).map((f) => ({
    f,
    from: index.get(f.from) ?? 0,
    to: index.get(f.to) ?? 0,
  }));
  // Outermost (widest, earliest) first so nesting comes out right.
  spans.sort((a, b) => a.from - b.from || b.to - a.to);

  const opens = new Map<number, SeqFragment[]>();
  const closes = new Map<number, SeqFragment[]>();
  const branches = new Map<number, Array<{ fragment: SeqFragment; label: string }>>();
  for (const { f, from, to } of spans) {
    opens.set(from, [...(opens.get(from) ?? []), f]);
    closes.set(to, [f, ...(closes.get(to) ?? [])]);
    for (const branch of f.elses ?? []) {
      const at = index.get(branch.at);
      if (at === undefined) continue;
      branches.set(at, [...(branches.get(at) ?? []), { fragment: f, label: branch.label }]);
    }
  }
  return { opens, closes, branches };
}

/** Who each message makes, and who it ends. */
function livesOf(t: SequenceTemplate): { makes: Map<string, SeqParticipant>; ends: Map<string, SeqParticipant[]> } {
  const makes = new Map<string, SeqParticipant>();
  const ends = new Map<string, SeqParticipant[]>();
  for (const p of t.participants) {
    if (p.from !== undefined) makes.set(p.from, p);
    if (p.to !== undefined) ends.set(p.to, [...(ends.get(p.to) ?? []), p]);
  }
  return { makes, ends };
}

/**
 * `t` under ids the language can read, where one of its own can't be: neither
 * takes every sign in a name that stands bare in a line, and a participant
 * called \`end\` ends a frame.
 */
function plainlyNamed(t: SequenceTemplate, plain: RegExp): SequenceTemplate {
  if (t.participants.every((p) => plain.test(p.id) && !KEYWORDS.has(p.id.toLowerCase()))) return t;
  const aliases = uniqueAliases(t.participants.map((p) => p.id), KEYWORDS);
  const to = new Map(t.participants.map((p, i) => [p.id, aliases[i]!]));
  const as = (id: string) => to.get(id) ?? id;
  return {
    ...t,
    participants: t.participants.map((p) => ({ ...p, id: as(p.id) })),
    messages: t.messages.map((m) => ({ ...m, from: m.from === null ? null : as(m.from), to: m.to === null ? null : as(m.to) })),
    ...(t.activations ? { activations: t.activations.map((a) => ({ ...a, participant: as(a.participant) })) } : {}),
    ...(t.notes ? { notes: t.notes.map((n) => ({ ...n, participant: as(n.participant), ...(n.across ? { across: as(n.across) } : {}) })) } : {}),
  };
}
const KEYWORDS: ReadonlySet<string> = /* @__PURE__ */ new Set(["end", "loop", "alt", "else", "opt", "par", "and", "break", "critical", "option", "rect", "box", "note", "over", "activate", "deactivate", "create", "destroy", "participant", "actor", "title", "autonumber", "group", "ref", "return"]);

/** What the lines don't say. */
const remarksOf = (t: SequenceTemplate): string[] =>
  sayFacts([
    ...t.participants.flatMap((p) => Object.entries(PARTICIPANT_FACTS).flatMap(([fact, form]) => (p[fact as "team"] ? [{ of: p.id, fact, value: p[fact as "team"], form }] : []))),
    ...t.messages.flatMap((m, i) => Object.entries(MESSAGE_FACTS).flatMap(([fact, form]) => (m[fact as "date"] ? [{ of: `message ${i + 1}`, fact, value: m[fact as "date"], form }] : []))),
  ]);

// ─── Mermaid ─────────────────────────────────────────────────────────────────

/** `sequenceDiagram` text — pastes straight into mermaid.live or a README. */
export function renderSequenceToMermaid(template: SequenceTemplate): string {
  // A hyphen is part of a name, but not the one that starts a crossed arrow.
  const t = plainlyNamed(template, /^\w+(?:-(?!x)\w+)*$/i);
  // A semicolon ends the line it is in.
  // A backslash and an n are a new line to whoever reads this: "C:\new" is written with its code.
  const q = (s: string) => s.trim().replace(/;/g, "#59;").replace(/\\(?=n)/g, "#92;").replace(/\s*[\r\n]\s*/g, "<br/>");
  const said = (words: unknown) => (typeof words === "string" ? oneLine(words) : "");
  const lines: string[] = ["sequenceDiagram"];
  // Where Mermaid keeps them for a screen reader, as in its other forms: the picture doesn't change.
  if (said(t.meta?.title)) lines.push(`  accTitle: ${said(t.meta?.title)}`);
  if (said(t.meta?.description)) lines.push(`  accDescr: ${said(t.meta?.description)}`);
  if (t.meta?.autonumber) lines.push("  autonumber");
  const above = lines.length;

  const { makes, ends } = livesOf(t);
  const rows = new Map(t.messages.map((m) => [m.id, m]));
  // Mermaid makes a participant with the message after `create`, and only one
  // sent between two of them; what it has no line for is said beside it.
  const sent = (id: string | undefined) => id !== undefined && rows.get(id)!.from !== null && rows.get(id)!.to !== null;
  const declared = (p: SeqParticipant) => `${p.kind === "actor" ? "actor" : "participant"} ${p.id} as ${q(p.label) || p.id}`;
  const early = t.participants.filter((p) => !sent(p.from));
  for (const p of early) lines.push(`  ${declared(p)}`);
  // One that is made is declared where it is made, which would put its column last.
  if (early.length < t.participants.length) lines.push(`  %% order: ${t.participants.map((p) => p.id).join(", ")}`);
  // Newer Mermaid can draw a store or a queue here, and an older one stops at the word: a comment is read by both, and by this package's own reader.
  const kinds = t.participants.filter((p) => p.kind !== "actor" && p.kind !== "service").map((p) => `${p.id}=${p.kind}`);
  if (kinds.length) lines.push(`  %% kind: ${kinds.join(", ")}`);

  const { opens, closes, branches } = fragmentEvents(t);
  const openKeyword = (f: SeqFragment) => (f.kind === "alt" ? "alt" : f.kind);
  // Mermaid only understands a divider inside alt (`else`), par (`and`) and
  // critical (`option`). Emitting one inside loop/opt/break produced a diagram
  // that would not parse at all, so those branches are dropped.
  const branchKeyword = (f: SeqFragment) => ({ par: "and", alt: "else", critical: "option" })[f.kind as string];
  // Async is DASHED on the canvas and in the image exports; `-)` is Mermaid's
  // solid open arrow, `--)` the dashed one. They have to agree.
  const arrow = (style: string) => (style === "async" ? "--)" : style === "reply" ? "-->>" : "->>");

  t.messages.forEach((m, i) => {
    for (const f of opens.get(i) ?? []) {
      lines.push(`  ${openKeyword(f)} ${q(f.label)}`.trimEnd());
    }
    for (const b of branches.get(i) ?? []) {
      const kw = branchKeyword(b.fragment);
      if (kw) lines.push(`  ${kw} ${q(b.label)}`.trimEnd());
    }
    const label =
      q(m.label) +
      (m.tech ? ` [${q(m.tech)}]` : "") +
      // The date is data, not decoration — it travels with the semantic
      // exports too, in the only free-form slot a message line has.
      (m.date ? ` (${formatDiagramDate(m.date, { year: "always" })})` : "");
    const made = makes.get(m.id);
    const gone = ends.get(m.id) ?? [];
    if (m.style === "ref") {
      // Nor has it a reference: a note over the same lifelines says as much.
      lines.push(`  Note over ${m.from === m.to ? m.from : `${m.from},${m.to}`}: ref: ${label || " "}`);
      if (m.url) lines.push(`  %% opens: ${q(m.url)}`);
    } else if (m.from === null || m.to === null) {
      // Mermaid cannot express lost/found messages.
      lines.push(`  %% ${m.from === null ? "found" : "lost"}${m.style === "sync" ? "" : ` (${m.style})`}: ${m.from ?? "?"} -> ${m.to ?? "?"} : ${label}`);
      if (made) lines.push(`  %% makes: ${made.id}`);
      for (const p of gone) lines.push(`  %% ends: ${p.id}`);
    } else {
      if (made) lines.push(`  create ${declared(made)}`);
      // A message ends one of its two, and never while it makes the other.
      const ended = made ? undefined : gone[0];
      if (ended) lines.push(`  destroy ${ended.id}`);
      lines.push(`  ${m.from}${arrow(m.style)}${m.to}: ${label || " "}`);
      for (const p of gone) if (p !== ended) lines.push(`  %% ends: ${p.id}`);
    }
    for (const act of t.activations ?? []) {
      if (act.from === m.id) lines.push(`  activate ${act.participant}`);
    }
    for (const note of t.notes ?? []) {
      if (note.at === m.id) {
        const place = note.across
          ? `over ${note.participant},${note.across}`
          : note.side === "over"
            ? `over ${note.participant}`
            : `${note.side} of ${note.participant}`;
        lines.push(`  Note ${place}: ${q(note.text)}`);
      }
    }
    for (const act of t.activations ?? []) {
      if (act.to === m.id) lines.push(`  deactivate ${act.participant}`);
    }
    for (const _f of closes.get(i) ?? []) {
      lines.push("  end");
    }
  });

  // Notes with no anchor sit right after the participants.
  for (const note of t.notes ?? []) {
    if (note.at === undefined) {
      const place = note.across ? `over ${note.participant},${note.across}` : `${note.side === "over" ? "over" : `${note.side} of`} ${note.participant}`;
      lines.splice(above + early.length, 0, `  Note ${place}: ${q(note.text)}`);
    }
  }

  for (const remark of remarksOf(t)) lines.push(`  ${remark}`);
  return lines.join("\n") + "\n";
}

// ─── PlantUML ────────────────────────────────────────────────────────────────

/** PlantUML sequence text — full fidelity, including lost/found messages. */
export function renderSequenceToPlantUml(template: SequenceTemplate): string {
  const t = plainlyNamed(template, /^[\w.@]+$/);
  const q = (s: string) => slashed(s.trim()).replace(/\r\n?|\n/g, "\\n");
  const lines: string[] = ["@startuml"];
  if (t.meta?.title) lines.push(`title ${q(String(t.meta.title))}`);
  if (t.meta?.autonumber) lines.push("autonumber");
  lines.push("");

  const KIND_KEYWORD: Record<string, string> = {
    actor: "actor",
    database: "database",
    queue: "queue",
    service: "participant",
    external: "participant",
  };
  for (const p of t.participants) {
    const kw = KIND_KEYWORD[p.kind] ?? "participant";
    const stereotype = p.kind === "external" ? " <<external>>" : "";
    lines.push(`${kw} "${q(p.label).replace(/"/g, "'") || p.id}" as ${p.id}${stereotype}`);
  }
  lines.push("");

  const { opens, closes, branches } = fragmentEvents(t);
  const { makes, ends } = livesOf(t);
  // PlantUML spells the divider `else` in alt, par and critical; nothing else
  // takes one, so a stray branch on a loop/opt/break is dropped.
  const branchKeyword = (f: SeqFragment) => (BRANCHING_FRAGMENTS.includes(f.kind) ? "else" : undefined);
  // Dashed for async, matching the canvas — `->>` is the SOLID thin arrow.
  const arrow = (style: string) => (style === "async" ? "-->>" : style === "reply" ? "-->" : "->");
  const noted = (note: SeqNote) => {
    const place = note.across ? `over ${note.participant}, ${note.across}` : note.side === "over" ? `over ${note.participant}` : `${note.side} of ${note.participant}`;
    return `note ${place} : ${q(note.text)}`;
  };
  for (const note of t.notes ?? []) if (note.at === undefined) lines.push(noted(note));

  t.messages.forEach((m, i) => {
    for (const f of opens.get(i) ?? []) {
      lines.push(`${f.kind} ${q(f.label)}`.trimEnd());
    }
    for (const b of branches.get(i) ?? []) {
      const kw = branchKeyword(b.fragment);
      if (kw) lines.push(`${kw} ${q(b.label)}`.trimEnd());
    }
    const label =
      q(m.label) +
      (m.tech ? ` [${q(m.tech)}]` : "") +
      // The date is data, not decoration — it travels with the semantic
      // exports too, in the only free-form slot a message line has.
      (m.date ? ` (${formatDiagramDate(m.date, { year: "always" })})` : "");
    const made = makes.get(m.id);
    if (made) lines.push(`create ${made.id}`);
    if (m.style === "ref") {
      lines.push(`ref over ${m.from === m.to ? m.from : `${m.from}, ${m.to}`} : ${label || " "}`);
      if (m.url) lines.push(`' opens: ${q(m.url)}`);
    } else if (m.from === null) {
      lines.push(`[${arrow(m.style)} ${m.to} : ${label}`);
    } else if (m.to === null) {
      lines.push(`${m.from} ${arrow(m.style)}] : ${label}`);
    } else {
      lines.push(`${m.from} ${arrow(m.style)} ${m.to} : ${label || " "}`);
    }
    for (const act of t.activations ?? []) {
      if (act.from === m.id) lines.push(`activate ${act.participant}`);
    }
    for (const note of t.notes ?? []) if (note.at === m.id) lines.push(noted(note));
    const gone = ends.get(m.id) ?? [];
    for (const act of t.activations ?? []) {
      // Ending somebody ends their bar.
      if (act.to === m.id && !gone.some((p) => p.id === act.participant)) lines.push(`deactivate ${act.participant}`);
    }
    for (const p of gone) lines.push(`destroy ${p.id}`);
    for (const _f of closes.get(i) ?? []) {
      lines.push("end");
    }
  });

  // PlantUML has a title and no place for what a diagram is about.
  const about = typeof t.meta?.description === "string" && t.meta.description.trim() ? [sayOfDiagram("description", t.meta.description)] : [];
  for (const remark of [...about, ...remarksOf(t)]) lines.push(remark.replace(/^%%/, "'"));
  lines.push("@enduml");
  return lines.join("\n") + "\n";
}
