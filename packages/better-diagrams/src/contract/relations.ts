/**
 * relations.ts — what KIND of relationship a connection in a data model is,
 * and how each kind dresses its line.
 *
 * Every schema source has the same handful of relationship kinds under its
 * own names: a CRM's master-detail and lookup, SQL's cascading and plain
 * foreign keys, UML's composition and association. The vocabulary
 * here is the neutral one the editor draws with, the legend explains, and a
 * dialect maps its own terms onto — so the eye learns one set of lines, and
 * a diagram from any source can still say "this child belongs to that
 * parent". A host adds or relabels kinds through the registry, exactly
 * as it does node kinds.
 *
 * A kind DRESSES a line — style, colour, end glyphs, cardinality — rather
 * than being read at draw time: the importer or the inspector writes those
 * fields onto the edge alongside `relation`, so a document stays
 * self-contained, a hand-edited line keeps its edit, and every renderer
 * draws exactly what is stored. The kind itself is what the legend counts.
 */
import { attachedSide, markSide } from "./attached";
import type { EndBadge } from "./line-ends";
import { METHOD_KIND_SHAPES, METHOD_RELATION_KINDS, methodOfKind, methodOfRelation, methodRelationFor } from "./methods";
import { isPointedShape } from "./shapes";
import type { DiagramEdge, DiagramNode, EdgeAnchorSide, EdgeColor, EdgeDirection, EdgeHead, EdgeRouting, EdgeStyle } from "./schema";

export interface RelationKindDef {
  /** The legend row and the inspector option. */
  label: string;
  /** One line on what the kind means, for a tooltip. */
  description: string;
  style: EdgeStyle;
  color: EdgeColor;
  /** End glyphs — a composition's diamond at the owned end. */
  startHead?: EdgeHead;
  endHead?: EdgeHead;
  /** Default cardinality at each end, in the crow's-foot text the canvas parses. */
  startLabel?: string;
  endLabel?: string;
  /** Which ends are arrows, where it isn't the usual one at the target. */
  direction?: EdgeDirection;
  /** A mark at each end: "ACL" where a team translates, "+" where one thing raises another. */
  startBadge?: EndBadge;
  endBadge?: EndBadge;
  /**
   * The side of its box each end meets, where the side is what the line
   * means: an IDEF0 control enters at the top. Tidy still says where along
   * the side.
   */
  startSide?: EdgeAnchorSide;
  endSide?: EdgeAnchorSide;
  /** How its lines run, where the notation draws them one way. */
  routing?: EdgeRouting;
  /** What the line says when nobody has written on it: "«satisfy»". */
  keyword?: string;
  /** The pack (methods.ts) it comes with: the picker and the prompts offer it with that pack. */
  method?: string;
}

/**
 * The built-in kinds. Crow's-foot ER draws an identifying relationship
 * solid and a non-identifying one dashed; the line styles follow that, and
 * the colours keep the kinds apart at a glance — the owning kind loudest,
 * the ordinary reference in the neutral edge colour.
 *
 * The end glyphs are UML's, and a line runs from the part to the whole, as a
 * foreign key does: a filled diamond at the whole for composition, a hollow
 * one for aggregation, a hollow triangle at the parent for generalization. Under crow's-foot notation an end that states a
 * cardinality draws its symbol instead of the glyph, so the diamonds show
 * in the legend and under UML notation; the triangle, whose ends carry no
 * cardinality, shows everywhere.
 */
export const RELATION_KINDS: Record<string, RelationKindDef> = {
  composition: {
    label: "Composition",
    description: "Owned: the child can't exist without its parent, and goes with it",
    style: "solid",
    color: "rose",
    endHead: "diamond-filled",
    startLabel: "*",
    endLabel: "1",
  },
  aggregation: {
    label: "Aggregation",
    description: "Shared: the part belongs to a whole for now, but outlives it",
    style: "solid",
    color: "sky",
    endHead: "diamond",
    startLabel: "*",
    endLabel: "0..1",
  },
  reference: {
    label: "Reference",
    description: "Points at another table; either side can exist alone",
    style: "dashed",
    color: "slate",
    startLabel: "*",
    endLabel: "0..1",
  },
  hierarchy: {
    label: "Hierarchy",
    description: "Points at a row of its own table — a parent of the same kind",
    style: "dashed",
    color: "violet",
    startLabel: "*",
    endLabel: "0..1",
  },
  polymorphic: {
    label: "Polymorphic",
    description: "Points at one of several tables, decided per row",
    style: "dotted",
    color: "amber",
    startLabel: "*",
    endLabel: "0..1",
  },
  generalization: {
    label: "Generalization",
    description: "Is a kind of: a subtype or record type that extends the table it points at",
    style: "solid",
    color: "emerald",
    endHead: "triangle",
  },
  // Not a data-model kind: the long-range link of a task graph (tasks.ts).
  // Dashed sky is the one style/colour pair no kind above wears, and it
  // states no cardinality — a dependency is between two pieces of work, not
  // two row sets. The editor keeps it hidden until either end is hovered or
  // selected; the arrow points at the task that waits.
  dependency: {
    label: "Dependency",
    description: "Waits on work elsewhere in the plan — shown when either task is hovered or selected",
    style: "dashed",
    color: "sky",
  },
};

/** The order a legend and a picker list the built-ins in. */
export const RELATION_KIND_ORDER: readonly string[] = [
  "composition",
  "aggregation",
  "reference",
  "hierarchy",
  "polymorphic",
  "generalization",
  "dependency",
];

/** A line kind of the built-ins or of a pack: what `validateTemplate`, which has no registry, can look up. */
export function knownRelation(id: string): RelationKindDef | undefined {
  return Object.hasOwn(RELATION_KINDS, id) ? RELATION_KINDS[id] : Object.hasOwn(METHOD_RELATION_KINDS, id) ? METHOD_RELATION_KINDS[id] : undefined;
}

/** What an unregistered kind draws as: the plain reference line, named after its id. */
export const FALLBACK_RELATION: RelationKindDef = {
  label: "Relationship",
  description: "",
  style: "dashed",
  color: "slate",
};

/** The edge fields a kind can dress a line with. */
export type RelationDressing = Pick<DiagramEdge, "style" | "color"> &
  Partial<Pick<DiagramEdge, "startHead" | "endHead" | "startLabel" | "endLabel" | "direction" | "startBadge" | "endBadge" | "start" | "end" | "routing">>;

const MANY = /^(?:\d+\s*\.\.\s*)?[*nm]$/i;

/**
 * The glyphs of a line whose diamond stands at the part, put at the whole.
 * Until 0.10 a composition or an aggregation was dressed with it at the part,
 * and documents were saved so. Only one whose diamond is at an end that says
 * "many", which a whole never is, so a line drawn from the whole is left alone.
 */
export function wholeHeads(edge: Pick<DiagramEdge, "relation" | "startHead" | "endHead" | "startLabel" | "endLabel">): Pick<DiagramEdge, "startHead" | "endHead"> {
  const { startHead, endHead } = edge;
  const own = edge.relation === "composition" || edge.relation === "aggregation" ? RELATION_KINDS[edge.relation]!.endHead : undefined;
  const turned = own !== undefined && startHead === own && !endHead && MANY.test(edge.startLabel?.trim() ?? "") && !MANY.test(edge.endLabel?.trim() ?? "");
  return turned ? { endHead: own } : { ...(startHead ? { startHead } : {}), ...(endHead ? { endHead } : {}) };
}

/** The kinds of the two boxes a line joins: a side only means something on a box of the pack that gives it a meaning. */
export interface RelationEnds {
  source: string;
  target: string;
}

/**
 * The edge fields a kind dresses a line with, ready to spread onto the edge.
 * Given the kinds of the boxes it joins, a side is only given to an end on a
 * box of the kind's own pack: a dot has no sides to choose between.
 */
export function relationDressing(def: RelationKindDef, ends?: RelationEnds): RelationDressing {
  const sided = (kind: string | undefined) =>
    kind === undefined || (methodOfKind(kind)?.id === def.method && !isPointedShape(METHOD_KIND_SHAPES[kind]));
  return {
    style: def.style,
    color: def.color,
    ...(def.startHead ? { startHead: def.startHead } : {}),
    ...(def.endHead ? { endHead: def.endHead } : {}),
    ...(def.startLabel ? { startLabel: def.startLabel } : {}),
    ...(def.endLabel ? { endLabel: def.endLabel } : {}),
    ...(def.direction && def.direction !== "forward" ? { direction: def.direction } : {}),
    ...(def.startBadge ? { startBadge: { ...def.startBadge } } : {}),
    ...(def.endBadge ? { endBadge: { ...def.endBadge } } : {}),
    ...(def.routing ? { routing: def.routing } : {}),
    // `auto`: Tidy is free to say where along the side, and a person to move it.
    ...(def.startSide && sided(ends?.source) ? { start: { side: def.startSide, auto: true } } : {}),
    ...(def.endSide && sided(ends?.target) ? { end: { side: def.endSide, auto: true } } : {}),
  };
}

/** A box as `heldSide` needs it: the box, or only its kind. */
export type HeldBox = string | (Pick<DiagramNode, "kind" | "attached"> & { parentId?: string | null });

/**
 * The side a line's kind says that end of it meets, or undefined when any will
 * do. What an arrow means in IDEF0 is the side it comes in by, so nothing that
 * routes a line may choose another. Nor may it for a mark on a box's edge: its
 * lines go out from the box, never along it or back over it.
 */
export function heldSide(edge: Pick<DiagramEdge, "relation">, which: "start" | "end", box: HeldBox | undefined): EdgeAnchorSide | undefined {
  if (typeof box === "object" && box.attached) return attachedSide(box.attached);
  const kind = typeof box === "object" ? box.kind : box;
  const pack = methodOfRelation(edge.relation);
  if (!pack || kind === undefined || methodOfKind(kind) !== pack || isPointedShape(METHOD_KIND_SHAPES[kind])) return undefined;
  const def = METHOD_RELATION_KINDS[edge.relation!];
  return which === "start" ? def?.startSide : def?.endSide;
}

/** `heldSide` for one end of a line whose other end is known: a mark's line to what is inside its box goes in, not out. */
export function heldSideTo(edge: Pick<DiagramEdge, "relation" | "source" | "target">, which: "start" | "end", boxOf: (id: string) => HeldBox | undefined): EdgeAnchorSide | undefined {
  const [own, other] = which === "start" ? [edge.source, edge.target] : [edge.target, edge.source];
  const box = boxOf(own);
  if (typeof box !== "object" || !box.attached) return heldSide(edge, which, box);
  return markSide(box.attached, other, (id) => {
    const at = boxOf(id);
    return typeof at === "object" ? at.parentId : undefined;
  });
}

/** A line whose ends were let go of, with the sides its kind says put back. */
export function withHeldSides(edge: DiagramEdge, boxes: ReadonlyMap<string, HeldBox>): DiagramEdge {
  const start = edge.start ? undefined : heldSideTo(edge, "start", (id) => boxes.get(id));
  const end = edge.end ? undefined : heldSideTo(edge, "end", (id) => boxes.get(id));
  if (!start && !end) return edge;
  return { ...edge, ...(start ? { start: { side: start, auto: true } } : {}), ...(end ? { end: { side: end, auto: true } } : {}) };
}

/** The fields a line still wears as its kind gave them: not the ones a person set by hand. */
function wornOf(edge: Partial<DiagramEdge>, def: RelationKindDef, ends?: RelationEnds): string[] {
  return Object.entries(relationDressing(def, ends)).flatMap(([key, value]) => {
    const has = edge[key as keyof DiagramEdge];
    // Where along its side an end stands is the layout's, so the side is what tells whose it is.
    const same = key === "start" || key === "end"
      ? !!(has as { auto?: boolean } | undefined)?.auto && (has as { side?: string }).side === (value as { side: string }).side
      : JSON.stringify(has) === JSON.stringify(value);
    return same ? [key] : [];
  });
}

/** Whether where a line meets its boxes is part of what its kind means. */
const hasSides = (def: RelationKindDef | undefined): def is RelationKindDef => !!def?.method && !!(def.startSide || def.endSide);

type Kinds = Readonly<Record<string, RelationKindDef>>;
const kindIn = (kinds: Kinds | undefined, id: string | undefined) => (id === undefined ? undefined : kinds ? kinds[id] : knownRelation(id));

/**
 * What changes on a line whose ends were moved, where its side is its meaning:
 * an IDEF0 control whose end somebody put on the left of its box is an input
 * now, and one let go of, or dropped on another box, goes back to the side
 * its kind says. Nothing on any other line.
 */
export function sidesMeant(edge: Partial<DiagramEdge>, ends: RelationEnds, kinds?: Kinds): Partial<DiagramEdge> {
  const was = kindIn(kinds, edge.relation);
  if (!hasSides(was)) return {};
  // Its box may be one that only takes another kind: what goes to a boundary arrow is an output.
  const pinned = edge.end && !edge.end.auto && !edge.end.through && edge.end.side !== "right" ? edge.end.side : undefined;
  const id = methodRelationFor(ends.source, ends.target, pinned ?? was.endSide) ?? edge.relation!;
  const next = kindIn(kinds, id);
  const change: Partial<DiagramEdge> = next && id !== edge.relation ? { relation: id, ...relationChange(edge, next, was, ends) } : {};
  for (const which of ["start", "end"] as const) {
    const held = heldSide({ relation: id }, which, ends[which === "start" ? "source" : "target"]);
    // Where a person put it stays; where nobody did, the kind says.
    if (edge[which] && !(edge[which]!.auto && held && edge[which]!.side !== held)) delete change[which];
    else if (held) change[which] = { side: held, auto: true };
  }
  return change;
}

/**
 * A line of a method's turned round. Such a kind reads from its source to its
 * target ("realizes", "satisfies"), so what the line wears of it stays with
 * the direction, where what a person gave an end goes with its box. `ends`
 * are the boxes' kinds once it is turned. Undefined for any other line.
 */
export function relationTurned(edge: Partial<DiagramEdge>, turned: Partial<DiagramEdge>, ends: RelationEnds, kinds?: Kinds): Partial<DiagramEdge> | undefined {
  const def = kindIn(kinds, edge.relation);
  if (!def?.method) return undefined;
  const worn = wornOf(edge, def, { source: ends.target, target: ends.source });
  const OTHER: Record<string, string> = { startHead: "endHead", endHead: "startHead", startLabel: "endLabel", endLabel: "startLabel", startBadge: "endBadge", endBadge: "startBadge", start: "end", end: "start" };
  const out: Record<string, unknown> = { ...turned };
  for (const key of worn) if (key in OTHER) delete out[OTHER[key]!];
  const dress = relationDressing(def, ends) as Record<string, unknown>;
  for (const key of worn) if (dress[key] !== undefined && out[key] === undefined) out[key] = dress[key];
  // A side that is a meaning is the new box's to say, whoever put the old one there.
  if (hasSides(def)) {
    delete out.start;
    delete out.end;
    Object.assign(out, sidesMeant(out as Partial<DiagramEdge>, ends, kinds));
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  }
  return out as Partial<DiagramEdge>;
}

/**
 * What changes on a line whose kind goes from `prev` to `next`: it takes the
 * new kind's dress, and what it still wears of the old one's comes off, so a
 * composition made a reference is not left with its diamond. What a person
 * set by hand stays, since it isn't what the old kind gave.
 */
export function relationChange(
  edge: Partial<DiagramEdge>,
  next: RelationKindDef,
  prev?: RelationKindDef,
  ends?: RelationEnds,
): Partial<DiagramEdge> {
  const change: Record<string, unknown> = {};
  for (const key of prev ? wornOf(edge, prev, ends) : []) change[key] = undefined;
  const said = (edge.label ?? "").trim();
  const label = next.keyword && (!said || said === prev?.keyword) ? next.keyword : said && said === prev?.keyword ? "" : undefined;
  return { ...change, ...relationDressing(next, ends), ...(label === undefined ? {} : { label }) } as Partial<DiagramEdge>;
}

/**
 * Resolve a registry's relation kinds over the built-ins: a partial value
 * merges over the built-in of the same key, an unknown key becomes a new
 * kind over the fallback, `null` removes one. The react registry and a
 * dialect's registry both go through this, so a host and a dialect relabel
 * the same way.
 */
export function resolveRelationKinds(
  extensions: Record<string, (Partial<RelationKindDef> & { label?: string }) | null> | undefined,
): { kinds: Record<string, RelationKindDef>; order: string[] } {
  const kinds: Record<string, RelationKindDef> = { ...RELATION_KINDS, ...METHOD_RELATION_KINDS };
  for (const [key, value] of Object.entries(extensions ?? {})) {
    if (value === null) {
      delete kinds[key];
      continue;
    }
    const base = kinds[key];
    kinds[key] = base
      ? { ...base, ...value }
      : { ...FALLBACK_RELATION, label: value.label ?? titleCase(key), ...value };
  }
  // The built-ins, then a host's own. A method's are known but not listed: they
  // are offered on that method's lines, not on every line there is.
  const order = [
    ...RELATION_KIND_ORDER.filter((k) => k in kinds),
    ...Object.keys(kinds).filter((k) => !RELATION_KIND_ORDER.includes(k) && !(k in METHOD_RELATION_KINDS)),
  ];
  return { kinds, order };
}

/** "master-detail" → "Master Detail". Ids are slugs; names are not. */
function titleCase(id: string): string {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
