/**
 * Arranging.tsx — what a diagram being arranged looks like while it is: a small
 * one that keeps doing the same. Boxes that lie anyhow slide into rows, the
 * lines between them draw themselves, and it starts over.
 *
 * Only `transform` and `opacity` move, which a browser animates off the page's
 * own thread: it keeps going even where the arranging is done on that thread.
 */
import { useEffect, useRef } from "react";
import type { DiagramTemplate } from "../contract/schema";

/** Five boxes by where they end up, and the lines between them: the stylesheet has where each starts. */
const BOXES = ["top", "left", "right", "low", "end"] as const;
const LINES = ["stem", "bar", "drop-left", "drop-right", "last-left", "last-right"] as const;

export function ArrangingMark({ small }: { small?: boolean }) {
  return (
    <div className={`as-arranging__mark${small ? " as-arranging__mark--small" : ""}`} aria-hidden="true">
      {LINES.map((line) => (
        <i key={line} className={`as-arranging__line as-arranging__line--${line}`} />
      ))}
      {BOXES.map((box) => (
        <i key={box} className={`as-arranging__box as-arranging__box--${box}`} />
      ))}
    </div>
  );
}

/** Beside something that shows arrangements, while they are worked out. */
export function ArrangingNote({ children }: { children: string }) {
  return (
    <div className="as-arranging-note" role="status">
      <ArrangingMark small />
      {children}
    </div>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Over the canvas while a diagram is arranged in the background: it can't be
 * edited meanwhile, only called off. A `fresh` one is on its way in and has no
 * arrangement to go back to, so it comes in without the best one.
 */
export function ArrangingVeil({ template, fresh, onStop }: { template: DiagramTemplate; fresh?: boolean; onStop: () => void }) {
  const stop = useRef(onStop);
  stop.current = onStop;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      stop.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="as-arranging">
      <div className="as-arranging__card">
        <ArrangingMark />
        <div className="as-arranging__said" role="status">
          Arranging {count(template.nodes.length, "box", "boxes")} and {count(template.edges.length, "line", "lines")}…
        </div>
        <button type="button" className="as-btn" title={fresh ? "Bring it in now, without the best arrangement (Esc)" : "Leave the diagram as it is (Esc)"} onClick={onStop}>
          {fresh ? "Skip" : "Stop"}
        </button>
      </div>
    </div>
  );
}
