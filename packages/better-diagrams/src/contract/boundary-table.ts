/**
 * boundary-table.ts — every boundary map in a document as a table: a section
 * for each box or group that has one, and in it a row for each source, API,
 * technology and control round it.
 *
 * What is on a map, and on which side, is the level's own answer
 * (`levelNeighbours`), so the table lists what somebody sees on opening the
 * box: what the provider selection or the level itself hides is left out, and
 * what is joined to the box only on the level above is in once the document
 * infers that (`settings.inferBoundary`).
 */
import { LEVEL_SIDES, visibleElements, type DiagramNode, type DiagramTemplate, type LevelSide } from "./schema";
import { isFunctionLevel } from "./function-model";
import { boundaryMapIds, drillableIds, focusPath, levelNeighbours, type LevelNeighbour } from "./scope";

export interface BoundaryTableOptions {
  containerKinds?: readonly string[];
  /** Kinds that are marks with a name and never open: events, gateways, notes. */
  closedKinds?: readonly string[];
}

/** One line between a neighbour and the map: what it says, and the element on the map it goes to. */
export interface BoundaryConnection {
  label: string;
  /** The kind of relationship it is, where the line says so. */
  relation?: string;
  tech: string;
  to: DiagramNode;
}

export interface BoundaryRow {
  side: LevelSide;
  node: DiagramNode;
  /** What it is inside, outermost first. Empty for one that is on this map alone. */
  path: DiagramNode[];
  connections: BoundaryConnection[];
}

export interface BoundarySection {
  /** The box or group the map is of. */
  node: DiagramNode;
  /** What it is inside, outermost first. */
  path: DiagramNode[];
  /** Whether it is an IDEF0 function, whose sides are inputs, outputs and mechanisms. */
  functions: boolean;
  /** Sources first, then APIs, technology and controls. */
  rows: BoundaryRow[];
}

/** The boxes that may have a map, each before what is inside it, with what stands round them. */
function* maps(t: DiagramTemplate, opts: BoundaryTableOptions): Generator<[DiagramNode, LevelNeighbour[]]> {
  const seen = t.zones?.length ? visibleElements(t).nodes : null;
  const opens = new Set([...drillableIds(t).filter((id) => !seen || seen.has(id)), ...boundaryMapIds(t, opts)]);
  const ids = new Set(t.nodes.map((n) => n.id));
  const under = new Map<string | null, DiagramNode[]>();
  for (const n of t.nodes) {
    const parent = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    under.set(parent, [...(under.get(parent) ?? []), n]);
  }
  const waiting = [...(under.get(null) ?? [])].reverse();
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    if (opens.has(n.id)) {
      const round = levelNeighbours(t, n.id, { containerKinds: opts.containerKinds });
      if (round.length) yield [n, round];
    }
    waiting.push(...[...(under.get(n.id) ?? [])].reverse());
  }
}

/** Said in place of a sheet of a document that has no map. */
export const NO_BOUNDARY_MAPS = "This diagram has no boundary maps, so there is nothing to export. A box or group has one once something in it is connected to something outside it.";

export function boundaryTable(t: DiagramTemplate, opts: BoundaryTableOptions = {}): BoundarySection[] {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const nodesOf = (list: readonly string[]) => list.flatMap((id) => byId.get(id) ?? []);
  return [...maps(t, opts)].map(([node, round]) => ({
    node,
    path: nodesOf(focusPath(t, node.id)),
    functions: isFunctionLevel(t, node.id),
    rows: round
      .flatMap(({ nodeId, side, lines }): BoundaryRow[] => {
        const beside = byId.get(nodeId);
        return beside ? [{ side, node: beside, path: beside.parentId === node.id ? [] : nodesOf(focusPath(t, nodeId)), connections: connectionsOf(lines, byId) }] : [];
      })
      .sort((a, b) => LEVEL_SIDES.indexOf(a.side) - LEVEL_SIDES.indexOf(b.side)),
  }));
}

/** What the lines say, once each. */
function connectionsOf(lines: LevelNeighbour["lines"], byId: ReadonlyMap<string, DiagramNode>): BoundaryConnection[] {
  const said = new Map<string, BoundaryConnection>();
  for (const { edge, to: id } of lines) {
    const to = byId.get(id);
    const [label, tech] = [edge.label.trim(), edge.tech?.trim() ?? ""];
    const key = JSON.stringify([label, edge.relation, tech, id]);
    if (to && !said.has(key)) said.set(key, { label, ...(edge.relation ? { relation: edge.relation } : {}), tech, to });
  }
  return [...said.values()];
}
