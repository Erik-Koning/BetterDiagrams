/**
 * import/bpmn-xml.ts — a BPMN 2.0 file, as modelling tools and process engines
 * write it, as a diagram.
 *
 * What an engine needs to run a process (forms, scripts, mappings) stays
 * behind; what the picture says comes in, where the file says it stands. A
 * file without a drawing, or one whose pools stand upright, is left for the
 * layout to place.
 */
import { BPMN_NAMESPACES, DATA, EVENTS, EVENT_ICONS, GATEWAYS, POOL_INSET, POOL_STRIP, TASK_ICONS } from "../bpmn-elements";
import { validateTemplate, type DiagramTemplate } from "../schema";
import { allNamed, parseXml, XmlProblem, type XmlElement } from "../xml-text";
import { counted, Ids, Notes, UnreadableDiagram, type ImportedDiagram } from "./imported";
import { documentKept, readKept } from "../export/kept";
import { lookup } from "../lookup";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Box = Record<string, unknown> & { id: string; kind: string; parentId: string | null };

const child = (el: XmlElement, name: string) => el.children.find((c) => c.name === name);
const own = (el: XmlElement, name: string): string | undefined => el.attrs[`bd:${name}`];
/** What this package kept of a box or a line that BPMN has no word for: never what it is, or where. */
const keptOf = (el: XmlElement): Record<string, unknown> => {
  const { id: _id, kind: _kind, label: _label, parentId: _parent, attached: _on, x: _x, y: _y, w: _w, h: _h, source: _from, target: _to, relation: _is, points: _points, ...kept } = readKept(own(el, "kept")) ?? {};
  return kept;
};
/** "tns:Task_1" names Task_1. */
const ref = (value: string | undefined) => value?.trim().replace(/^[\w.-]+:(?=[\w.-]+$)/, "") ?? "";
const COLOURS = { fillColor: ["color:background-color", "bioc:fill"], color: ["color:border-color", "bioc:stroke"] } as const;

/** The end of a drawn line, as the side of its box and how far along it. */
function endAt(r: Rect, [x, y]: readonly [number, number]): Record<string, unknown> {
  const [across, down] = [(x - r.x) / (r.w || 1), (y - r.y) / (r.h || 1)];
  const sides = [["left", Math.abs(x - r.x), down], ["right", Math.abs(x - r.x - r.w), down], ["top", Math.abs(y - r.y), across], ["bottom", Math.abs(y - r.y - r.h), across]] as const;
  const [side, , t] = sides.reduce((best, s) => (s[1] < best[1] ? s : best));
  const at = Math.round(Math.min(1, Math.max(0, t)) * 10_000) / 10_000;
  return { side, ...(Math.abs(at - 0.5) > 0.02 ? { t: at } : {}), auto: true };
}

/** Read a BPMN 2.0 XML file. */
export function importBpmnXml(source: string, opts: { title?: string } = {}): ImportedDiagram {
  let root: XmlElement;
  try {
    root = parseXml(source);
  } catch (err) {
    if (err instanceof XmlProblem) throw new UnreadableDiagram(err.message, err.line);
    throw err;
  }
  if (root.name !== "definitions") throw new UnreadableDiagram(`this XML starts with <${root.name}>, and a BPMN file with <definitions>`, root.line);

  const notes = new Notes();
  const ids = new Ids();
  /** Written here: everything stands as it did, and is the size it was. */
  const ours = Object.values(root.attrs).includes(BPMN_NAMESPACES.bd);
  /** What a file calls something, as it is called here. */
  const idOf = new Map<string, string>();
  const boxes = new Map<string, Box>();
  const lines: Array<Record<string, unknown> & { id: string; source: string; target: string }> = [];
  const number = (v: string | undefined) => Math.round((Number(v) || 0) * 100) / 100;
  const put = (el: XmlElement, box: Omit<Box, "id">): Box => {
    const id = ids.take(own(el, "id") ?? el.attrs.id ?? el.name);
    if (el.attrs.id) idOf.set(el.attrs.id, id);
    const about = child(el, "documentation")?.text.trim();
    const kept = own(el, "kind");
    const icon = own(el, "icon");
    const made = { ...(about ? { description: about } : {}), ...box, ...(kept ? { kind: kept } : {}), ...(icon ? { icon } : {}), ...(own(el, "wrap") ? { wrap: true } : {}), ...(own(el, "fontSize") ? { fontSize: number(own(el, "fontSize")) } : {}), ...keptOf(el), id } as Box;
    boxes.set(id, made);
    return made;
  };

  // The drawing: where everything stands, each closed subprocess on a page of its own.
  const shapes = new Map<string, Rect & { open: boolean; upright: boolean; attrs: XmlElement["attrs"]; page: number }>();
  const routes = new Map<string, Array<[number, number]>>();
  [...allNamed(root, "BPMNPlane")].forEach((plane, page) => {
    for (const shape of allNamed(plane, "BPMNShape")) {
      const b = child(shape, "Bounds");
      const of = ref(shape.attrs.bpmnElement);
      if (b && of && !shapes.has(of)) shapes.set(of, { x: number(b.attrs.x), y: number(b.attrs.y), w: number(b.attrs.width), h: number(b.attrs.height), open: shape.attrs.isExpanded === "true", upright: shape.attrs.isHorizontal === "false", attrs: shape.attrs, page });
    }
    for (const edge of allNamed(plane, "BPMNEdge")) {
      const points = edge.children.filter((c) => c.name === "waypoint").map((p): [number, number] => [number(p.attrs.x), number(p.attrs.y)]);
      if (points.length > 1) routes.set(ref(edge.attrs.bpmnElement), points);
    }
  });

  const participants = [...allNamed(root, "participant")].filter((p) => p.attrs.id);
  const processes = root.children.filter((c) => c.name === "process");
  const poolOf = new Map<XmlElement, string>();
  for (const p of participants) {
    const pool = put(p, { label: p.attrs.name ?? "", kind: "group", parentId: null });
    const process = processes.find((x) => x.attrs.id === ref(p.attrs.processRef));
    if (process) poolOf.set(process, pool.id);
    const about = process && child(process, "documentation")?.text.trim();
    if (about && !pool.description) pool.description = about;
  }

  const flows: Array<{ el: XmlElement; kind: "flow" | "message" | "association" }> = [];
  const data: Array<{ from: string; to: string; el: XmlElement }> = [];
  const defaults = new Set<string>();
  const attached: Array<{ box: Box; to: string; el: XmlElement }> = [];
  const drawnGroups: Array<{ el: XmlElement; within: string | null }> = [];

  const eventOf = (el: XmlElement): { icon?: string; description?: string; ends: boolean } => {
    const found = el.children.filter((c) => c.name.endsWith("EventDefinition"));
    if (found.some((c) => c.name === "terminateEventDefinition")) return { ends: true };
    if (found.length > 1) return { icon: "multiple", ends: false };
    const [one] = found;
    if (!one) return { ends: false };
    const icon = lookup(EVENT_ICONS, one.name);
    const when = one.children.find((c) => /^(?:time|condition)/.test(c.name))?.text.trim();
    return { ...(icon ? { icon } : {}), ...(when ? { description: when } : {}), ends: false };
  };

  const steps = (el: XmlElement, parentId: string | null) => {
    const lanes = new Map<string, string>();
    const laneSet = (set: XmlElement, within: string | null) => {
      for (const lane of set.children.filter((c) => c.name === "lane")) {
        const inner = child(lane, "childLaneSet");
        // One lane without a name says nothing: the pool does.
        const plain = !lane.attrs.name && set.children.filter((c) => c.name === "lane").length === 1 && !inner;
        const id = plain && within ? within : put(lane, { label: lane.attrs.name ?? "", kind: "lane", parentId: within }).id;
        for (const r of lane.children) if (r.name === "flowNodeRef") lanes.set(ref(r.text), id);
        if (inner) laneSet(inner, id);
      }
    };
    for (const set of el.children) if (set.name === "laneSet") laneSet(set, parentId);
    for (const c of el.children) {
      const at = lanes.get(c.attrs.id ?? "") ?? parentId;
      const label = c.attrs.name ?? "";
      if (c.attrs.default) defaults.add(ref(c.attrs.default));
      for (const [what, reads] of [["dataInputAssociation", true], ["dataOutputAssociation", false]] as const) {
        for (const a of c.children) {
          if (a.name !== what) continue;
          const other = ref(child(a, reads ? "sourceRef" : "targetRef")?.text);
          if (other) data.push({ from: reads ? other : c.attrs.id!, to: reads ? c.attrs.id! : other, el: a });
        }
      }
      if (c.name === "task" || lookup(TASK_ICONS, c.name) || c.name === "callActivity" || c.name === "subProcess" || c.name === "adHocSubProcess" || c.name === "transaction") {
        const inside = c.children.some((x) => x.name === "task" || lookup(TASK_ICONS, x.name) || lookup(EVENTS, x.name) || lookup(GATEWAYS, x.name) || x.name === "callActivity" || /subProcess$/i.test(x.name) || x.name === "transaction");
        const sub = c.name !== "task" && c.name !== "callActivity" && !lookup(TASK_ICONS, c.name);
        const loop = child(c, "multiInstanceLoopCharacteristics");
        const markers = [
          ...(child(c, "standardLoopCharacteristics") ? ["loop"] : []),
          ...(loop ? [loop.attrs.isSequential === "true" ? "sequential" : "parallel"] : []),
          ...(c.name === "adHocSubProcess" ? ["ad-hoc"] : []),
          ...(c.attrs.isForCompensation === "true" ? ["compensation"] : []),
        ];
        // Drawn open where the file draws it so, or draws nothing and has something to show.
        const open = sub && inside && (shapes.get(c.attrs.id ?? "")?.open ?? false);
        const box = put(c, {
          label,
          kind: sub ? (open ? "bpmn-subprocess-frame" : "bpmn-subprocess") : c.name === "callActivity" ? "bpmn-call" : "bpmn-task",
          ...(lookup(TASK_ICONS, c.name) ? { icon: lookup(TASK_ICONS, c.name) } : {}),
          parentId: at,
          ...(markers.length ? { markers } : {}),
        });
        if (c.attrs.triggeredByEvent === "true" && !box.tags) {
          box.tags = ["event subprocess"];
          notes.add("A subprocess that an event starts is an ordinary one here, with a tag that says so", c.line);
        }
        if (c.name === "transaction" && !box.tags) {
          box.tags = ["transaction"];
          notes.add("A transaction is an ordinary subprocess here, with a tag that says so", c.line);
        }
        if (sub) steps(c, box.id);
      } else if (lookup(EVENTS, c.name)) {
        const { ends, ...about } = eventOf(c);
        const free = c.attrs.cancelActivity === "false" || c.attrs.isInterrupting === "false";
        const box = put(c, { ...about, label, kind: ends ? "bpmn-terminate" : lookup(EVENTS, c.name)!, parentId: at, ...(free ? { markers: ["non-interrupting"] } : {}) });
        if (c.name === "boundaryEvent") attached.push({ box, to: ref(c.attrs.attachedToRef), el: c });
      } else if (lookup(GATEWAYS, c.name)) put(c, { label, kind: lookup(GATEWAYS, c.name)!, parentId: at });
      else if (lookup(DATA, c.name)) {
        // A data object is only drawn by the references to it.
        if (c.name === "dataObject" && el.children.some((x) => x.name === "dataObjectReference" && ref(x.attrs.dataObjectRef) === c.attrs.id)) continue;
        const state = child(c, "dataState")?.attrs.name;
        put(c, { label: [label, state && `[${state}]`].filter(Boolean).join(" "), kind: lookup(DATA, c.name)!, parentId: at });
      } else if (c.name === "ioSpecification" || c.name === "property") continue;
      else if (c.name === "textAnnotation") put(c, { label: child(c, "text")?.text.trim() ?? "", kind: "bpmn-annotation", ...(ours ? {} : { wrap: true }), parentId });
      else if (c.name === "group") drawnGroups.push({ el: c, within: parentId });
      else if (c.name === "sequenceFlow") flows.push({ el: c, kind: "flow" });
      else if (c.name === "association") flows.push({ el: c, kind: "association" });
      else if (c.name === "messageFlow") flows.push({ el: c, kind: "message" });
      else if (/^(?:choreography|subChoreography|callChoreography|conversation|callConversation|subConversation|conversationLink)/.test(c.name)) notes.add("Choreographies and conversations have no like here", c.line);
    }
  };
  const loose = processes.filter((p) => !poolOf.has(p));
  for (const process of processes) {
    let within = poolOf.get(process) ?? null;
    // Several processes and nobody named: each is still one of its own.
    if (within === null && (loose.length > 1 || participants.length) && !own(process, "outside")) within = put(process, { label: process.attrs.name ?? "", kind: "group", parentId: null }).id;
    steps(process, within);
  }
  for (const c of root.children) if (c.name === "collaboration") steps(c, null);
  if (!boxes.size) throw new UnreadableDiagram("there is no process in this BPMN file");

  for (const { box, to, el } of attached) {
    const [on, a, b] = [idOf.get(to), shapes.get(el.attrs.id ?? ""), shapes.get(to)];
    if (!on) {
      notes.add("An event is attached to a task that isn't in the file", el.line);
      continue;
    }
    box.parentId = boxes.get(on)!.parentId;
    let place: Record<string, unknown> = {};
    if (a && b && b.w && b.h) {
      const [cx, cy] = [(a.x + a.w / 2 - b.x) / b.w, (a.y + a.h / 2 - b.y) / b.h];
      const near = ([["bottom", Math.abs(1 - cy), cx], ["top", Math.abs(cy), cx], ["right", Math.abs(1 - cx), cy], ["left", Math.abs(cx), cy]] as const).reduce((best, x) => (x[1] < best[1] - 0.001 ? x : best));
      place = { side: near[0], at: Math.min(1, Math.max(0, near[2])) };
    }
    box.attached = { to: on, ...place };
  }

  const join = (from: string, to: string, more: Record<string, unknown>, el: XmlElement) => {
    const [source, target] = [idOf.get(from), idOf.get(to)];
    if (!source || !target) {
      notes.add("A line joins something that isn't in the picture", el.line);
      return;
    }
    const id = ids.take(own(el, "id") ?? el.attrs.id ?? "flow");
    // One that nobody bent finds its own way again.
    const bends = own(el, "bends");
    const route = el.attrs.id && bends !== "auto" ? routes.get(el.attrs.id) : undefined;
    // An answer is read beside the question it answers.
    const near = !bends && more.label && /gateway|^(?:exclusive|inclusive|parallel)$/.test(boxes.get(source)!.kind) ? { labelT: 0.2 } : {};
    // What it is may be kept as nothing: a line that says nothing of itself.
    const relation = own(el, "relation") ?? more.relation;
    lines.push({ label: "", ...near, ...more, ...keptOf(el), relation: relation || undefined, id, source, target, ...(route ? { points: route } : {}) });
  };
  const isStep = (id: string) => /^bpmn-(?:task|subprocess|call)/.test(boxes.get(idOf.get(id) ?? "")?.kind ?? "");
  for (const { el, kind } of flows) {
    const [from, to] = [ref(el.attrs.sourceRef), ref(el.attrs.targetRef)];
    const label = el.attrs.name ?? own(el, "label") ?? "";
    if (kind === "message") join(from, to, { label, relation: "bpmn-message" }, el);
    else if (kind === "association") {
      const way = el.attrs.associationDirection;
      const about = [from, to].some((x) => boxes.get(idOf.get(x) ?? "")?.kind === "bpmn-annotation");
      join(from, to, { label, relation: about || way !== "One" ? "bpmn-association" : "bpmn-data-flow", ...(way === "Both" ? { direction: "both" } : {}) }, el);
    } else {
      const condition = child(el, "conditionExpression")?.text.trim();
      const relation = defaults.has(el.attrs.id ?? "") ? "bpmn-default" : condition !== undefined && isStep(from) ? "bpmn-conditional" : undefined;
      join(from, to, { label: label || (condition && condition.length <= 60 ? condition.replace(/^\$?\{([\s\S]*)\}$/, "$1") : ""), ...(relation ? { relation } : {}) }, el);
    }
  }
  for (const d of data) join(d.from, d.to, { label: own(d.el, "label") ?? "", relation: "bpmn-data-flow" }, d.el);

  // Information and remarks are in no lane in the file: each goes with the first step it is joined to.
  const beside = (b: Box) => /^bpmn-(?:data|store|annotation)$/.test(b.kind);
  for (const l of lines) {
    const [a, b] = [boxes.get(l.source)!, boxes.get(l.target)!];
    for (const [it, other] of [[a, b], [b, a]] as const) if (beside(it) && !beside(other) && boxes.get(other.parentId ?? "")?.kind === "lane" && boxes.get(it.parentId ?? "")?.kind !== "lane") it.parentId = other.parentId;
  }
  const placed = place();
  if (!placed) for (const { el } of drawnGroups) notes.add("A group is only a place in BPMN, and this file has no drawing", el.line);

  /** Where everything stands, from the file's own drawing. False when there is none to go by. */
  function place(): boolean {
    const rects = new Map<string, Rect>();
    const pageOf = new Map<string, number>();
    for (const [named, id] of idOf) {
      const s = shapes.get(named);
      const box = boxes.get(id);
      if (!s || !box) continue;
      if ((box.kind === "group" || box.kind === "lane") && s.upright) {
        notes.add("Its pools stand upright: it is laid out again, with lanes that run across");
        return false;
      }
      rects.set(id, { x: s.x, y: s.y, w: s.w, h: s.h });
      pageOf.set(id, s.page);
      for (const [key, names] of Object.entries(COLOURS)) {
        const said = names.map((n) => s.attrs[n]).find(Boolean);
        if (said && /^#[0-9a-f]{6}$/i.test(said)) box[key] = said.toLowerCase();
      }
    }
    const all = [...boxes.values()];
    if (!all.length || all.some((b) => !rects.has(b.id) && !(b.kind === "lane" || b.kind === "group"))) {
      if (rects.size) notes.add("Its drawing leaves some of it out: it is laid out again");
      return false;
    }
    // A group drawn round things holds what lies wholly in it, of one parent. It has no strip with its name at its left, as a pool has.
    const rounds = new Set<string>();
    for (const { el, within } of drawnGroups) {
      const s = shapes.get(el.attrs.id ?? "");
      if (!s) continue;
      const inside = all.filter((b) => {
        const r = rects.get(b.id);
        return r && pageOf.get(b.id) === s.page && r.x >= s.x - 1 && r.y >= s.y - 1 && r.x + r.w <= s.x + s.w + 1 && r.y + r.h <= s.y + s.h + 1;
      });
      const heads = inside.filter((b) => !inside.some((o) => o.id === b.parentId));
      const parents = new Set(heads.map((b) => b.parentId));
      if (heads.length ? parents.size !== 1 : !ours) {
        notes.add(heads.length ? "A group across lanes isn't brought in" : "A group round nothing isn't brought in", el.line);
        continue;
      }
      const name = [...allNamed(root, "categoryValue")].find((v) => v.attrs.id === ref(el.attrs.categoryValueRef))?.attrs.value;
      const box = put(el, { label: el.attrs.name ?? name ?? "", kind: "group", parentId: heads.length ? [...parents][0]! : within });
      rects.set(box.id, { x: s.x, y: s.y, w: s.w, h: s.h });
      pageOf.set(box.id, s.page);
      for (const b of heads) b.parentId = box.id;
      rounds.add(box.id);
    }

    // Other tools draw a task small and set its words small: ours need more room,
    // so the whole picture is stretched until every step has the room it needs.
    const sized = [...boxes.values()].filter((b) => /^bpmn-(?:task|subprocess$|call|data|store)/.test(b.kind));
    /** Each at the size the file gives it, or, its words on several lines, no narrower than ours are. */
    const fitted = (list: Box[], wrap: boolean) =>
      validateTemplate({
        version: 1,
        nodes: list.map((b) => {
          const { w, h } = rects.get(b.id)!;
          return { ...b, parentId: null, attached: undefined, x: 0, y: 0, w: wrap ? Math.max(w, b.kind === "bpmn-data" ? 130 : 160) : w, h, ...(wrap ? { wrap } : {}) };
        }),
        edges: [],
      } as unknown as DiagramTemplate).nodes;
    // Words that fit on their line stay on it; the rest go on several.
    const roomy = new Set(fitted(sized, false).filter((n) => n.w <= rects.get(n.id)!.w && n.h <= rects.get(n.id)!.h).map((n) => n.id));
    for (const b of sized) if (!roomy.has(b.id) && !ours) b.wrap = true;
    let [kx, ky] = [1, 1];
    const wants = new Map(fitted(sized.filter((b) => b.wrap), true).map((n) => [n.id, n]));
    // A file of ours has them at the size they are.
    for (const [id, n] of ours ? [] : wants) {
      // Information is drawn as a small sign with its name under it: it grows where it stands.
      if (/^bpmn-(?:data|store)$/.test(n.kind)) continue;
      const r = rects.get(id)!;
      kx = Math.max(kx, Math.min(2, n.w / Math.max(40, r.w)));
      ky = Math.max(ky, Math.min(2, n.h / Math.max(30, r.h)));
    }
    if (kx < 1.02) kx = 1;
    if (ky < 1.02) ky = 1;
    if (kx > 1 || ky > 1) {
      for (const [id, r] of rects) {
        // A mark keeps its size, about the same middle; everything else grows with the picture.
        const mark = /^bpmn-(?:start|catch|throw|end|terminate|event-gateway|complex)$|^(?:exclusive|parallel|inclusive)$/.test(boxes.get(id)!.kind);
        const [cx, cy] = [(r.x + r.w / 2) * kx, (r.y + r.h / 2) * ky];
        const want = /^bpmn-(?:data|store)$/.test(boxes.get(id)!.kind) ? wants.get(id) : undefined;
        const [w, h] = want ? [want.w, want.h] : mark ? [r.w, r.h] : [r.w * kx, r.h * ky];
        rects.set(id, { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) });
      }
      for (const l of lines) if (l.points) l.points = (l.points as Array<[number, number]>).map(([x, y]) => [Math.round(x * kx), Math.round(y * ky)]);
    }

    // Which lane information and remarks stand in is only drawn.
    for (const b of boxes.values()) {
      const r = rects.get(b.id);
      const [cx, cy] = r ? [r.x + r.w / 2, r.y + r.h / 2] : [0, 0];
      if (!r || !beside(b) || (b.parentId && !/^(?:group|lane)$/.test(boxes.get(b.parentId)?.kind ?? ""))) continue;
      const holds = [...boxes.values()]
        .filter((l) => l.kind === "lane" && pageOf.get(l.id) === pageOf.get(b.id))
        .filter((l) => {
          const s = rects.get(l.id);
          return s && cx > s.x && cx < s.x + s.w && cy > s.y && cy < s.y + s.h;
        });
      const inner = holds.find((l) => !holds.some((o) => o.parentId === l.id));
      if (!inner) continue;
      b.parentId = inner.id;
      // Grown where it stood, it stays in its lane.
      const lane = rects.get(inner.id)!;
      rects.set(b.id, { ...r, y: Math.max(lane.y + 8, Math.min(r.y, lane.y + lane.h - r.h - 8)) });
    }

    // A pool's name is on top here, and at its left in BPMN.
    const kids = (id: string) => [...boxes.values()].filter((b) => b.parentId === id && rects.has(b.id) && pageOf.get(b.id) === pageOf.get(id));
    const pools = [...boxes.values()].filter((b) => b.kind === "group" && b.parentId === null && !rounds.has(b.id));
    for (const pool of pools) {
      const lanes = kids(pool.id).filter((b) => b.kind === "lane").map((b) => rects.get(b.id)!);
      const r = rects.get(pool.id);
      if (lanes.length) {
        const [x, y] = [Math.min(...lanes.map((l) => l.x)), Math.min(...lanes.map((l) => l.y))];
        const [right, foot] = [Math.max(...lanes.map((l) => l.x + l.w)), Math.max(...lanes.map((l) => l.y + l.h))];
        rects.set(pool.id, { x: x - POOL_INSET.left, y: y - POOL_INSET.top, w: right - x + POOL_INSET.left + POOL_INSET.right, h: foot - y + POOL_INSET.top + POOL_INSET.bottom });
      } else if (r) {
        const top = Math.min(...kids(pool.id).map((b) => rects.get(b.id)!.y), Number.POSITIVE_INFINITY);
        const lift = Number.isFinite(top) && !ours ? Math.max(0, r.y + 34 - top) : 0;
        rects.set(pool.id, { x: r.x + POOL_STRIP, y: r.y - lift, w: r.w - POOL_STRIP, h: r.h + lift });
      } else {
        const inner = kids(pool.id).map((b) => rects.get(b.id)!);
        if (!inner.length) continue;
        const [x, y] = [Math.min(...inner.map((b) => b.x)) - 24, Math.min(...inner.map((b) => b.y)) - 40];
        rects.set(pool.id, { x, y, w: Math.max(...inner.map((b) => b.x + b.w)) + 24 - x, h: Math.max(...inner.map((b) => b.y + b.h)) + 40 - y });
        pageOf.set(pool.id, 0);
      }
    }
    // Two pools close together would now run into each other: the lower one, and all below it, moves down.
    const inOrder = pools.filter((p) => rects.has(p.id)).sort((a, b) => rects.get(a.id)!.y - rects.get(b.id)!.y);
    for (let i = 1; i < inOrder.length && !ours; i++) {
      const [above, below] = [rects.get(inOrder[i - 1]!.id)!, rects.get(inOrder[i]!.id)!];
      const short = above.y + above.h + 24 - below.y;
      if (short <= 0 || below.x > above.x + above.w || above.x > below.x + below.w) continue;
      const from = below.y;
      for (const [id, r] of rects) if (pageOf.get(id) === pageOf.get(inOrder[i]!.id) && r.y >= from && id !== inOrder[i - 1]!.id) rects.set(id, { ...r, y: r.y + short });
      for (const l of lines) if (l.points) l.points = (l.points as Array<[number, number]>).map(([x, y]) => [x, y >= from ? y + short : y]);
    }

    for (const b of boxes.values()) {
      const r = rects.get(b.id);
      if (!r) continue;
      const parent = b.parentId ? rects.get(b.parentId) : undefined;
      const same = b.parentId !== null && pageOf.get(b.parentId) === pageOf.get(b.id);
      const [px, py] = parent && same ? [parent.x, parent.y] : [0, 0];
      Object.assign(b, { x: r.x - px, y: r.y - py, w: r.w, h: r.h });
    }
    // The side of its box each line's end is on, as drawn; what is between the two is where it turns.
    for (const l of lines) {
      const route = l.points as Array<[number, number]> | undefined;
      if (!route) continue;
      const [a, b] = [rects.get(l.source), rects.get(l.target)];
      if (a && !l.start && !boxes.get(l.source)!.attached) l.start = endAt(a, route[0]!);
      if (b && !l.end && !boxes.get(l.target)!.attached) l.end = endAt(b, route[route.length - 1]!);
      if (route.length > 2) l.points = route.slice(1, -1);
      else delete l.points;
    }
    return true;
  }

  const title = root.children.find((c) => c.name === "collaboration")?.attrs.name ?? (processes.length === 1 && loose.length === 1 ? processes[0]!.attrs.name : undefined) ?? root.attrs.name ?? opts.title;
  const { meta, settings, lists } = documentKept(readKept(own(root, "kept")));
  // Lines are written with where they turn, in the file's own place.
  const made = () =>
    validateTemplate({
      version: 1,
      ...lists,
      ...(Object.keys(settings).length ? { settings } : {}),
      meta: { ...(ours ? {} : { routing: "orthogonal" }), ...meta, ...(title ? { title } : {}) },
      nodes: [...boxes.values()],
      edges: placed ? lines : lines.map(({ points: _points, ...l }) => l),
    } as unknown as DiagramTemplate);
  let doc = made();
  // A mark that stands where it would stand anyway needs no place of its own said.
  const marks = [...boxes.values()].filter((b) => b.attached && (b.attached as { at?: number }).at !== undefined);
  if (marks.length) {
    const said = new Map(doc.nodes.map((n) => [n.id, n]));
    const kept = marks.map((b) => [b, b.attached] as const);
    for (const b of marks) {
      const { at: _at, ...rest } = b.attached as Record<string, unknown>;
      b.attached = rest;
    }
    const free = made();
    const moved = free.nodes.some((n) => boxes.get(n.id)?.attached && Math.hypot(n.x - said.get(n.id)!.x, n.y - said.get(n.id)!.y) > 2);
    if (moved) for (const [b, attached] of kept) b.attached = attached;
    else doc = free;
  }
  const frames = [...boxes.values()].filter((b) => b.kind === "group" || b.kind === "lane");
  const pools = frames.filter((b) => b.kind === "group" && b.parentId === null).length;
  return {
    kind: "architecture",
    doc,
    what: "BPMN 2.0 file",
    said: counted(["pool", pools], ["lane", frames.filter((b) => b.kind === "lane").length], ["element", boxes.size - frames.length], ["line", lines.length]),
    notes: notes.list,
  };
}
