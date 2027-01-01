/**
 * PickDiagramsModal — "which of these?" for a page with several diagrams.
 *
 * Where the host makes files, any number of them, each in one of its own;
 * where it can't, the one that is wanted here.
 */
import { useState } from "react";

import { Modal } from "./chrome";
import type { ReadIn, TextRead } from "./read-in";

export function PickDiagramsModal({
  source,
  read,
  several,
  draws,
  onCancel,
  onPick,
}: {
  /** What they were read from, by name. */
  source: string;
  read: TextRead;
  /** The host makes files: more than one may be taken. */
  several: boolean;
  /** Without files, the only kind this editor can show. */
  draws: ReadIn["kind"];
  onCancel: () => void;
  onPick: (picked: ReadIn[]) => void;
}) {
  const { diagrams, unread } = read;
  const open = (d: ReadIn) => several || d.kind === draws;
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set(several ? diagrams.keys() : [Math.max(0, diagrams.findIndex(open))]));
  const chosen = diagrams.filter((d, i) => picked.has(i) && open(d));

  return (
    <Modal title={`${diagrams.length} diagrams in ${source}`} onClose={onCancel}>
      <p className="as-modal__body">{several ? "Each one you take opens as a file of its own." : "Which one should open here?"}</p>
      <div className="as-pick-diagrams" role={several ? "group" : "radiogroup"} aria-label={`Diagrams in ${source}`}>
        {diagrams.map((d, i) => (
          <label key={i} className={`as-check as-pick-diagrams__row${open(d) ? "" : " as-pick-diagrams__row--off"}`}>
            <input
              type={several ? "checkbox" : "radio"}
              name="as-pick-diagrams"
              checked={picked.has(i) && open(d)}
              disabled={!open(d)}
              onChange={() =>
                setPicked((prev) => {
                  if (!several) return new Set([i]);
                  const next = new Set(prev);
                  if (!next.delete(i)) next.add(i);
                  return next;
                })
              }
            />
            <span className="as-pick-diagrams__name">{d.name}</span>
            <span className="as-pick-diagrams__said">
              {open(d) ? `${d.what} · ${d.said}` : `${d.what}, which this editor doesn't draw`}
            </span>
          </label>
        ))}
      </div>
      {unread.length ? (
        <ul className="as-pick-diagrams__unread">
          {unread.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
      <div className="as-modal__actions">
        <button type="button" className="as-btn as-btn--outline" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="as-btn as-btn--primary" autoFocus disabled={!chosen.length} onClick={() => onPick(chosen)}>
          {several && chosen.length > 1 ? `Open ${chosen.length} diagrams` : "Open diagram"}
        </button>
      </div>
    </Modal>
  );
}
