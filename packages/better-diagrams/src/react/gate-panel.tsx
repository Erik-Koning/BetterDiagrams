/**
 * gate-panel.tsx — what a task or milestone waits on, said where it waits: a
 * speech bubble over its blocked check ("Needs: Security sign-off", "+1"), that
 * grows into a panel when pressed. Pressing the blocked check opens it too.
 *
 * Each gate gets the verb that fits it, never a checkbox (a tick here is an
 * act, not a setting — the inspector is where a gate is set either way):
 *
 *   - a person's sign-off (`setBy: "person"`): **Approve**;
 *   - any other gate: **Confirm** — "yes, this holds now";
 *   - a gate that opens by itself (`until`): no button, but what it is
 *     watching and its value now, and a quiet **Override** for a person who
 *     decides to go ahead anyway.
 *
 * What was just done stays a moment as "✓ Confirmed by Ana · just now" with
 * **Undo**. The tasks it waits on are listed too, each a way to go to it. A
 * reader who can't edit sees all of it without the buttons.
 */
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { gateWatch, type NodeGate } from "../contract/gates";

/** How long a gate just acted on stays in the panel, with Undo. */
const RECENT_MS = 6000;

type Verb = "Confirmed" | "Approved" | "Overridden";

interface Recent {
  gate: NodeGate;
  verb: Verb;
}

/** A value a gate watches, short: 3.4, "yes", "passed". */
function shown(value: unknown): string {
  if (value === true) return "yes";
  if (value === false) return "no";
  if (typeof value === "number") return String(+value.toFixed(2));
  if (typeof value === "string") return value.length > 24 ? `${value.slice(0, 23)}…` : value;
  return "set";
}

export interface GatePanelProps {
  /** The node's open gates, in order. */
  gates: readonly NodeGate[];
  /** The tasks it waits on, not yet done. */
  blockers?: ReadonlyArray<{ id: string; label: string }>;
  /** The node's own `data`, for what an automatic gate is watching. */
  data?: Record<string, unknown>;
  /** A field's name in words: the document's label for it, else the key's. */
  fieldLabel: (key: string) => string;
  /** Who is acting, for "Confirmed by Ana". */
  currentUser?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Mark a gate met, or (Undo) open again. Absent for a reader who can't edit. */
  onSet?: (gateId: string, met: boolean) => void;
  /** Go to a task it waits on. */
  onGoTo?: (taskId: string) => void;
}

export function GatePanel({ gates, blockers = [], data, fieldLabel, currentUser, open, onOpenChange, onSet, onGoTo }: GatePanelProps) {
  const [recent, setRecent] = useState<Recent[]>([]);
  const panel = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLButtonElement>(null);
  const timers = useRef(new Map<string, number>());
  /** What had the focus when it opened (the blocked check), and whether to give it back. */
  const opener = useRef<HTMLElement | null>(null);
  const giveBack = useRef(false);

  // Opened, the panel takes the focus, so the keyboard is where the panel is —
  // the bubble it grew from is gone. Closed from the keyboard (Escape, ×), the
  // focus goes back to the bubble, or to the check that opened it.
  useEffect(() => {
    if (open) {
      const at = document.activeElement;
      opener.current = at instanceof HTMLElement && at !== document.body ? at : null;
      panel.current?.focus({ preventScroll: true });
      return;
    }
    if (!giveBack.current) return;
    giveBack.current = false;
    const back = bubble.current ?? (opener.current?.isConnected ? opener.current : null);
    back?.focus({ preventScroll: true });
  }, [open]);
  const closeFromKeys = () => {
    giveBack.current = true;
    onOpenChange(false);
  };

  // Whatever was acted on fades from the panel after a moment.
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const t of all.values()) window.clearTimeout(t);
    };
  }, []);

  // Closed by Escape, or a press anywhere else — the blocked check excepted,
  // which opens and closes it itself.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.("[data-gate-toggle]")) return;
      onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      giveBack.current = true;
      onOpenChange(false);
    };
    // Both in the capture phase: the check that opened it keeps its keys and
    // presses from the canvas, which would stop them reaching the document.
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onOpenChange]);

  // Nothing left to say: the panel closes by itself.
  const empty = !gates.length && !blockers.length && !recent.length;
  useEffect(() => {
    if (open && empty) onOpenChange(false);
  }, [open, empty, onOpenChange]);

  const act = (gate: NodeGate, verb: Verb) => {
    onSet?.(gate.id, true);
    setRecent((list) => [...list.filter((r) => r.gate.id !== gate.id), { gate, verb }]);
    window.clearTimeout(timers.current.get(gate.id));
    timers.current.set(
      gate.id,
      window.setTimeout(() => {
        timers.current.delete(gate.id);
        setRecent((list) => list.filter((r) => r.gate.id !== gate.id));
      }, RECENT_MS),
    );
  };
  const undo = (r: Recent) => {
    window.clearTimeout(timers.current.get(r.gate.id));
    timers.current.delete(r.gate.id);
    setRecent((list) => list.filter((x) => x.gate.id !== r.gate.id));
    onSet?.(r.gate.id, false);
  };

  const stop = (event: SyntheticEvent) => event.stopPropagation();

  if (!open) {
    if (!gates.length) return null;
    const first = gates[0]!;
    return (
      <div className="as-node__gates nodrag" onPointerDown={stop} onDoubleClick={stop}>
        <button
          ref={bubble}
          type="button"
          className="as-node__gatebubble"
          aria-expanded={false}
          aria-haspopup="true"
          title={`Waiting on: ${gates.map((g) => g.label).join(", ")}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpenChange(true);
          }}
        >
          <span className="as-node__gatetext">Needs: {first.label}</span>
          {gates.length > 1 ? <span className="as-node__gatemore">+{gates.length - 1}</span> : null}
        </button>
      </div>
    );
  }

  const by = currentUser ? ` by ${currentUser}` : "";
  const shownRecent = recent.filter((r) => !gates.some((g) => g.id === r.gate.id));
  return (
    <div className="as-node__gates as-node__gates--open nodrag nopan nowheel" onPointerDown={stop} onDoubleClick={stop} onClick={stop}>
      <div ref={panel} className="as-node__gatepanel" role="group" aria-label="What it waits on" tabIndex={-1}>
        <div className="as-gatepanel__head">
          <span className="as-gatepanel__title">Waiting on</span>
          <button type="button" className="as-gatepanel__close" aria-label="Close" onClick={closeFromKeys}>
            ×
          </button>
        </div>
        {blockers.length ? (
          <div className="as-gatepanel__row">
            <span className="as-gatepanel__label">{blockers.length === 1 ? "A task first" : `${blockers.length} tasks first`}</span>
            <span className="as-gatepanel__tasks">
              {blockers.map((t) =>
                onGoTo ? (
                  <button
                    key={t.id}
                    type="button"
                    className="as-gatepanel__task"
                    title={`Go to ${t.label}`}
                    onClick={() => {
                      onOpenChange(false);
                      onGoTo(t.id);
                    }}
                  >
                    {t.label}
                  </button>
                ) : (
                  <span key={t.id} className="as-gatepanel__task">
                    {t.label}
                  </span>
                ),
              )}
            </span>
          </div>
        ) : null}
        {gates.map((g) => {
          if (g.until) {
            const watched = gateWatch(g, { data });
            const now = watched.map(({ key, value }) =>
              value === undefined ? `${fieldLabel(key)} not reported yet` : `${fieldLabel(key)} now ${shown(value)}`,
            );
            return (
              <div className="as-gatepanel__row" key={g.id}>
                <span className="as-gatepanel__label">{g.label}</span>
                <span className="as-gatepanel__status">
                  Opens by itself{now.length ? ` · ${now.join(" · ")}` : ""}
                </span>
                {onSet ? (
                  <button
                    type="button"
                    className="as-gatepanel__override"
                    title="Go ahead without waiting for it: the run history records who did"
                    onClick={() => act(g, "Overridden")}
                  >
                    Override
                  </button>
                ) : null}
              </div>
            );
          }
          const person = g.setBy === "person";
          return (
            <div className="as-gatepanel__row as-gatepanel__row--act" key={g.id}>
              <span className="as-gatepanel__label">{g.label}</span>
              {onSet ? (
                <button
                  type="button"
                  className="as-btn as-btn--primary as-gatepanel__act"
                  title={person ? "Sign it off: only a person can" : "Say it holds now"}
                  onClick={() => act(g, person ? "Approved" : "Confirmed")}
                >
                  {person ? "Approve" : "Confirm"}
                </button>
              ) : (
                <span className="as-gatepanel__status">{person ? "Waits for a person's approval" : "Not yet confirmed"}</span>
              )}
            </div>
          );
        })}
        {shownRecent.map((r) => (
          <div className="as-gatepanel__row as-gatepanel__row--done" key={r.gate.id} role="status">
            <span className="as-gatepanel__label">{r.gate.label}</span>
            <span className="as-gatepanel__status">
              ✓ {r.verb}
              {by} · just now
            </span>
            <button type="button" className="as-gatepanel__undo" onClick={() => undo(r)}>
              Undo
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
