/**
 * import/mermaid-sequence.ts — a Mermaid sequence diagram, read as one of ours.
 *
 * Two diagrams of the same thing: participants in order, messages in order,
 * frames round runs of them. What Mermaid can say and this package can't (a
 * box round some lifelines) is listed, and what it is about is kept.
 */
import { validateSequence, type FragmentKind, type MessageStyle, type ParticipantKind, type SeqActivation, type SeqFragment, type SeqMessage, type SeqNote, type SeqParticipant, type SequenceTemplate } from "../sequence";
import { counted, type ImportedDiagram } from "./imported";
import { mermaidWords, metaOf, type MermaidText } from "./mermaid-text";
import { readOfDiagram, readSequenceFacts } from "../mermaid-remarks";
import { formatDiagramDate } from "../timeline";
import { lookup } from "../lookup";

/** Every arrow, longest first: the kind of message, and whether it points back at the one it is written after. */
const ARROWS: ReadonlyArray<readonly [arrow: string, style: MessageStyle, back?: "back" | "both" | "lost"]> = [
  ["<<-->>", "reply", "both"],
  ["<<->>", "sync", "both"],
  ["-->>", "reply"],
  ["->>", "sync"],
  ["--)", "async"],
  ["-)", "async"],
  ["--x", "reply", "lost"],
  ["-x", "sync", "lost"],
  ["--|\\", "reply"],
  ["--|/", "reply"],
  ["-|\\", "sync"],
  ["-|/", "sync"],
  ["/|--", "reply", "back"],
  ["\\|--", "reply", "back"],
  ["/|-", "sync", "back"],
  ["\\|-", "sync", "back"],
  ["//--", "reply", "back"],
  ["\\\\--", "reply", "back"],
  ["//-", "sync", "back"],
  ["\\\\-", "sync", "back"],
  ["--//", "reply"],
  ["--\\\\", "reply"],
  ["-//", "sync"],
  ["-\\\\", "sync"],
  ["-->", "reply"],
  ["->", "sync"],
];
const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
const MESSAGE = /* @__PURE__ */ new RegExp(`^(.+?)\\s*(?:\\(\\))?\\s*(${ARROWS.map(([a]) => escaped(a)).join("|")})\\s*(?:\\(\\))?\\s*([+-]?)\\s*(?:\\(\\))?([^:]+?)\\s*(?::\\s*([\\s\\S]*))?$`);
const HOW = /* @__PURE__ */ new Map(/* @__PURE__ */ ARROWS.map(([arrow, ...how]) => [arrow, how] as const));

const KINDS: Readonly<Record<string, ParticipantKind>> = { actor: "actor", database: "database", collections: "database", queue: "queue", external: "external", service: "service" };
const FRAMES: Readonly<Record<string, FragmentKind>> = { loop: "loop", alt: "alt", opt: "opt", par: "par", par_over: "par", critical: "critical", break: "break" };

/** Where something stands in a list, those it doesn't name after all it does. */
const placeIn = (order: readonly string[], id: string): number => (order.includes(id) ? order.indexOf(id) : order.length);

interface OpenFrame {
  /** Absent for what only marks lines off: a coloured ground, a box round lifelines. */
  frame?: { kind: FragmentKind; label: string; from?: string; to?: string; elses: Array<{ label: string; at?: string }> };
  line: number;
}

/** What a message says, and what it is said in: "Take one [HTTP]". */
function wordsOf(said: string): { label: string; tech?: string } {
  const tech = /^([\s\S]+?)\s+\[([^[\]]+)\]$/.exec(said);
  return tech ? { label: tech[1]!, tech: tech[2]! } : { label: said };
}

/** Read an opened `sequenceDiagram`. */
export function readSequence(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  let title = text.title;
  let autonumber = false;
  const participants = new Map<string, SeqParticipant>();
  const messages: SeqMessage[] = [];
  const activations: SeqActivation[] = [];
  const fragments: SeqFragment[] = [];
  const remarks: SeqNote[] = [];
  const open: OpenFrame[] = [];
  const running = new Map<string, SeqActivation[]>();
  /** Bars opened before anything was sent: they start at the first message there is. */
  const early: SeqActivation[] = [];
  const kinds = new Map<string, ParticipantKind>();
  /** Who the next message to them makes, and the next they have a part in ends: where each was said. */
  const making = new Map<string, number>();
  const ending = new Map<string, number>();
  let order: string[] = [];
  /** Bars that ended with whoever they were on, which may be ended once more in words. */
  const gone = new Set<SeqActivation>();

  const who = (raw: string, kind?: ParticipantKind, label?: string): string => {
    const id = raw.trim().replace(/^"(.*)"$/, "$1");
    const had = participants.get(id);
    if (!had) participants.set(id, { id, label: label ?? mermaidWords(id), kind: kind ?? "service" });
    else {
      if (label) had.label = label;
      if (kind && had.kind === "service") had.kind = kind;
    }
    return id;
  };
  const activate = (id: string) => {
    const bar: SeqActivation = { id: `a${activations.length + 1}`, participant: id, from: messages[messages.length - 1]?.id ?? "" };
    if (!bar.from) early.push(bar);
    activations.push(bar);
    running.set(id, [...(running.get(id) ?? []), bar]);
  };
  const deactivate = (id: string, line: number) => {
    const bar = running.get(id)?.pop();
    const last = messages[messages.length - 1]?.id;
    if (!bar && last && activations.some((a) => gone.has(a) && a.participant === id && a.to === last)) return;
    if (!bar || !last) notes.add(`${participants.get(id)?.label ?? id} isn't busy there, so nothing ends`, line);
    else bar.to = last;
  };
  /** Whoever has gone is busy no more. */
  const finish = (id: string, message: string) => {
    participants.get(id)!.to = message;
    for (const bar of running.get(id)?.splice(0) ?? []) (bar.to = message), gone.add(bar);
  };
  const send = (from: string | null, to: string | null, raw: string, style: MessageStyle) => {
    const id = `m${messages.length + 1}`;
    messages.push({ id, from, to, style, ...wordsOf(mermaidWords(raw.replace(/^(?:no)?wrap:/i, ""))) });
    if (style !== "ref") {
      if (to !== null && from !== to && making.delete(to)) participants.get(to)!.from = id;
      for (const end of [to, from]) if (end !== null && ending.delete(end)) finish(end, id);
    }
    for (const bar of early.splice(0)) bar.from = id;
    for (const { frame } of open) {
      if (!frame) continue;
      frame.from ??= id;
      frame.to = id;
      for (const branch of frame.elses) branch.at ??= id;
    }
  };

  // "%% lost: a -> ? : words" is how this package writes what Mermaid has no line for.
  const own = text.comments.flatMap((c) => (/^(?:(?:lost|found)(?: \(\w+\))?: .* -> |(?:kind|order|opens|makes|ends): )/.test(c.text) ? [{ ...c, own: true }] : []));
  const rows = [...text.rows.map((r) => ({ ...r, own: false })), ...own].sort((a, b) => a.line - b.line);
  const statements = rows.flatMap(({ text: row, line, own: ours }): Array<{ row: string; line: number; ours: boolean }> => (ours ? [{ row, line, ours }] : row.split(/(?<![#&][\w]{1,8});/).map((part) => ({ row: part.trim(), line, ours })))).filter((s) => s.row);

  for (const { row, line, ours } of statements) {
    if (ours) {
      const kind = /^kind: (.*)$/.exec(row);
      if (kind) for (const [, id, is] of kind[1]!.matchAll(/([^,=]+)=(\w+)/g)) if (lookup(KINDS, is)) kinds.set(id!.trim(), lookup(KINDS, is)!);
      const half = /^(?:lost|found)(?: \((async|reply)\))?: (.+?) -> (.+?) : ?(.*)$/.exec(row);
      if (half) send(half[2] === "?" ? null : who(half[2]!), half[3] === "?" ? null : who(half[3]!), half[4]!, (half[1] as MessageStyle | undefined) ?? "sync");
      const last = messages[messages.length - 1];
      const about = /^(order|opens|makes|ends): (.*)$/.exec(row);
      if (about?.[1] === "order") order = about[2]!.split(",").map((id) => id.trim());
      if (about?.[1] === "opens" && last?.style === "ref") last.url = about[2]!.trim();
      if (about?.[1] === "makes" && last && last.to === about[2]!.trim()) participants.get(last.to)!.from = last.id;
      if (about?.[1] === "ends" && last && participants.has(about[2]!.trim())) {
        const ended = [...messages].reverse().find((m) => m.style !== "ref" && (m.from === about[2]!.trim() || m.to === about[2]!.trim()));
        if (ended) finish(about[2]!.trim(), ended.id);
      }
      continue;
    }
    const word = /^(\w+)\b/.exec(row)?.[1]?.toLowerCase() ?? "";
    const rest = row.slice(word.length).trim();
    // "alt order -> paid" opens a frame, and "alt ->> order" is said by somebody called alt.
    const speaker = MESSAGE.exec(row)?.[1]?.trim().replace(/^"(.*)"$/, "$1");
    const isSaid = speaker !== undefined && (speaker.toLowerCase() === word || participants.has(speaker));
    let m = /^(create\s+)?(participant|actor)\s+(.+?)\s*(@\{[\s\S]*\})?(?:\s+as\s+([\s\S]+))?$/i.exec(row);
    if (m) {
      const attrs = m[4] ?? "";
      const type = /"?type"?\s*:\s*"?(\w+)/.exec(attrs)?.[1]?.toLowerCase() ?? m[2]!.toLowerCase();
      const alias = m[5] ?? /"?alias"?\s*:\s*"([^"]*)"/.exec(attrs)?.[1];
      who(m[3]!, lookup(KINDS, type), alias === undefined ? undefined : mermaidWords(alias));
      if (m[1]) making.set(m[3]!.trim().replace(/^"(.*)"$/, "$1"), line);
      continue;
    }
    if (word === "destroy") {
      ending.set(who(rest), line);
      continue;
    }
    if (word === "autonumber") {
      autonumber = !/^off$/i.test(rest);
      if (/\d/.test(rest)) notes.add("Numbers start at 1 and go up by 1 here", line);
      continue;
    }
    if (word === "title" && !isSaid) {
      title ??= mermaidWords(rest.replace(/^:/, ""));
      continue;
    }
    if (word === "activate" || word === "deactivate") {
      if (word === "activate") activate(who(rest));
      else deactivate(who(rest), line);
      continue;
    }
    if (word === "note") {
      m = /^note\s+(left\s+of|right\s+of|over)\s+([^:]+):\s*([\s\S]*)$/i.exec(row);
      if (m) {
        const [one, other] = m[2]!.split(",").map((name) => who(name));
        const elsewhere = /^\s*ref\s*:\s*([\s\S]*)$/i.exec(m[3]!);
        if (elsewhere && /^over/i.test(m[1]!)) {
          send(one!, other ?? one!, elsewhere[1]!, "ref");
          continue;
        }
        const side = m[1]!.toLowerCase().split(/\s/)[0] as SeqNote["side"];
        const at = messages[messages.length - 1]?.id;
        remarks.push({ id: `n${remarks.length + 1}`, text: mermaidWords(m[3]!.replace(/^(?:no)?wrap:/i, "")), side, participant: one!, ...(other && other !== one ? { across: other } : {}), ...(at ? { at } : {}) });
        continue;
      }
    }
    const opens = lookup(FRAMES, word);
    if (opens && !isSaid) {
      open.push({ frame: { kind: opens, label: mermaidWords(rest), elses: [] }, line });
      continue;
    }
    if (word === "rect" || word === "box") {
      open.push({ line });
      notes.add(word === "rect" ? "A coloured ground behind messages isn't brought in" : "A box round participants isn't brought in", line);
      continue;
    }
    if (word === "else" || word === "and" || word === "option") {
      const frame = [...open].reverse().find((o) => o.frame)?.frame;
      if (frame) frame.elses.push({ label: mermaidWords(rest) });
      else notes.add(`There is no frame for "${row.slice(0, 40)}" to be a part of`, line);
      continue;
    }
    if (word === "end" && !rest) {
      const closed = open.pop();
      if (!closed) notes.add("There is an \"end\" with nothing to end", line);
      else if (closed.frame) {
        const { kind, label, from, to, elses } = closed.frame;
        if (!from || !to) notes.add(`A ${kind} frame with nothing in it was left out`, closed.line);
        else {
          const kept = elses.filter((e): e is { label: string; at: string } => !!e.at && e.at !== from);
          if (kept.length < elses.length) notes.add(`A branch of a ${kind} frame with nothing in it was left out`, closed.line);
          fragments.push({ id: `f${fragments.length + 1}`, kind, label, from, to, ...(kept.length ? { elses: kept } : {}) });
        }
      }
      continue;
    }
    if (/^(?:links?|properties|details)$/.test(word) && !isSaid) {
      notes.add("A participant's menu of links isn't brought in", line);
      continue;
    }
    m = MESSAGE.exec(row);
    if (!m) {
      notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
      continue;
    }
    const [style, how] = HOW.get(m[2]!)!;
    const [left, right] = [who(m[1]!), who(m[4]!)];
    const [from, to] = how === "back" ? [right, left] : [left, right];
    send(from, to, m[5] ?? "", style);
    if (how === "both") notes.add("A message that goes both ways goes the way it is written here", line);
    if (how === "lost") notes.add("A cross at the end of a message isn't brought in", line);
    if (m[3] === "+") activate(right);
    if (m[3] === "-") deactivate(left, line);
  }
  for (const left of open) if (left.frame) notes.add(`A ${left.frame.kind} frame is never ended, so it was left out`, left.line);
  for (const [id, line] of making) notes.add(`${participants.get(id)?.label ?? id} is made and never sent anything, so it is there from the start`, line);
  for (const [id, line] of ending) notes.add(`${participants.get(id)?.label ?? id} is ended with no message to end it, so it stays to the end`, line);
  for (const [id, kind] of kinds) if (participants.has(id)) participants.get(id)!.kind = kind;
  for (const { of, fact, value } of readSequenceFacts(text.comments)) {
    if (typeof of === "string") {
      if (participants.has(of)) Object.assign(participants.get(of)!, { [fact]: value });
      continue;
    }
    const m = messages[of];
    if (!m) continue;
    // Its date is in its words too, for whoever reads the text itself.
    const ending = ` (${formatDiagramDate(value, { year: "always" })})`;
    if (fact === "date" && m.label.endsWith(ending)) Object.assign(m, wordsOf(m.label.slice(0, -ending.length)));
    Object.assign(m, { [fact]: value });
  }

  const doc = validateSequence({
    version: 1,
    meta: { ...metaOf({ ...text, ...(title ? { title } : {}), ...readOfDiagram(text.comments) }).meta, ...(autonumber ? { autonumber: true } : {}) },
    participants: order.length ? [...participants.values()].sort((a, b) => placeIn(order, a.id) - placeIn(order, b.id)) : [...participants.values()],
    messages,
    ...(activations.some((a) => a.from) ? { activations: activations.filter((a) => a.from) } : {}),
    ...(fragments.length ? { fragments } : {}),
    ...(remarks.length ? { notes: remarks } : {}),
  } as SequenceTemplate);
  return { kind: "sequence", doc, what: "Mermaid sequence diagram", said: counted(["participant", participants.size], ["message", messages.length], ["frame", fragments.length], ["note", remarks.length]), notes: notes.list };
}
