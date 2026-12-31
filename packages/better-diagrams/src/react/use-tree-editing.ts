/**
 * use-tree-editing.ts — growing a mind map, a fishbone or an organisation chart on the canvas: the
 * keys that add a topic as fast as it is thought of, dragging a branch to
 * where it belongs, folding, and a list pasted in or copied out. Every edit is
 * the contract's own (contract/tree-edit.ts), written as one change to the
 * document, so one undo takes it back and the map places itself.
 */
import { useCallback, useMemo, useRef, type MutableRefObject } from "react";
import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";
import { parseOutline, type OutlineItem } from "../contract/outline";
import { readPerson } from "../contract/people";
import { isBoundaryNodeId, isGhostNodeId, isZoneNodeId, type DiagramNodeData, type DiagramTemplate } from "../contract/schema";
import { FOLD_CHIP, TREE_STYLES, isBranch, isTopicKind, topicsOf, treeBounds, treesOf, type TopicLook, type TreeSide, type TreeStyle } from "../contract/trees";
import {
  TREE_STARTERS,
  addTopic,
  addTopics,
  balanceTree,
  detachTopic,
  foldToLevel,
  foldTopics,
  inColumn,
  liftTopic,
  moveTopics,
  newTree,
  outlineOf,
  reorderTopics,
  restyleTree,
  topTopics,
  topicDropAt,
  topicToward,
  treeHolding,
  treeWords,
  type TopicDrop,
  type TopicPlace,
  type Toward,
} from "../contract/tree-edit";
import type { QuickAddSide } from "./quick-add";
import type { ResolvedRegistry } from "./registry-types";
import { freeSpot } from "./studio-utils";

export interface TreeEditingHost {
  readOnly: boolean;
  registry: ResolvedRegistry;
  templateRef: MutableRefObject<DiagramTemplate>;
  /** The level on screen, and the date being looked at. */
  focusRef: MutableRefObject<string | null>;
  dateRef: MutableRefObject<string | null>;
  canvasRef: MutableRefObject<HTMLDivElement | null>;
  flow: ReactFlowInstance;
  setNodes: (change: (nodes: Node[]) => Node[]) => void;
  setEdges: (change: (edges: Edge[]) => Edge[]) => void;
  applyTemplate: (doc: DiagramTemplate, options: { fit?: boolean; select?: { nodes: readonly string[]; edges?: readonly string[] } }) => boolean;
  /** What somebody who can't edit has folded: the document as they see it, and one more of theirs. */
  asFolded: (doc: DiagramTemplate) => DiagramTemplate;
  foldInView: (id: string, folded: boolean) => void;
  setRenamingId: (id: string | null) => void;
  showToast: (message: string) => void;
  undoKey: string;
}

const ARROWS: Readonly<Record<string, Toward | undefined>> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

const countOf = (items: readonly OutlineItem[]): number => items.reduce((sum, item) => sum + 1 + countOf(item.children), 0);

export function useTreeEditing(host: TreeEditingHost) {
  const hostRef = useRef(host);
  hostRef.current = host;
  const kinds = () => ({ containerKinds: hostRef.current.registry.containerKinds });
  const doc = () => hostRef.current.templateRef.current;
  const nameOf = (id: string) => doc().nodes.find((n) => n.id === id)?.label.trim() || "it";
  /** What was typed as a topic's name, as what is written on it: somebody without a job yet is given the one typed after their name. */
  const typed = (template: DiagramTemplate, id: string, label: string): DiagramTemplate => {
    const person = treeHolding(template, id)?.style === "org";
    return { ...template, nodes: template.nodes.map((n) => (n.id === id ? { ...n, ...(person && !n.description ? readPerson(label) : { label }) } : n)) };
  };

  /** The topic picked, when it is one and the only thing picked. */
  const topicOf = useCallback((ids: readonly string[]): string | null => (ids.length === 1 && treeHolding(doc(), ids[0]!) ? ids[0]! : null), []);

  /** Write a changed map, with some of it picked. Without `pick`, what was picked stays so. */
  const write = useCallback((next: DiagramTemplate | null | undefined, pick?: readonly string[], fit = false): boolean => {
    if (!next) return false;
    return hostRef.current.applyTemplate(next, { fit, ...(pick ? { select: { nodes: pick } } : {}) });
  }, []);

  /** Bring a topic into view when it is off the edge of the canvas, as one added far out along a branch may be. */
  const reveal = useCallback((id: string) => {
    window.setTimeout(() => {
      const { flow, canvasRef } = hostRef.current;
      const rect = canvasRef.current?.getBoundingClientRect();
      const at = flow.getInternalNode(id);
      if (!rect || !at) return;
      const { x, y } = at.internals.positionAbsolute;
      const [from, to] = [flow.flowToScreenPosition({ x, y }), flow.flowToScreenPosition({ x: x + (at.measured.width ?? 0), y: y + (at.measured.height ?? 0) })];
      // The settings of what is picked lie over the foot of the canvas.
      const bar = canvasRef.current?.querySelector(".as-inspector")?.getBoundingClientRect();
      const foot = bar && bar.height && bar.top > rect.top + rect.height / 2 ? bar.top : rect.bottom;
      const margin = 24;
      const dx = from.x < rect.left + margin ? rect.left + margin - from.x : to.x > rect.right - margin ? rect.right - margin - to.x : 0;
      const dy = from.y < rect.top + margin ? rect.top + margin - from.y : to.y > foot - margin ? foot - margin - to.y : 0;
      if (!dx && !dy) return;
      const view = flow.getViewport();
      void flow.setViewport({ ...view, x: view.x + dx, y: view.y + dy }, { duration: 160 });
    }, 60);
  }, []);

  /** A new topic by another, open for its name. */
  const add = useCallback(
    (id: string, place: TopicPlace, side?: TreeSide) => {
      const { readOnly, dateRef, setRenamingId } = hostRef.current;
      if (readOnly) return;
      const tree = treeHolding(doc(), id);
      if (!tree) return;
      const label = tree.style === "org" ? (place === "over" ? "Manager" : "Person") : tree.style === "mind" ? "Topic" : tree.parent.has(id) || place === "over" ? "Cause" : "Category";
      const added = addTopic(doc(), id, place, { label, ...(dateRef.current ? { date: dateRef.current } : {}) }, { ...kinds(), ...(side ? { side } : {}) });
      if (added && write(added.template, [added.nodeId])) {
        setRenamingId(added.nodeId);
        reveal(added.nodeId);
      }
    },
    [write, reveal],
  );

  const fold = useCallback(
    (id: string, folded?: boolean) => {
      const { readOnly, asFolded, foldInView } = hostRef.current;
      const node = asFolded(doc()).nodes.find((n) => n.id === id);
      const shut = folded ?? !node?.collapsed;
      if (readOnly) return foldInView(id, shut);
      const next = foldTopics(doc(), [id], shut, kinds());
      if (shut && !next.nodes.find((n) => n.id === id)?.collapsed) return;
      write(next, [id]);
    },
    [write],
  );

  /** A name typed in place. The box grows to it and the map closes round it at once, so what the next key adds is added to that. */
  const rename = useCallback(
    (id: string, label: string) => write(typed(doc(), id, label), [id]),
    [write],
  );

  /** Tab while a name is typed: the name, and a topic under it. ⇧Tab: the name, out a level. */
  const named = useCallback(
    (id: string, key: "enter" | "tab" | "shift-tab") => {
      const tree = treeHolding(doc(), id);
      const parent = tree?.parent.get(id);
      if (key === "tab") add(id, "under");
      else if (key === "shift-tab" && tree && parent !== undefined && parent !== tree.root) {
        const moved = moveTopics(doc(), [id], parent, "after", kinds());
        if (moved) write(moved.template, [id]);
      }
    },
    [add, write],
  );

  /** ⇧Enter while a name is typed: the name, and another after it. A list pasted into a name: a topic for each line. */
  const more = useCallback(
    (id: string, name: string, names: readonly string[]) => {
      hostRef.current.setRenamingId(null);
      const tree = treeHolding(doc(), id);
      if (!tree) return;
      const root = tree.root === id;
      let next = typed(doc(), id, name);
      let last = id;
      for (const label of names) {
        const added = addTopic(next, root ? id : last, root ? "under" : "after", { label }, kinds());
        if (!added) return;
        [next, last] = [added.template, added.nodeId];
      }
      if (write(next, [last]) && !names.length) add(id, root ? "under" : "after");
    },
    [add, write],
  );

  const move = useCallback(
    (ids: readonly string[], drop: TopicDrop): boolean => {
      const moved = moveTopics(doc(), ids, drop.at, drop.place, kinds());
      return !!moved && write(moved.template, ids);
    },
    [write],
  );

  /** One place along among what is under the same topic. */
  const shift = useCallback(
    (id: string, by: 1 | -1) => {
      const tree = treeHolding(doc(), id);
      const parent = tree?.parent.get(id);
      if (!tree || parent === undefined) return;
      const side = tree.side.get(id);
      const row = (tree.children.get(parent) ?? []).filter((c) => !side || tree.side.get(c) === side);
      const next = row[row.indexOf(id) + by];
      if (next === undefined) return;
      const order = row.map((c) => (c === id ? next : c === next ? id : c));
      write(reorderTopics(doc(), order, kinds())?.template, [id]);
    },
    [write],
  );

  /**
   * The keys that grow a map, with one topic picked. True when the key was
   * one of them. Tab goes under it and Enter after it, as in an outline.
   */
  const handleKey = useCallback(
    (event: KeyboardEvent, picked: readonly string[], editing: boolean): boolean => {
      const id = topicOf(picked);
      if (!id) return false;
      const tree = treeHolding(doc(), id)!;
      const mod = event.metaKey || event.ctrlKey;
      const parent = tree.parent.get(id);
      const act = (what: () => void) => {
        event.preventDefault();
        what();
        return true;
      };
      const arrow = ARROWS[event.key];
      if (arrow && !mod && !event.altKey && !event.shiftKey) {
        return act(() => {
          const to = topicToward(hostRef.current.asFolded(doc()), id, arrow);
          if (!to) return;
          hostRef.current.setNodes((nodes) => nodes.map((n) => (n.selected !== (n.id === to) ? { ...n, selected: n.id === to } : n)));
          reveal(to);
        });
      }
      if (event.key === "/" && !mod && !event.altKey) return act(() => fold(id));
      if (!editing) return false;
      if (arrow && event.altKey && !mod) {
        const ribs = tree.style === "fish" && parent === tree.root;
        // People stand in rows and in columns: any arrow is one place along.
        if (tree.style === "org") return act(() => shift(id, arrow === "down" || arrow === "right" ? 1 : -1));
        if (ribs ? arrow === "up" || arrow === "down" : arrow === "left" || arrow === "right") return act(() => undefined);
        return act(() => shift(id, arrow === "down" || arrow === "right" ? 1 : -1));
      }
      if (event.key === "Tab" && !mod && !event.altKey) {
        if (!event.shiftKey) return act(() => add(id, "under"));
        // Out a level, beside what it was under. A main branch is as far out as a topic goes.
        return act(() => {
          if (parent !== undefined && parent !== tree.root) move([id], { at: parent, place: "after" });
        });
      }
      if (event.key === "Enter" && !event.altKey) {
        if (mod) return act(() => add(id, "over"));
        return act(() => add(id, parent === undefined ? "under" : event.shiftKey ? "before" : "after"));
      }
      return false;
    },
    [topicOf, add, move, shift, fold, reveal],
  );

  // ── Dragging ──────────────────────────────────────────────────────────────

  /** What goes with some dragged topics that they are not: everything under them. */
  const ridersOf = useCallback((dragged: readonly Node[]): string[] => {
    const ids = dragged.map((n) => n.id).filter((id) => !isZoneNodeId(id) && !isGhostNodeId(id) && !isBoundaryNodeId(id));
    const held = new Set(ids);
    return [...new Set(topTopics(doc(), ids).flatMap((id) => topicsOf(treeHolding(doc(), id)!, id)))].filter((id) => !held.has(id));
  }, []);

  /**
   * Take the bends of the lines between topics that are being dragged along
   * with them: they are places on the canvas. The one line a branch hangs by
   * has only one end that moves, and runs straight until it is let go of.
   */
  const carryLines = useCallback((ids: ReadonlySet<string>, dx: number, dy: number) => {
    hostRef.current.setEdges((edges) =>
      edges.map((e) => {
        const data = e.data as { points?: Array<[number, number]>; relation?: string } | undefined;
        if (!data?.points || !(isBranch(data.relation) || data.relation === TREE_STYLES.org.link) || (!ids.has(e.source) && !ids.has(e.target))) return e;
        const { points, ...rest } = data;
        if (!ids.has(e.source) || !ids.has(e.target)) return { ...e, data: rest };
        return { ...e, data: { ...rest, points: points.map(([x, y]) => [x + dx, y + dy]) } };
      }),
    );
  }, []);

  /** The topics as they are drawn, without those being dragged. */
  const boxesBut = useCallback((moving: ReadonlySet<string>) => {
    const { flow } = hostRef.current;
    const out = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const n of flow.getNodes()) {
      if (n.hidden || moving.has(n.id) || !isTopicKind((n.data as DiagramNodeData).kind)) continue;
      const at = flow.getInternalNode(n.id);
      if (at) out.set(n.id, { ...at.internals.positionAbsolute, w: at.measured.width ?? n.width ?? 0, h: at.measured.height ?? n.height ?? 0 });
    }
    return out;
  }, []);

  /** Where a dragged topic would go if it were let go of now: by the pointer, which is what is aimed with, else by its own middle. */
  const dropOf = useCallback(
    (event: unknown, node: Node, dragged: readonly Node[]): TopicDrop | null => {
      const tops = topTopics(doc(), dragged.map((n) => n.id));
      if (!tops.length) return null;
      const moving = new Set([...dragged.map((n) => n.id), ...ridersOf(dragged)]);
      const at = moving.has(node.id) ? hostRef.current.flow.getInternalNode(node.id) : undefined;
      if (!at) return null;
      const { x, y } = at.internals.positionAbsolute;
      const touch = (event as TouchEvent | undefined)?.changedTouches?.[0];
      const [px, py] = [touch?.clientX ?? (event as MouseEvent | undefined)?.clientX, touch?.clientY ?? (event as MouseEvent | undefined)?.clientY];
      const pointer = typeof px === "number" && typeof py === "number" ? hostRef.current.flow.screenToFlowPosition({ x: px, y: py }, { snapToGrid: false }) : null;
      const held = pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.y) ? pointer : { x: x + (at.measured.width ?? 0) / 2, y: y + (at.measured.height ?? 0) / 2 };
      return topicDropAt(doc(), boxesBut(moving), held);
    },
    [boxesBut, ridersOf],
  );

  /** Whether some dragged boxes are all branches of a map: those go where the map says, and in no frame or zone. */
  const allBranches = useCallback((dragged: readonly Node[]) => dragged.length > 0 && dragged.every((n) => treeHolding(doc(), n.id)?.parent.has(n.id)), []);

  /** Let go of what was dragged. True when it was topics and nothing more is to be done about it. */
  const drop = useCallback(
    (event: unknown, node: Node, dragged: readonly Node[]): boolean => {
      if (hostRef.current.readOnly) return false;
      const ids = topTopics(doc(), dragged.map((n) => n.id));
      if (!ids.length) return false;
      const to = dropOf(event, node, dragged);
      const branches = allBranches(dragged);
      const { flow, showToast, undoKey } = hostRef.current;
      if (to && (branches || dragged.length === 1)) {
        const was = treeHolding(doc(), ids[0]!)!.parent.get(ids[0]!);
        const moved = moveTopics(doc(), ids, to.at, to.place, kinds());
        if (moved && write(moved.template)) {
          const now = treeHolding(moved.template, ids[0]!)?.parent.get(ids[0]!);
          reveal(ids[0]!);
          if (now !== was && now) showToast(`Moved ${ids.length === 1 ? nameOf(ids[0]!) : `${ids.length} ${treeHolding(moved.template, ids[0]!)?.style === "org" ? "people" : "branches"}`} under ${nameOf(now)} · ${undoKey} to undo`);
          return true;
        }
      }
      if (!branches) return false;
      // Over open canvas it stays under what it was under, and goes in the order it now stands in.
      const at = new Map(dragged.map((n) => [n.id, flow.getNode(n.id)?.position ?? n.position]));
      const roots = new Map(treesOf(doc().nodes, doc().edges).flatMap((tree) => ids.filter((id) => tree.parent.has(id)).map((id) => [id, tree.root] as const)));
      const base = doc();
      const boxes = new Map(base.nodes.map((n) => [n.id, n]));
      const next: DiagramTemplate = {
        ...base,
        nodes: base.nodes.map((n) => {
          const root = roots.get(n.id);
          const [drawn, middle] = [at.get(n.id), root === undefined ? undefined : flow.getNode(root)?.position];
          if (!drawn || !middle) return n;
          // From the middle, wherever the canvas draws that.
          return { ...n, x: boxes.get(root!)!.x + drawn.x - middle.x, y: boxes.get(root!)!.y + drawn.y - middle.y };
        }),
      };
      write(next);
      return true;
    },
    [allBranches, dropOf, write, reveal],
  );

  // ── Made whole, and in and out as a list ──────────────────────────────────

  /** A new tree in the middle of the view, clear of what is there, its middle open for its name. */
  const plant = useCallback(
    (style: TreeStyle, items: readonly OutlineItem[], label: string | undefined, rename: boolean) => {
      const { readOnly, flow, canvasRef, focusRef, setRenamingId } = hostRef.current;
      if (readOnly) return null;
      const focus = focusRef.current;
      const made = newTree(doc(), style, items, { ...kinds(), parentId: focus, ...(label === undefined ? {} : { label }) });
      const byId = new Map(made.template.nodes.map((n) => [n.id, n]));
      const tree = treeHolding(made.template, made.rootId)!;
      const [box, root] = [treeBounds(tree, byId), byId.get(made.rootId)!];
      const rect = canvasRef.current?.getBoundingClientRect();
      const middle = rect ? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : { x: 0, y: 0 };
      const center = Number.isFinite(middle.x) && Number.isFinite(middle.y) ? middle : { x: 0, y: 0 };
      const taken = doc().nodes.flatMap((n) => ((n.parentId ?? null) === focus && !n.outside ? [{ x: n.x, y: n.y, w: n.w, h: n.h }] : []));
      const spot = freeSpot({ x: Math.round(center.x - box.w / 2), y: Math.round(center.y - box.h / 2), w: box.w, h: box.h }, taken);
      const at = { x: Math.round(root.x + spot.x - box.x), y: Math.round(root.y + spot.y - box.y) };
      const placed = { ...made.template, nodes: made.template.nodes.map((n) => (made.nodeIds.includes(n.id) ? { ...n, x: n.x + at.x - root.x, y: n.y + at.y - root.y } : n)) };
      if (!write(placed, [made.rootId], true)) return null;
      if (rename) setRenamingId(made.rootId);
      return made;
    },
    [write],
  );

  const insert = useCallback(
    (id: string) => {
      const starter = TREE_STARTERS.find((s) => s.id === id);
      if (starter) plant(starter.style, starter.items, starter.root, true);
    },
    [plant],
  );

  /**
   * Text off the clipboard, as topics: under the one picked, or, when it is a
   * list with things under things, a map of its own. True when it was used.
   */
  const pasteText = useCallback(
    (text: string, picked: readonly string[]): boolean => {
      const items = parseOutline(text);
      const { showToast, undoKey } = hostRef.current;
      if (!items.length) return false;
      const under = topicOf(picked);
      if (under) {
        const grown = addTopics(doc(), items, under, kinds());
        if (!grown || !write(grown.template, grown.nodeIds.filter((id) => grown.template.edges.some((e) => e.source === under && e.target === id)))) return false;
        showToast(`Pasted ${grown.nodeIds.length === 1 ? nameOf(grown.nodeIds[0]!) : `${grown.nodeIds.length} ${treeWords(treeHolding(doc(), under)?.style ?? "mind").many}`} under ${nameOf(under)} · ${undoKey} to undo`);
        return true;
      }
      if (!items.some((item) => item.children.length)) return false;
      const made = plant("mind", items, items.length === 1 ? undefined : "Mind map", items.length > 1);
      if (made) showToast(`Pasted a list of ${countOf(items)} as a mind map · ${undoKey} to undo`);
      return !!made;
    },
    [topicOf, write, plant],
  );

  const copyOutline = useCallback(async (id: string) => {
    const text = outlineOf(doc(), id);
    try {
      await navigator.clipboard.writeText(text);
      hostRef.current.showToast(`Copied ${nameOf(id)} as a list`);
    } catch {
      hostRef.current.showToast("The clipboard can't be written to here");
    }
  }, []);

  /** What a side arrow of a picked topic adds: out along the branch is under it, up and down are beside it. */
  const onSide = useCallback((id: string, side: QuickAddSide): { place: TopicPlace; to?: TreeSide } | null => {
    const tree = treeHolding(doc(), id);
    if (!tree) return null;
    const root = tree.root === id;
    if (tree.style === "org") {
      if (side === "top") return { place: "over" };
      if (side === "bottom" || root) return { place: "under" };
      return { place: side === "left" ? "before" : "after" };
    }
    if (tree.style === "fish") {
      if (root) return { place: "under", ...(side === "top" || side === "bottom" ? { to: side } : {}) };
      if (tree.parent.get(id) === tree.root) return { place: side === "left" ? "before" : side === "right" ? "after" : "under" };
      return { place: side === "top" ? "before" : side === "bottom" ? "after" : side === "left" ? "under" : "over" };
    }
    if (root) return { place: "under", ...(side === "left" || side === "right" ? { to: side } : {}) };
    const at = new Map(doc().nodes.map((n) => [n.id, n]));
    const outward = at.get(id)!.x < at.get(tree.root)!.x ? "left" : "right";
    return { place: side === "top" ? "before" : side === "bottom" ? "after" : side === outward ? "under" : "over" };
  }, []);
  const addOnSide = useCallback(
    (id: string, side: QuickAddSide): boolean => {
      const what = onSide(id, side);
      if (what) add(id, what.place, what.to);
      return !!what;
    },
    [add, onSide],
  );
  /** What those arrows say they do. */
  const sideTitles = useCallback(
    (id: string): Record<QuickAddSide, string> | null => {
      const tree = treeHolding(doc(), id);
      if (!tree) return null;
      if (tree.style === "org") {
        const [root, column] = [tree.root === id, inColumn(tree, doc().edges, id)];
        const beside = (place: string) => (root ? "Add somebody who reports to them" : `Add somebody ${place} them`);
        return { top: "Put a manager over them", bottom: "Add somebody who reports to them", left: beside(column ? "above" : "before"), right: beside(column ? "below" : "after") };
      }
      const word = tree.style === "mind" ? "topic" : tree.root === id ? "category" : "cause";
      const beside = tree.style === "fish" && tree.parent.get(id) === tree.root ? "category" : word;
      const say = (side: QuickAddSide) => {
        const place = onSide(id, side)!.place;
        return place === "under" ? `Add a ${word} under it` : place === "over" ? `Put a ${word} over it` : `Add a ${beside} ${place} it`;
      };
      return { top: say("top"), right: say("right"), bottom: say("bottom"), left: say("left") };
    },
    [onSide],
  );
  /** The side a topic's fold mark stands on, and how far it stands off. */
  const foldSide = (data: { topic?: TopicLook }): Partial<Record<QuickAddSide, number>> =>
    !data.topic?.under || !data.topic.level
      ? {}
      : data.topic.outward === "down"
        ? { bottom: FOLD_CHIP.h / 2 }
        : { [data.topic.outward === "left" ? "left" : "right"]: FOLD_CHIP.gap + FOLD_CHIP.h };

  return useMemo(
    () => ({
      topicOf,
      add,
      addOnSide,
      sideTitles,
      foldSide,
      fold,
      handleKey,
      ridersOf,
      carryLines,
      dropOf,
      allBranches,
      drop,
      insert,
      pasteText,
      copyOutline,
      rename,
      named,
      more,
      foldTo: (id: string, level: number | null) => write(foldToLevel(doc(), id, level, kinds()), [id]),
      balance: (id: string, how: "both" | "right" | "left") => write(balanceTree(doc(), id, how, kinds()), [id]),
      restyle: (id: string, style: TreeStyle) => write(restyleTree(doc(), id, style, kinds()), [id], true),
      detach: (id: string) => write(detachTopic(doc(), id, kinds()), [id], true),
      lift: (id: string) => write(liftTopic(doc(), id, kinds()), treeHolding(doc(), id)?.children.get(id) ?? []),
    }),
    [topicOf, add, addOnSide, sideTitles, fold, handleKey, ridersOf, carryLines, dropOf, allBranches, drop, insert, pasteText, copyOutline, rename, named, more, write],
  );
}
