/**
 * history-view.tsx — the canvas as it stood at a moment of its run history.
 *
 * A DISPLAY pass, like the date timeline's: the editor keeps holding the
 * present, and each card whose state was different then is shown with that
 * state (its `data`, stage, check, gates and links), rebuilt by `stateAt`
 * from the events after the moment. Nothing is written; editing still edits
 * the present. The bar steps from one recorded moment to the next.
 */
import type { Node } from "@xyflow/react";
import type { DiagramNodeData, DiagramTemplate } from "../contract/schema";
import type { StateEvent } from "../contract/events";
import { UiIcon } from "./ui-icons";

/** The canvas's nodes with each one's state as `then` had it — only those that differ. */
export function applyHistoryView(nodes: Node[], then: DiagramTemplate, now: DiagramTemplate): Node[] {
  const thenById = new Map(then.nodes.map((n) => [n.id, n]));
  const nowById = new Map(now.nodes.map((n) => [n.id, n]));
  return nodes.map((rf) => {
    const past = thenById.get(rf.id);
    if (!past || past === nowById.get(rf.id)) return rf;
    const { data: _data, stage: _stage, done: _done, gates: _gates, links: _links, ...rest } = rf.data as DiagramNodeData;
    return {
      ...rf,
      data: {
        ...rest,
        ...(past.data ? { data: past.data } : {}),
        ...(past.stage ? { stage: past.stage } : {}),
        ...(past.done ? { done: true } : {}),
        ...(past.gates ? { gates: past.gates } : {}),
        ...(past.links ? { links: past.links } : {}),
      },
    };
  });
}

const momentText = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** What happened AT a moment, in a few words: "Payments API · status → passed". */
function happened(events: readonly StateEvent[], at: number, labelOf: (id: string) => string): string {
  const here = events.filter((e) => Date.parse(e.at) === at);
  if (!here.length) return "";
  const first = here[0]!;
  const what = Object.entries(first.set)
    .map(([path, v]) => `${path.replace(/^data\./, "")} → ${v === null ? "cleared" : typeof v === "object" ? "set" : String(v)}`)
    .slice(0, 2)
    .join(", ");
  const who = first.by ? ` (${first.by.replace(/^(agent|person):/, "")})` : "";
  return `${labelOf(first.node)}: ${what}${who}${here.length > 1 ? ` +${here.length - 1}` : ""}`;
}

/**
 * The History bar: which moment the canvas shows, what changed then, steps
 * to the moment before and after, and back to now.
 */
export function HistoryBar({
  moments,
  at,
  events,
  labelOf,
  onAt,
  onExit,
}: {
  /** Every recorded moment, oldest first, in ms. */
  moments: readonly number[];
  at: number;
  events: readonly StateEvent[];
  labelOf: (id: string) => string;
  onAt: (t: number) => void;
  onExit: () => void;
}) {
  // The moment shown is the last one at or before `at`.
  let index = moments.length - 1;
  while (index > 0 && moments[index]! > at) index--;
  const shown = moments[index] ?? at;
  const step = (by: number) => {
    const next = moments[Math.min(moments.length - 1, Math.max(0, index + by))];
    if (next !== undefined) onAt(next);
  };
  return (
    <div className="as-historybar" role="region" aria-label="Run history">
      <span className="as-historybar__title">
        <UiIcon name="clock" />
        History
      </span>
      <button type="button" className="as-btn as-btn--icon" aria-label="Earlier moment" disabled={index <= 0} onClick={() => step(-1)}>
        ‹
      </button>
      <input
        type="range"
        className="as-historybar__range"
        min={0}
        max={Math.max(0, moments.length - 1)}
        value={index}
        aria-label="Moment"
        aria-valuetext={momentText(shown)}
        onChange={(event) => {
          const t = moments[Number(event.target.value)];
          if (t !== undefined) onAt(t);
        }}
      />
      <button
        type="button"
        className="as-btn as-btn--icon"
        aria-label="Later moment"
        disabled={index >= moments.length - 1}
        onClick={() => step(1)}
      >
        ›
      </button>
      <span className="as-historybar__when">{momentText(shown)}</span>
      <span className="as-historybar__what" title="What changed at this moment">
        {happened(events, shown, labelOf)}
      </span>
      <span className="as-historybar__count">
        {index + 1} of {moments.length}
      </span>
      <button type="button" className="as-btn" onClick={onExit}>
        Back to now
      </button>
    </div>
  );
}
