/**
 * archimate-elements.ts — what The Open Group's exchange file calls each
 * ArchiMate element and relationship, and what this package does.
 *
 * The file is of ArchiMate 3, where what is done has a layer of its own: a
 * business process, an application service. Version 4 has the one element, so
 * writing one says which layer it is in, by what is round it.
 */
import { archimateAllows } from "./archimate-lint";
import { lookup } from "./lookup";
import { ALL_METHOD_KIND_IDS, METHOD_PACKS, METHOD_RELATION_KINDS } from "./methods";
import { cardKindOf } from "./open-frames";
import { relationDressing } from "./relations";
import type { DiagramEdge, DiagramNode } from "./schema";

export const ARCHIMATE_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/";
export const ARCHIMATE_SCHEMA = "http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd";
/** The property that carries what the file has no word for. Other tools show it, and keep it. */
export const KEPT = "better-diagrams";

const PREFIX = "archimate-";
const pascal = (word: string) => word.replace(/(?:^|-)([a-z])/g, (_, c: string) => c.toUpperCase());

/** Every element the file has, by its type there, as the kind it is here. */
export const ARCHIMATE_KINDS: Readonly<Record<string, string>> = /* @__PURE__ */ (() => {
  const own = ALL_METHOD_KIND_IDS.filter((k) => k.startsWith(PREFIX) && !cardKindOf(k)).map((k) => k.slice(PREFIX.length));
  // Version 4's, that version 3 has one of in each layer.
  const shared = new Set(["role", "collaboration", "process", "function", "service", "event"]);
  return {
    ...Object.fromEntries(own.filter((k) => !shared.has(k) && k !== "junction").map((k) => [pascal(k), PREFIX + k])),
    AndJunction: `${PREFIX}junction`,
    Grouping: "group",
  };
})();
const TYPES: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(Object.entries(ARCHIMATE_KINDS).map(([type, kind]) => [kind, type]));

/** Every relationship, by its type in the file. */
export const ARCHIMATE_RELATIONS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(
  Object.keys(METHOD_RELATION_KINDS)
    .filter((id) => id.startsWith(PREFIX))
    .map((id) => [pascal(id.slice(PREFIX.length)), id]),
);

const APPLICATION = new Set(["application-component", "application-interface", "data-object"]);
const TECHNOLOGY = new Set(["node", "device", "system-software", "technology-interface", "path", "communication-network", "artifact", "equipment", "facility", "distribution-network", "material"]);
const BUSINESS = new Set(["role", "product", "contract", "representation"]);

type Layer = "business" | "application" | "technology";
/** The layer an element says it is in, or undefined for one that may be in any. */
function layerOf(kind: string): Layer | undefined {
  const word = kind.slice(PREFIX.length);
  if (APPLICATION.has(word) || word.startsWith("application-")) return "application";
  if (TECHNOLOGY.has(word) || word.startsWith("technology-")) return "technology";
  return BUSINESS.has(word) || word.startsWith("business-") ? "business" : undefined;
}

/** The layer or aspect a kind is coloured by: this package gives each one colour, as other tools do. */
export const archimateLayer = (kind: string): string => METHOD_PACKS.archimate.kinds.find((k) => k.id === (cardKindOf(kind) ?? kind))?.accent ?? "";

/** What another notation's box is nearest to: who, what is kept, what runs others, what is done. */
const NEAREST: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:actor|lane)$|-(?:actor|person)$/, "BusinessActor"],
  [/^(?:table|enum|document)$|-(?:data|entity|object|class|record)$/, "DataObject"],
  [/^(?:database|queue)$|-(?:store|storage|db|sql)$/, "SystemSoftware"],
  [/^(?:task|milestone)$/, "WorkPackage"],
  [/^(?:process|subprocess|decision|terminator|io)$|^bpmn-(?:task|subprocess|call)/, "BusinessProcess"],
  [/^(?:start|end|event|state)$|^bpmn-(?:start|end|catch|throw|terminate)$/, "BusinessEvent"],
  [/^metric$/, "Assessment"],
  [/^icon$|-(?:vpc|subnet|vnet|node|cluster)$/, "Node"],
  [/^chart$/, "Grouping"],
];

/** Boxes that only say something, and are nothing in the model. */
export const isArchimateNote = (kind: string): boolean => /^(?:text|point|uml-note|bpmn-annotation)$/.test(kind);
export const isJunction = (kind: string): boolean => /^archimate-(?:or-)?junction$/.test(kind);
export const isArchimateKind = (kind: string): boolean => kind.startsWith(PREFIX);

/** What each box of a document is in the file. `own` is false for one that isn't ArchiMate's, written as the nearest. */
export function archimateTypes(nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): Map<string, { type: string; own: boolean }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kindOf = (n: DiagramNode) => cardKindOf(n.kind) ?? (n.kind as string);
  // Who does a thing, or makes it real, says which layer it is in.
  const doneBy = new Map<string, string[]>();
  for (const e of edges) {
    if (!/^archimate-(?:assignment|realization|composition|aggregation)$/.test(e.relation ?? "")) continue;
    doneBy.set(e.target, [...(doneBy.get(e.target) ?? []), e.source]);
  }
  const layers = new Map<string, Layer | undefined>();
  const layer = (n: DiagramNode): Layer | undefined => {
    const said = layerOf(kindOf(n));
    if (said || !isArchimateKind(kindOf(n))) return said;
    if (layers.has(n.id)) return layers.get(n.id);
    layers.set(n.id, undefined);
    let found: Layer | undefined;
    for (const id of [...(n.parentId ? [n.parentId] : []), ...(doneBy.get(n.id) ?? [])]) {
      const other = byId.get(id);
      found = other && layer(other);
      if (found) break;
    }
    layers.set(n.id, found);
    return found;
  };
  return new Map(
    nodes.map((n): [string, { type: string; own: boolean }] => {
      const kind = kindOf(n);
      const type = TYPES[kind];
      if (type) return [n.id, { type, own: true }];
      if (isArchimateKind(kind)) {
        const word = kind.slice(PREFIX.length);
        return [n.id, { type: pascal(word === "role" ? "business-role" : `${layer(n) ?? "business"}-${word}`), own: true }];
      }
      const near = NEAREST.find(([re]) => re.test(kind))?.[1];
      return [n.id, { type: near ?? "ApplicationComponent", own: false }];
    }),
  );
}

/** Whether a kind this package kept in the file is still what the file says: another tool may have made it something else since. */
export function stillIs(kind: string, type: string): boolean {
  const card = cardKindOf(kind) ?? kind;
  if (!isArchimateKind(card)) return !!type;
  return (TYPES[card] ?? "") === type || (!TYPES[card] && type.endsWith(pascal(card.slice(PREFIX.length))));
}

/** What a relationship says beside its type and its name. */
export interface RelationSays {
  accessType?: string;
  modifier?: string;
  isDirected?: string;
}

/** A relationship of the file as a line here. Which way an access goes is in its arrows, as the notation has it: at the object for a write, at the other end for a read. */
export function lineOf(type: string, name: string, { accessType, modifier, isDirected }: RelationSays): Partial<DiagramEdge> {
  const relation = lookup(ARCHIMATE_RELATIONS, type);
  if (!relation) return { label: name };
  // Said whole: a line that leaves something out is given its kind's own arrows.
  const { startHead: _start, endHead: _end, direction: _way, ...dress } = relationDressing(METHOD_RELATION_KINDS[relation]!);
  const heads = { ...(_start ? { startHead: _start } : {}), ...(_end ? { endHead: _end } : {}), ...(_way ? { direction: _way } : {}) };
  if (type === "Access" && accessType !== "Write") {
    const arrows: Partial<DiagramEdge> = accessType === "Read" ? { direction: "none", startHead: "open" } : accessType === "ReadWrite" ? { direction: "both", startHead: "open", endHead: "open" } : { direction: "none" };
    return { label: name, relation, ...dress, ...arrows };
  }
  if (type === "Influence" && modifier) {
    const sign = modifier.replace(/-/g, "−");
    return { relation, ...dress, ...heads, label: name ? `${sign} ${name}` : sign };
  }
  return { label: name, relation, ...dress, ...(type === "Association" && isDirected === "true" ? { endHead: "open" } : heads) };
}

/** The other way: what a line says that the file has a place of its own for. */
export function saysOf(edge: DiagramEdge, type: string): RelationSays & { name: string } {
  const name = edge.label;
  const at = { start: !!edge.startHead || edge.direction === "both", end: (edge.direction ?? "forward") !== "none" };
  if (type === "Access") {
    const said = /^(?:reads?\s*(?:and|\/|&|,)\s*writes?|(read)s?|(write)s?)\b/i.exec(name.trim());
    const both = (at.start && at.end) || (said && !said[1] && !said[2]);
    // A line that says it reads does, whichever end its arrow was left at.
    return { name, accessType: both ? "ReadWrite" : said?.[1] || at.start ? "Read" : at.end ? "Write" : "Access" };
  }
  if (type === "Influence") {
    const sign = /^([+\-−]{1,2}|10|\d)(?:\s+([\s\S]*))?$/.exec(name.trim());
    if (sign) return { name: sign[2] ?? "", modifier: sign[1]!.replace(/−/g, "-") };
  }
  return { name, ...(type === "Association" && at.end ? { isDirected: "true" } : {}) };
}

/** What a box drawn in another says of the two, where no line does. */
export function nestingSays(parent: string, child: string): string {
  const [a, b] = [cardKindOf(parent) ?? parent, cardKindOf(child) ?? child];
  // A place, a plateau or a grouping has things in it that stand without it.
  if (!isArchimateKind(a) || /^archimate-(?:location|plateau|product)$/.test(a)) return "archimate-aggregation";
  return ["archimate-composition", "archimate-assignment", "archimate-realization", "archimate-access"].find((r) => archimateAllows(r, a, b)) ?? "archimate-association";
}
