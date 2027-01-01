/**
 * sequence.ts — the sequence-diagram document: a SECOND schema beside the
 * architecture template, sharing the same philosophy:
 *
 *   - `validateSequence` repairs rather than throws: unknown kinds coerce,
 *     dangling references drop or degrade, defaults are stripped so an old
 *     document round-trips byte-identical through load → save.
 *   - The document stores NO coordinates. Participant column = array order,
 *     message time = array order. Activations, fragments, and notes anchor to
 *     MESSAGE IDS, so inserting a message inside a span grows the span and
 *     deleting one degrades predictably.
 *   - The React Flow adapters are TOTAL: nothing in a sequence diagram is
 *     ever hidden (no providers, no collapse), so `fromSequenceFlow` reads
 *     the whole document back with no base-merge machinery.
 *
 * Reference rules, used throughout validation:
 *   - DEFINING refs (activation.from, fragment.from/to, note.participant,
 *     message endpoints) dangling → the construct is dropped.
 *   - AUXILIARY refs (activation.to, fragment else markers, note.at/across)
 *     dangling → the field degrades (deleted), the construct survives.
 */
import { NODE_STATUSES, VERSION_TAG_POSITIONS, hiddenInline, safeUrl, visibleAnchor } from "./schema";
import type { DiagramTemplate, Migration, NodeStatus, VersionTagPosition } from "./schema";
import { normalizeDate, type DiagramDate } from "./timeline";
import { parseLlmJsonReport } from "./json-repair";
import type { ValidationIssue, ValidationIssueCode } from "./validation-report";
import {
  BAR_W,
  HEADER_H,
  HEADER_W,
  orderByCoordinate,
  rowY,
  slotX,
} from "./sequence-layout";
import { activationBox, dividerY, fragmentBox, madeInside, messageNumbers, participantOrder, sequenceRows } from "./sequence-rows";

// ─── Vocabulary ──────────────────────────────────────────────────────────────

export const SEQ_CURRENT_VERSION = 1;

/** Same registration shape as the architecture MIGRATIONS — empty until v2. */
export const SEQ_MIGRATIONS: Record<number, Migration> = {};

export const PARTICIPANT_KINDS = ["actor", "service", "database", "queue", "external"] as const;
export type ParticipantKind = (typeof PARTICIPANT_KINDS)[number];

/**
 * Semantic, not visual: sync = filled arrow, async = open arrow, reply = dashed
 * open. A `ref` is a row like the others, and no arrow: a box over the lifelines
 * from its `from` to its `to`, naming the sequence that happens there.
 */
export const MESSAGE_STYLES = ["sync", "async", "reply", "ref"] as const;
export type MessageStyle = (typeof MESSAGE_STYLES)[number];

export const FRAGMENT_KINDS = ["loop", "alt", "opt", "par", "break", "critical"] as const;
export type FragmentKind = (typeof FRAGMENT_KINDS)[number];
/**
 * The frames that are divided into branches: one of several, all at once, or
 * what has to happen and what is done when it can't. A divider in any other
 * exports as text no renderer will parse, so none is offered.
 */
export const BRANCHING_FRAGMENTS: readonly FragmentKind[] = ["alt", "par", "critical"];

export const NOTE_SIDES = ["left", "right", "over"] as const;
export type NoteSide = (typeof NOTE_SIDES)[number];

// ─── Document ────────────────────────────────────────────────────────────────

export interface SeqParticipant {
  id: string;
  label: string;
  kind: ParticipantKind;
  description?: string;
  /** Owning / contact team — same semantics as the architecture schema. */
  team?: string;
  /** Lifecycle stage; absent = active. Same vocabulary as the architecture schema. */
  status?: NodeStatus;
  /**
   * When this participant joins the flow, `YYYY-MM-DD`. Same semantics as
   * `DiagramNode.date`: absent means always present, and the timeline scrubber
   * runs on the distinct dates in the document.
   */
  date?: DiagramDate;
  /**
   * The message that makes it, by id: one sent to it. Its box stands level with
   * that message, and its lifeline starts there. Absent = it is there from the start.
   */
  from?: string;
  /**
   * The message that ends it, by id: one it is sent, or the last it sends. Its
   * lifeline stops there, at a cross. Absent = it is there to the end.
   */
  to?: string;
}

export interface SeqMessage {
  id: string;
  /** null = FOUND message (arrives from the environment). */
  from: string | null;
  /** null = LOST message (leaves to the environment). from === to = self-message. */
  to: string | null;
  label: string;
  style: MessageStyle;
  /** Protocol/format, C4 style — rendered as a [bracketed] sub-label. */
  tech?: string;
  /** On a `ref`: where the sequence it names is, `file:Name` for another diagram of the workspace. */
  url?: string;
  /**
   * When this step enters the flow, `YYYY-MM-DD`. A message is never shown
   * before either participant it runs between, so this only pushes it later.
   */
  date?: DiagramDate;
}

/** A vertical activation bar on a lifeline, spanning a message range. */
export interface SeqActivation {
  id: string;
  participant: string;
  /** Message id where the bar opens. Defining — dangling drops the bar. */
  from: string;
  /** Message id where it closes. Absent = runs to the lifeline end. */
  to?: string;
}

/** A combined fragment (loop/alt/opt/par/break/critical) framing a message range. */
export interface SeqFragment {
  id: string;
  kind: FragmentKind;
  /** Guard / condition of the first section, rendered as [label]. */
  label: string;
  from: string;
  to: string;
  /** alt/par/critical branch dividers: `at` = first message of that branch. */
  elses?: Array<{ label: string; at: string }>;
}

export interface SeqNote {
  id: string;
  text: string;
  side: NoteSide;
  participant: string;
  /** Second participant for "over A,B": the note covers both, and everyone between, whatever its side says. */
  across?: string;
  /** Message the note sits beside; absent = above the first row. */
  at?: string;
}

export interface SequenceTemplate {
  version: number;
  meta?: {
    title?: string;
    versionTag?: string;
    versionTagPosition?: VersionTagPosition;
    /** Number every message, Mermaid autonumber-style. A reference is not one. */
    autonumber?: boolean;
    [key: string]: unknown;
  };
  participants: SeqParticipant[];
  messages: SeqMessage[];
  activations?: SeqActivation[];
  fragments?: SeqFragment[];
  notes?: SeqNote[];
}

export const EMPTY_SEQUENCE: SequenceTemplate = { version: 1, participants: [], messages: [] };

// ─── Key vocabularies ────────────────────────────────────────────────────────
// Known keys per object, for editors that warn about keys the schema doesn't
// define. See TEMPLATE_KEYS in schema.ts for how the Record enforces the list.
// `meta` is absent — its index signature admits anything.

const SEQUENCE_KEY_MAP: Record<keyof SequenceTemplate, true> = {
  version: true,
  meta: true,
  participants: true,
  messages: true,
  activations: true,
  fragments: true,
  notes: true,
};
export const SEQUENCE_KEYS: readonly string[] = Object.keys(SEQUENCE_KEY_MAP);

const PARTICIPANT_KEY_MAP: Record<keyof SeqParticipant, true> = {
  id: true,
  label: true,
  kind: true,
  description: true,
  team: true,
  status: true,
  date: true,
  from: true,
  to: true,
};
export const PARTICIPANT_KEYS: readonly string[] = Object.keys(PARTICIPANT_KEY_MAP);

const MESSAGE_KEY_MAP: Record<keyof SeqMessage, true> = {
  id: true,
  from: true,
  to: true,
  label: true,
  style: true,
  tech: true,
  url: true,
  date: true,
};
export const MESSAGE_KEYS: readonly string[] = Object.keys(MESSAGE_KEY_MAP);

const ACTIVATION_KEY_MAP: Record<keyof SeqActivation, true> = {
  id: true,
  participant: true,
  from: true,
  to: true,
};
export const ACTIVATION_KEYS: readonly string[] = Object.keys(ACTIVATION_KEY_MAP);

const FRAGMENT_KEY_MAP: Record<keyof SeqFragment, true> = {
  id: true,
  kind: true,
  label: true,
  from: true,
  to: true,
  elses: true,
};
export const FRAGMENT_KEYS: readonly string[] = Object.keys(FRAGMENT_KEY_MAP);

export const FRAGMENT_ELSE_KEYS: readonly string[] = ["label", "at"];

const NOTE_KEY_MAP: Record<keyof SeqNote, true> = {
  id: true,
  text: true,
  side: true,
  participant: true,
  across: true,
  at: true,
};
export const NOTE_KEYS: readonly string[] = Object.keys(NOTE_KEY_MAP);

// ─── Migration ───────────────────────────────────────────────────────────────

/** Mirror of `migrateTemplate`: run registered steps; a FUTURE version throws. */
export function migrateSequence(raw: unknown): Record<string, unknown> {
  const doc = (raw && typeof raw === "object" ? { ...(raw as object) } : {}) as Record<
    string,
    unknown
  >;
  let version = typeof doc.version === "number" ? doc.version : 1;
  if (version > SEQ_CURRENT_VERSION) {
    throw new Error(
      `This sequence document is v${version}, but this build understands up to v${SEQ_CURRENT_VERSION}. ` +
        `Opening it could silently drop data a newer version added — upgrade the library instead.`,
    );
  }
  let out = doc;
  while (version < SEQ_CURRENT_VERSION) {
    const step = SEQ_MIGRATIONS[version];
    if (!step) break;
    out = step(out);
    version += 1;
  }
  out.version = SEQ_CURRENT_VERSION;
  return out;
}

// ─── Validation ──────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const trimmed = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Unique, non-empty id: keep the given one, suffix duplicates, invent missing. */
function idFor(rawId: unknown, prefix: string, index: number, used: Set<string>): string {
  let id = trimmed(rawId) || `${prefix}${index + 1}`;
  while (used.has(id)) id = `${id}_2`;
  used.add(id);
  return id;
}

/** Told of each repair that lost or changed something the document said. */
type OnIssue = (code: ValidationIssueCode, path: string, message: string) => void;

const given = (v: unknown) => v !== undefined && v !== null && v !== "";
const show = (v: unknown) => (typeof v === "string" ? `"${v}"` : JSON.stringify(v));

/**
 * Repair a raw sequence document. Never throws on recoverable input; the only
 * hard error is a FUTURE version (via `migrateSequence`).
 */
export function validateSequence(raw: unknown): SequenceTemplate {
  return readSequence(raw, () => {});
}

export interface SequenceValidationReport {
  /** The validated document — identical to `validateSequence(raw)`. */
  sequence: SequenceTemplate;
  /** Every repair that lost or changed something the input said, in document order. */
  issues: ValidationIssue[];
}

/**
 * Validate a sequence and list what validation repaired: the sequence's
 * `validateTemplateReport`, with the same codes. A message to a participant
 * that isn't there is left out, and a kind or a style outside its vocabulary
 * becomes the default, so the document looks sound without them. Defaults
 * filled in, and a frame's ends put in order, are not issues: nothing the
 * author wrote was lost. Throws only for a `version` from a newer release.
 */
export function validateSequenceReport(raw: unknown): SequenceValidationReport {
  const issues: ValidationIssue[] = [];
  const sequence = readSequence(raw, (code, path, message) => issues.push({ code, path, message }));
  return { sequence, issues };
}

function readSequence(raw: unknown, issue: OnIssue): SequenceTemplate {
  const doc = migrateSequence(raw);

  const out: SequenceTemplate = { version: SEQ_CURRENT_VERSION, participants: [], messages: [] };

  /** The objects in a list, each with its place in the document as given. */
  const entries = (key: "participants" | "messages" | "activations" | "fragments" | "notes", one: string): Array<{ el: Raw; at: string }> => {
    const list = doc[key];
    if (!Array.isArray(list)) {
      if (given(list)) issue("unknown-value", `/${key}`, `"${key}" is a list, so ${show(list)} was dropped.`);
      return [];
    }
    return list.flatMap((el, i) => {
      if (el && typeof el === "object") return [{ el: el as Raw, at: `/${key}/${i}` }];
      issue("dropped", `/${key}/${i}`, `${one} must be an object, so ${show(el)} was left out.`);
      return [];
    });
  };
  const unknownKeys = (el: Raw, known: readonly string[], at: string, what: string, on = "") => {
    for (const key of Object.keys(el)) {
      if (!known.includes(key)) {
        issue("unknown-key", `${at}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, `"${key}"${on} isn't a ${what} property, so it was dropped.`);
      }
    }
  };
  /** Text, or nothing: anything else given in its place is lost. */
  const texts = (el: Raw, keys: readonly string[], at: string, on: string) => {
    for (const key of keys) {
      if (given(el[key]) && typeof el[key] !== "string") issue("unknown-value", `${at}/${key}`, `The ${key} of ${on} is text, so ${show(el[key])} was dropped.`);
    }
  };
  const vocab = (el: Raw, key: string, allowed: readonly string[], at: string, on: string, fallback: string) => {
    if (given(el[key]) && !allowed.includes(el[key] as string)) {
      issue("unknown-value", `${at}/${key}`, `${show(el[key])}, the ${key} of ${on}, isn't one of ${allowed.join(", ")}, so ${fallback}.`);
    }
  };
  const date = (el: Raw, at: string, on: string): DiagramDate | undefined => {
    const kept = normalizeDate(el.date);
    if (given(el.date) && !kept) issue("invalid-date", `${at}/date`, `${show(el.date)}, the date of ${on}, isn't one this reads (YYYY-MM-DD), so it was dropped.`);
    return kept;
  };
  /** The id it goes by, having said so when that isn't the one it was given. */
  const named = (rawId: unknown, prefix: string, index: number, at: string, what: string): string => {
    const id = idFor(rawId, prefix, index, usedIds);
    if (given(rawId) && typeof rawId !== "string") issue("unknown-value", `${at}/id`, `A ${what}'s id is text, so ${show(rawId)} became "${id}".`);
    else if (trimmed(rawId) && id !== trimmed(rawId)) issue("duplicate-id", `${at}/id`, `The id "${trimmed(rawId)}" was already used, so this ${what} became "${id}".`);
    return id;
  };
  /** What to call an element that is being left out: by the id it was given, if it was. */
  const called = (el: Raw, what: string) => (given(el.id) ? `${what} ${show(el.id)}` : `a ${what}`);
  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

  unknownKeys(doc, SEQUENCE_KEYS, "", "sequence");

  if (doc.meta && typeof doc.meta === "object") {
    const meta: NonNullable<SequenceTemplate["meta"]> = { ...(doc.meta as Raw) };
    texts(meta, ["versionTag"], "/meta", "the diagram");
    vocab(meta, "versionTagPosition", VERSION_TAG_POSITIONS, "/meta", "the diagram", "the tag sits in its usual corner");
    if (given(meta.autonumber) && typeof meta.autonumber !== "boolean") {
      issue("unknown-value", "/meta/autonumber", `"autonumber" is true or false, so ${show(meta.autonumber)} was dropped and the messages have no numbers.`);
    }
    const versionTag = trimmed(meta.versionTag);
    if (versionTag) meta.versionTag = versionTag;
    else delete meta.versionTag;
    if (!VERSION_TAG_POSITIONS.includes(meta.versionTagPosition as VersionTagPosition)) {
      delete meta.versionTagPosition;
    }
    if (meta.autonumber !== true) delete meta.autonumber;
    out.meta = meta;
  } else if (given(doc.meta)) {
    issue("unknown-value", "/meta", `"meta" is an object, so ${show(doc.meta)} was dropped.`);
  }

  // -- participants ----------------------------------------------------------
  const usedIds = new Set<string>();
  /** The messages each is said to be made and ended by, to be looked up once the messages are read. */
  const lives = new Map<string, { from: unknown; to: unknown; at: string }>();
  out.participants = entries("participants", "A participant").map(({ el: p, at }, i) => {
    const id = named(p.id, "p", i, at, "participant");
    if (given(p.from) || given(p.to)) lives.set(id, { from: p.from, to: p.to, at });
    const on = `participant "${id}"`;
    unknownKeys(p, PARTICIPANT_KEYS, at, "participant", ` on ${on}`);
    texts(p, ["label", "description", "team"], at, on);
    vocab(p, "kind", PARTICIPANT_KINDS, at, on, "it became a service");
    vocab(p, "status", NODE_STATUSES, at, on, "it is active");
    const team = trimmed(p.team);
    const description = trimmed(p.description);
    const joins = date(p, at, on);
    return {
      id,
      label: str(p.label, id),
      kind: PARTICIPANT_KINDS.includes(p.kind as ParticipantKind)
        ? (p.kind as ParticipantKind)
        : "service",
      ...(description ? { description } : {}),
      ...(team ? { team } : {}),
      ...(joins ? { date: joins } : {}),
      ...(NODE_STATUSES.includes(p.status as NodeStatus) && p.status !== "active"
        ? { status: p.status as NodeStatus }
        : {}),
    };
  });
  const participantIds = new Set(out.participants.map((p) => p.id));

  // -- messages --------------------------------------------------------------
  // Endpoint rules: `null` is intentional (lost/found); a STRING that doesn't
  // resolve is an error and drops the message (defining ref).
  const endpoint = (v: unknown): { ok: boolean; id: string | null } => {
    if (v === null || v === undefined || v === "") return { ok: true, id: null };
    const id = trimmed(v);
    return participantIds.has(id) ? { ok: true, id } : { ok: false, id: null };
  };
  out.messages = entries("messages", "A message").flatMap(({ el: m, at }, i) => {
    const from = endpoint(m.from);
    const to = endpoint(m.to);
    if (!from.ok || !to.ok) {
      // dangling endpoint → dropped
      const ends = [...(from.ok ? [] : [`from ${show(m.from)}`]), ...(to.ok ? [] : [`to ${show(m.to)}`])].join(" and ");
      issue("missing-reference", at, `${sentence(called(m, "message"))} goes ${ends}, which names no participant, so it was left out.`);
      return [];
    }
    if (from.id === null && to.id === null) {
      // both lost AND found is meaningless
      issue("dropped", at, `${sentence(called(m, "message"))} has no participant at either end, so it was left out.`);
      return [];
    }
    const id = named(m.id, "m", i, at, "message");
    const on = `message "${id}"`;
    unknownKeys(m, MESSAGE_KEYS, at, "message", ` on ${on}`);
    texts(m, ["label", "tech"], at, on);
    vocab(m, "style", MESSAGE_STYLES, at, on, "it is drawn as a sync call");
    const tech = trimmed(m.tech);
    const enters = date(m, at, on);
    const style = MESSAGE_STYLES.includes(m.style as MessageStyle) ? (m.style as MessageStyle) : "sync";
    const isRef = style === "ref";
    const url = safeUrl(m.url);
    if (given(m.url) && !isRef) issue("not-applicable", `${at}/url`, `Only a ref says where another diagram is, so the url of ${on} was dropped.`);
    else if (given(m.url) && !url) issue("unknown-value", `${at}/url`, `${show(m.url)}, the url of ${on}, isn't a link this opens, so it was dropped.`);
    if (isRef && tech) issue("not-applicable", `${at}/tech`, `A ref is sent over nothing, so the tech of ${on} was dropped.`);
    return [
      {
        id,
        // A ref is over lifelines: told only one of its two ends, it is over that one.
        from: isRef ? (from.id ?? to.id) : from.id,
        to: isRef ? (to.id ?? from.id) : to.id,
        label: str(m.label),
        style,
        ...(tech && !isRef ? { tech } : {}),
        ...(isRef && url ? { url } : {}),
        ...(enters ? { date: enters } : {}),
      },
    ];
  });
  const messageIndex = new Map(out.messages.map((m, i) => [m.id, i]));

  // Who is made by a message, and who is ended by one.
  if (lives.size) {
    const says = (m: SeqMessage) => (m.label.trim() ? `"${m.label.trim()}"` : `"${m.id}"`);
    out.participants = out.participants.map((p) => {
      const life = lives.get(p.id);
      if (!life) return p;
      const made = out.messages[messageIndex.get(trimmed(life.from)) ?? -1];
      const from = made && makesParticipant(made, p.id) ? made.id : undefined;
      if (given(life.from) && !from) {
        const why = made ? `${says(made)} isn't sent to it by another` : `${show(life.from)} names no message`;
        issue(made ? "not-applicable" : "missing-reference", `${life.at}/from`, `The "from" of participant "${p.id}", the message that makes it, was dropped: ${why}. It is there from the start.`);
      }
      const last = out.messages[messageIndex.get(trimmed(life.to)) ?? -1];
      const to = last && endsParticipant(last, p.id) && (from === undefined || messageIndex.get(last.id)! > messageIndex.get(from)!) ? last.id : undefined;
      if (given(life.to) && !to) {
        const why = !last ? `${show(life.to)} names no message` : endsParticipant(last, p.id) ? `${says(last)} comes before it is made` : `${says(last)} neither goes to it nor comes from it`;
        issue(last ? "not-applicable" : "missing-reference", `${life.at}/to`, `The "to" of participant "${p.id}", the message that ends it, was dropped: ${why}. It is there to the end.`);
      }
      return { ...p, ...(from ? { from } : {}), ...(to ? { to } : {}) };
    });
  }

  /** The refs an element can't do without that name nothing: "from "m9"". */
  const dangling = (el: Raw, refs: ReadonlyArray<readonly [key: string, known: { has(id: string): boolean }]>) =>
    refs.filter(([key, known]) => !known.has(trimmed(el[key]))).map(([key]) => (given(el[key]) ? `its "${key}", ${show(el[key])}, names nothing` : `it has no "${key}"`));

  // -- activations -----------------------------------------------------------
  const activations = entries("activations", "An activation").flatMap(({ el: a, at }, i) => {
    const participant = trimmed(a.participant);
    const from = trimmed(a.from);
    if (!participantIds.has(participant) || !messageIndex.has(from)) {
      issue("missing-reference", at, `${sentence(called(a, "activation"))} was left out: ${dangling(a, [["participant", participantIds], ["from", messageIndex]]).join(" and ")}.`);
      return [];
    }
    const to = trimmed(a.to);
    const keepTo = messageIndex.has(to) && messageIndex.get(to)! >= messageIndex.get(from)!;
    const id = named(a.id, "a", i, at, "activation");
    const on = `activation "${id}"`;
    unknownKeys(a, ACTIVATION_KEYS, at, "activation", ` on ${on}`);
    if (given(a.to) && !keepTo) {
      issue("missing-reference", `${at}/to`, `The "to" of ${on}, ${show(a.to)}, ${messageIndex.has(to) ? "comes before it starts" : "names no message"}, so the bar runs to the end of the diagram.`);
    }
    return [
      {
        id,
        participant,
        from,
        ...(keepTo ? { to } : {}),
      },
    ];
  });
  if (activations.length) out.activations = activations;

  // -- fragments -------------------------------------------------------------
  const fragments = entries("fragments", "A fragment").flatMap(({ el: f, at }, i) => {
    let from = trimmed(f.from);
    let to = trimmed(f.to);
    if (!messageIndex.has(from) || !messageIndex.has(to)) {
      issue("missing-reference", at, `${sentence(called(f, "fragment"))} was left out: ${dangling(f, [["from", messageIndex], ["to", messageIndex]]).join(" and ")}.`);
      return [];
    }
    if (messageIndex.get(from)! > messageIndex.get(to)!) [from, to] = [to, from];
    const fromIdx = messageIndex.get(from)!;
    const toIdx = messageIndex.get(to)!;
    const id = named(f.id, "f", i, at, "fragment");
    const on = `fragment "${id}"`;
    unknownKeys(f, FRAGMENT_KEYS, at, "fragment", ` on ${on}`);
    texts(f, ["label"], at, on);
    vocab(f, "kind", FRAGMENT_KINDS, at, on, "it became an opt");
    if (given(f.elses) && !Array.isArray(f.elses)) issue("unknown-value", `${at}/elses`, `The elses of ${on} are a list, so ${show(f.elses)} was dropped.`);
    const rawElses = Array.isArray(f.elses) ? (f.elses as Raw[]) : [];
    const seenAts = new Set<string>();
    const elses = rawElses
      .flatMap((e, j) => {
        const eat = `${at}/elses/${j}`;
        if (!e || typeof e !== "object") {
          issue("dropped", eat, `A branch must be an object, so ${show(e)}, in ${on}, was left out.`);
          return [];
        }
        const row = trimmed(e.at);
        const idx = messageIndex.get(row);
        // A branch marker must sit strictly inside (from .. to], and each
        // row can carry at most one divider.
        if (idx === undefined || idx <= fromIdx || idx > toIdx || seenAts.has(row)) {
          const why =
            idx === undefined
              ? given(e.at) ? `its "at", ${show(e.at)}, names no message` : `it has no "at"`
              : seenAts.has(row) ? `another branch starts at "${row}"` : `"${row}" isn't a later message inside the fragment`;
          issue("missing-reference", eat, `The branch ${given(e.label) ? `${show(e.label)} ` : ""}of ${on} was left out: ${why}.`);
          return [];
        }
        seenAts.add(row);
        unknownKeys(e, FRAGMENT_ELSE_KEYS, eat, "branch", ` on a branch of ${on}`);
        texts(e, ["label"], eat, `a branch of ${on}`);
        return [{ label: str(e.label), at: row }];
      })
      .sort((a, b) => messageIndex.get(a.at)! - messageIndex.get(b.at)!);
    return [
      {
        id,
        kind: FRAGMENT_KINDS.includes(f.kind as FragmentKind)
          ? (f.kind as FragmentKind)
          : "opt",
        label: str(f.label),
        from,
        to,
        ...(elses.length ? { elses } : {}),
      },
    ];
  });
  if (fragments.length) out.fragments = fragments;

  // -- notes -----------------------------------------------------------------
  const notes = entries("notes", "A note").flatMap(({ el: n, at }, i) => {
    const participant = trimmed(n.participant);
    if (!participantIds.has(participant)) {
      issue("missing-reference", at, `${sentence(called(n, "note"))} was left out: ${dangling(n, [["participant", participantIds]]).join("")}.`);
      return [];
    }
    const across = trimmed(n.across);
    const row = trimmed(n.at);
    const id = named(n.id, "n", i, at, "note");
    const on = `note "${id}"`;
    unknownKeys(n, NOTE_KEYS, at, "note", ` on ${on}`);
    texts(n, ["text"], at, on);
    vocab(n, "side", NOTE_SIDES, at, on, "it sits on the right");
    if (given(n.across) && !participantIds.has(across)) {
      issue("missing-reference", `${at}/across`, `The "across" of ${on}, ${show(n.across)}, names no participant, so it stands by "${participant}" alone.`);
    } else if (across && across === participant) {
      issue("not-applicable", `${at}/across`, `The "across" of ${on} is the participant it stands by already, so it was dropped.`);
    }
    if (given(n.at) && !messageIndex.has(row)) {
      issue("missing-reference", `${at}/at`, `The "at" of ${on}, ${show(n.at)}, names no message, so it sits above the first one.`);
    }
    return [
      {
        id,
        text: str(n.text),
        side: NOTE_SIDES.includes(n.side as NoteSide) ? (n.side as NoteSide) : "right",
        participant,
        ...(participantIds.has(across) && across !== participant ? { across } : {}),
        ...(messageIndex.has(row) ? { at: row } : {}),
      },
    ];
  });
  if (notes.length) out.notes = notes;

  return out;
}

/** Whether a message can be the one that makes a participant: sent to it, by another. */
export const makesParticipant = (m: SeqMessage, participant: string): boolean => m.style !== "ref" && m.to === participant && m.from !== participant;

/** Whether a message can be the one that ends a participant: sent to it, or by it. */
export const endsParticipant = (m: SeqMessage, participant: string): boolean => m.style !== "ref" && (m.to === participant || m.from === participant);

// ─── Structural edits that keep spans meaning what they meant ────────────────
//
// Activations, fragments and their branch dividers anchor to MESSAGE IDS, and
// two ids are all a span has. That is what makes inserting a step inside a
// loop grow the loop for free — and it is also why removing or moving a
// BOUNDARY message needs help: the anchor it names is about to stop being the
// edge of anything.
//
// Both edits below work the same way. Before the message list changes, each
// span is resolved to the ROWS IT COVERS; afterwards, its ends are re-hung on
// the first and last of those rows that are still there. A loop over two
// messages whose first message is deleted becomes a loop over the second, not
// a deleted loop; a bar whose closing message is dragged to the top closes on
// the last row it still covers, rather than falling open to the diagram floor.

/** The message ids a span covers, in document order, ends included. */
function coveredIds(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/**
 * Re-hang every span after the message list has changed.
 *
 * `detached` names messages that must no longer anchor anything — the ones
 * being deleted, or the one being moved out from between its neighbours.
 * `nextOrder` is the message order afterwards.
 */
function reanchorSpans(
  t: SequenceTemplate,
  nextMessages: SeqMessage[],
  detached: ReadonlySet<string>,
): SequenceTemplate {
  const before = t.messages.map((m) => m.id);
  const after = nextMessages.map((m) => m.id);
  const alive = new Set(after);
  const rank = new Map(after.map((id, i) => [id, i]));

  /** The surviving rows of a span, in the NEW order. Empty = nothing left. */
  const survivors = (from: string, to: string): string[] =>
    coveredIds(before, from, to)
      .filter((id) => alive.has(id) && !detached.has(id))
      .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));

  const fragments = (t.fragments ?? []).flatMap((f) => {
    const kept = survivors(f.from, f.to);
    // Nothing but the detached message was inside: the frame belongs to it and
    // travels with it. Deleted, it has nothing left to frame and goes.
    const from = kept[0] ?? (alive.has(f.from) ? f.from : null);
    const to = kept[kept.length - 1] ?? (alive.has(f.to) ? f.to : null);
    if (!from || !to) return [];
    // A divider marks the first row of its branch — re-hang it on the first
    // surviving row at or after the one it named, inside the new span.
    const elses = (f.elses ?? []).flatMap((e) => {
      const at = coveredIds(before, e.at, f.to).find((id) => alive.has(id) && !detached.has(id));
      return at ? [{ ...e, at }] : [];
    });
    return [{ ...f, from, to, ...(elses.length ? { elses } : {}) }];
  });

  const activations = (t.activations ?? []).flatMap((a) => {
    const kept = survivors(a.from, a.to ?? a.from);
    // What sets somebody to work, and what they answer with, are the ends of
    // their bar wherever they go, as long as the rest of what they do is between
    // them. Letting go of one, as a frame does, left the bar a row short once
    // that message was moved up and back.
    const isOwn = (id: string) => {
      const m = nextMessages[rank.get(id) ?? -1];
      return !!m && (m.from === a.participant || m.to === a.participant);
    };
    const own = kept.filter(isOwn);
    /** Where an end goes: `id` itself while it is beyond the rest, `next` when it isn't. */
    const endOf = (id: string, next: string | undefined, side: 1 | -1) => (isOwn(id) && next && (rank.get(next)! - rank.get(id)!) * side > 0 ? id : next);
    const from = endOf(a.from, (isOwn(a.from) ? own[0] : undefined) ?? kept[0], 1) ?? (alive.has(a.from) ? a.from : null);
    if (!from) return [];
    // An open-ended bar stays open-ended; a bounded one stays bounded, on the
    // last row it still covers.
    if (a.to === undefined) return [{ ...a, from }];
    return [{ ...a, from, to: endOf(a.to, (isOwn(a.to) ? own[own.length - 1] : undefined) ?? kept[kept.length - 1], -1) ?? from }];
  });

  // One made or ended by a message that is gone is made, or ended, by the first
  // or the last still there of those it had, when that one could: the message
  // before it was the only thing that said otherwise. One that has only moved
  // still makes it, wherever it stands now.
  const participants = t.participants.map((p) => {
    const lost = { from: p.from !== undefined && !alive.has(p.from), to: p.to !== undefined && !alive.has(p.to) };
    if (!lost.from && !lost.to) return p;
    const own = coveredIds(before, p.from ?? before[0]!, p.to ?? before[before.length - 1]!)
      .filter((id) => alive.has(id))
      .map((id) => nextMessages[rank.get(id)!]!)
      .filter((m) => endsParticipant(m, p.id));
    const { from, to, ...rest } = p;
    const [first, last] = [own[0], own[own.length - 1]];
    return {
      ...rest,
      ...(lost.from ? (first && makesParticipant(first, p.id) ? { from: first.id } : {}) : from ? { from } : {}),
      ...(lost.to ? (last ? { to: last.id } : {}) : to ? { to } : {}),
    };
  });

  const notes = (t.notes ?? []).map((n) => {
    if (n.at === undefined || alive.has(n.at)) return n;
    const at = coveredIds(before, n.at, before[before.length - 1] ?? n.at).find((id) =>
      alive.has(id),
    );
    const { at: _gone, ...rest } = n;
    return at ? { ...rest, at } : rest;
  });

  return validateSequence({
    ...t,
    participants,
    messages: nextMessages,
    activations,
    fragments,
    notes,
  });
}

/**
 * Delete messages, keeping every span that still has a row to hold on to.
 *
 * The alternative — letting validation drop a fragment whose boundary id no
 * longer resolves — deletes a loop the user can still see the inside of, with
 * no toast and one undo step covering both.
 */
export function removeMessages(t: SequenceTemplate, ids: Iterable<string>): SequenceTemplate {
  const gone = new Set(ids);
  if (!gone.size) return t;
  return reanchorSpans(
    t,
    t.messages.filter((m) => !gone.has(m.id)),
    gone,
  );
}

/**
 * Move one message to a new row, keeping every span over the rows it framed.
 *
 * Dragging a loop's first message to the bottom of the diagram takes it OUT
 * of the loop — it does not drag the loop's top edge down past its own bottom
 * edge, which is what anchoring alone would do (validation then swaps the
 * ends and the frame silently swallows every row in between).
 */
export function moveMessage(t: SequenceTemplate, id: string, toIndex: number): SequenceTemplate {
  const from = t.messages.findIndex((m) => m.id === id);
  if (from < 0) return t;
  const next = [...t.messages];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, moved!);
  if (next.every((m, i) => m.id === t.messages[i]?.id)) return t;
  return reanchorSpans(t, next, new Set([id]));
}

/** Move one participant to a new column, keeping the rest in their order. */
export function moveParticipant(
  t: SequenceTemplate,
  id: string,
  toIndex: number,
): SequenceTemplate {
  const from = t.participants.findIndex((p) => p.id === id);
  if (from < 0) return t;
  const next = [...t.participants];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, moved!);
  if (next.every((p, i) => p.id === t.participants[i]?.id)) return t;
  return validateSequence({ ...t, participants: next });
}

// ─── Derived geometry helpers ────────────────────────────────────────────────

// Where everything stands, in a module of its own: what is drawn, in the editor
// or in an export, reads it from there.
export { activationBox, fragmentBox, participantOrder } from "./sequence-rows";

// ─── React Flow adapters ─────────────────────────────────────────────────────
//
// Structural node/edge shapes, mirroring `toReactFlow`'s approach: describe
// the shape without importing the library. Prefixed ids keep the element
// families apart: participants and messages use their raw ids; activations,
// fragments, and notes are namespaced.

export const ACT_ID_PREFIX = "act:";
export const FRAG_ID_PREFIX = "frag:";
export const NOTE_ID_PREFIX = "note:";

export type SeqRFNode = {
  id: string;
  type: "participant" | "activation" | "fragment" | "seqnote";
  position: { x: number; y: number };
  width: number;
  height: number;
  style: { width: number; height: number };
  parentId?: string;
  zIndex?: number;
  draggable?: boolean;
  dragHandle?: string;
  selected?: boolean;
  data: Record<string, unknown>;
};

export type SeqRFEdge = {
  id: string;
  type: "message";
  source: string;
  target: string;
  selected?: boolean;
  zIndex?: number;
  className?: string;
  /**
   * `number` is what it is numbered, when the diagram numbers its messages.
   * `lines` are a message's words, broken where they have only the space up to
   * the box it makes, or a reference's name in its `box`; `stop` how far short
   * of its receiver's lifeline it ends, at the box it makes or at a cross;
   * `crosses` who it ends, and how far under its row each one's cross stands.
   *
   * `future` is set only by the read-only timeline scrubber. It rides in the
   * data rather than on `className` alone because a message's label renders
   * through `EdgeLabelRenderer` — a portal outside the edge's own `<g>`, which
   * a wrapper class cannot reach.
   */
  data: { message: SeqMessage; index: number; y: number; number?: number; lines?: string[]; stop?: number; box?: { w: number; h: number }; crosses?: Array<{ participant: string; dy: number }>; future?: boolean };
};

/** Materialize a validated document as React Flow state. Pure. */
export function toSequenceFlow(t: SequenceTemplate): { nodes: SeqRFNode[]; edges: SeqRFEdge[] } {
  const order = participantOrder(t);
  const rows = sequenceRows(t);
  const nodes: SeqRFNode[] = [];

  // Fragments first — they must paint behind everything.
  for (const frag of t.fragments ?? []) {
    const box = fragmentBox(t, frag, rows);
    // Divider positions for the renderer, relative to the frame's top.
    const elseOffsets = (frag.elses ?? []).flatMap((branch) => {
      const y = dividerY(t, branch.at, rows);
      return y === null ? [] : [{ label: branch.label, at: branch.at, dy: y - box.y }];
    });
    // The boxes made inside it, for its wash to leave clear.
    const inside = madeInside(box, rows);
    nodes.push({
      id: `${FRAG_ID_PREFIX}${frag.id}`,
      type: "fragment",
      position: { x: box.x, y: box.y },
      width: box.w,
      height: box.h,
      style: { width: box.w, height: box.h },
      // Above the activation bars, below the notes and messages. At the very
      // back its operator tab and guard text went behind any bar that happened
      // to run through the frame's top-left corner — the shipped example read
      // "[card val d]" — and a guard nobody can read is the one thing an `alt`
      // frame exists to say. Its own border and wash still travel under every
      // message, which is what keeps the frame scenery.
      zIndex: 650,
      dragHandle: ".as-seq-frag__tab",
      data: { fragment: frag, elseOffsets, ...(inside.length ? { inside } : {}) },
    });
  }

  t.participants.forEach((p, i) => {
    const head = rows.heads.get(p.id)!;
    nodes.push({
      id: p.id,
      type: "participant",
      // At the top, or level with the message that makes it.
      position: { x: slotX(i), y: head.y },
      width: HEADER_W,
      height: HEADER_H,
      style: { width: HEADER_W, height: HEADER_H },
      zIndex: 500,
      data: { participant: p, order: i, lifeEnd: head.lifeEnd, floor: rows.end, /** What `floor` was called up to 0.10. */ diagramHeight: rows.end },
    });
  });

  for (const act of t.activations ?? []) {
    const box = activationBox(t, act, rows);
    const colX = slotX(order.get(act.participant) ?? 0);
    nodes.push({
      id: `${ACT_ID_PREFIX}${act.id}`,
      type: "activation",
      // Parent-relative, so the bar follows its column when participants reorder.
      position: { x: box.x - colX, y: box.y - rows.heads.get(act.participant)!.y },
      width: BAR_W,
      height: box.h,
      style: { width: BAR_W, height: box.h },
      parentId: act.participant,
      zIndex: 600,
      data: { activation: act },
    });
  }

  for (const note of t.notes ?? []) {
    const { x, y, w, h } = rows.notes.get(note.id)!;
    nodes.push({
      id: `${NOTE_ID_PREFIX}${note.id}`,
      type: "seqnote",
      position: { x, y },
      width: w,
      height: h,
      style: { width: w, height: h },
      zIndex: 700,
      data: { note },
    });
  }

  const numbers = messageNumbers(t);
  const crosses = new Map<string, string[]>();
  for (const p of t.participants) if (p.to !== undefined) crosses.set(p.to, [...(crosses.get(p.to) ?? []), p.id]);
  const edges: SeqRFEdge[] = t.messages.map((m, i) => ({
    id: m.id,
    type: "message",
    // Lost/found messages still need real node endpoints for React Flow;
    // the message data carries the true (possibly null) ends.
    source: m.from ?? m.to!,
    target: m.to ?? m.from!,
    zIndex: 800,
    data: {
      message: m,
      index: i,
      y: rows.y[i]!,
      ...(numbers.has(m.id) ? { number: numbers.get(m.id)! } : {}),
      ...(rows.lines.has(m.id) ? { lines: [...rows.lines.get(m.id)!] } : {}),
      ...(rows.stops.has(m.id) ? { stop: rows.stops.get(m.id)! } : {}),
      ...(rows.refs.has(m.id) ? { box: { w: rows.refs.get(m.id)!.w, h: rows.refs.get(m.id)!.h }, lines: [...rows.refs.get(m.id)!.lines] } : {}),
      ...(crosses.has(m.id) ? { crosses: crosses.get(m.id)!.map((participant) => ({ participant, dy: rows.heads.get(participant)!.lifeEnd - rows.y[i]! })) } : {}),
    },
  }));

  return { nodes, edges };
}

/**
 * Read the whole document back from React Flow state. TOTAL: sequence mode
 * hides nothing, so there is no base to merge against. Participant order
 * derives from x, message order from y; activations, fragments, and notes are
 * authoritative in their `data` (gestures rewrite them at commit time), then
 * everything passes through `validateSequence`.
 */
export function fromSequenceFlow(
  nodes: readonly SeqRFNode[],
  edges: readonly SeqRFEdge[],
  opts: { meta?: SequenceTemplate["meta"] } = {},
): SequenceTemplate {
  const participants = orderByCoordinate(
    nodes.filter((n) => n.type === "participant"),
    (n) => n.position.x,
  ).map((n) => n.data.participant as SeqParticipant);

  const messages = orderByCoordinate(
    [...edges],
    (e) => e.data.y ?? rowY(e.data.index ?? 0),
  ).map((e) => e.data.message);

  const activations = nodes
    .filter((n) => n.type === "activation")
    .map((n) => n.data.activation as SeqActivation);
  const fragments = nodes
    .filter((n) => n.type === "fragment")
    .map((n) => n.data.fragment as SeqFragment);
  const notes = nodes
    .filter((n) => n.type === "seqnote")
    .map((n) => n.data.note as SeqNote);

  return validateSequence({
    version: SEQ_CURRENT_VERSION,
    ...(opts.meta ? { meta: opts.meta } : {}),
    participants,
    messages,
    ...(activations.length ? { activations } : {}),
    ...(fragments.length ? { fragments } : {}),
    ...(notes.length ? { notes } : {}),
  });
}

// ─── Architecture → sequence ─────────────────────────────────────────────────

/** Architecture node kind → participant kind. Unmapped kinds become services. */
const ARCH_KIND_TO_PARTICIPANT: Record<string, ParticipantKind> = {
  client: "actor",
  actor: "actor",
  database: "database",
  queue: "queue",
  external: "external",
};

/**
 * Derive a BASE sequence diagram from an architecture template —
 * deterministic, no model involved.
 *
 * Edges carrying `seq` (the numbered dynamic flow) become the messages, in
 * seq order; a document with no numbered edges falls back to every edge in
 * document order. Participants are the endpoints in order of first
 * appearance, with kind/team/status/description carried over. A `direction:
 * "both"` edge becomes a call plus a dashed reply. Activations and fragments
 * are left for the human (or the AI panel) — this is the skeleton, not the
 * interpretation.
 */
export function sequenceFromTemplate(arch: DiagramTemplate): SequenceTemplate {
  // Drill-in detail stays behind its card here too: a crossing call reads as
  // the CARD doing the talking (the actor a root-level sequence knows), and
  // wiring wholly inside one card is not part of this level's story.
  const drillHidden = hiddenInline(arch);
  const rawById = new Map(arch.nodes.map((n) => [n.id, n]));
  const edges = drillHidden.size
    ? arch.edges.flatMap((e) => {
        const source = visibleAnchor(e.source, rawById, drillHidden);
        const target = visibleAnchor(e.target, rawById, drillHidden);
        if (source === target) return [];
        if (source === e.source && target === e.target) return [e];
        return [{ ...e, source, target }];
      })
    : arch.edges;

  const numbered = edges.filter((e) => typeof e.seq === "number" && e.seq > 0);
  const flow = numbered.length
    ? [...numbered].sort((a, b) => a.seq! - b.seq!)
    : edges;

  const nodeById = new Map(arch.nodes.map((n) => [n.id, n]));
  // A client stands for the person using it only where nothing else does: a
  // document with actors, or a stated C4 level, has its clients as
  // applications — as its C4-PlantUML export draws them.
  const clientIsPerson = !arch.meta?.level && !arch.nodes.some((n) => n.kind === "actor");
  const participantKind = (kind: string): ParticipantKind =>
    kind === "client" && !clientIsPerson ? "service" : (ARCH_KIND_TO_PARTICIPANT[kind] ?? "service");
  const participants: SeqParticipant[] = [];
  const seen = new Set<string>();
  const addParticipant = (id: string) => {
    const n = nodeById.get(id);
    if (!n || seen.has(id)) return;
    seen.add(id);
    participants.push({
      id: n.id,
      label: n.label,
      kind: participantKind(n.kind as string),
      ...(n.description ? { description: n.description } : {}),
      ...(n.team ? { team: n.team } : {}),
      ...(n.status ? { status: n.status } : {}),
      ...(n.date ? { date: n.date } : {}),
    });
  };

  const messages: SeqMessage[] = [];
  for (const e of flow) {
    if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
    addParticipant(e.source);
    addParticipant(e.target);
    messages.push({
      id: e.id,
      from: e.source,
      to: e.target,
      label: e.label ?? "",
      style: e.style === "solid" ? "sync" : "async",
      ...(e.tech ? { tech: e.tech } : {}),
      ...(e.date ? { date: e.date } : {}),
    });
    if (e.direction === "both") {
      messages.push({
        id: `${e.id}__reply`,
        from: e.target,
        to: e.source,
        label: "",
        style: "reply",
      });
    }
  }

  return validateSequence({
    version: 1,
    meta: {
      ...(arch.meta?.title ? { title: String(arch.meta.title) } : {}),
      autonumber: true,
    },
    participants,
    messages,
  });
}

// ─── LLM integration ─────────────────────────────────────────────────────────

/**
 * The system prompt for sequence generation — interpolated from the SAME
 * constants the validator checks, so prompt and validation cannot drift.
 */
export function buildSequencePrompt(): string {
  const kinds = PARTICIPANT_KINDS.join("|");
  const styles = MESSAGE_STYLES.join("|");
  const frags = FRAGMENT_KINDS.join("|");
  const sides = NOTE_SIDES.join("|");
  return `You produce and edit SEQUENCE DIAGRAM documents for a visual editor. Return ONLY a JSON object matching:

{"version":1,"meta":{"title":"Name","autonumber":true},"participants":[{"id":"slug","label":"Name","kind":"${kinds}","description":"one short line or empty","team":"","status":"${NODE_STATUSES.join("|")}","date":"YYYY-MM-DD","from":"messageId","to":"messageId"}],"messages":[{"id":"m1","from":"participantId","to":"participantId","label":"what is sent","style":"${styles}","tech":"JSON/HTTPS","date":"YYYY-MM-DD"}],"activations":[{"id":"a1","participant":"participantId","from":"messageId","to":"messageId"}],"fragments":[{"id":"f1","kind":"${frags}","label":"guard condition","from":"messageId","to":"messageId","elses":[{"label":"else guard","at":"messageId"}]}],"notes":[{"id":"n1","text":"...","side":"${sides}","participant":"participantId","at":"messageId"}]}

Rules:
- Message ARRAY ORDER is time: earlier entries happen first. There are no coordinates anywhere.
- "from"/"to" are participant ids. from === to is a self-message. null "from" = a message arriving from outside the system (found); null "to" = one leaving it (lost).
- "style": sync = a blocking call (solid, filled arrow), async = fire-and-forget (dashed, open arrow), reply = a response (dashed).
- "tech" = protocol/format ("JSON/HTTPS", "gRPC", "SQL"); omit when obvious.
- A participant that comes into being part way (a worker started for one request, a session, a temporary file) has "from", the id of the message that makes it: one sent TO it, and the first it has a part in. One that is gone before the end has "to", the id of the message that ends it: the last it is sent or sends. Omit both for what is there throughout, which is most participants: being called for the first time is not being made.
- Steps told in another diagram are one row, a message with "style":"ref": "label" is that sequence's name, and "from" and "to" are the first and last participant it is over (the same one for one alone). It is a box, not an arrow, and takes no reply. "url":"file:Name" opens it, when the user has named a diagram that exists.
- Activations mark the span a participant is busy: "from"/"to" are MESSAGE ids (the call that starts the work and the reply that ends it). Fragments frame a message range; "elses" split alt/par branches, where "at" is the first message of that branch. "critical" is what has to be done as one, its "elses" what is done instead when something stops it.
- Notes sit beside the message named in "at", or above the first one without it; rows make room for them. "across" (a second participant's id) stretches a note over both and everyone between; use it for something that concerns them together.
- Participant "status" = lifecycle stage when stated ("stubbed" scaffolding only, "dark" built but not enabled, "deprecated" being sunset); omit for normal active participants.
- "date" ("YYYY-MM-DD") is WHEN a participant or step joins the flow, not where it sits in it — ordering is still array order. Set it only when the user describes a rollout, phases, or a migration; omit it otherwise. Undated means always present, so date the new steps and leave the existing flow undated.
- Follow the user's description of the flow and its steps faithfully — keep their ordering, add activations for request/response spans, and fragments for the loops and conditions they describe.
- Return the FULL document as pure JSON. No markdown fences, no commentary.`;
}

/**
 * Parse a model reply (possibly fenced, possibly chatty) into a validated
 * sequence. Lightly damaged JSON is healed by json-repair rather than
 * rejected; what can't be healed throws a user-facing message.
 */
export function parseLlmSequence(llmText: string): SequenceTemplate {
  return parseLlmSequenceReport(llmText).sequence;
}

/** A model's reply read into a sequence, and everything that was done to it on the way. */
export interface LlmSequenceReport extends SequenceValidationReport {
  /** What the healer fixed in the JSON itself: smart quotes, a trailing comma. */
  repairs: string[];
  /** The reply stopped before the document did. */
  truncated: boolean;
}

/**
 * `parseLlmSequence`, plus what was done to the reply to get there. Same
 * contract as `parseLlmTemplateReport`: `truncated` means the reply stopped
 * early, so the messages that never arrived look exactly like deletions, and
 * `issues` lists what validation dropped or changed in what did arrive.
 */
export function parseLlmSequenceReport(llmText: string): LlmSequenceReport {
  const { value, repairs, truncated } = parseLlmJsonReport(llmText);
  return { ...validateSequenceReport(value), repairs, truncated };
}

/** Build the user-turn message for a sequence refine request. */
export function buildSequenceRefineMessage(
  current: SequenceTemplate,
  instruction: string,
): string {
  return [
    "CURRENT SEQUENCE DOCUMENT:",
    JSON.stringify(current),
    "",
    "Apply this instruction and return the FULL updated sequence JSON:",
    instruction,
  ].join("\n");
}

// ─── Example ─────────────────────────────────────────────────────────────────

/** An order flow exercising every feature: self-message, reply, async,
 * lost/found-free happy path, activations, alt + loop fragments, a note. */
export const EXAMPLE_SEQUENCE: SequenceTemplate = {
  version: 1,
  meta: { title: "Order flow", autonumber: true },
  participants: [
    { id: "user", label: "Customer", kind: "actor" },
    { id: "web", label: "Web App", kind: "service", team: "Frontend" },
    { id: "api", label: "Order API", kind: "service", team: "Platform" },
    { id: "db", label: "Orders DB", kind: "database" },
    { id: "pay", label: "Payment Gateway", kind: "external" },
  ],
  messages: [
    { id: "m1", from: "user", to: "web", label: "Place order", style: "sync" },
    { id: "m2", from: "web", to: "api", label: "POST /orders", style: "sync", tech: "JSON/HTTPS" },
    { id: "m3", from: "api", to: "api", label: "Validate cart", style: "sync" },
    { id: "m4", from: "api", to: "db", label: "INSERT order", style: "sync", tech: "SQL" },
    { id: "m5", from: "db", to: "api", label: "order id", style: "reply" },
    { id: "m6", from: "api", to: "pay", label: "Charge", style: "async", tech: "gRPC" },
    { id: "m7", from: "pay", to: "api", label: "receipt", style: "reply" },
    { id: "m8", from: "api", to: "web", label: "201 Created", style: "reply" },
    { id: "m9", from: "web", to: "user", label: "Confirmation", style: "reply" },
  ],
  activations: [
    { id: "a1", participant: "api", from: "m2", to: "m8" },
    { id: "a2", participant: "db", from: "m4", to: "m5" },
    { id: "a3", participant: "pay", from: "m6", to: "m7" },
  ],
  fragments: [
    { id: "f1", kind: "loop", label: "retry ×3", from: "m4", to: "m5" },
    { id: "f2", kind: "alt", label: "card valid", from: "m6", to: "m7", elses: [{ label: "card declined", at: "m7" }] },
  ],
  notes: [
    // Beside the DB rather than the API: a right-side note on the API at this
    // row is drawn into the very gap the "INSERT order" arrow crosses, so the
    // shipped example opened with its note printed over two messages.
    { id: "n1", text: "Idempotent by order id", side: "right", participant: "db", at: "m4" },
  ],
};
