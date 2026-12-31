/**
 * export/bpmn-xml.ts — a process as a BPMN 2.0 file, with its drawing, for the
 * tools that model processes and the engines that run them.
 *
 * What BPMN has a word for is written in its words. The rest is a task or an
 * association that carries, in this package's own namespace, what it was: other
 * tools pass over that, and reading the file here gives the same diagram back.
 */
import { BPMN_NAMESPACES, EVENTS, EVENT_ICONS, GATEWAYS, POOL_STRIP, TASK_ICONS } from "../bpmn-elements";
import { edgeGeometryFor } from "../geometry";
import { cardKindOf } from "../open-frames";
import { absolutePosition, KIND_SHAPES, resolveRouting, validateTemplate, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "../schema";
import { escapeXml } from "../xml-text";
import { keptOfDocument, some, unusual, unusualLine, type Json } from "./kept";

const flip = (table: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(table).map(([element, ours]) => [ours, element]));
const TASK_OF = flip(TASK_ICONS);
const EVENT_OF = flip(EVENT_ICONS);
const GATEWAY_OF: Readonly<Record<string, string>> = { ...flip(GATEWAYS), decision: "exclusiveGateway" };
/** An event's element by its kind. A plain process's own marks are the same events. */
const EVENT_ELEMENT: Readonly<Record<string, string>> = { "bpmn-start": "startEvent", "bpmn-catch": "intermediateCatchEvent", "bpmn-throw": "intermediateThrowEvent", "bpmn-end": "endEvent", "bpmn-terminate": "endEvent", start: "startEvent", end: "endEvent", event: "intermediateCatchEvent", delay: "intermediateCatchEvent" };
const DATA_ELEMENT: Readonly<Record<string, string>> = { "bpmn-data": "dataObjectReference", document: "dataObjectReference", "bpmn-store": "dataStoreReference", database: "dataStoreReference" };
/** What reads back as the same kind without being told. */
const SAYS_ITSELF: ReadonlySet<string> = new Set(["group", "lane", "bpmn-task", "bpmn-subprocess", "bpmn-subprocess-frame", "bpmn-call", ...Object.values(EVENTS), "bpmn-terminate", ...Object.values(GATEWAYS), "bpmn-data", "bpmn-store", "bpmn-annotation"]);
/** The marks an activity has an element or an attribute for, in the order they are read. */
const MARKS_SAID = ["loop", "sequential", "parallel", "ad-hoc", "compensation"] as const;

const isNote = (n: DiagramNode) => n.kind === "bpmn-annotation" || n.kind === "uml-note";
const isData = (n: DiagramNode) => !!DATA_ELEMENT[n.kind];
const isActivity = (n: DiagramNode) => !isNote(n) && !isData(n) && !EVENT_ELEMENT[n.kind] && !GATEWAY_OF[n.kind] && n.kind !== "group" && n.kind !== "lane";

/** The element for a time an engine can read: how long, how often, or when. Words are for people, and documentation. */
const timeElement = (words: string): string | undefined => (/^R\d*\/|^(?:\S+\s+){4,6}\S+$/.test(words) && /^R|^[\d*/,\-\s?LW#A-Z]+$/.test(words) ? "timeCycle" : /^P(?=\d|T)[\dYMWDTHS.]+$/.test(words) ? "timeDuration" : /^\d{4}-\d\d-\d\dT/.test(words) ? "timeDate" : undefined);

/** A document as BPMN 2.0 XML. */
export function renderTemplateToBpmn(template: DiagramTemplate): string {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const kids = new Map<string | null, DiagramNode[]>();
  for (const n of template.nodes) {
    const parent = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    kids.set(parent, [...(kids.get(parent) ?? []), n]);
  }
  const under = (id: string | null) => kids.get(id) ?? [];

  // XML ids start with a letter and have no spaces.
  const taken = new Set<string>();
  const xmlId = (wanted: string) => {
    const base = wanted.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^(?![\p{L}_])/u, "_");
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    taken.add(id);
    return id;
  };
  const names = new Map(template.nodes.map((n) => [n.id, xmlId(n.id)]));
  const flowNames = new Map(template.edges.map((e) => [e.id, xmlId(e.id)]));
  const attr = (list: Record<string, string | undefined>) =>
    Object.entries(list)
      .map(([k, v]) => (v === undefined ? "" : ` ${k}="${escapeXml(v)}"`))
      .join("");

  /** The pool a box is in: the group at the top of all it is in. */
  const poolOf = (n: DiagramNode): DiagramNode | undefined => {
    let at: DiagramNode | undefined = n;
    const seen = new Set<string>();
    while (at?.parentId && byId.has(at.parentId) && !seen.has(at.id)) {
      seen.add(at.id);
      at = byId.get(at.parentId);
    }
    return at && at.kind === "group" ? at : undefined;
  };
  const steps = (n: DiagramNode) => n.kind !== "group" && n.kind !== "lane" && !isNote(n) && !isData(n);
  const roots = under(null);
  const holdsSteps = (id: string): boolean => under(id).some((n) => steps(n) || ((n.kind === "group" || n.kind === "lane") && holdsSteps(n.id)));
  // Groups at the top are pools when something passes between them, or one has lanes: otherwise they are only drawn round things.
  const topGroups = roots.filter((n) => n.kind === "group");
  const messages = template.edges.some((e) => e.relation === "bpmn-message");
  const pooled = topGroups.length > 0 && (messages || topGroups.some((g) => under(g.id).some((c) => c.kind === "lane")) || !roots.some((n) => steps(n)));
  const pools = pooled ? topGroups : [];
  const isPool = (n: DiagramNode) => pools.includes(n);

  /** The process, or the subprocess, each box is written in. */
  const scopeOf = (n: DiagramNode): string => {
    let at = n.parentId ? byId.get(n.parentId) : undefined;
    const seen = new Set([n.id]);
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      if (isPool(at) || (at.kind !== "group" && at.kind !== "lane")) return at.id;
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return "";
  };
  const scopes = new Map(template.nodes.map((n) => [n.id, scopeOf(n)]));

  interface Line {
    edge: DiagramEdge;
    as: "sequenceFlow" | "messageFlow" | "association" | "in" | "out";
    scope: string;
  }
  const lines: Line[] = template.edges.flatMap((edge): Line[] => {
    const [a, b] = [byId.get(edge.source), byId.get(edge.target)];
    if (!a || !b) return [];
    const scope = isPool(a) ? "" : scopes.get(a.id)!;
    const across = pooled && (isPool(a) || isPool(b) || poolOf(a) !== poolOf(b));
    if (isNote(a) || isNote(b) || edge.relation === "bpmn-association") return [{ edge, as: "association", scope: across ? "" : scope }];
    // Only an activity says what it reads and makes; to a gateway or an event the line is a remark.
    if (isData(a) || isData(b)) return [{ edge, as: isData(a) && isActivity(b) ? "in" : isData(b) && isActivity(a) ? "out" : "association", scope }];
    if (across) return [{ edge, as: "messageFlow", scope: "" }];
    // An order of work holds within one process: a line out of a subprocess, or to a frame, is a remark.
    const flows = scopes.get(a.id) === scopes.get(b.id) && a.kind !== "group" && b.kind !== "group" && a.kind !== "lane" && b.kind !== "lane";
    return [{ edge, as: flows ? "sequenceFlow" : "association", scope }];
  });

  // ── What each reads back as from the file's own words: what differs from that is kept beside them ──
  const relationRead = ({ edge, as }: Line): string | undefined => {
    if (as === "messageFlow") return "bpmn-message";
    if (as === "in" || as === "out") return "bpmn-data-flow";
    const from = byId.get(edge.source)!;
    if (as === "association") return from.kind === "bpmn-annotation" || byId.get(edge.target)!.kind === "bpmn-annotation" || wayOf(edge) !== "One" ? "bpmn-association" : "bpmn-data-flow";
    if (edge.relation === "bpmn-default" && !EVENT_ELEMENT[from.kind] && firstDefault(from) === edge) return "bpmn-default";
    return edge.relation === "bpmn-conditional" && /^bpmn-(?:task|subprocess|call)/.test(from.kind) ? "bpmn-conditional" : undefined;
  };
  const wayOf = (edge: DiagramEdge) => ((edge.relation === "bpmn-association" && edge.direction !== "both") || edge.direction === "none" ? undefined : edge.direction === "both" ? "Both" : "One");
  const firstDefault = (n: DiagramNode) => lines.find((l) => l.as === "sequenceFlow" && l.edge.source === n.id && l.edge.relation === "bpmn-default")?.edge;
  const marksRead = (n: DiagramNode): string[] => {
    const marks = new Set(n.markers ?? []);
    if (EVENT_ELEMENT[n.kind]) return marks.has("non-interrupting") ? ["non-interrupting"] : [];
    if (!isActivity(n)) return [];
    // A task does one of these over and over, and only a subprocess is in no order.
    const loop = MARKS_SAID.slice(0, 3).find((m) => marks.has(m) && !(m === "sequential" && marks.has("parallel")));
    return MARKS_SAID.filter((m) => marks.has(m) && (m === loop || m === "compensation" || (m === "ad-hoc" && isSub(n))));
  };
  const isSub = (n: DiagramNode) => n.kind === "bpmn-subprocess" || cardKindOf(n.kind) === "bpmn-subprocess" || n.kind === "subprocess" || under(n.id).length > 0;
  const plainHex = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : undefined);
  const usual = validateTemplate({
    version: 1,
    nodes: template.nodes.map((n) => {
      const { id, label, kind, parentId, x, y, w, h, description, icon, wrap, fontSize, attached } = n;
      const marks = marksRead(n);
      const coloured = n.kind !== "group" || isPool(n);
      return { id, label, kind, parentId, x, y, w, h, description, ...(icon === "none" || kind === "bpmn-terminate" || !(EVENT_ELEMENT[kind] || isActivity(n)) ? {} : { icon }), wrap, fontSize, attached, ...(marks.length ? { markers: marks } : {}), ...(coloured && plainHex(n.fillColor) ? { fillColor: plainHex(n.fillColor) } : {}), ...(coloured && plainHex(n.color) ? { color: plainHex(n.color) } : {}) };
    }),
    edges: lines.map((l) => ({ id: l.edge.id, source: l.edge.source, target: l.edge.target, label: l.edge.label, relation: l.edge.relation, ...(l.as === "association" && l.edge.direction === "both" ? { direction: "both" } : {}) })),
  } as unknown as DiagramTemplate);
  const usualNode = new Map(usual.nodes.map((n) => [n.id, n]));
  const usualEdge = new Map(usual.edges.map((e) => [e.id, e]));
  const besides = (what: Json): Record<string, string> => (some(what) ? { "bd:kept": JSON.stringify(what) } : {});
  const keptEdge = (e: DiagramEdge): Json => {
    const rest = unusualLine(e, usualEdge.get(e.id));
    // Where a line meets its box is the drawing's, unless a person put it there.
    for (const end of ["start", "end"] as const) if (e[end]?.auto) delete rest[end];
    return rest;
  };

  const doc = (n: { description?: string }) => (n.description?.trim() ? [`<bpmn:documentation>${escapeXml(n.description.trim())}</bpmn:documentation>`] : []);
  const out: string[] = [];
  const write = (depth: number, name: string, attrs: Record<string, string | undefined>, inner: string[]) => {
    const pad = "  ".repeat(depth);
    if (!inner.length) out.push(`${pad}<bpmn:${name}${attr(attrs)} />`);
    else out.push(`${pad}<bpmn:${name}${attr(attrs)}>`, ...inner.map((l) => `${pad}  ${l}`), `${pad}</bpmn:${name}>`);
  };
  const same = (n: DiagramNode): Record<string, string | undefined> => ({
    ...(names.get(n.id) !== n.id ? { "bd:id": n.id } : {}),
    ...(SAYS_ITSELF.has(n.kind) ? {} : { "bd:kind": n.kind }),
    // How its words are set decides the room it takes.
    ...(n.wrap ? { "bd:wrap": "true" } : {}),
    ...(n.fontSize && n.fontSize !== 13 ? { "bd:fontSize": String(n.fontSize) } : {}),
    ...besides(unusual(n, usualNode.get(n.id) ?? {})),
  });

  const flowNodes = (list: DiagramNode[]): DiagramNode[] => list.flatMap((n) => ((n.kind === "group" && !isPool(n)) || n.kind === "lane" ? flowNodes(under(n.id)) : [n]));
  const visualGroups = (list: DiagramNode[]): DiagramNode[] => list.flatMap((n) => (n.kind === "lane" ? visualGroups(under(n.id)) : n.kind === "group" && !isPool(n) ? [n, ...visualGroups(under(n.id))] : []));

  const laneSet = (lanes: DiagramNode[], depth: number, id: string, name = "laneSet") => {
    const pad = "  ".repeat(depth);
    out.push(`${pad}<bpmn:${name} id="${xmlId(`${id}_lanes`)}">`);
    for (const lane of lanes) {
      out.push(`${pad}  <bpmn:lane${attr({ id: names.get(lane.id)!, name: lane.label || undefined, ...same(lane) })}>`);
      out.push(...doc(lane).map((l) => `${pad}    ${l}`));
      for (const n of flowNodes(under(lane.id))) if (steps(n)) out.push(`${pad}    <bpmn:flowNodeRef>${escapeXml(names.get(n.id)!)}</bpmn:flowNodeRef>`);
      const inner = under(lane.id).filter((n) => n.kind === "lane");
      if (inner.length) laneSet(inner, depth + 2, lane.id, "childLaneSet");
      out.push(`${pad}  </bpmn:lane>`);
    }
    out.push(`${pad}</bpmn:${name}>`);
  };

  /** All that stands in a process or a subprocess. */
  const scope = (list: DiagramNode[], scopeId: string, depth: number, remarks = true) => {
    const lanes = list.filter((n) => n.kind === "lane");
    if (lanes.length) laneSet(lanes, depth, scopeId || "process");
    for (const n of flowNodes(list)) element(n, depth);
    for (const { edge, as } of lines.filter((l) => l.scope === scopeId && l.as === "sequenceFlow")) {
      const taken = edge.relation === "bpmn-conditional";
      write(depth, "sequenceFlow", { id: flowNames.get(edge.id)!, name: edge.label || undefined, sourceRef: names.get(edge.source)!, targetRef: names.get(edge.target)!, ...relationOf(edge, as) }, [
        ...doc({ ...(edge.tech ? { description: edge.tech } : {}) }),
        ...(taken ? [`<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${escapeXml(edge.label)}</bpmn:conditionExpression>`] : []),
      ]);
    }
    if (remarks) artifacts(list, scopeId, depth);
  };
  const relationOf = (edge: DiagramEdge, as: Line["as"]): Record<string, string | undefined> => ({
    ...(flowNames.get(edge.id) !== edge.id ? { "bd:id": edge.id } : {}),
    ...(edge.relation !== relationRead({ edge, as, scope: "" }) ? { "bd:relation": edge.relation ?? "" } : {}),
    // Where it turns is only its own when somebody bent it there.
    "bd:bends": edge.points?.length ? "own" : "auto",
    ...besides(keptEdge(edge)),
  });
  const artifacts = (list: DiagramNode[], scopeId: string, depth: number) => {
    for (const n of flowNodes(list)) {
      if (!isNote(n)) continue;
      write(depth, "textAnnotation", { id: names.get(n.id)!, ...same(n) }, [...doc(n), `<bpmn:text>${escapeXml(n.label)}</bpmn:text>`]);
    }
    for (const g of visualGroups(list)) write(depth, "group", { id: names.get(g.id)!, categoryValueRef: `${names.get(g.id)!}_name`, ...same(g) }, doc(g));
    for (const { edge } of lines.filter((l) => l.scope === scopeId && l.as === "association")) {
      write(depth, "association", { id: flowNames.get(edge.id)!, sourceRef: names.get(edge.source)!, targetRef: names.get(edge.target)!, associationDirection: wayOf(edge), ...(edge.label ? { "bd:label": edge.label } : {}), ...relationOf(edge, "association") }, []);
    }
  };

  const element = (n: DiagramNode, depth: number) => {
    if (isNote(n)) return;
    const id = names.get(n.id)!;
    const base = { id, name: n.label || undefined };
    const marks = new Set(n.markers ?? []);
    const mine = lines.filter((l) => (l.edge.source === n.id || l.edge.target === n.id) && l.as === "sequenceFlow");
    const ways = [
      ...mine.filter((l) => l.edge.target === n.id).map((l) => `<bpmn:incoming>${escapeXml(flowNames.get(l.edge.id)!)}</bpmn:incoming>`),
      ...mine.filter((l) => l.edge.source === n.id).map((l) => `<bpmn:outgoing>${escapeXml(flowNames.get(l.edge.id)!)}</bpmn:outgoing>`),
    ];
    const first = firstDefault(n);
    const fallback = first ? { default: flowNames.get(first.id)! } : {};

    if (EVENT_ELEMENT[n.kind]) {
      const edgeOf = n.attached && byId.has(n.attached.to);
      const definition = n.kind === "bpmn-terminate" ? "terminateEventDefinition" : EVENT_OF[n.icon as string];
      const time = definition === "timerEventDefinition" ? timeElement(n.description?.trim() ?? "") : undefined;
      const said = time ? `<bpmn:${definition} id="${xmlId(`${id}_when`)}"><bpmn:${time} xsi:type="bpmn:tFormalExpression">${escapeXml(n.description!.trim())}</bpmn:${time}></bpmn:${definition}>` : definition ? `<bpmn:${definition} id="${xmlId(`${id}_when`)}" />` : "";
      const more = n.icon === "multiple" ? [`<bpmn:messageEventDefinition id="${xmlId(`${id}_when`)}" />`, `<bpmn:signalEventDefinition id="${xmlId(`${id}_or`)}" />`] : said ? [said] : [];
      const strange = n.icon && n.icon !== "none" && !definition && n.icon !== "multiple" ? { "bd:icon": n.icon as string } : {};
      const name = edgeOf ? "boundaryEvent" : EVENT_ELEMENT[n.kind]!;
      write(depth, name, { ...base, ...(edgeOf ? { attachedToRef: names.get(n.attached!.to)! } : {}), ...(marks.has("non-interrupting") ? (name === "startEvent" ? { isInterrupting: "false" } : { cancelActivity: "false" }) : {}), ...same(n), ...strange }, [...(time ? [] : doc(n)), ...ways, ...more]);
      return;
    }
    if (GATEWAY_OF[n.kind]) {
      write(depth, GATEWAY_OF[n.kind]!, { ...base, ...fallback, ...same(n) }, [...doc(n), ...ways]);
      return;
    }
    if (isData(n)) {
      const state = /^([\s\S]*?)\s*\[([^\]]+)\]$/.exec(n.label);
      const object = xmlId(`${id}_data`);
      if (DATA_ELEMENT[n.kind] === "dataStoreReference") write(depth, "dataStoreReference", { ...base, dataStoreRef: undefined, ...same(n) }, doc(n));
      else {
        write(depth, "dataObjectReference", { id, name: (state ? state[1] : n.label) || undefined, dataObjectRef: object, ...same(n) }, [...doc(n), ...(state ? [`<bpmn:dataState name="${escapeXml(state[2]!)}" />`] : [])]);
        write(depth, "dataObject", { id: object }, []);
      }
      return;
    }
    const inside = under(n.id);
    const sub = isSub(n);
    const name = sub ? (marks.has("ad-hoc") ? "adHocSubProcess" : n.tags?.includes("transaction") ? "transaction" : "subProcess") : n.kind === "bpmn-call" ? "callActivity" : (TASK_OF[n.icon as string] ?? "task");
    const strange = n.icon && n.icon !== "none" && (sub || !TASK_OF[n.icon as string] || n.kind === "bpmn-call") ? { "bd:icon": n.icon as string } : {};
    const reads = lines.filter((l) => l.as === "in" && l.edge.target === n.id);
    const makes = lines.filter((l) => l.as === "out" && l.edge.source === n.id);
    const joins = ({ edge, as }: Line) => ({ id: flowNames.get(edge.id)!, "bd:label": edge.label || undefined, ...relationOf(edge, as) });
    const property = reads.length ? xmlId(`${id}_in`) : "";
    const loop = marks.has("loop") ? ["<bpmn:standardLoopCharacteristics />"] : marks.has("parallel") ? ["<bpmn:multiInstanceLoopCharacteristics />"] : marks.has("sequential") ? ['<bpmn:multiInstanceLoopCharacteristics isSequential="true" />'] : [];
    const attrs = { ...base, ...(marks.has("compensation") ? { isForCompensation: "true" } : {}), ...(n.tags?.includes("event subprocess") && sub ? { triggeredByEvent: "true" } : {}), ...fallback, ...same(n), ...strange };
    const head = [
      ...doc(n),
      ...ways,
      // The schema asks for what is read to go somewhere in the task: other tools write this same stand-in.
      ...(property ? [`<bpmn:property id="${property}" name="__targetRef_placeholder" />`] : []),
      ...reads.map((l) => `<bpmn:dataInputAssociation${attr(joins(l))}><bpmn:sourceRef>${escapeXml(names.get(l.edge.source)!)}</bpmn:sourceRef><bpmn:targetRef>${property}</bpmn:targetRef></bpmn:dataInputAssociation>`),
      ...makes.map((l) => `<bpmn:dataOutputAssociation${attr(joins(l))}><bpmn:targetRef>${escapeXml(names.get(l.edge.target)!)}</bpmn:targetRef></bpmn:dataOutputAssociation>`),
      ...loop,
    ];
    if (!sub || !inside.length) {
      write(depth, name, attrs, head);
      return;
    }
    const pad = "  ".repeat(depth);
    out.push(`${pad}<bpmn:${name}${attr(attrs)}>`, ...head.map((l) => `${pad}  ${l}`));
    scope(inside, n.id, depth + 1);
    out.push(`${pad}</bpmn:${name}>`);
  };

  // ── The semantics ──
  const title = template.meta?.title?.trim();
  const document = keptOfDocument(template);
  if (template.meta?.description) document.meta = { ...(document.meta as Json | undefined), description: template.meta.description };
  const groups = visualGroups(roots).concat(pools.flatMap((p) => visualGroups(under(p.id))), template.nodes.filter((n) => n.kind !== "group" && n.kind !== "lane").flatMap((n) => visualGroups(under(n.id))));
  const planes: Array<{ of: string; shows: DiagramNode[] }> = [];
  const processIds = new Map<string, string>();
  if (pooled) {
    const collaboration = xmlId("Collaboration");
    const outside = roots.filter((n) => !isPool(n));
    out.push(`  <bpmn:collaboration${attr({ id: collaboration, name: title })}>`);
    for (const p of pools) {
      const empty = !under(p.id).length;
      if (!empty) processIds.set(p.id, xmlId(`Process_${names.get(p.id)!}`));
      write(2, "participant", { id: names.get(p.id)!, name: p.label || undefined, ...(empty ? {} : { processRef: processIds.get(p.id)! }), ...same(p) }, doc(p));
    }
    const strays = outside.filter((n) => !isNote(n));
    if (strays.length) processIds.set("", xmlId("Process_outside"));
    for (const { edge } of lines.filter((l) => l.as === "messageFlow")) write(2, "messageFlow", { id: flowNames.get(edge.id)!, name: edge.label || undefined, sourceRef: names.get(edge.source)!, targetRef: names.get(edge.target)!, ...relationOf(edge, "messageFlow") }, []);
    artifacts(outside, "", 2);
    out.push("  </bpmn:collaboration>");
    for (const p of pools) {
      if (!processIds.has(p.id)) continue;
      out.push(`  <bpmn:process${attr({ id: processIds.get(p.id)!, isExecutable: "false" })}>`);
      scope(under(p.id), p.id, 2);
      out.push("  </bpmn:process>");
    }
    if (strays.length) {
      out.push(`  <bpmn:process${attr({ id: processIds.get("")!, isExecutable: "false", "bd:outside": "true" })}>`);
      // What is said of them, and across the pools, is in the collaboration.
      scope(strays, "", 2, false);
      out.push("  </bpmn:process>");
    }
    planes.push({ of: collaboration, shows: [] });
  } else {
    const process = xmlId("Process");
    out.push(`  <bpmn:process${attr({ id: process, name: title, isExecutable: "false" })}>`);
    scope(roots, "", 2);
    out.push("  </bpmn:process>");
    planes.push({ of: process, shows: [] });
  }
  const categories = groups.map((g) => `  <bpmn:category id="${xmlId(`${names.get(g.id)!}_category`)}"><bpmn:categoryValue id="${names.get(g.id)!}_name" value="${escapeXml(g.label)}" /></bpmn:category>`);

  // ── The drawing: the top level, and a page for the inside of each closed box ──
  const pageOf = (n: DiagramNode): string => {
    let at = n.parentId ? byId.get(n.parentId) : undefined;
    const seen = new Set([n.id]);
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      if (at.kind !== "group" && at.kind !== "lane" && !cardKindOf(at.kind)) return at.id;
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return "";
  };
  const pages = new Map<string, DiagramNode[]>([["", []]]);
  for (const n of template.nodes) pages.set(pageOf(n), [...(pages.get(pageOf(n)) ?? []), n]);
  const at = (n: DiagramNode) => ({ ...absolutePosition(n, byId), w: n.w ?? 0, h: n.h ?? 0 });
  const routing = resolveRouting(template.meta?.routing);
  const cut = (v: number) => String(Math.round(v * 10) / 10);
  const drawn: string[] = [];
  for (const [page, list] of pages) {
    const plane = page ? names.get(page)! : planes[0]!.of;
    drawn.push(`  <bpmndi:BPMNDiagram id="${xmlId(`${plane}_diagram`)}">`, `    <bpmndi:BPMNPlane id="${xmlId(`${plane}_plane`)}" bpmnElement="${escapeXml(plane)}">`);
    const shown = new Set(list.map((n) => n.id));
    // Frames first, the outer before the inner: a drawing is painted in the order it is written.
    const depthOf = (n: DiagramNode): number => (n.parentId && shown.has(n.parentId) ? 1 + depthOf(byId.get(n.parentId)!) : 0);
    for (const n of [...list].sort((a, b) => depthOf(a) - depthOf(b) || Number(!!a.attached) - Number(!!b.attached))) {
      let r = at(n);
      const lanes = isPool(n) ? under(n.id).filter((c) => c.kind === "lane").map(at) : [];
      if (lanes.length) {
        // A pool is as wide as its lanes and the strip with its name at their left.
        const [x, y] = [Math.min(...lanes.map((l) => l.x)), Math.min(...lanes.map((l) => l.y))];
        r = { x: x - POOL_STRIP, y, w: Math.max(...lanes.map((l) => l.x + l.w)) - x + POOL_STRIP, h: Math.max(...lanes.map((l) => l.y + l.h)) - y };
      } else if (isPool(n)) r = { ...r, x: r.x - POOL_STRIP, w: r.w + POOL_STRIP };
      const more = {
        ...(isPool(n) || n.kind === "lane" ? { isHorizontal: "true" } : {}),
        ...(n.kind === "exclusive" || n.kind === "decision" ? { isMarkerVisible: n.kind === "exclusive" ? "true" : "false" } : {}),
        ...(cardKindOf(n.kind) ? { isExpanded: "true" } : n.kind === "bpmn-subprocess" || n.kind === "subprocess" || under(n.id).length ? (n.kind === "group" || n.kind === "lane" ? {} : { isExpanded: "false" }) : {}),
        ...(n.fillColor ? { "color:background-color": n.fillColor } : {}),
        ...(n.color ? { "color:border-color": n.color } : {}),
      };
      drawn.push(`      <bpmndi:BPMNShape id="${xmlId(`${names.get(n.id)!}_di`)}" bpmnElement="${escapeXml(names.get(n.id)!)}"${attr(more)}>`, `        <dc:Bounds x="${cut(r.x)}" y="${cut(r.y)}" width="${cut(r.w)}" height="${cut(r.h)}" />`, "      </bpmndi:BPMNShape>");
    }
    for (const { edge } of lines) {
      if (!shown.has(edge.source) || !shown.has(edge.target)) continue;
      const [a, b] = [byId.get(edge.source)!, byId.get(edge.target)!];
      const [s, t] = [at(a), at(b)];
      const geo = edgeGeometryFor(edge.routing ?? routing, { x: s.x, y: s.y, width: s.w, height: s.h }, { x: t.x, y: t.y, width: t.w, height: t.h }, 0.5, {
        ...(edge.start ? { start: edge.start } : {}),
        ...(edge.end ? { end: edge.end } : {}),
        ...(edge.points ? { points: edge.points } : {}),
        ...(KIND_SHAPES[a.kind] ? { startShape: KIND_SHAPES[a.kind]! } : {}),
        ...(KIND_SHAPES[b.kind] ? { endShape: KIND_SHAPES[b.kind]! } : {}),
      });
      const middle = (edge.points as Array<[number, number]> | undefined)?.map(([x, y]) => ({ x, y })) ?? turnsOf(geo.path);
      const points = [geo.at(0), ...middle, geo.at(1)];
      drawn.push(`      <bpmndi:BPMNEdge id="${xmlId(`${flowNames.get(edge.id)!}_di`)}" bpmnElement="${escapeXml(flowNames.get(edge.id)!)}">`, ...points.map((p) => `        <di:waypoint x="${cut(p.x)}" y="${cut(p.y)}" />`), "      </bpmndi:BPMNEdge>");
    }
    drawn.push("    </bpmndi:BPMNPlane>", "  </bpmndi:BPMNDiagram>");
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<bpmn:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"${Object.entries(BPMN_NAMESPACES).map(([k, v]) => ` xmlns:${k}="${v}"`).join("")} id="Definitions" targetNamespace="urn:better-diagrams:process" exporter="Better Diagrams"${title ? ` name="${escapeXml(title)}"` : ""}${attr(besides(document))}>`,
    ...categories,
    ...out,
    ...drawn,
    "</bpmn:definitions>",
    "",
  ].join("\n");
}

/** Where a drawn path turns: the corners its rounded bends go round. */
function turnsOf(path: string): Array<{ x: number; y: number }> {
  return [...path.matchAll(/Q\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
}
