/**
 * use-numbers-in.tsx — a spreadsheet's numbers into the diagram that is open:
 * which columns, and what in the file matches nothing here, said before a
 * word of the document changes. contract/import/numbers-csv.ts reads it.
 */
import { useCallback, useRef, useState, type ReactNode } from "react";

import { applyNumbers, numbersNotes, readNumbers, type NumbersColumn, type NumbersKinds, type NumbersRead } from "../contract/import/numbers-csv";
import type { DiagramTemplate } from "../contract/schema";
import { Modal } from "./chrome";

/** The files its picker offers. */
export const NUMBER_FILES = ".csv,.tsv,.txt,text/csv,text/tab-separated-values";

const boxes = (n: number) => `${n} ${n === 1 ? "box" : "boxes"}`;

function NumbersModal({ source, read, onCancel, onApply }: { source: string; read: NumbersRead; onCancel: () => void; onApply: (picked: readonly NumbersColumn[]) => void }) {
  const [off, setOff] = useState<ReadonlySet<NumbersColumn>>(new Set());
  const usable = read.columns.filter((c) => c.values.size > 0);
  const picked = usable.filter((c) => !off.has(c));
  const reached = new Set(picked.flatMap((c) => [...c.values.keys()])).size;
  const notes = numbersNotes(read);
  const said = (c: NumbersColumn) =>
    !c.values.size
      ? "no number for a box here"
      : `${boxes(c.values.size)}${c.id ? (c.changes ? `, ${c.changes} with another number than now` : ", the same as now") : ", a new number"}`;
  return (
    <Modal title={`Numbers from ${source}`} onClose={onCancel}>
      <p className="as-modal__body">
        {read.matched === 0
          ? "None of its rows names a box here, by id or by name."
          : read.matched === read.rows
            ? `${read.rows === 1 ? "Its row names" : `Its ${read.rows} rows each name`} a box here.`
            : `${read.matched} of its ${read.rows} rows name a box here.`}
      </p>
      <div className="as-pick-diagrams" role="group" aria-label={`Numbers in ${source}`}>
        {read.columns.map((c) => (
          <label key={c.label} className={`as-check as-pick-diagrams__row${c.values.size ? "" : " as-pick-diagrams__row--off"}`}>
            <input
              type="checkbox"
              checked={c.values.size > 0 && !off.has(c)}
              disabled={!c.values.size}
              onChange={() =>
                setOff((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(c)) next.add(c);
                  return next;
                })
              }
            />
            <span className="as-pick-diagrams__name">{c.label}</span>
            <span className="as-pick-diagrams__said">{said(c)}</span>
          </label>
        ))}
      </div>
      {notes.length ? (
        <ul className="as-pick-diagrams__unread" aria-label="Not brought in">
          {notes.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
      <div className="as-modal__actions">
        <button type="button" className="as-btn as-btn--outline" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="as-btn as-btn--primary" autoFocus disabled={!picked.length} onClick={() => onApply(picked)}>
          {picked.length ? `Give ${boxes(reached)} ${picked.length === 1 && reached === 1 ? "its number" : "their numbers"}` : "Nothing to bring in"}
        </button>
      </div>
    </Modal>
  );
}

interface NumbersHost {
  template: () => DiagramTemplate;
  kinds: NumbersKinds;
  /** Write it, as one undoable edit. */
  apply: (next: DiagramTemplate) => void;
  /** It is in: the ids its numbers have, how many boxes, and what the document had no room for. */
  done: (ids: readonly string[], count: number, left: readonly string[]) => void;
}

export function useNumbersIn(host: NumbersHost): {
  /** Ask about a table's numbers. False, and nothing asked, when it isn't a table of any. */
  offer: (text: string, source: string) => boolean;
  asking: boolean;
  dialog: ReactNode;
} {
  const hostRef = useRef(host);
  hostRef.current = host;
  const [asked, setAsked] = useState<{ read: NumbersRead; source: string } | null>(null);
  const read = (text: string) => readNumbers(text, hostRef.current.template(), hostRef.current.kinds);
  const offer = useCallback((text: string, source: string) => {
    const found = read(text);
    if (found) setAsked({ read: found, source });
    return !!found;
  }, []);
  return {
    offer,
    asking: !!asked,
    dialog: asked ? (
      <NumbersModal
        source={asked.source}
        read={asked.read}
        onCancel={() => setAsked(null)}
        onApply={(picked) => {
          setAsked(null);
          const { template, apply, done } = hostRef.current;
          const { template: next, ids, left } = applyNumbers(template(), asked.read, (c) => picked.includes(c));
          if (ids.length) apply(next);
          done(ids, new Set(picked.flatMap((c) => [...c.values.keys()])).size, left);
        }}
      />
    ) : null,
  };
}
