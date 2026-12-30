/**
 * use-hierarchy-building.ts — building a diagram from its hierarchy view.
 *
 * The hierarchy is derived from the document, so an edit made from it is an
 * edit to the document — one step of history each — and the view is derived
 * again from what it makes. A box added there gets its place on the canvas as
 * it is added (add-connected.ts, add-sibling.ts, insert-on-line.ts), so the
 * diagram has it where the line says it is when the canvas comes back.
 *
 * Everything here is what the hierarchy's handles, drags, keys, clipboard and
 * inspector do; the editor hands in the few things of its own they need
 * (`HierarchyBuildingHost`) and wires what comes back to `HierarchyCanvas`.
 * The edits themselves are the contract's pure functions.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Edge, Node } from "@xyflow/react";
import { addConnected } from "../contract/add-connected";
import { addSibling } from "../contract/add-sibling";
import { layoutGaps } from "../contract/arrange";
import { parseFragment, pasteFragment } from "../contract/clipboard";
import { addNode as addNodeTo, removeElements, uniqueId, updateNode } from "../contract/edit";
import { hierarchyView, type HierarchyOptions, type HierarchyView } from "../contract/hierarchy";
import { connectBoxes, groupBoxes, moveUnder, reorderSiblings } from "../contract/hierarchy-edit";
import { lineTakesABox } from "../contract/insert-on-line";
import { addOutline, parseOutline } from "../contract/outline";
import { placeAdded } from "../contract/place-added";
import type { DiagramNodeData, DiagramTemplate } from "../contract/schema";
import { isGlyphShape } from "../contract/shapes";
import { actorKindsOf, hierarchyRowSiblings, type HierarchyAddPlace, type HierarchyNameKey, type HierarchyNextBox, type HierarchyNextEvent } from "./HierarchyCanvas";
import { isMac } from "./keys";
import { kindDef, registryValidateOptions, type ResolvedRegistry } from "./registry-types";
import { modeLayoutOptions, type StudioMode } from "./theme";

/** What the editor lends the hierarchy's building. */
export interface HierarchyBuildingHost {
  readOnly: boolean;
  registry: ResolvedRegistry;
  /** The document as it is now: an edit reads it, and the next edit in the same tick reads what that one made. */
  templateRef: MutableRefObject<DiagramTemplate>;
  /** The document the view draws, for which lines can take a box. */
  contentTemplate: DiagramTemplate;
  /** One step of history: false when the host refused it. */
  applyTemplate: (next: DiagramTemplate, options: { fit?: boolean; select?: { nodes: readonly string[]; edges?: readonly string[] } }) => boolean;
  showToast: (message: string) => void;
  /** A brand-new canvas node of a kind, with the defaults every add shares. */
  freshNode: (kind: string) => Node;
  /** The reading the view is drawn with: the registry's kinds, what it keeps, and so on. */
  hierarchyKinds: HierarchyOptions;
  /** The view on screen, null while the hierarchy is down. */
  viewRef: MutableRefObject<HierarchyView | null>;
  focusStackRef: MutableRefObject<string[]>;
  belowRef: MutableRefObject<readonly string[]>;
  showAllRef: MutableRefObject<boolean>;
  modeRef: MutableRefObject<StudioMode>;
  /** Never leave this box out of the reading as unconnected. */
  keep: (id: string) => void;
  /** Show an element in the hierarchy: its level, its fold, and ring it. */
  reveal: (id: string) => void;
  setRenamingId: (id: string | null) => void;
  drillTo: (stack: string[]) => void;
  setBelow: (ids: readonly string[]) => void;
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  setSelection: (nodeIds: string[], edgeIds: string[]) => void;
  /** The editor's selection now. */
  selection: { nodes: readonly string[]; edges: readonly string[] };
  /** Set a box of a kind into a line, as the line's own menu does. */
  insertIntoLine: (edgeId: string, kind: string) => void;
  /** The editor's ⌘C: the selection onto the clipboard, the one the diagram pastes from too. */
  copySelection: () => Promise<DiagramTemplate | undefined>;
  /** The in-memory copy the editor falls back on when the system clipboard can't be read. */
  localClipboard: MutableRefObject<DiagramTemplate | null>;
  deleteSelection: () => void;
  /** Whether a key or a paste is this editor's to answer: the pointer or the focus is in it. */
  ownsKeyboard: () => boolean;
  /** Take a pasted text that is a diagram in another format; false when it isn't one. */
  pasteOther: (text: string) => boolean;
  /** Whether the hierarchy is up and editable, for the paste listener. */
  active: boolean;
}

/** The ways the arrow keys walk. */
type Step = "up" | "down" | "left" | "right";

const ARROW_STEPS: Record<string, Step | undefined> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** What leads into each cell of the view: its parents in the hierarchy, people and context left out. */
function parentsOf(view: HierarchyView, id: string): string[] {
  return view.links.filter((l) => l.to === id && l.kind !== "actor" && l.kind !== "context").map((l) => l.from);
}

export function useHierarchyBuilding(host: HierarchyBuildingHost) {
  const { readOnly, registry, templateRef, applyTemplate, showToast, setRenamingId } = host;
  // Read through a ref, so the callbacks below keep one identity and the
  // canvas's memoised cells don't redraw on every render of the editor.
  const hostRef = useRef(host);
  hostRef.current = host;

  const undoKey = isMac() ? "⌘Z" : "Ctrl+Z";
  const modKey = isMac() ? "⌘" : "Ctrl+";
  const labelOf = useCallback((id: string) => templateRef.current.nodes.find((n) => n.id === id)?.label?.trim() || id, [templateRef]);
  const gaps = useCallback(
    () => layoutGaps(templateRef.current, modeLayoutOptions(hostRef.current.modeRef.current)),
    [templateRef],
  );
  const focus = () => hostRef.current.focusStackRef.current.at(-1) ?? null;
  /** Ids the view draws as boxes of their own: cells, people, loose boxes. */
  const drawnBoxes = (ids: readonly string[]) => {
    const view = hostRef.current.viewRef.current;
    return !!view && ids.every((id) => view.cellOf[id] === id);
  };

  /**
   * The box that just got its name field from an add: while it is open,
   * Enter names it and makes the next one beside it, the way a list is typed.
   * Renaming a box that was already there, Enter only names it.
   */
  const runRef = useRef<string | null>(null);

  // ── Picking ───────────────────────────────────────────────────────────────

  /**
   * A press on a cell picks it: the editor's selection, so Escape drops it,
   * ⌘Z keeps it and the diagram has it selected when it comes back. Said to
   * the selection directly as well as to the canvas's nodes, because the
   * canvas that would report it is not mounted while the hierarchy is up.
   * With ⇧ or ⌘, the cell joins the boxes picked, or leaves them.
   */
  const pick = useCallback((id: string | null, extend = false) => {
    const { setNodes, setEdges, setSelection, selection } = hostRef.current;
    let ids: string[] = id ? [id] : [];
    if (extend && id) {
      const view = hostRef.current.viewRef.current;
      const kept = selection.nodes.filter((n) => view?.cellOf[n] === n);
      ids = kept.includes(id) ? kept.filter((n) => n !== id) : [...kept, id];
    }
    const picked = new Set(ids);
    setNodes((current) => current.map((n) => (!!n.selected === picked.has(n.id) ? n : { ...n, selected: picked.has(n.id) })));
    setEdges((current) => (current.some((e) => e.selected) ? current.map((e) => (e.selected ? { ...e, selected: false } : e)) : current));
    setSelection(ids, []);
  }, []);

  /** A line picked with a press on it: the editor's selection, so Delete removes it. */
  const pickLine = useCallback((edgeIds: string[]) => {
    const { setNodes, setEdges, setSelection } = hostRef.current;
    const picked = new Set(edgeIds);
    setNodes((current) => (current.some((n) => n.selected) ? current.map((n) => (n.selected ? { ...n, selected: false } : n)) : current));
    setEdges((current) => current.map((e) => (!!e.selected === picked.has(e.id) ? e : { ...e, selected: picked.has(e.id) })));
    setSelection([], edgeIds);
  }, []);

  // ── Adding ────────────────────────────────────────────────────────────────

  /**
   * The kind a box added from the hierarchy is: the kind of the box it is
   * added beside, as the canvas's quick-add arrows make — unless that is a
   * mark rather than a step (a gateway, an event, a dot, a person, a frame, a
   * note), when it is the kind most of the document's steps are.
   */
  const kindToAdd = useCallback(
    (...beside: Array<string | undefined>): string => {
      const people = new Set(actorKindsOf(registry));
      const step = (kind: string) => {
        const def = kindDef(registry, kind);
        return !def.container && !def.annotation && !isGlyphShape(def.shape) && !registry.pointKinds.includes(kind) && !people.has(kind);
      };
      for (const kind of beside) if (kind && step(kind)) return kind;
      const counts = new Map<string, number>();
      for (const n of templateRef.current.nodes) {
        const kind = n.kind as string;
        if (step(kind)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      }
      let best = "service";
      let most = 0;
      for (const [kind, count] of counts) {
        if (count > most) {
          best = kind;
          most = count;
        }
      }
      return best;
    },
    [registry, templateRef],
  );

  /** A new box's makings, as the canvas's own add makes one: its default name, icon, size and rows. */
  const freshBox = useCallback((kind: string) => {
    const fresh = hostRef.current.freshNode(kind);
    const data = fresh.data as DiagramNodeData;
    return {
      id: fresh.id,
      kind,
      label: data.label,
      icon: data.icon,
      description: "",
      ...(data.fields ? { fields: data.fields } : {}),
      ...(data.date ? { date: data.date } : {}),
      w: fresh.width!,
      h: fresh.height!,
    };
  }, []);

  /**
   * After a box is made in the hierarchy: kept in view while nothing connects
   * it (`loose`), shown where the view would hide it — added above a box in a
   * fold, or below a folded one, it may be drawn only as context or folded
   * away — as search shows an element, and open for its name.
   */
  const settle = useCallback(
    (nodeId: string, loose: boolean, name = true) => {
      const { keep, hierarchyKinds, belowRef, showAllRef, reveal } = hostRef.current;
      if (loose) keep(nodeId);
      const view = hierarchyView(templateRef.current, {
        ...hierarchyKinds,
        ...(loose ? { keep: [...(hierarchyKinds.keep ?? []), nodeId] } : {}),
        openEmpty: true,
        focusId: focus(),
        below: belowRef.current,
        showAll: showAllRef.current,
      });
      const drawn = view.cellOf[nodeId] === nodeId && view.cells.some((c) => c.id === nodeId && (c.role === "cell" || c.role === "actor"));
      if (!drawn) reveal(nodeId);
      if (name) {
        runRef.current = nodeId;
        setRenamingId(nodeId);
      }
    },
    [templateRef, setRenamingId],
  );

  /**
   * Add a box above a cell of the hierarchy (one that leads into it), below it
   * (one it leads to), or beside it on its left or right (a sibling, fed by
   * what feeds it, so what is above the two spans both — beside a top box,
   * another top box): placed at the best fit on the canvas, picked, and open
   * for its name.
   */
  const add = useCallback(
    (id: string, place: HierarchyAddPlace, label?: string): string | null => {
      if (readOnly) return null;
      const current = templateRef.current;
      const anchor = current.nodes.find((n) => n.id === id);
      if (!anchor) return null;
      const node = { ...freshBox(kindToAdd(anchor.kind as string)), ...(label ? { label } : {}) };
      const beside = place === "left" || place === "right";
      const result = beside
        ? addSibling(current, id, { side: place === "left" ? "before" : "after", node, containerKinds: registry.containerKinds, nodeGap: gaps().nodeGap })
        : addConnected(current, id, { direction: place === "above" ? "before" : "after", node, containerKinds: registry.containerKinds, ...gaps() });
      if (!result) return null;
      if (!applyTemplate(result.template, { fit: false, select: { nodes: [result.nodeId] } })) return null;
      settle(result.nodeId, beside && !(result as { edgeIds: string[] }).edgeIds.length, !label);
      const moved = beside && result.moved.length ? `, and moved ${result.moved.length} along to make room` : "";
      showToast(`Added ${label ? `${label} ` : ""}${beside ? "beside it" : place}${moved} · ${undoKey} to undo`);
      return result.nodeId;
    },
    [readOnly, templateRef, freshBox, kindToAdd, registry, gaps, applyTemplate, settle, showToast, undoKey],
  );

  /** Every cell offers all four: beside a top box is another top box. */
  const canAdd = useCallback((_id: string, _place: HierarchyAddPlace) => true, []);

  /** An empty level's first box: at the top, or the first inside the box whose level this is. */
  const addFirst = useCallback(() => {
    if (readOnly) return;
    const level = focus();
    const node = freshBox(kindToAdd());
    // Inside a box, clear of the room a level's own frame keeps for its name.
    const next = addNodeTo(templateRef.current, { ...node, parentId: level, x: level ? 40 : 0, y: level ? 64 : 0 });
    if (!applyTemplate(next, { fit: false, select: { nodes: [node.id] } })) return;
    settle(node.id, true);
    showToast(`Added the first box · ${undoKey} to undo`);
  }, [readOnly, freshBox, kindToAdd, templateRef, applyTemplate, settle, showToast, undoKey]);

  /** Someone who uses the picked box, beside the hierarchy: a person, with a line to it. */
  const addPerson = useCallback(
    (id: string) => {
      if (readOnly) return;
      const current = templateRef.current;
      if (!current.nodes.some((n) => n.id === id)) return;
      const kind = actorKindsOf(registry)[0] ?? "actor";
      const node = { ...freshBox(kind), label: "User" };
      const result = addConnected(current, id, { direction: "before", node, containerKinds: registry.containerKinds, ...gaps() });
      if (!result || !applyTemplate(result.template, { fit: false, select: { nodes: [result.nodeId] } })) return;
      settle(result.nodeId, false);
      showToast(`Added someone who uses ${labelOf(id)} · ${undoKey} to undo`);
    },
    [readOnly, templateRef, registry, freshBox, gaps, applyTemplate, settle, showToast, labelOf, undoKey],
  );

  /** A copy of the picked box beside it: the same box, fed by what feeds it, open for a new name. */
  const duplicate = useCallback(
    (id: string) => {
      if (readOnly) return;
      const current = templateRef.current;
      const source = current.nodes.find((n) => n.id === id);
      if (!source) return;
      const { id: _id, x: _x, y: _y, parentId: _parent, zoneId: _zone, ...copy } = source;
      const result = addSibling(current, id, {
        side: "after",
        node: { ...copy, id: uniqueId(current, source.label || (source.kind as string)) },
        containerKinds: registry.containerKinds,
        nodeGap: gaps().nodeGap,
      });
      if (!result || !applyTemplate(result.template, { fit: false, select: { nodes: [result.nodeId] } })) return;
      settle(result.nodeId, !result.edgeIds.length);
      showToast(`Duplicated ${labelOf(id)} · ${undoKey} to undo`);
    },
    [readOnly, templateRef, registry, gaps, applyTemplate, settle, showToast, labelOf, undoKey],
  );

  // ── Rewiring ──────────────────────────────────────────────────────────────

  /** An above or below handle dragged onto another box: a line between the two. */
  const connect = useCallback(
    (sourceId: string, targetId: string) => {
      if (readOnly) return;
      const result = connectBoxes(templateRef.current, sourceId, targetId);
      if (!result) {
        showToast(`${labelOf(sourceId)} already leads to ${labelOf(targetId)}`);
        return;
      }
      if (!applyTemplate(result.template, { fit: false })) return;
      showToast(`Connected ${labelOf(sourceId)} → ${labelOf(targetId)} · ${undoKey} to undo`);
    },
    [readOnly, templateRef, applyTemplate, showToast, labelOf, undoKey],
  );

  /**
   * Boxes hung under another, one after the next: each `moveUnder` reads what
   * the one before made. Those that can't go (already there, or `parentId`
   * is in their branch) are left as they are. The document, and which went.
   */
  const hangUnder = useCallback(
    (ids: readonly string[], parentId: string) => {
      let next = templateRef.current;
      const moved: string[] = [];
      for (const id of ids) {
        if (id === parentId) continue;
        // Rewired, and placed beside the new parent's other children at the document's gaps.
        const result = moveUnder(next, id, parentId, { containerKinds: registry.containerKinds, actorKinds: actorKindsOf(registry), ...gaps() });
        if (!result) continue;
        next = result.template;
        moved.push(id);
      }
      return { template: next, moved };
    },
    [templateRef, registry, gaps],
  );

  /**
   * A box dropped on the middle of another: hung under it — and, when it is
   * one of several boxes picked, all of them with it.
   */
  const moveUnderBox = useCallback(
    (id: string, parentId: string) => {
      if (readOnly) return;
      const { selection } = hostRef.current;
      const group = selection.nodes.length > 1 && selection.nodes.includes(id) && drawnBoxes(selection.nodes) ? selection.nodes : [id];
      const { template: next, moved } = hangUnder(group, parentId);
      if (!moved.length) {
        showToast(`${labelOf(id)} can't hang under ${labelOf(parentId)}: it is already there, or ${labelOf(parentId)} is under it`);
        return;
      }
      if (!applyTemplate(next, { fit: false, select: { nodes: moved } })) return;
      const what = moved.length === 1 ? labelOf(moved[0]!) : `${moved.length} boxes`;
      showToast(`Moved ${what} under ${labelOf(parentId)} · ${undoKey} to undo`);
    },
    [readOnly, hangUnder, applyTemplate, showToast, labelOf, undoKey],
  );

  /**
   * A box dropped at another place among its siblings: the row in its new
   * order. When it is one of several siblings picked, they go with it, in
   * the order they stood, right after it.
   */
  const reorder = useCallback(
    (orderedIds: string[], movedId?: string) => {
      if (readOnly) return;
      const picked = new Set(hostRef.current.selection.nodes);
      let order = orderedIds;
      if (movedId && picked.has(movedId) && picked.size > 1) {
        const others = orderedIds.filter((id) => id !== movedId && picked.has(id));
        if (others.length) {
          const rest = orderedIds.filter((id) => !others.includes(id));
          const at = rest.indexOf(movedId) + 1;
          order = [...rest.slice(0, at), ...others, ...rest.slice(at)];
        }
      }
      const result = reorderSiblings(templateRef.current, order, { containerKinds: registry.containerKinds });
      if (!result || !result.moved.length) return;
      applyTemplate(result.template, { fit: false });
    },
    [readOnly, templateRef, registry, applyTemplate],
  );

  /**
   * One level in: under the sibling before it on its row — the box above it,
   * as an outline reads. Null-safe: a box first on its row stays.
   */
  const indent = useCallback(
    (id: string): boolean => {
      if (readOnly) return false;
      const view = hostRef.current.viewRef.current;
      if (!view) return false;
      const row = hierarchyRowSiblings(view, id);
      const at = row.findIndex((c) => c.id === id);
      const before = at > 0 ? row[at - 1] : undefined;
      if (!before) {
        showToast(`${labelOf(id)} is first on its row: nothing before it to go under`);
        return false;
      }
      const { template: next, moved } = hangUnder([id], before.id);
      if (!moved.length || !applyTemplate(next, { fit: false, select: { nodes: [id] } })) return false;
      showToast(`${labelOf(id)} under ${labelOf(before.id)} · ${undoKey} to undo`);
      return true;
    },
    [readOnly, hangUnder, applyTemplate, showToast, labelOf, undoKey],
  );

  /**
   * One level out: under what its parent hangs from, right after the parent
   * on that row — or, with its parent a top box, a top box itself (its lines
   * in are taken away, and it is kept in the view).
   */
  const outdent = useCallback(
    (id: string): boolean => {
      if (readOnly) return false;
      const { viewRef, hierarchyKinds, keep } = hostRef.current;
      const view = viewRef.current;
      if (!view) return false;
      const [parent] = parentsOf(view, id);
      if (!parent) {
        showToast(`${labelOf(id)} is already at the top`);
        return false;
      }
      const [grand] = parentsOf(view, parent);
      let next: DiagramTemplate;
      if (grand) {
        const hung = hangUnder([id], grand);
        if (!hung.moved.length) return false;
        next = hung.template;
        // Right after the box it was under, as an outline steps out.
        const after = hierarchyView(next, { ...hierarchyKinds, focusId: view.focusId, showAll: view.showAll });
        const row = hierarchyRowSiblings(after, id).map((c) => c.id);
        if (row.includes(parent)) {
          const rest = row.filter((r) => r !== id);
          const order = [...rest.slice(0, rest.indexOf(parent) + 1), id, ...rest.slice(rest.indexOf(parent) + 1)];
          next = reorderSiblings(next, order, { containerKinds: registry.containerKinds })?.template ?? next;
        }
      } else {
        const doc = templateRef.current;
        const into = doc.edges.filter((e) => e.target === id && e.source === parent).map((e) => e.id);
        if (!into.length) return false;
        next = removeElements(doc, { edges: into });
        keep(id);
      }
      if (!applyTemplate(next, { fit: false, select: { nodes: [id] } })) return false;
      showToast(`${labelOf(id)} ${grand ? `under ${labelOf(grand)}` : "at the top"} · ${undoKey} to undo`);
      return true;
    },
    [readOnly, templateRef, registry, hangUnder, applyTemplate, showToast, labelOf, undoKey],
  );

  /** The boxes given framed in a new group, open for its name. */
  const group = useCallback(
    (ids: readonly string[]) => {
      if (readOnly || !ids.length) return;
      const result = groupBoxes(templateRef.current, ids, { containerKinds: registry.containerKinds });
      if (!result) {
        showToast("Only boxes in the same frame can be grouped together");
        return;
      }
      if (!applyTemplate(result.template, { fit: false, select: { nodes: [result.groupId] } })) return;
      setRenamingId(result.groupId);
      showToast(`Grouped ${ids.length} box${ids.length === 1 ? "" : "es"} · ${undoKey} to undo`);
    },
    [readOnly, templateRef, registry, applyTemplate, setRenamingId, showToast, undoKey],
  );

  /** Start the inside of a box: its own level, empty, ready for its first box. */
  const openInside = useCallback(
    (id: string) => {
      if (!templateRef.current.nodes.some((n) => n.id === id)) return;
      const { drillTo, setBelow, focusStackRef } = hostRef.current;
      setRenamingId(null);
      drillTo([...focusStackRef.current, id]);
      setBelow([]);
    },
    [templateRef, setRenamingId],
  );

  /** Which lines of the hierarchy a box can go into: not one into a card's inside, drawn to the card. */
  const canInsert = useMemo(() => lineTakesABox(host.contentTemplate, registry.containerKinds), [host.contentTemplate, registry.containerKinds]);

  /** Set a box into a line of the hierarchy, of the kind its source is (else its target), as the line's own menu does. */
  const insert = useCallback(
    (edgeId: string) => {
      const current = templateRef.current;
      const edge = current.edges.find((e) => e.id === edgeId);
      if (!edge) return;
      const kindOf = (nodeId: string) => current.nodes.find((n) => n.id === nodeId)?.kind as string | undefined;
      hostRef.current.insertIntoLine(edgeId, kindToAdd(kindOf(edge.source), kindOf(edge.target)));
    },
    [templateRef, kindToAdd],
  );

  /** A name typed into a cell of the hierarchy. */
  const rename = useCallback(
    (id: string, label: string) => {
      if (readOnly) return;
      const current = templateRef.current;
      if (!current.nodes.some((n) => n.id === id)) return;
      applyTemplate(updateNode(current, id, { label }), { fit: false });
    },
    [readOnly, templateRef, applyTemplate],
  );

  /**
   * A key in a cell's name field, after the name is in: Enter on a box just
   * added makes the next one beside it, open for its name; Tab takes it a
   * level in, ⇧Tab a level out, and the field stays open on it.
   */
  const [nextBox, setNextBox] = useState<HierarchyNextBox | null>(null);

  const nameKey = useCallback(
    (id: string, key: HierarchyNameKey) => {
      if (readOnly) return;
      if (key === "enter") {
        // A box's: never a person's, who stands beside the hierarchy rather than in it.
        const role = hostRef.current.viewRef.current?.cells.find((c) => c.id === id)?.role;
        if (runRef.current === id && (role === "cell" || role === "loose")) setNextBox({ anchor: id, place: "right" });
        runRef.current = null;
        return;
      }
      const run = runRef.current === id;
      if (key === "tab" ? indent(id) : outdent(id)) {
        // The field again, on the box where it now stands.
        window.setTimeout(() => {
          if (run) runRef.current = id;
          setRenamingId(id);
        }, 0);
      }
    },
    [readOnly, add, indent, outdent, setRenamingId],
  );

  // Gone with the box it waits beside (an undo took it), and with the view.
  useEffect(() => {
    if (!nextBox) return;
    if (!host.active || !hostRef.current.viewRef.current?.cells.some((c) => c.id === nextBox.anchor)) setNextBox(null);
  });

  /**
   * The next box's name field: a name makes the box where it was drawn, and
   * the next one waits beside that; Tab takes it under the box it is beside,
   * ⇧Tab back beside it — or, beside a box already, beside that box's parent.
   */
  const next = useCallback(
    (event: HierarchyNextEvent) => {
      const at = nextBox;
      if (!at || readOnly) return setNextBox(null);
      if (event.kind === "cancel") return setNextBox(null);
      if (event.kind === "move") {
        if (event.direction === "in") {
          if (at.place === "right") setNextBox({ anchor: at.anchor, place: "below" });
          return;
        }
        if (at.place === "below") return setNextBox({ anchor: at.anchor, place: "right" });
        const view = hostRef.current.viewRef.current;
        const [parent] = view ? parentsOf(view, at.anchor) : [];
        if (parent) setNextBox({ anchor: parent, place: "right" });
        return;
      }
      const made = add(at.anchor, at.place === "right" ? "right" : "below", event.name);
      setNextBox(made ? { anchor: made, place: "right" } : null);
    },
    [nextBox, readOnly, add],
  );

  // ── The clipboard: the editor's own, shared with the diagram ─────────────

  /**
   * What the clipboard held pasted in the hierarchy: under the picked box, or
   * on the level, with none picked.
   *  - Boxes copied in this editor (here or in the diagram): copies of them,
   *    hung under the picked box and placed beside it.
   *  - Text: an outline — each line a box, indented lines under the line
   *    above them; one line is one box, named by it. Mermaid and the like
   *    come in as the diagram they are.
   */
  const paste = useCallback(
    (text: string | null, underId: string | null) => {
      if (readOnly) return;
      const current = templateRef.current;
      const under = underId && current.nodes.some((n) => n.id === underId) ? underId : null;
      const fragment = text ? parseFragment(text, registryValidateOptions(registry)) : hostRef.current.localClipboard.current;
      const level = under ? (current.nodes.find((n) => n.id === under)?.parentId ?? null) : focus();
      if (fragment?.nodes.length) {
        const pasted = pasteFragment(current, fragment, { ...registryValidateOptions(registry), offset: 0 });
        const fresh = new Set(pasted.newNodeIds);
        const roots = pasted.newNodeIds.filter((id) => {
          const parent = pasted.template.nodes.find((n) => n.id === id)?.parentId;
          return !parent || !fresh.has(parent);
        });
        let next: DiagramTemplate = {
          ...pasted.template,
          nodes: pasted.template.nodes.map((n) => (roots.includes(n.id) ? { ...n, parentId: level } : n)),
        };
        if (under) {
          for (const root of roots) {
            if (next.edges.some((e) => e.target === root && fresh.has(e.source))) continue;
            next = connectBoxes(next, under, root)?.template ?? next;
          }
        }
        next = placeAdded(next, roots, { containerKinds: registry.containerKinds, ...gaps() }).template;
        if (!applyTemplate(next, { fit: false, select: { nodes: roots } })) return;
        for (const root of roots) if (!under) hostRef.current.keep(root);
        if (roots.length === 1) settle(roots[0]!, !under, false);
        const what = roots.length === 1 ? labelOf(roots[0]!) : `${roots.length} boxes`;
        showToast(`Pasted ${what}${under ? ` under ${labelOf(under)}` : ""} · ${undoKey} to undo`);
        return;
      }
      if (text && hostRef.current.pasteOther(text)) return;
      const items = text ? parseOutline(text) : [];
      if (!items.length) {
        showToast("Nothing on the clipboard to paste here");
        return;
      }
      const result = addOutline(current, items, {
        under,
        frame: level,
        kind: kindToAdd(under ? (current.nodes.find((n) => n.id === under)?.kind as string) : undefined),
        containerKinds: registry.containerKinds,
        actorKinds: actorKindsOf(registry),
        ...gaps(),
      });
      if (!result || !result.nodeIds.length) return;
      const tops = result.nodeIds.filter((id) => !result.template.edges.some((e) => e.target === id && result.nodeIds.includes(e.source)));
      if (!applyTemplate(result.template, { fit: false, select: { nodes: tops } })) return;
      if (!under) for (const id of tops) hostRef.current.keep(id);
      const count = result.nodeIds.length;
      showToast(`Pasted ${count === 1 ? labelOf(result.nodeIds[0]!) : `an outline of ${count} boxes`}${under ? ` under ${labelOf(under)}` : ""} · ${undoKey} to undo`);
    },
    [readOnly, templateRef, registry, gaps, applyTemplate, settle, showToast, labelOf, kindToAdd, undoKey],
  );

  /**
   * ⌘V while the hierarchy is up, through the paste event rather than an
   * async clipboard read: it carries the text with no permission prompt, in a
   * browser and a VS Code webview alike. The keydown leaves ⌘V's default be
   * so this fires; a field with the focus pastes into itself, as ever.
   */
  /**
   * Where the paste goes: under the one box picked, else on the level.
   */
  const pasteTarget = () => {
    const { selection } = hostRef.current;
    return selection.nodes.length === 1 && !selection.edges.length && drawnBoxes(selection.nodes) ? selection.nodes[0]! : null;
  };
  /** ⌘V's wait for its paste event, which Safari sends only to a field: past it, the clipboard is read instead. */
  const pasteWait = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!host.active || readOnly) return;
    const onPaste = (event: ClipboardEvent) => {
      if (!hostRef.current.ownsKeyboard()) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      window.clearTimeout(pasteWait.current);
      event.preventDefault();
      paste(event.clipboardData?.getData("text/plain") || null, pasteTarget());
    };
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.clearTimeout(pasteWait.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host.active, readOnly, paste]);
  /**
   * The clipboard read the way the diagram reads it, when no paste event came:
   * the system clipboard's text where it can be read, else the editor's own copy.
   */
  const pasteFromClipboard = useCallback(async () => {
    const under = pasteTarget();
    let text: string | null = null;
    try {
      if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
    } catch {
      // Not allowed: the editor's own copy is what there is.
    }
    paste(text || null, under);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paste]);

  /** ⌘C: the picked boxes onto the editor's clipboard, the diagram's too. */
  const copy = useCallback(async () => {
    const { selection, copySelection } = hostRef.current;
    const ids = selection.nodes;
    if (!ids.length) return;
    await copySelection();
    const what = ids.length === 1 ? labelOf(ids[0]!) : `${ids.length} boxes`;
    showToast(`Copied ${what} · ${modKey}V pastes under the box you pick, or in the diagram`);
  }, [labelOf, showToast, modKey]);

  // ── Keys ──────────────────────────────────────────────────────────────────

  /**
   * The walk from one box to the next: up to what leads in, down to what it
   * leads to, along the row to the next box.
   */
  const walk = useCallback((id: string, step: Step): string | null => {
    const view = hostRef.current.viewRef.current;
    const me = view?.cells.find((c) => c.id === id);
    if (!view || !me) return null;
    const boxes = view.cells.filter((c) => c.role === "cell" || c.role === "loose" || c.role === "actor");
    const at = (cid: string) => boxes.find((c) => c.id === cid);
    if (step === "up" || step === "down") {
      const ends = view.links
        .filter((l) => (step === "up" ? l.to === id : l.from === id) && l.kind !== "context")
        .map((l) => at(step === "up" ? l.from : l.to))
        .filter((c): c is NonNullable<typeof c> => !!c)
        .sort((p, q) => p.x - q.x);
      return ends[0]?.id ?? null;
    }
    const row = boxes.filter((c) => c.id !== id && c.y === me.y && (step === "left" ? c.x < me.x : c.x > me.x));
    row.sort((p, q) => (step === "left" ? q.x - p.x : p.x - q.x));
    return row[0]?.id ?? null;
  }, []);

  /**
   * The hierarchy's keys, what is picked there being the selection: true when
   * the key was one of them, and the editor's own handling stops. Only what
   * the view draws is acted on — never a selection carried over from the
   * diagram that this reading leaves out or holds inside a box.
   */
  const handleKey = useCallback(
    (event: KeyboardEvent, mod: boolean): boolean => {
      const { selection, deleteSelection } = hostRef.current;
      const key = event.key.toLowerCase();
      const view = hostRef.current.viewRef.current;
      const drawn =
        !!view &&
        selection.nodes.every((id) => view.cellOf[id] === id) &&
        selection.edges.every((id) => view.links.some((link) => link.edgeIds.includes(id)));
      const one = drawn && selection.nodes.length === 1 && !selection.edges.length ? selection.nodes[0]! : null;
      const boxes = drawn && selection.nodes.length > 0 && !selection.edges.length;
      if (!readOnly && (event.key === "Delete" || event.key === "Backspace") && (selection.nodes.length || selection.edges.length)) {
        event.preventDefault();
        if (drawn) deleteSelection();
        return true;
      }
      if (!readOnly && mod && !event.shiftKey && !event.altKey && ["c", "x", "d", "v"].includes(key)) {
        // ⌘V's default is left alone: the paste event it fires is what pastes.
        // Where none comes (Safari sends it only to a field), the clipboard is read.
        if (key === "v") {
          window.clearTimeout(pasteWait.current);
          pasteWait.current = window.setTimeout(() => void pasteFromClipboard(), 80);
          return true;
        }
        event.preventDefault();
        if (key === "d") {
          if (one) duplicate(one);
        } else if (boxes) {
          void copy().then(() => {
            if (key === "x") deleteSelection();
          });
        }
        return true;
      }
      // Tab a level in, ⇧Tab a level out, as an outline is built — while
      // the focus is on the hierarchy or nowhere in particular: from a
      // control (the toolbar's, a menu's), Tab moves the focus on as ever.
      const target = event.target instanceof HTMLElement ? event.target : null;
      const onView = !target || target === document.body || target.classList.contains("as-root") || !!target.closest(".as-hier");
      if (!readOnly && event.key === "Tab" && one && onView && !mod && !event.altKey) {
        event.preventDefault();
        if (event.shiftKey) outdent(one);
        else indent(one);
        return true;
      }
      const step = ARROW_STEPS[event.key];
      if (step && one && !mod && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        const next = walk(one, step);
        if (next) pick(next);
        return true;
      }
      return false;
    },
    [readOnly, duplicate, copy, indent, outdent, walk, pick, pasteFromClipboard],
  );

  return {
    pick,
    pickLine,
    add,
    canAdd,
    addFirst,
    addPerson,
    duplicate,
    connect,
    moveUnder: moveUnderBox,
    reorder,
    indent,
    outdent,
    group,
    openInside,
    insert,
    canInsert,
    rename,
    nameKey,
    nextBox,
    next,
    paste,
    copy,
    handleKey,
  };
}

export type HierarchyBuilding = ReturnType<typeof useHierarchyBuilding>;
