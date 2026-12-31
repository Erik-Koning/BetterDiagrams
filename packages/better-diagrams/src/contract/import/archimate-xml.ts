/**
 * import/archimate-xml.ts — an ArchiMate model in The Open Group's exchange
 * file, as modelling tools write it, as diagrams: one for each of its views,
 * with everything where it stands there. A model without views is one diagram
 * of all of it, its folders as groups, for the layout to place.
 */
import { ARCHIMATE_KINDS, archimateLayer, ARCHIMATE_RELATIONS, isJunction, KEPT, lineOf, nestingSays, stillIs } from "../archimate-elements";
import { frameKindOf } from "../open-frames";
import { CONTAINER_KINDS, NODE_STATUSES, validateTemplate, type DiagramTemplate } from "../schema";
import { allNamed, parseXml, XmlProblem, type XmlElement } from "../xml-text";
import { counted, Ids, Notes, slug, UnreadableDiagram, type ImportedDiagram } from "./imported";

type Json = Record<string, unknown>;
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Box = Json & { id: string; kind: string; parentId: string | null };
type Line = Json & { id: string; source: string; target: string };

const child = (el: XmlElement | undefined, name: string) => el?.children.find((c) => c.name === name);
const all = (el: XmlElement | undefined, name: string) => el?.children.filter((c) => c.name === name) ?? [];
const said = (el: XmlElement | undefined, name: string) => child(el, name)?.text.replace(/\s+/g, " ").trim() ?? "";
const typeOf = (el: XmlElement) => (el.attrs["xsi:type"] ?? Object.entries(el.attrs).find(([k]) => /(?:^|:)type$/.test(k))?.[1] ?? "").replace(/^.*:/, "");
const parsed = (text: string | undefined): Json | undefined => {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
  } catch {
    return undefined;
  }
};
/** A frame's name takes this much at its top, and this much is clear at its other sides. */
const HEAD = 48;
const PAD = 20;
const COLOURS = ["fillColor", "lineColor"] as const;

/** Read an exchange file. Several diagrams when the model has several views. */
export function importArchimateXml(source: string, opts: { title?: string } = {}): ImportedDiagram[] {
  let root: XmlElement;
  try {
    root = parseXml(source);
  } catch (err) {
    if (err instanceof XmlProblem) throw new UnreadableDiagram(err.message, err.line);
    throw err;
  }
  if (/archimatetool\.com/.test(Object.values(root.attrs).join(" "))) {
    throw new UnreadableDiagram("this is Archi's own file, and not the exchange file this reads: in Archi, choose Model To Open Exchange File in the Export menu, and import what it writes");
  }
  if (root.name !== "model") throw new UnreadableDiagram(`this XML starts with <${root.name}>, and an ArchiMate exchange file with <model>`, root.line);

  const elements = new Map(all(child(root, "elements"), "element").filter((e) => e.attrs.identifier).map((e) => [e.attrs.identifier!, e]));
  const relations = new Map(all(child(root, "relationships"), "relationship").filter((r) => r.attrs.identifier).map((r) => [r.attrs.identifier!, r]));
  const definitions = new Map(all(child(root, "propertyDefinitions"), "propertyDefinition").map((d) => [d.attrs.identifier ?? "", { name: said(d, "name"), type: d.attrs.type ?? "string" }]));
  const views = [...allNamed(root, "view")].filter((v) => v.attrs.identifier);
  if (!elements.size && !views.length) throw new UnreadableDiagram("there is nothing in this ArchiMate model");

  const propertiesOf = (el: XmlElement | undefined) =>
    all(child(el, "properties"), "property").flatMap((p) => {
      const d = definitions.get(p.attrs.propertyDefinitionRef ?? "");
      return d ? [{ ...d, value: child(p, "value")?.text ?? "" }] : [];
    });
  const keptOf = (el: XmlElement | undefined) => parsed(propertiesOf(el).find((p) => p.name === KEPT)?.value);

  /** A box or a line's properties: ours to their own places, the rest to `data`. */
  const dataFrom = (el: XmlElement, fields: Fields, kept: Json | undefined): Json => {
    const out: Json = {};
    const data: Json = {};
    for (const { name, type, value } of propertiesOf(el)) {
      if (name === KEPT) continue;
      const text = value.trim();
      if (el.name === "element") {
        if (name === "Team" && text) { out.team = text; continue; }
        if (name === "Status" && (NODE_STATUSES as readonly string[]).includes(text)) { out.status = text; continue; }
        if (name === "URL" && /^(?:https?:|file:|mailto:)/i.test(text)) { out.url = text; continue; }
        if (name === "Tags" && text) { out.tags = text.split(/\s*,\s*/).filter(Boolean); continue; }
      }
      const n = Number(text);
      const read = type === "number" && text && Number.isFinite(n) ? n : type === "boolean" && /^(?:true|false|1|0)$/.test(text) ? /^(?:true|1)$/.test(text) : value;
      const key = fields.keyOf(name, type);
      // One property said twice is a list of what it may be.
      data[key] = key in data && String(data[key]) !== String(read) ? `${String(data[key])}, ${String(read)}` : read;
    }
    const left = { ...data, ...((kept?.data as Json | undefined) ?? {}) };
    return { ...out, ...(Object.keys(left).length ? { data: left } : {}) };
  };

  // ── Which view is the inside of a box: one that box alone opens ──
  const viewById = new Map(views.map((v) => [v.attrs.identifier!, v]));
  const nodesIn = (el: XmlElement): XmlElement[] => all(el, "node").flatMap((n) => [n, ...nodesIn(n)]);
  const opened = new Map<string, number>();
  const viewOf = (n: XmlElement) => viewById.get(all(n, "viewRef")[0]?.attrs.ref ?? "");
  for (const v of views) for (const n of nodesIn(v)) if (n.attrs.elementRef && viewOf(n)) opened.set(viewOf(n)!.attrs.identifier!, (opened.get(viewOf(n)!.attrs.identifier!) ?? 0) + 1);
  const isInside = (v: XmlElement) => opened.get(v.attrs.identifier!) === 1 && !keptOf(v);
  const tops = views.filter((v) => !isInside(v));
  const within = (n: XmlElement): XmlElement | undefined => {
    const v = n.attrs.elementRef ? viewOf(n) : undefined;
    return v && !tops.includes(v) ? v : undefined;
  };
  const reached = new Set<XmlElement>();
  const reach = (v: XmlElement) => {
    if (reached.has(v)) return;
    reached.add(v);
    for (const n of nodesIn(v)) if (within(n)) reach(within(n)!);
  };
  for (const v of tops) reach(v);
  // Views that open each other round in a ring have no first: the first of them in the file is.
  for (const v of views) {
    if (reached.has(v)) continue;
    tops.push(v);
    reach(v);
  }

  // ── Colours: one that every element of a layer wears says nothing, and one that only some do does ──
  const hexOf = (el: XmlElement | undefined) => (el ? `#${["r", "g", "b"].map((c) => Math.min(255, Math.max(0, Number(el.attrs[c]) || 0)).toString(16).padStart(2, "0")).join("")}` : undefined);
  const layerIn = (n: XmlElement) => {
    const el = elements.get(n.attrs.elementRef!);
    return el ? archimateLayer(ARCHIMATE_KINDS[typeOf(el)] ?? "") : "";
  };
  const worn = new Map<string, Map<string, number>>();
  /** The nodes of views where every box is given its colour: a tool that writes them all writes its own ones too. */
  const dressed: Record<(typeof COLOURS)[number], Set<XmlElement>> = { fillColor: new Set(), lineColor: new Set() };
  for (const view of views) {
    const list = nodesIn(view).filter((n) => n.attrs.elementRef);
    for (const what of COLOURS) {
      const said = list.map((n) => hexOf(child(child(n, "style"), what)));
      if (list.length < 2 || said.includes(undefined)) continue;
      list.forEach((n, i) => {
        dressed[what].add(n);
        const key = `${what} ${layerIn(n)}`;
        const times = worn.get(key) ?? new Map<string, number>();
        worn.set(key, times.set(said[i]!, (times.get(said[i]!) ?? 0) + 1));
      });
    }
  }
  const usualColour = (key: string) => [...(worn.get(key) ?? [])].reduce<[string, number]>((best, one) => (one[1] > best[1] ? one : best), ["", 0])[0];
  const colourOf = (n: XmlElement, what: (typeof COLOURS)[number]) => {
    const el = child(child(n, "style"), what);
    const hex = hexOf(el);
    if (!hex || (dressed[what].has(n) && usualColour(`${what} ${layerIn(n)}`) === hex)) return {};
    const alpha = Number(el!.attrs.a ?? 100) / 100;
    return what === "lineColor" ? { color: hex } : { fillColor: hex, ...(alpha < 1 ? { opacity: alpha } : {}) };
  };

  const shown = new Set<string>();
  const kindFor = (el: XmlElement, notes: Notes) => {
    const type = typeOf(el);
    const kind = ARCHIMATE_KINDS[type];
    if (!kind) notes.add(`"${type || "an element without a type"}" is no element of ArchiMate 3: it is a plain box`, el.line);
    return kind ?? "service";
  };
  const boxOf = (el: XmlElement, ids: Ids, fields: Fields, notes: Notes, open: boolean): Box => {
    shown.add(el.attrs.identifier!);
    const { id: keptId, kind: keptKind, data: _data, ...kept } = keptOf(el) ?? {};
    const type = typeOf(el);
    const is = typeof keptKind === "string" && stillIs(keptKind, type) ? keptKind : kindFor(el, notes);
    // Drawn round others here, it is open, whatever it was.
    const kind = open && !CONTAINER_KINDS.includes(is) ? (frameKindOf(is) ?? "group") : is;
    const about = child(el, "documentation")?.text.trim();
    return { label: said(el, "name"), ...(about ? { description: about } : {}), ...dataFrom(el, fields, keptOf(el)), ...kept, id: ids.take(typeof keptId === "string" ? keptId : el.attrs.identifier!), kind, parentId: null };
  };
  const lineFrom = (rel: XmlElement, ids: Ids, fields: Fields, source: string, target: string): Line => {
    shown.add(rel.attrs.identifier!);
    const { id: keptId, relation, data: _data, bends: _bends, ...kept } = keptOf(rel) ?? {};
    const type = typeOf(rel);
    const about = child(rel, "documentation")?.text.trim();
    const data = dataFrom(rel, fields, keptOf(rel));
    return {
      // A line that named no relationship is an association only in the file.
      ...(relation !== undefined && type === "Association" ? { label: said(rel, "name"), ...(relation ? { relation } : {}) } : lineOf(type, said(rel, "name"), rel.attrs)),
      ...data,
      ...(about && about !== kept.tech ? { data: { ...(data.data as Json | undefined), [fields.keyOf("Documentation", "string")]: about } } : {}),
      ...kept,
      id: ids.take(typeof keptId === "string" ? keptId : rel.attrs.identifier!),
      source,
      target,
    };
  };
  const unknownRelation = (rel: XmlElement, notes: Notes) => {
    if (!ARCHIMATE_RELATIONS[typeOf(rel)]) notes.add(`"${typeOf(rel) || "a relationship without a type"}" is no relationship of ArchiMate 3: it is a plain line`, rel.line);
  };

  const finish = (made: { boxes: Map<string, Box>; lines: Line[]; fields: Fields; notes: Notes; kept?: Json | undefined; title: string; description?: string; routing?: string }): ImportedDiagram => {
    const { boxes, lines, fields, notes, kept, title, description } = made;
    const settings = { ...((kept?.settings as Json | undefined) ?? {}), ...(fields.made.length ? { dataFields: [...(((kept?.settings as Json | undefined)?.dataFields as unknown[]) ?? []), ...fields.made] } : {}) };
    const doc = validateTemplate({
      version: 1,
      ...Object.fromEntries((["zones", "paths", "analyses", "lineage", "events"] as const).flatMap((key) => (kept?.[key] ? [[key, kept[key]]] : []))),
      meta: { ...(made.routing ? { routing: made.routing } : {}), ...((kept?.meta as Json | undefined) ?? {}), title, ...(description ? { description } : {}) },
      nodes: [...boxes.values()],
      edges: lines,
      ...(Object.keys(settings).length ? { settings } : {}),
    } as unknown as DiagramTemplate);
    return { kind: "architecture", doc, what: "ArchiMate model", said: counted(["element", boxes.size], ["relationship", lines.length]), notes: notes.list, name: title };
  };
  const modelName = said(root, "name") || opts.title || "ArchiMate model";

  const diagrams = tops.map((top): ImportedDiagram => {
    const notes = new Notes();
    const ids = new Ids();
    const lineIds = new Ids();
    const kept = keptOf(top);
    const fields = new Fields(kept);
    const others = (kept?.others as Record<string, Json> | undefined) ?? {};
    const boxes = new Map<string, Box>();
    const lines: Line[] = [];
    /** What each drawn node is here, and the elements drawn, each with its boxes. */
    const boxBy = new Map<string, string>();
    const drawings = new Map<string, string[]>();
    const joined = new Set<string>();
    const pageBy = new Map<string, string>();
    /** The line each box's page starts from, for the ones a level down. */
    const loose: Array<() => void> = [];

    const page = (view: XmlElement, owner: string | null) => {
      const rects = new Map<string, Rect>();
      const parents = new Map<string, string>();
      const list: Array<{ el: XmlElement; box: Box }> = [];
      const read = (n: XmlElement, parentId: string | null) => {
        const about = elements.get(n.attrs.elementRef ?? "");
        const inside = all(n, "node");
        const label = said(n, "label");
        let box: Box;
        if (about) {
          box = { ...boxOf(about, ids, fields, notes, inside.length > 0), ...colourOf(n, "fillColor"), ...colourOf(n, "lineColor"), parentId };
          drawings.set(about.attrs.identifier!, [...(drawings.get(about.attrs.identifier!) ?? []), box.id]);
          if (drawings.get(about.attrs.identifier!)!.length === 2) notes.add("An element drawn more than once in a view is a box of its own each time", n.line);
        } else if (n.attrs.elementRef) {
          notes.add("A box in the view is of an element that isn't in the model", n.line);
          return;
        } else if (typeOf(n) === "Container" || inside.length) box = { id: ids.take(slug(label) || "group"), label, kind: "group", parentId, ...(said(n, "documentation") ? { description: said(n, "documentation") } : {}) };
        else {
          // What a note says keeps its lines; one that opens another view is a link to it.
          const own = others[n.attrs.identifier ?? ""];
          const target = viewOf(n);
          const label = child(n, "label")?.text.trim() || (target ? said(target, "name") : "");
          box = own
            ? { kind: "text", label, ...own, id: ids.take(typeof own.id === "string" ? own.id : n.attrs.identifier!), parentId }
            : target
              ? { kind: "document", label, url: `file:${said(target, "name")}`, id: ids.take(slug(label) || "view"), parentId }
              : { kind: "uml-note", label, wrap: true, id: ids.take("note"), parentId };
        }
        boxes.set(box.id, box);
        pageBy.set(box.id, owner ?? "");
        if (n.attrs.identifier) boxBy.set(n.attrs.identifier, box.id);
        rects.set(box.id, { x: Number(n.attrs.x) || 0, y: Number(n.attrs.y) || 0, w: Math.max(1, Number(n.attrs.w) || 1), h: Math.max(1, Number(n.attrs.h) || 1) });
        if (parentId && rects.has(parentId)) parents.set(box.id, parentId);
        list.push({ el: n, box });
        for (const c of inside) read(c, box.id);
      };
      for (const n of all(view, "node")) read(n, owner);
      settleNested(rects, parents);

      const routes = new Map<string, Array<[number, number]>>();
      for (const c of all(view, "connection")) {
        const [from, to] = [boxBy.get(c.attrs.source ?? ""), boxBy.get(c.attrs.target ?? "")];
        const rel = relations.get(c.attrs.relationshipRef ?? "");
        if (!from || !to) {
          notes.add("A line to another line has no like here", c.line);
          continue;
        }
        let line: Line;
        let turned = false;
        if (rel) {
          // The relationship says which way it goes, however its line was drawn.
          const [a, b] = [boxes.get(from)!, boxes.get(to)!].map((b) => [...drawings].find(([, list]) => list.includes(b.id))?.[0]);
          turned = a === rel.attrs.target && b === rel.attrs.source && a !== b;
          unknownRelation(rel, notes);
          line = lineFrom(rel, lineIds, fields, turned ? to : from, turned ? from : to);
          joined.add(rel.attrs.identifier!);
        } else {
          const { id: keptId, relation, bends: _bends, ...rest } = others[c.attrs.identifier ?? ""] ?? {};
          const label = said(c, "label");
          line = { ...(label ? { label } : {}), ...(relation === undefined ? { relation: "uml-anchor" } : relation ? { relation } : {}), ...rest, id: lineIds.take(typeof keptId === "string" ? keptId : (c.attrs.identifier ?? "line")), source: from, target: to };
        }
        lines.push(line);
        const spot = (el: XmlElement | undefined): [number, number] | undefined => (el ? [Number(el.attrs.x) || 0, Number(el.attrs.y) || 0] : undefined);
        const bends = all(c, "bendpoint").map((b) => spot(b)!);
        const [start, end] = [spot(child(c, "sourceAttachment")), spot(child(c, "targetAttachment"))];
        const about = rel ? keptOf(rel) : others[c.attrs.identifier ?? ""];
        // Ours, as it was written: its bends are the router's, unless a person set them.
        if (kept && start && end && !about?.bends) continue;
        if (!bends.length && !(start && end)) continue;
        const [a, b] = [rects.get(from)!, rects.get(to)!];
        const route = [start ?? edgeOf(a, bends[0]!), ...bends, end ?? edgeOf(b, bends[bends.length - 1]!)];
        routes.set(line.id, turned ? route.reverse() : route);
      }

      const { x: ox, y: oy } = grown(list.map((l) => l.box), rects, parents, routes, !!kept);
      for (const { box } of list) {
        const r = rects.get(box.id)!;
        const p = parents.has(box.id) ? rects.get(parents.get(box.id)!)! : { x: ox, y: oy };
        Object.assign(box, { x: r.x - p.x, y: r.y - p.y, w: r.w, h: r.h });
      }
      loose.push(() => {
        // Where a line turns is told of the whole canvas, and a level's stands in its box.
        const from = { x: -ox, y: -oy };
        for (let at = owner; at; at = boxes.get(at)?.parentId ?? null) {
          from.x += Number(boxes.get(at)!.x);
          from.y += Number(boxes.get(at)!.y);
        }
        for (const line of lines) {
          const route = routes.get(line.id);
          if (!route) continue;
          const [a, b] = [rects.get(line.source)!, rects.get(line.target)!];
          if (route.length > 2) line.points = route.slice(1, -1).map(([x, y]) => [x + from.x, y + from.y]);
          line.start = endAt(a, route[0]!);
          line.end = endAt(b, route[route.length - 1]!);
        }
      });
      for (const { el, box } of list) {
        const inner = within(el);
        if (inner) page(inner, box.id);
      }
    };
    page(top, null);
    for (const place of loose) place();

    // What the model says of two boxes here that no line does.
    let hidden = 0;
    for (const [id, rel] of relations) {
      if (joined.has(id)) continue;
      const [a, b] = [drawings.get(rel.attrs.source ?? ""), drawings.get(rel.attrs.target ?? "")];
      if (!a || !b) {
        if ((a && relations.has(rel.attrs.target ?? "")) || (b && relations.has(rel.attrs.source ?? ""))) notes.add("A relationship to another relationship has no like here", rel.line);
        continue;
      }
      const pair = a.flatMap((x) => b.flatMap((y) => (boxes.get(y)!.parentId === x || boxes.get(x)!.parentId === y ? [[x, y] as const] : [])))[0];
      if (pair) {
        // One is drawn in the other: that says it.
        const [x, y] = pair;
        const [outer, inner] = boxes.get(y)!.parentId === x ? [x, y] : [y, x];
        shown.add(id);
        if (outer !== x || ARCHIMATE_RELATIONS[typeOf(rel)] !== nestingSays(boxes.get(outer)!.kind, boxes.get(inner)!.kind)) notes.add(`A box drawn in another says it is part of it: that the file has it as ${typeOf(rel).toLowerCase()} isn't kept`, rel.line);
        continue;
      }
      const far = a.flatMap((x) => b.map((y) => [x, y] as const)).find(([x, y]) => pageBy.get(x) !== pageBy.get(y));
      if (far) lines.push(lineFrom(rel, lineIds, fields, far[0], far[1]));
      else hidden += 1;
    }
    if (hidden) notes.add(`${hidden === 1 ? "A relationship between boxes here is" : `${hidden} relationships between boxes here are`} in the model, and not drawn in this view`);
    if (top.attrs.viewpoint) notes.add(`That its viewpoint is "${top.attrs.viewpoint}" isn't kept`);

    const name = said(top, "name");
    const bent = lines.flatMap((l) => (l.points ? [l.points as Array<[number, number]>] : []));
    const square = bent.length > 0 && bent.every((p) => !p.some((q, i) => i > 0 && Math.abs(q[0] - p[i - 1]![0]) > 2 && Math.abs(q[1] - p[i - 1]![1]) > 2));
    const about = child(top, "documentation")?.text.trim() || (tops.length === 1 ? child(root, "documentation")?.text.trim() : undefined);
    return finish({
      boxes,
      lines,
      fields,
      notes,
      kept,
      // The one view of a model goes by the model's name, where its own says nothing.
      title: name && (kept || tops.length > 1 || !/^(?:default view|view|diagram)$/i.test(name)) ? name : modelName,
      ...(about ? { description: about } : {}),
      // Other tools draw a line straight to where it turns.
      ...(kept ? {} : { routing: square ? "orthogonal" : "straight" }),
    });
  });

  if (!diagrams.length) return [whole()];

  // Several views of one name need a name each: a file goes by it.
  const called = new Map<string, number>();
  for (const d of diagrams) {
    const n = (called.get(d.name!) ?? 0) + 1;
    called.set(d.name!, n);
    if (n > 1 && d.doc.meta) d.doc.meta.title = d.name = `${d.name} ${n}`;
  }
  const unseen = [...elements.values()].filter((e) => !shown.has(e.attrs.identifier!));
  if (unseen.length) {
    const some = unseen.slice(0, 8).map((e) => said(e, "name") || typeOf(e));
    diagrams[0]!.notes.push({ message: `${unseen.length === 1 ? "An element of the model is" : `${unseen.length} elements of the model are`} in none of its views, and not brought in: ${some.join(", ")}${unseen.length > 8 ? " and others" : ""}` });
  }
  if ([...elements.values()].some((e) => all(e, "name").length > 1)) diagrams[0]!.notes.push({ message: "Names are given in several languages: the first is used" });
  return diagrams;

  /** All of a model that has no views: its folders are the groups. */
  function whole(): ImportedDiagram {
    const notes = new Notes();
    const ids = new Ids();
    const lineIds = new Ids();
    const fields = new Fields(undefined);
    const boxes = new Map<string, Box>();
    const at = new Map<string, string>();
    const holds = (item: XmlElement): boolean => elements.has(item.attrs.identifierRef ?? "") || all(item, "item").some(holds);
    const folders = all(root, "organizations").flatMap((o) => all(o, "item")).filter(holds);
    const file = (item: XmlElement, parentId: string | null) => {
      const el = elements.get(item.attrs.identifierRef ?? "");
      if (el) {
        if (!at.has(el.attrs.identifier!)) at.set(el.attrs.identifier!, parentId ?? "");
        return;
      }
      if (!holds(item)) return;
      const label = said(item, "label");
      // One folder round everything says nothing of any of it.
      const plain = !label || (parentId === null && folders.length === 1);
      const id = plain ? parentId : ids.take(slug(label) || "folder");
      if (id && !plain) boxes.set(id, { id, label, kind: "group", parentId });
      for (const c of all(item, "item")) file(c, id);
    };
    for (const f of folders) file(f, null);
    const by = new Map<string, string>();
    for (const [id, el] of elements) {
      const box = { ...boxOf(el, ids, fields, notes, false), parentId: at.get(id) || null };
      boxes.set(box.id, box);
      by.set(id, box.id);
    }
    const lines: Line[] = [];
    for (const rel of relations.values()) {
      const [from, to] = [by.get(rel.attrs.source ?? ""), by.get(rel.attrs.target ?? "")];
      if (!from || !to) {
        notes.add("A relationship to another relationship has no like here", rel.line);
        continue;
      }
      unknownRelation(rel, notes);
      lines.push(lineFrom(rel, lineIds, fields, from, to));
    }
    notes.add("The model has no views: it is laid out here, all of it");
    const about = child(root, "documentation")?.text.trim();
    return finish({ boxes, lines, fields, notes, kept: { settings: { layout: { direction: "up" } } }, title: modelName, ...(about ? { description: about } : {}) });
  }
}

/** A property's name as a key of `data`, and the field that says what to call it. */
class Fields {
  readonly made: Array<{ key: string; label: string; type: string }> = [];
  readonly #keys = new Map<string, string>();
  readonly #ours: boolean;
  constructor(kept: Json | undefined) {
    this.#ours = !!kept;
    const list = (kept?.settings as Json | undefined)?.dataFields;
    for (const f of Array.isArray(list) ? (list as Array<{ key?: string; label?: string }>) : []) if (f?.key) this.#keys.set(f.label ?? f.key, f.key);
  }
  keyOf(name: string, type: string): string {
    const had = this.#keys.get(name);
    if (had) return had;
    const base = /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name) ? name : name.replace(/[^\p{L}\p{N}]+(.)?/gu, (_, c?: string) => (c ?? "").toUpperCase()).replace(/^[^\p{L}_]+/u, "").replace(/^./u, (c) => c.toLowerCase()) || "property";
    let key = base;
    for (let n = 2; [...this.#keys.values()].includes(key); n++) key = `${base}${n}`;
    this.#keys.set(name, key);
    // A key of ours that nobody named is still nobody's.
    if (!this.#ours) this.made.push({ key, label: name, type: type === "number" ? "number" : type === "boolean" ? "checkbox" : "text" });
    return key;
  }
}

/** Where a line towards a place leaves its box. */
function edgeOf(r: Rect, [x, y]: readonly [number, number]): [number, number] {
  const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
  const [dx, dy] = [x - cx, y - cy];
  if (!dx && !dy) return [cx, r.y];
  // Over or under it, or beside it, the line comes straight down on it.
  if (x > r.x && x < r.x + r.w && Math.abs(dy) >= r.h / 2) return [x, dy > 0 ? r.y + r.h : r.y];
  if (y > r.y && y < r.y + r.h && Math.abs(dx) >= r.w / 2) return [dx > 0 ? r.x + r.w : r.x, y];
  const k = Math.min(dx ? r.w / 2 / Math.abs(dx) : Number.POSITIVE_INFINITY, dy ? r.h / 2 / Math.abs(dy) : Number.POSITIVE_INFINITY);
  return [cx + dx * k, cy + dy * k];
}

/** The end of a drawn line, as the side of its box and how far along it. */
function endAt(r: Rect, [x, y]: readonly [number, number]): Json {
  const [across, down] = [(x - r.x) / r.w, (y - r.y) / r.h];
  const sides = [["left", Math.abs(x - r.x), down], ["right", Math.abs(x - r.x - r.w), down], ["top", Math.abs(y - r.y), across], ["bottom", Math.abs(y - r.y - r.h), across]] as const;
  const [side, , t] = sides.reduce((best, s) => (s[1] < best[1] ? s : best));
  const at = Math.round(Math.min(1, Math.max(0, t)) * 10_000) / 10_000;
  return { side, ...(Math.abs(at - 0.5) > 0.02 ? { t: at } : {}), auto: true };
}

/** The file says where a box in another stands on the whole drawing. Some tools say it of the box round it: then hardly any lies where it should. */
function settleNested(rects: Map<string, Rect>, parents: ReadonlyMap<string, string>): void {
  let [onAll, onParent] = [0, 0];
  for (const [id, parent] of parents) {
    const [r, p] = [rects.get(id)!, rects.get(parent)!];
    const fits = (x: number, y: number) => x >= p.x - 1 && y >= p.y - 1 && x + r.w <= p.x + p.w + 1 && y + r.h <= p.y + p.h + 1;
    if (fits(r.x, r.y)) onAll += 1;
    if (fits(r.x + p.x, r.y + p.y)) onParent += 1;
  }
  if (onParent <= onAll) return;
  // A parent comes before what is in it.
  for (const [id, parent] of parents) {
    const [r, p] = [rects.get(id)!, rects.get(parent)!];
    rects.set(id, { ...r, x: r.x + p.x, y: r.y + p.y });
  }
}

/**
 * Other tools draw a box small and set its words small. The whole drawing is
 * stretched until every box has room for its name (what is said of it is only
 * shown where there is room), and opened where a frame
 * has less at its top than its own name takes. Returns its corner.
 */
function grown(boxes: Box[], rects: Map<string, Rect>, parents: ReadonlyMap<string, string>, routes: Map<string, Array<[number, number]>>, ours: boolean): { x: number; y: number } {
  if (ours) return { x: 0, y: 0 };
  const frames = new Set(parents.values());
  const leaves = boxes.filter((b) => !frames.has(b.id) && !isJunction(b.kind));
  const fitted = (list: Box[], wrap: boolean) =>
    validateTemplate({ version: 1, nodes: list.map(({ description: _about, ...b }) => ({ ...b, parentId: null, x: 0, y: 0, w: wrap ? Math.max(rects.get(b.id)!.w, 160) : rects.get(b.id)!.w, h: rects.get(b.id)!.h, ...(wrap ? { wrap } : {}) })), edges: [] } as unknown as DiagramTemplate).nodes;
  // A name that fits on its line stays on it; the rest go on several.
  const roomy = new Set(fitted(leaves.filter((b) => !b.wrap), false).filter((n) => n.w <= rects.get(n.id)!.w && n.h <= rects.get(n.id)!.h).map((n) => n.id));
  for (const b of leaves) if (!roomy.has(b.id)) b.wrap = true;
  let [kx, ky] = [1, 1];
  const wants = new Map(fitted(leaves.filter((b) => b.wrap), true).map((n) => [n.id, n]));
  for (const [id, n] of wants) {
    const r = rects.get(id)!;
    // A note's words are its own size; it grows where it stands.
    if (n.kind === "uml-note") continue;
    kx = Math.max(kx, Math.min(2, n.w / Math.max(60, r.w)));
    ky = Math.max(ky, Math.min(2, n.h / Math.max(30, r.h)));
  }
  if (kx < 1.02) kx = 1;
  if (ky < 1.02) ky = 1;
  const marks = new Set(boxes.filter((b) => isJunction(b.kind)).map((b) => b.id));
  for (const [id, r] of rects) {
    const [cx, cy] = [(r.x + r.w / 2) * kx, (r.y + r.h / 2) * ky];
    const [w, h] = marks.has(id) ? [20, 20] : [r.w * kx, r.h * ky];
    rects.set(id, { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) });
  }
  for (const [id, n] of wants) {
    const r = rects.get(id)!;
    if (n.kind === "uml-note" && n.h > r.h) rects.set(id, { ...r, h: n.h });
  }
  // Stretched, many a name fits on one line after all.
  const stretched = leaves.filter((b) => b.wrap && b.kind !== "uml-note");
  for (const n of fitted(stretched.map(({ wrap: _wrap, ...b }) => b as Box), false)) {
    const r = rects.get(n.id)!;
    if (n.w <= r.w && n.h <= r.h) delete stretched.find((b) => b.id === n.id)!.wrap;
  }
  for (const [id, route] of routes) routes.set(id, route.map(([x, y]) => [Math.round(x * kx), Math.round(y * ky)]));

  // Room at a frame's top for its name, and a margin at its other sides: everything past that line moves along together.
  const open = (axis: "x" | "y", line: number, by: number) => {
    const size = axis === "x" ? "w" : "h";
    for (const [id, r] of rects) {
      if (r[axis] >= line) rects.set(id, { ...r, [axis]: r[axis] + by });
      else if (frames.has(id) && r[axis] + r[size] >= line) rects.set(id, { ...r, [size]: r[size] + by });
    }
    const i = axis === "x" ? 0 : 1;
    for (const route of routes.values()) for (const p of route) if (p[i] >= line) p[i] += by;
  };
  const inOrder = [...frames].filter((id) => rects.has(id)).sort((a, b) => rects.get(a)!.y - rects.get(b)!.y);
  const inside = (id: string) => [...parents].flatMap(([c, p]) => (p === id ? [rects.get(c)!] : []));
  for (const id of inOrder) {
    const top = Math.min(...inside(id).map((r) => r.y));
    const short = rects.get(id)!.y + HEAD - top;
    if (short > 0) open("y", top, short);
    const left = Math.min(...inside(id).map((r) => r.x));
    const thin = rects.get(id)!.x + PAD - left;
    if (thin > 0) open("x", left, thin);
  }
  // From the inside out: a frame grown at its foot asks for room in the one round it.
  for (const id of [...inOrder].reverse()) {
    const [r, kids] = [rects.get(id)!, inside(id)];
    const [right, foot] = [Math.max(...kids.map((k) => k.x + k.w)) + PAD, Math.max(...kids.map((k) => k.y + k.h)) + PAD];
    if (right > r.x + r.w) open("x", r.x + r.w, right - r.x - r.w);
    if (foot > r.y + r.h) open("y", rects.get(id)!.y + r.h, foot - r.y - r.h);
  }
  const every = [...rects.values()];
  return every.length ? { x: Math.min(...every.map((r) => r.x)), y: Math.min(...every.map((r) => r.y)) } : { x: 0, y: 0 };
}
