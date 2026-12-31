/**
 * use-level-adding.ts — filling the sides of a box's own level: something new
 * beside the frame, or something already in the diagram, chosen on the level
 * above. Choosing leaves the level, waits for a click, and comes back with the
 * line drawn, so the whole of it is one undo step.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { Edge, Node } from "@xyflow/react";
import { addAlike, addOutside, canJoinLevel, connectOnLevel, entersFrom, levelSideKind } from "../contract/level-edit";
import type { DiagramNodeData, DiagramTemplate, IconName, LevelSide } from "../contract/schema";
import { isFunctionLevel } from "../contract/function-model";
import { levelSideText } from "./LevelControls";
import type { ResolvedRegistry } from "./registry-types";
import { documentNodeOf } from "./studio-utils";

export interface LevelPick {
  /** The box whose level is being filled. */
  focus: string;
  side: LevelSide;
  /** The levels to come back through. */
  stack: string[];
  /** What has been chosen so far, by what stands for it on the level. */
  taken: string[];
}

export interface LevelAddingHost {
  readOnly: boolean;
  registry: ResolvedRegistry;
  template: DiagramTemplate;
  /** The level on screen. */
  focusId: string | null;
  /** Whether the canvas is what is on screen, and is the document's own. */
  active: boolean;
  /** The choosing in progress, for whoever has to know between renders. */
  pickRef: MutableRefObject<LevelPick | null>;
  templateRef: MutableRefObject<DiagramTemplate>;
  focusStackRef: MutableRefObject<string[]>;
  dateRef: MutableRefObject<string | null>;
  freshNode: (kind: string) => Node;
  applyTemplate: (doc: DiagramTemplate, options: { fit?: boolean; select?: { nodes: readonly string[]; edges?: readonly string[] } }) => boolean;
  allows: (line: { source: string; target: string }) => boolean;
  drillTo: (stack: string[]) => void;
  fit: () => void;
  clearSelection: () => void;
  setRenamingId: (id: string | null) => void;
  showToast: (message: string) => void;
}

export function useLevelAdding(host: LevelAddingHost) {
  const hostRef = useRef(host);
  hostRef.current = host;
  const [pick, setPick] = useState<LevelPick | null>(null);
  const { template, registry, readOnly, focusId, active, pickRef } = host;
  const change = useCallback(
    (next: LevelPick | null) => {
      pickRef.current = next;
      setPick(next);
    },
    [pickRef],
  );
  const canChoose = useCallback(
    (doc: DiagramTemplate, focus: string, id: string) => {
      const kind = doc.nodes.find((n) => n.id === id)?.kind as string | undefined;
      return kind !== undefined && !registry.annotationKinds.includes(kind) && !registry.pointKinds.includes(kind) && canJoinLevel(doc, focus, id);
    },
    [registry],
  );
  /** What can be clicked while choosing. Null while not. */
  const choices = useMemo(
    () => (pick ? new Set(template.nodes.filter((n) => canChoose(template, pick.focus, n.id)).map((n) => n.id)) : null),
    [pick, template, canChoose],
  );

  // The box went, or was gone back into, or the canvas gave way to something
  // else, while something was being chosen for it.
  useEffect(() => {
    if (pick && (readOnly || !active || focusId === pick.focus || !template.nodes.some((n) => n.id === pick.focus))) change(null);
  }, [pick, readOnly, active, focusId, template, change]);

  /** Out to the level above, to choose what stands on `side` of this one. */
  const choose = useCallback(
    (side: LevelSide) => {
      const { readOnly, templateRef, focusStackRef, clearSelection, drillTo, fit, showToast } = hostRef.current;
      const stack = focusStackRef.current;
      const focus = stack.at(-1);
      if (readOnly || !focus) return;
      if (!templateRef.current.nodes.some((n) => canChoose(templateRef.current, focus, n.id))) {
        showToast(`There is nothing else to choose yet. Add a ${levelSideText(side, isFunctionLevel(templateRef.current, focus)).fresh.replace("New ", "new ")} instead`);
        return;
      }
      clearSelection();
      change({ focus, side, stack: [...stack], taken: [] });
      drillTo(stack.slice(0, -1));
      fit();
    },
    [canChoose, change],
  );

  const back = useCallback(() => {
    const was = pickRef.current;
    if (!was) return null;
    change(null);
    hostRef.current.drillTo(was.stack);
    return was;
  }, [change, pickRef]);

  /** Back to the level, with whatever was chosen for it picked out. */
  const leave = useCallback(() => {
    const was = back();
    if (!was) return;
    const { applyTemplate, templateRef, fit } = hostRef.current;
    if (was.taken.length) applyTemplate(templateRef.current, { fit: true, select: { nodes: was.taken } });
    else fit();
  }, [back]);

  /** Something new on `side` of the level and on no other, joined to its frame or to nothing, open for its name. */
  const addNew = useCallback(
    (side: LevelSide, joined = true) => {
      const { readOnly, templateRef, focusStackRef, dateRef, allows, freshNode, applyTemplate, setRenamingId, registry } = hostRef.current;
      back();
      const focus = focusStackRef.current.at(-1);
      if (readOnly || !focus) return;
      const blank = freshNode(levelSideKind(templateRef.current, focus, side));
      const data = blank.data as DiagramNodeData;
      const functions = isFunctionLevel(templateRef.current, focus);
      const line = joined && allows(entersFrom(templateRef.current, focus, side) ? { source: blank.id, target: focus } : { source: focus, target: blank.id });
      const added = addOutside(templateRef.current, focus, side, {
        ...(line ? { line: dateRef.current ? { date: dateRef.current } : {} } : {}),
        node: {
          id: blank.id,
          kind: data.kind,
          label: levelSideText(side, functions).fresh,
          // A service is what an API is; a plug says which of them it is.
          icon: (side === "right" && !functions && registry.icons.plug ? "plug" : data.icon) as IconName,
          description: "",
          w: blank.width!,
          h: blank.height!,
          ...(data.date ? { date: data.date } : {}),
        },
      });
      if (added && applyTemplate(added.template, { fit: true, select: { nodes: [added.viewId] } })) setRenamingId(added.viewId);
    },
    [back],
  );

  /** More like one beside the frame, named; `open` leaves the last of them open for its name. `renamed` is what the one itself is now called. */
  const addMore = useCallback((id: string, names: readonly string[], { open = false, renamed }: { open?: boolean; renamed?: string } = {}) => {
    const { readOnly, templateRef, focusStackRef, dateRef, applyTemplate, setRenamingId } = hostRef.current;
    const focus = focusStackRef.current.at(-1);
    if (readOnly || !focus) return false;
    const now = templateRef.current;
    const doc = renamed ? { ...now, nodes: now.nodes.map((n) => (n.id === id ? { ...n, label: renamed } : n)) } : now;
    const dated = dateRef.current ? { date: dateRef.current } : {};
    const added = addAlike(doc, focus, id, { names, node: dated, line: dated });
    if (!added || !applyTemplate(added.template, { fit: true, select: { nodes: open ? added.nodeIds.slice(-1) : added.nodeIds } })) return false;
    setRenamingId(open ? added.nodeIds.at(-1)! : null);
    return true;
  }, []);

  /** The click that chooses: `canvasId` is what was clicked on the level above. With `more`, there are others to come. */
  const take = useCallback(
    (canvasId: string, more = false) => {
      const was = pickRef.current;
      if (!was) return;
      const { templateRef, dateRef, applyTemplate, allows, showToast } = hostRef.current;
      const doc = templateRef.current;
      const id = documentNodeOf(canvasId);
      const nameOf = (nodeId: string) => doc.nodes.find((n) => n.id === nodeId)?.label.trim() || nodeId;
      if (!canChoose(doc, was.focus, id)) {
        showToast(id === was.focus ? `That is ${nameOf(id)} itself. Choose something else` : `${nameOf(id)} can't be joined to ${nameOf(was.focus)}`);
        return;
      }
      if (!allows(was.side === "left" ? { source: id, target: was.focus } : { source: was.focus, target: id })) {
        showToast("Those two can't be connected here");
        return;
      }
      const joined = connectOnLevel(doc, was.focus, id, was.side, {
        containerKinds: hostRef.current.registry.containerKinds,
        ...(dateRef.current ? { edge: { date: dateRef.current } } : {}),
      });
      if (!joined) return;
      const taken = [...was.taken.filter((viewId) => viewId !== joined.viewId), joined.viewId];
      if (more) {
        if (applyTemplate(joined.template, { fit: false })) change({ ...was, taken });
      } else {
        back();
        if (!applyTemplate(joined.template, { fit: true, select: { nodes: taken } })) return;
      }
      if (joined.already) showToast(`${nameOf(id)} was already connected, so no second line was drawn`);
    },
    [back, canChoose, change, pickRef],
  );

  return { pick, choices, choose, leave, addNew, addMore, take };
}

/** What puts a level's canvas right, by id; or that it must be drawn again; or nothing. */
export type LevelDrift = { nodes: Map<string, Partial<Node>>; edges: Map<string, Partial<Edge>> } | "redraw" | null;

/** Key order aside, and a key set to nothing aside. */
const settled = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

/**
 * Compare the canvas of a level with what the document says it should be, as
 * far as the level works that out for itself: the frame, what stands round it,
 * and the lines to them. Whatever is being dragged or resized is left to the
 * pointer, and a canvas in the middle of either is never drawn again.
 */
export function levelDrift(
  now: { nodes: readonly Node[]; edges: readonly Edge[] },
  meant: { nodes: readonly Node[]; edges: readonly Edge[] },
  derived: { node: (n: Node) => boolean; edge: (e: Edge) => boolean },
): LevelDrift {
  const nodeById = new Map(meant.nodes.map((n) => [n.id, n]));
  const edgeById = new Map(meant.edges.map((e) => [e.id, e]));
  if (now.nodes.length !== nodeById.size || now.edges.length !== edgeById.size || !now.nodes.every((n) => nodeById.has(n.id)) || !now.edges.every((e) => edgeById.has(e.id))) {
    return now.nodes.some((n) => n.dragging || n.resizing) ? null : "redraw";
  }
  const nodes = new Map<string, Partial<Node>>();
  for (const n of now.nodes) {
    const to = nodeById.get(n.id)!;
    if (!derived.node(to) || n.dragging || n.resizing) continue;
    const drawn = settled({ brief: n.data.brief, card: n.data.card, more: n.data.more }) === settled({ brief: to.data.brief, card: to.data.card, more: to.data.more });
    if (drawn && !!n.hidden === !!to.hidden && n.position.x === to.position.x && n.position.y === to.position.y && (n.width ?? n.measured?.width) === to.width && (n.height ?? n.measured?.height) === to.height) continue;
    nodes.set(n.id, {
      position: to.position,
      width: to.width,
      height: to.height,
      style: { ...n.style, width: to.width, height: to.height },
      // What is written under a neighbour is said by its lines, and a card counts what it lists.
      ...(drawn ? {} : { data: { ...n.data, label: to.data.more ? to.data.label : n.data.label, brief: to.data.brief, card: to.data.card, more: to.data.more } }),
      ...(!!n.hidden === !!to.hidden ? {} : { hidden: !!to.hidden }),
    });
  }
  const edges = new Map<string, Partial<Edge>>();
  for (const e of now.edges) {
    const to = edgeById.get(e.id)!;
    if (!derived.edge(to) || (e.source === to.source && e.target === to.target && !!e.hidden === !!to.hidden && settled(e.data) === settled(to.data))) continue;
    edges.set(e.id, { source: to.source, target: to.target, data: to.data, style: to.style, ...(!!e.hidden === !!to.hidden ? {} : { hidden: !!to.hidden }) });
  }
  return nodes.size || edges.size ? { nodes, edges } : null;
}
