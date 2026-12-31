/**
 * export/archimate-xml.ts — a diagram as an ArchiMate model, in The Open
 * Group's exchange file (version 3.1), for the tools that keep such models.
 *
 * Every box is an element of the model, every line a relationship, and each
 * level a view with everything where it stands. A box drawn in another is said
 * in the model too, by the relationship that nesting stands for. What the file
 * has no word for goes along in one property (`KEPT`), so reading it here
 * gives the same diagram back; a tool that doesn't know it shows it and keeps it.
 */
import { ARCHIMATE_KINDS, ARCHIMATE_NAMESPACE, ARCHIMATE_RELATIONS, ARCHIMATE_SCHEMA, archimateTypes, isArchimateNote, isJunction, KEPT, lineOf, nestingSays, saysOf } from "../archimate-elements";
import { edgeGeometryFor } from "../geometry";
import { cardKindOf, frameKindOf } from "../open-frames";
import { absolutePosition, CONTAINER_KINDS, KIND_SHAPES, resolveRouting, validateTemplate, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "../schema";
import { escapeXml } from "../xml-text";

export interface ArchimateWritten {
  xml: string;
  /** What is said another way in the file, or not at all. */
  notes: string[];
}

type Json = Record<string, unknown>;
const TYPE_OF_RELATION: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(Object.entries(ARCHIMATE_RELATIONS).map(([type, id]) => [id, type]));
/** What has a place of its own in the file: the rest of a box or a line is kept beside it. */
const WRITTEN = new Set(["id", "label", "kind", "parentId", "description", "x", "y", "w", "h", "source", "target", "relation", "points", "bends"]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What `it` has that isn't `usual`. */
const unusual = (it: object, usual: object): Json => Object.fromEntries(Object.entries(it).filter(([key, value]) => value !== undefined && !WRITTEN.has(key) && !same(value, (usual as Json)[key])));
const some = <T extends object>(it: T): T | undefined => (Object.keys(it).length ? it : undefined);
const inWords = (type: string) => type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const few = (names: string[], most = 6) => (names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", "));

/** Between tags a quote and a new line are only that. */
const asText = (text: string) => escapeXml(text).replace(/&quot;/g, '"').replace(/&#10;/g, "\n");

/** A document as an exchange file, with what to say of it. */
export function writeArchimate(template: DiagramTemplate, { containerKinds = CONTAINER_KINDS }: { containerKinds?: readonly string[] } = {}): ArchimateWritten {
  const { nodes, edges } = template;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const types = archimateTypes(nodes, edges);
  const typeOf = (n: DiagramNode) => types.get(n.id)!.type;
  const kindIn = (n: DiagramNode) => (types.get(n.id)!.own ? n.kind : (ARCHIMATE_KINDS[typeOf(n)] ?? n.kind)) as string;
  const parentOf = (n: DiagramNode) => (n.parentId ? byId.get(n.parentId) : undefined);
  const notes: string[] = [];

  // XML ids start with a letter or _ and have no spaces; no two things in the file have the same.
  const taken = new Set<string>();
  const xmlId = (wanted: string) => {
    const base = wanted.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^(?![\p{L}_])/u, "_");
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    taken.add(id);
    return id;
  };
  const names = new Map(nodes.map((n) => [n.id, xmlId(n.id)]));
  const lineNames = new Map(edges.map((e) => [e.id, xmlId(e.id)]));

  const out: string[] = [];
  let depth = 1;
  const tag = (name: string, attrs: Record<string, string | number | undefined>, inner?: (() => void) | string) => {
    const said = `<${name}${Object.entries(attrs)
      .map(([k, v]) => (v === undefined ? "" : ` ${k}="${escapeXml(String(v))}"`))
      .join("")}`;
    const pad = "  ".repeat(depth);
    if (inner === undefined) out.push(`${pad}${said} />`);
    else if (typeof inner === "string") out.push(`${pad}${said}>${asText(inner)}</${name}>`);
    else {
      out.push(`${pad}${said}>`);
      const from = out.length;
      depth += 1;
      inner();
      depth -= 1;
      if (out.length === from) out[from - 1] = `${pad}${said} />`;
      else out.push(`${pad}</${name}>`);
    }
  };

  // ── Properties: a definition each, used wherever something has one ──
  const fields = new Map((template.settings?.dataFields ?? []).map((f) => [f.key, f.label ?? f.key]));
  const definitions = new Map<string, { id: string; name: string; type: string }>();
  const define = (name: string, value: unknown) => {
    const type = typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
    const had = definitions.get(name);
    if (had) {
      // One word among the numbers, and all of them are words.
      if (had.type !== type) had.type = "string";
      return had.id;
    }
    const id = xmlId(`property-${definitions.size + 1}`);
    definitions.set(name, { id, name, type });
    return id;
  };
  const properties = (list: ReadonlyArray<readonly [string, unknown]>) => {
    if (!list.length) return;
    const defined = list.map(([name, value]) => [define(name, value), value] as const);
    tag("properties", {}, () => {
      for (const [ref, value] of defined) tag("property", { propertyDefinitionRef: ref }, () => tag("value", {}, String(value)));
    });
  };
  const simple = (value: unknown) => typeof value === "string" || typeof value === "number" || typeof value === "boolean";
  const dataOf = (data: Json | undefined) => Object.entries(data ?? {}).filter(([, v]) => simple(v)).map(([key, v]) => [fields.get(key) ?? key, v] as const);
  const restOf = (data: Json | undefined) => some(Object.fromEntries(Object.entries(data ?? {}).filter(([, v]) => !simple(v))));

  // ── What each reads back as from the file's own words: what differs from that is kept beside them ──
  const relationOf = (e: DiagramEdge) => TYPE_OF_RELATION[e.relation ?? ""];
  const usual = validateTemplate({
    version: 1,
    nodes: nodes.map(({ id, label, kind, parentId, x, y, w, h, description }) => ({ id, label, kind, parentId, x, y, w, h, description })),
    edges: edges.map((e) => {
      const type = relationOf(e);
      const { name, ...says } = type ? saysOf(e, type) : { name: e.label };
      return { id: e.id, source: e.source, target: e.target, ...(type ? lineOf(type, name, says) : { label: name, ...(e.relation ? { relation: e.relation } : {}) }) };
    }),
  } as unknown as DiagramTemplate);
  const usualNode = new Map(usual.nodes.map((n) => [n.id, n]));
  const usualEdge = new Map(usual.edges.map((e) => [e.id, e]));
  const plainHex = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : undefined);
  const opens = (n: DiagramNode) => containerKinds.includes(n.kind) || CONTAINER_KINDS.includes(n.kind);
  const readsAs = (n: DiagramNode): string => {
    const kind = ARCHIMATE_KINDS[typeOf(n)] ?? "";
    return opens(n) && nodes.some((c) => c.parentId === n.id) ? (frameKindOf(kind) ?? kind) : kind;
  };
  const keptNode = (n: DiagramNode): Json => {
    const { data, team: _team, status: _status, url: _url, tags: _tags, ...rest } = unusual(n, usualNode.get(n.id) ?? {});
    if (plainHex(n.color)) delete rest.color;
    if (plainHex(n.fillColor)) {
      delete rest.fillColor;
      delete rest.opacity;
    }
    const left = restOf(data as Json | undefined);
    return { ...(names.get(n.id) !== n.id ? { id: n.id } : {}), ...(isArchimateNote(n.kind) || readsAs(n) !== n.kind ? { kind: n.kind } : {}), ...rest, ...(left ? { data: left } : {}) };
  };
  const keptEdge = (e: DiagramEdge): Json => {
    const { data, ...rest } = unusual(e, usualEdge.get(e.id) ?? {});
    // Where a line meets its box is the drawing's, unless a person put it there.
    for (const end of ["start", "end"] as const) if (e[end]?.auto) delete rest[end];
    const left = restOf(data as Json | undefined);
    return { ...(lineNames.get(e.id) !== e.id ? { id: e.id } : {}), ...(relationOf(e) ? {} : { relation: e.relation ?? "" }), ...rest, ...(left ? { data: left } : {}), ...(e.points?.length ? { bends: true } : {}) };
  };
  const kept = (what: Json) => (some(what) ? [[KEPT, JSON.stringify(what)] as const] : []);

  // ── The model ──
  const elements = nodes.filter((n) => !isArchimateNote(n.kind));
  const inModel = new Set(elements.map((n) => n.id));
  // The rest join a remark to something: they are lines in a view, and nothing in the model.
  const relations = edges.filter((e) => inModel.has(e.source) && inModel.has(e.target));
  const words = (n: { description?: string }) => (n.description?.trim() ? tag("documentation", {}, n.description.trim()) : undefined);
  const writeElements = () => {
    for (const n of elements) {
      tag("element", { identifier: names.get(n.id)!, "xsi:type": typeOf(n) }, () => {
        tag("name", {}, n.label);
        words(n);
        properties([
          ...dataOf(n.data),
          ...(n.team ? [["Team", n.team] as const] : []),
          ...(n.status ? [["Status", n.status] as const] : []),
          ...(n.url ? [["URL", n.url] as const] : []),
          ...(n.tags?.length ? [["Tags", n.tags.join(", ")] as const] : []),
          ...kept(keptNode(n)),
        ]);
      });
    }
  };
  const joined = new Set(relations.flatMap((e) => [`${e.source}\n${e.target}`, `${e.target}\n${e.source}`]));
  const nested = elements.flatMap((n) => {
    const parent = parentOf(n);
    return parent && inModel.has(parent.id) && !isJunction(n.kind) && !joined.has(`${parent.id}\n${n.id}`) ? [[parent, n] as const] : [];
  });
  const writeRelations = () => {
    for (const e of relations) {
      const type = relationOf(e) ?? "Association";
      const { name, ...says } = relationOf(e) ? saysOf(e, type) : { name: e.label };
      tag("relationship", { identifier: lineNames.get(e.id)!, source: names.get(e.source)!, target: names.get(e.target)!, "xsi:type": type, ...says }, () => {
        if (name) tag("name", {}, name);
        if (e.tech) tag("documentation", {}, e.tech);
        properties([...dataOf(e.data), ...kept(keptEdge(e))]);
      });
    }
    for (const [parent, n] of nested) tag("relationship", { identifier: xmlId(`${names.get(parent.id)!}-${names.get(n.id)!}`), source: names.get(parent.id)!, target: names.get(n.id)!, "xsi:type": TYPE_OF_RELATION[nestingSays(kindIn(parent), kindIn(n))]! });
  };

  // ── The views: the top, and one for the inside of each closed box ──
  const pageOf = (n: DiagramNode): string => {
    const seen = new Set([n.id]);
    for (let at = parentOf(n); at && !seen.has(at.id); at = parentOf(at)) {
      seen.add(at.id);
      if (!opens(at)) return at.id;
    }
    return "";
  };
  const pages = new Map<string, DiagramNode[]>([["", []]]);
  for (const n of nodes) {
    const page = pageOf(n);
    pages.set(page, [...(pages.get(page) ?? []), n]);
  }
  const title = template.meta?.title?.trim() || "Diagram";
  const views = new Map([...pages.keys()].map((page) => [page, xmlId(page ? `${names.get(page)!}_inside` : "view")]));
  const others: Record<string, Json> = {};
  const routing = resolveRouting(template.meta?.routing);
  const colour = (name: string, hex: string, alpha?: number) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    tag(name, { r, g, b, a: alpha === undefined || alpha >= 1 ? undefined : Math.round(alpha * 100) });
  };
  const drawn = new Set<string>();

  const view = (page: string, list: DiagramNode[]) => {
    const owner = page ? byId.get(page)! : undefined;
    const from = owner ? absolutePosition(owner, byId) : { x: 0, y: 0 };
    const at = new Map(list.map((n) => {
      const { x, y } = absolutePosition(n, byId);
      return [n.id, { x: x - from.x, y: y - from.y, w: n.w, h: n.h }];
    }));
    const routes = edges.flatMap((edge) => {
      const [s, t] = [at.get(edge.source), at.get(edge.target)];
      if (!s || !t) return [];
      const [a, b] = [byId.get(edge.source)!, byId.get(edge.target)!];
      const bends = edge.points?.map(([x, y]): [number, number] => [x - from.x, y - from.y]);
      const geo = edgeGeometryFor(edge.routing ?? routing, { x: s.x, y: s.y, width: s.w, height: s.h }, { x: t.x, y: t.y, width: t.w, height: t.h }, 0.5, {
        ...(edge.start ? { start: edge.start } : {}),
        ...(edge.end ? { end: edge.end } : {}),
        ...(bends ? { points: bends } : {}),
        ...(KIND_SHAPES[a.kind] ? { startShape: KIND_SHAPES[a.kind]! } : {}),
        ...(KIND_SHAPES[b.kind] ? { endShape: KIND_SHAPES[b.kind]! } : {}),
      });
      // The corners its rounded bends go round.
      const turns = bends ?? [...geo.path.matchAll(/Q\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
      const [p, q] = [geo.at(0), geo.at(1)];
      return [{ edge, points: [[p.x, p.y], ...turns, [q.x, q.y]] as Array<[number, number]> }];
    });
    // The file's corner is 0,0, and nothing stands left of it or above.
    const xs = [...[...at.values()].map((r) => r.x), ...routes.flatMap((r) => r.points.map(([x]) => x))];
    const ys = [...[...at.values()].map((r) => r.y), ...routes.flatMap((r) => r.points.map(([, y]) => y))];
    const [dx, dy] = [Math.max(0, -Math.floor(Math.min(0, ...xs))), Math.max(0, -Math.floor(Math.min(0, ...ys)))];
    const places = new Map(list.map((n) => [n.id, xmlId(`${names.get(n.id)!}_drawn`)]));

    const node = (n: DiagramNode) => {
      const r = at.get(n.id)!;
      const remark = isArchimateNote(n.kind);
      const id = remark ? names.get(n.id)! : places.get(n.id)!;
      if (remark) others[id] = keptNode(n);
      const place = { identifier: id, x: Math.max(0, Math.round(r.x + dx)), y: Math.max(0, Math.round(r.y + dy)), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) };
      tag("node", { ...place, "xsi:type": remark ? "Label" : "Element", ...(remark ? {} : { elementRef: names.get(n.id)! }) }, () => {
        if (remark) tag("label", {}, n.label);
        const [fill, line] = [plainHex(n.fillColor), plainHex(n.color)];
        if (fill || line) {
          tag("style", {}, () => {
            if (line) colour("lineColor", line);
            if (fill) colour("fillColor", fill, n.opacity);
          });
        }
        if (views.has(n.id)) tag("viewRef", { ref: views.get(n.id)! });
        for (const c of list) if (c.parentId === n.id) node(c);
      });
    };
    for (const n of list) if (!list.some((p) => p.id === n.parentId)) node(n);
    const spot = (id: string) => (isArchimateNote(byId.get(id)!.kind) ? names.get(id)! : places.get(id)!);
    for (const { edge, points } of routes) {
      drawn.add(edge.id);
      const remark = !relations.includes(edge);
      const id = remark ? lineNames.get(edge.id)! : xmlId(`${lineNames.get(edge.id)!}_drawn`);
      if (remark) others[id] = { ...(edge.label ? { label: edge.label } : {}), ...keptEdge(edge) };
      const where = ([x, y]: [number, number]) => ({ x: Math.max(0, Math.round(x + dx)), y: Math.max(0, Math.round(y + dy)) });
      tag("connection", { identifier: id, "xsi:type": remark ? "Line" : "Relationship", ...(remark ? {} : { relationshipRef: lineNames.get(edge.id)! }), source: spot(edge.source), target: spot(edge.target) }, () => {
        if (remark && edge.label) tag("label", {}, edge.label);
        tag("sourceAttachment", where(points[0]!));
        for (const p of points.slice(1, -1)) tag("bendpoint", where(p));
        tag("targetAttachment", where(points[points.length - 1]!));
      });
    }
  };
  const writeViews = () => {
    const bodies = new Map<string, string[]>();
    // Drawn first, written after: the top view's own property says what stands in every one.
    for (const [page, list] of pages) {
      const from = out.length;
      depth += 3;
      view(page, list);
      depth -= 3;
      bodies.set(page, out.splice(from));
    }
    const { title: _title, description, ...meta } = (template.meta ?? {}) as Json;
    const document: Json = {
      version: 1,
      ...(some(meta) ? { meta } : {}),
      ...(template.settings && some(template.settings) ? { settings: template.settings } : {}),
      ...Object.fromEntries((["zones", "paths", "analyses", "lineage", "events"] as const).flatMap((key) => (template[key]?.length ? [[key, template[key]]] : []))),
      ...(some(others) ? { others } : {}),
    };
    tag("views", {}, () => {
      tag("diagrams", {}, () => {
        for (const page of pages.keys()) {
          const owner = page ? byId.get(page)! : undefined;
          tag("view", { identifier: views.get(page)!, "xsi:type": "Diagram" }, () => {
            tag("name", {}, owner ? owner.label || owner.id : title);
            if (!owner && typeof description === "string" && description.trim()) tag("documentation", {}, description.trim());
            if (!owner) properties([[KEPT, JSON.stringify(document)]]);
            out.push(...bodies.get(page)!);
          });
        }
      });
    });
  };

  const part = (write: () => void) => {
    const from = out.length;
    write();
    return out.splice(from);
  };
  const elementsPart = elements.length ? part(() => tag("elements", {}, writeElements)) : [];
  const relationsPart = relations.length || nested.length ? part(() => tag("relationships", {}, writeRelations)) : [];
  const viewsPart = part(writeViews);
  const definitionsPart = part(() =>
    tag("propertyDefinitions", {}, () => {
      for (const { id, name, type } of definitions.values()) tag("propertyDefinition", { identifier: id, type }, () => tag("name", {}, name));
    }),
  );

  // ── What to say of it ──
  const strange = elements.filter((n) => !types.get(n.id)!.own);
  if (strange.length) notes.push(`Not ArchiMate's own, and written as the nearest element: ${few(strange.map((n) => `${n.label || n.id} (${inWords(typeOf(n))})`))}`);
  const layered = elements.filter((n) => types.get(n.id)!.own && n.kind !== "group" && !isJunction(n.kind) && ARCHIMATE_KINDS[typeOf(n)] !== (cardKindOf(n.kind) ?? n.kind));
  if (layered.length) notes.push(`The file has ArchiMate 3's layers, so each of these is in one: ${few(layered.map((n) => `${n.label || n.id} (${inWords(typeOf(n))})`))}`);
  const loose = relations.filter((e) => !relationOf(e));
  if (loose.length) notes.push(`${loose.length === 1 ? "A line names" : `${loose.length} lines name`} no ArchiMate relationship, and ${loose.length === 1 ? "is" : "are"} written as ${loose.length === 1 ? "an association" : "associations"}`);
  const across = relations.filter((e) => !drawn.has(e.id));
  if (across.length) notes.push(`${across.length === 1 ? "A line runs" : `${across.length} lines run`} between levels: ${across.length === 1 ? "it is" : "they are"} in the model, and in none of its views`);
  if (template.zones?.length) notes.push("Its zones aren't drawn in the file: they come back when this reads it");

  return {
    xml: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<model xmlns="${ARCHIMATE_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${ARCHIMATE_NAMESPACE} ${ARCHIMATE_SCHEMA}" identifier="${xmlId("model")}">`,
      `  <name>${asText(title)}</name>`,
      ...elementsPart,
      ...relationsPart,
      ...definitionsPart,
      ...viewsPart,
      "</model>",
      "",
    ].join("\n"),
    notes,
  };
}

export const renderTemplateToArchimate = (template: DiagramTemplate, containerKinds?: readonly string[]): string => writeArchimate(template, containerKinds ? { containerKinds } : {}).xml;
