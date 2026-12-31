/**
 * BoundaryNodes.tsx — what stands round a box's own level when it is seen in
 * Focus or as a Summary (contract/boundary-views.ts): a neighbour drawn as its
 * icon and its name, and the card a side's neighbours are listed on.
 *
 * Both are drawings of nodes the map draws as boxes. A neighbour is still that
 * node: it is selected, renamed, joined and opened as it is on the map. Its
 * words are set line by line from the same measurement the pictures use, so a
 * name breaks in the same place in both.
 */
import { memo, type CSSProperties } from "react";
import { useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { briefText } from "../contract/brief";
import { ghostSourceId, isGhostNodeId, type DiagramNodeData } from "../contract/schema";
import { useStudio } from "./context";
import { SvgIcon } from "./icons";
import { ConnectHandles, InlineName, meetsFilter, NODE_TYPES, nodeAccent } from "./nodes";
import { iconArt, kindDef } from "./registry-types";

type BoundaryNodeType = Node<DiagramNodeData>;

export const BriefNode = memo(function BriefNode({ id, data, selected }: NodeProps<BoundaryNodeType>) {
  const { registry, readOnly, tagFilter, requestCommit, drillInto, navigateToNode, childCounts, dimmedIds, ruleStyles, renamingId, addMoreLike } = useStudio();
  const { updateNodeData } = useReactFlow();
  const def = kindDef(registry, data.kind);
  const scopeGhost = isGhostNodeId(id);
  const docId = scopeGhost ? ghostSourceId(id) : id;
  const rule = ruleStyles?.get(docId);
  const brief = data.brief!;
  const { lines, note } = briefText(data.label, brief);
  // Its icon is the one thing it is told apart by, so it is never without one.
  const art = (rule?.icon ? iconArt(registry, rule.icon) : undefined) ?? iconArt(registry, data.icon) ?? iconArt(registry, def.icon);
  const childCount = scopeGhost ? 0 : (childCounts.get(id) ?? 0);
  const opens = !scopeGhost && (childCount > 0 || !readOnly);
  const dimmed = (tagFilter.length > 0 && !meetsFilter(data.tags, tagFilter)) || (dimmedIds !== null && !dimmedIds.has(docId));
  const said = [data.label, brief.note].filter(Boolean).join(" — ");
  return (
    <>
      <ConnectHandles hidden={readOnly} />
      <div
        className={`as-brief as-brief--${brief.icon}${brief.w !== undefined ? " as-brief--row" : ""}${selected ? " as-brief--selected" : ""}${dimmed ? " as-brief--dimmed" : ""}`}
        style={{ "--as-node-accent": rule?.accent ?? nodeAccent(data, def.accent) } as CSSProperties}
        title={`${said}${scopeGhost ? "\nDouble-click to go to it" : opens ? "\nDouble-click to open it" : ""}`}
        onDoubleClick={scopeGhost ? () => navigateToNode(ghostSourceId(id)) : opens ? () => drillInto(id) : undefined}
      >
        <span className="as-brief__icon" aria-hidden="true">
          {art ? <SvgIcon paths={art.paths} image={art.image} size={15} /> : <span className="as-brief__dot" />}
        </span>
        <div className="as-brief__text">
          {renamingId === id ? (
            <InlineName
              id={id}
              className="as-brief__name"
              value={data.label}
              onMore={data.outside && addMoreLike ? (name, names) => addMoreLike(id, name, names) : undefined}
              onCommit={(label) => {
                updateNodeData(id, { label });
                requestCommit();
              }}
            />
          ) : (
            <div className="as-brief__name">
              {lines.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </div>
          )}
          {note ? <div className="as-brief__note">{note}</div> : null}
        </div>
      </div>
    </>
  );
});

/** What stands for the rest of a crowded side: pressed, they are all there; pressed again, they are not. */
export const LevelMoreNode = memo(function LevelMoreNode({ data }: NodeProps<BoundaryNodeType>) {
  const { registry, openLevelSide } = useStudio();
  const brief = data.brief!;
  const { side, names } = data.more!;
  const { lines, note } = briefText(data.label, brief);
  const art = iconArt(registry, data.icon);
  const opens = names.length > 0;
  return (
    <>
      {/* For its arrow to end at; it takes no line of its own. */}
      <ConnectHandles hidden />
      <button
        type="button"
        className={`as-brief as-brief--${brief.icon} as-brief--more nodrag nopan`}
        aria-label={opens ? `${data.label}: show them all` : data.label}
        title={opens ? `${names.join(", ")}\nPress to show them all` : "Only the ones with the most lines, and a name for the rest"}
        onClick={(event) => {
          event.stopPropagation();
          openLevelSide?.(side, opens);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <span className="as-brief__icon" aria-hidden="true">
          {art ? <SvgIcon paths={art.paths} image={art.image} size={15} /> : <span className="as-brief__dot" />}
        </span>
        <span className="as-brief__text">
          <span className="as-brief__name">
            {lines.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </span>
          {note ? <span className="as-brief__note">{note}</span> : null}
        </span>
      </button>
    </>
  );
});

/** The card one side's neighbours are listed on. They are nodes of their own, over it. */
export const LevelCardNode = memo(function LevelCardNode({ data }: NodeProps<BoundaryNodeType>) {
  return (
    <>
      {/* For its arrow to end at; it takes no line of its own. */}
      <ConnectHandles hidden />
      <div className="as-levelcard">
        <span>{data.label}</span>
        <span className="as-levelcard__count">{data.card?.count}</span>
      </div>
    </>
  );
});

/** Every way the studio's canvas draws a node: a document's own, and a level's three. */
export const CANVAS_NODE_TYPES = { ...NODE_TYPES, brief: BriefNode, levelcard: LevelCardNode, levelmore: LevelMoreNode };
