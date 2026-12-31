/**
 * c4.ts — which C4 level a canvas shows.
 *
 * A node's children are its next level down, so one document holds a whole
 * C4 model and the editor names the level the reader has drilled to. That
 * name used to come from the drill depth alone — the top canvas was always
 * "C1 · Context" — which is wrong for the commonest document there is: one
 * whose top canvas already shows the applications and data stores of a
 * system. That canvas is a CONTAINER diagram, and the level inside one of
 * its boxes is components, not containers.
 *
 * So the top canvas has a level of its own, and every drill counts on from
 * it:
 *
 *   1. `meta.level` says it outright — "context", "container", "component"
 *      or "code". A model writing the document sets it; a person picks it
 *      from the View menu.
 *   2. Absent, the top canvas's own contents decide, by C4's definitions: a
 *      database, a queue, a gateway, a language model or a cloud service is
 *      a container, so a canvas holding one is the container level. A canvas
 *      of people, systems and plain boxes is the context level, as it always
 *      was.
 *   3. A document that isn't a software architecture at all — a plan, a
 *      process, a data model — has no C4 level, and its levels are numbered.
 *
 * A drill is a box opened, not a frame: a group or a lane draws what it holds
 * on the canvas it sits on, so neither opening one nor sitting inside one is
 * a level down. `drillDepth` is that count, and the level pill, the HTML
 * page, the scoped view an export is drawn from and the `c4-level` check all
 * read it, so they cannot disagree about which level a canvas is.
 */
import { methodLevelLabel } from "./method-numbers";
import { ALL_CLOUD_KIND_IDS } from "./cloud";
import { ALL_METHOD_KIND_IDS, methodOfKind } from "./methods";
import { ANNOTATION_KINDS, C4_LEVELS, CONTAINER_KINDS, hiddenInline, type C4Level, type DiagramTemplate } from "./schema";

/**
 * Someone who uses the system: UML's actor, C4's Person. Drawn as an icon
 * with the name beside it. (Not `person`: documents already use that word as
 * a kind of their own, for the cards of an org chart.)
 */
export const ACTOR_KIND = "actor";
/** Anything else on a diagram that isn't a box of software — a device, a building — as its icon alone. */
export const ICON_KIND = "icon";
/** A whole software system, as one box: what a context diagram is made of. */
export const SYSTEM_KIND = "system";

/** What each level is called on screen, after its number. */
export const C4_LEVEL_NAMES: Readonly<Record<C4Level, string>> = {
  context: "Context",
  container: "Containers",
  component: "Components",
  code: "Code",
};

/** Kinds that are a deployable or a data store: containers, by C4's definition. */
const CONTAINER_LEVEL_KINDS: ReadonlySet<string> = new Set([
  "database",
  "queue",
  "gateway",
  "lm-small",
  "lm-medium",
  "llm",
  // A network is where a container runs, not one.
  ...ALL_CLOUD_KIND_IDS.filter((kind) => !/-(vpc|vnet|subnet)(-frame)?$/.test(kind)),
]);

/** Kinds that belong to another kind of picture: a data model, a plan, a process. */
const OTHER_PICTURE_KINDS: ReadonlySet<string> = new Set([
  "table",
  "enum",
  "task",
  "milestone",
  "decision",
  "terminator",
  "io",
  "process",
  "subprocess",
  "document",
  "state",
  "start",
  "end",
  "event",
  "exclusive",
  "parallel",
  "inclusive",
  ...ALL_METHOD_KIND_IDS.filter((kind) => !methodOfKind(kind)?.software),
]);

export interface C4Options {
  /** Kinds that frame their children on the same canvas. Defaults to CONTAINER_KINDS. */
  containerKinds?: readonly string[];
  /** Kinds that are notes, not elements. Defaults to ANNOTATION_KINDS. */
  annotationKinds?: readonly string[];
  /**
   * Kinds whose boxes hold rows — a host's own entities and views. Like the
   * built-in `table`, they make a data model, not an architecture.
   */
  recordKinds?: readonly string[];
}

/**
 * How many levels below the top canvas the INSIDE of `focusId` is: one for
 * the box itself and one for each box it sits inside. Frames don't count (see
 * the file comment). 0 for the top canvas: no focus, or an unknown one.
 */
export function drillDepth(template: DiagramTemplate, focusId: string | null | undefined, opts: C4Options = {}): number {
  if (!focusId) return 0;
  return depthFrom(new Map(template.nodes.map((n) => [n.id, n])), new Set<string>(opts.containerKinds ?? CONTAINER_KINDS), focusId);
}

function depthFrom(
  byId: ReadonlyMap<string, { kind: unknown; parentId?: string | null }>,
  frames: ReadonlySet<string>,
  from: string | null | undefined,
): number {
  let depth = 0;
  const seen = new Set<string>();
  let cursor = from ?? null;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node) break;
    if (!frames.has(node.kind as string)) depth += 1;
    cursor = node.parentId ?? null;
  }
  return depth;
}

/** `value` as a C4 level, or undefined for anything else. */
export function asC4Level(value: unknown): C4Level | undefined {
  return (C4_LEVELS as readonly unknown[]).includes(value) ? (value as C4Level) : undefined;
}

/**
 * The level the TOP canvas shows, and whether the document said so:
 * `meta.level`, else what the canvas holds (see the file comment). `null`
 * for a document that isn't a software architecture.
 */
export function topLevel(
  template: DiagramTemplate,
  opts: C4Options = {},
): { level: C4Level | null; stated: boolean } {
  const stated = asC4Level(template.meta?.level);
  if (stated) return { level: stated, stated: true };
  const frames = new Set<string>(opts.containerKinds ?? CONTAINER_KINDS);
  const notes = new Set<string>(opts.annotationKinds ?? ANNOTATION_KINDS);
  const records = new Set<string>(opts.recordKinds ?? []);
  const below = hiddenInline(template, opts.containerKinds);
  // A client is an application where people are drawn as actors — what the
  // C4-PlantUML export and a derived sequence make of it; with no actor it
  // stands for its user, as on a context diagram.
  const clientIsApplication = template.nodes.some((n) => n.kind === ACTOR_KIND);
  let elements = 0;
  let other = 0;
  let containers = 0;
  for (const node of template.nodes) {
    const kind = node.kind as string;
    if (below.has(node.id) || frames.has(kind) || notes.has(kind) || kind === "point") continue;
    if (OTHER_PICTURE_KINDS.has(kind) || records.has(kind)) other += 1;
    else elements += 1;
    if (CONTAINER_LEVEL_KINDS.has(kind) || (kind === "client" && clientIsApplication)) containers += 1;
  }
  if (other > elements) return { level: null, stated: false };
  return { level: containers ? "container" : "context", stated: false };
}

/**
 * The level `depth` drills below the top canvas (0 is the top canvas itself).
 * Past C4's last level it stays "code". `null` when the document has none.
 */
export function levelAt(template: DiagramTemplate, depth: number, opts: C4Options = {}): C4Level | null {
  const { level } = topLevel(template, opts);
  if (!level) return null;
  return C4_LEVELS[Math.min(C4_LEVELS.indexOf(level) + Math.max(0, depth), C4_LEVELS.length - 1)];
}

/**
 * What the level pill says `depth` drills below the top canvas:
 * "C2 · Containers", "C3 · Components", "C4+ · Code" past the last level —
 * or "Level 2" in a document with no C4 level. Told which box is open, it says
 * what a method that names its levels calls this one: IDEF0's "A1 ·
 * Decomposition".
 */
export function levelLabelAt(template: DiagramTemplate, depth: number, opts: C4Options = {}, focusId: string | null = null): string {
  const { level } = topLevel(template, opts);
  const down = Math.max(0, depth);
  if (!level) return (focusId === null && down > 0 ? undefined : methodLevelLabel(template, focusId, down, opts.containerKinds)) ?? `Level ${down + 1}`;
  const index = C4_LEVELS.indexOf(level) + down;
  if (index >= C4_LEVELS.length) return `C4+ · ${C4_LEVEL_NAMES.code}`;
  return `C${index + 1} · ${C4_LEVEL_NAMES[C4_LEVELS[index]]}`;
}

/**
 * State the top canvas's level, or with `null` leave it to the canvas's
 * contents again. The same document comes back when nothing changes.
 */
export function setTopLevel(template: DiagramTemplate, level: C4Level | null): DiagramTemplate {
  const current = asC4Level(template.meta?.level);
  if ((level ?? undefined) === current) return template;
  const { level: _dropped, ...meta } = template.meta ?? {};
  // Before `views`, which validation keeps last.
  const { views, ...rest } = meta;
  const next = { ...rest, ...(level ? { level } : {}), ...(views ? { views } : {}) };
  if (Object.keys(next).length) return { ...template, meta: next };
  const { meta: _meta, ...bare } = template;
  return bare as DiagramTemplate;
}

/** One thing on a canvas that belongs to a different C4 level than the canvas shows. */
export interface C4LevelMismatch {
  nodeId: string;
  /** The level the canvas it sits on shows. */
  level: C4Level;
  message: string;
}

/** What a context canvas does not hold: an application or a data store, which is one level in. */
const NOT_ON_CONTEXT: ReadonlySet<string> = new Set([...CONTAINER_LEVEL_KINDS, "service", "client"]);

/**
 * Elements that don't belong on the level their canvas shows, by C4's
 * definitions — what a reviewer would circle. Only where the document STATES
 * its top level (`meta.level`): an inferred level is a guess from these same
 * elements, and a canvas of plain services is read as the context on purpose
 * (it is ambiguous, and was the context before levels were read), so
 * circling them there would fault the document for the editor's own guess.
 *
 * One thing is wrong by definition: an application or a data store (a
 * service, a client, a database, a queue, a gateway…) on a CONTEXT canvas,
 * which shows people and whole systems. The other levels have no such rule:
 * a container or a component diagram properly shows the people and the
 * neighbouring systems its boxes talk to.
 */
export function c4LevelMismatches(template: DiagramTemplate, opts: C4Options = {}): C4LevelMismatch[] {
  const top = topLevel(template, opts);
  if (!top.stated || top.level !== "context") return [];
  const frames = new Set<string>(opts.containerKinds ?? CONTAINER_KINDS);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const out: C4LevelMismatch[] = [];
  for (const node of template.nodes) {
    const kind = node.kind as string;
    // Only what sits on the context canvas itself: a box inside a box is a level in.
    if (!NOT_ON_CONTEXT.has(kind) || depthFrom(byId, frames, node.parentId) !== 0) continue;
    const name = node.label?.trim() || node.id;
    out.push({
      nodeId: node.id,
      level: "context",
      message: `“${name}” is an application or a data store on a context diagram, which shows people and whole systems. Put it inside the system it belongs to, or say the diagram's top level is containers.`,
    });
  }
  return out;
}
