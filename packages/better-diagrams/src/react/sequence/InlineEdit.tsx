/**
 * InlineEdit.tsx — the field a name, a message label, a guard or a note's
 * text turns into while it is being typed on the canvas.
 *
 * It holds its own draft and hands over the text once, when it is done:
 * Enter or leaving the field keeps it, Esc leaves things as they were. A note
 * is several lines, so there ⇧Enter starts a new line and Enter still keeps.
 * Nothing it receives reaches the canvas: a press would start a drag, a
 * double-click would start another edit, and a key would run a shortcut.
 * Opened off the canvas's edge, it brings itself into view.
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { useReactFlow } from "@xyflow/react";
import { isGlobalChord } from "../keys";
import { bringIntoView } from "./into-view";

export function InlineEdit({
  value,
  className,
  label,
  multiline = false,
  onCommit,
  onCancel,
}: {
  value: string;
  className?: string;
  /** The field's accessible name: "Participant name", "Message label"… */
  label: string;
  multiline?: boolean;
  /** The text as typed, trimmed. Not called when it is empty or unchanged. */
  onCommit: (next: string) => void;
  /** Done without a change: Esc, or the text left empty or as it was. */
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // Enter and blur both finish; whichever comes first is the one that counts.
  const done = useRef(false);

  const flow = useReactFlow();
  useEffect(() => {
    // Off the canvas, the browser would scroll the page or a wrapper to the
    // field, which leaves the canvas out of step with the pointer: pan instead.
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
    bringIntoView(ref.current, flow);
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    if (keep && next && next !== value) onCommit(next);
    else onCancel();
  };

  const common = {
    ref,
    className: `${className ?? ""} as-seq-inline nodrag nopan`.trim(),
    value: draft,
    "aria-label": label,
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    onBlur: () => finish(true),
    onPointerDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onDoubleClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onContextMenu: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onKeyDown: (event: ReactKeyboardEvent) => {
      // ⌘S takes the text with it, and is not this field's key to keep.
      if (isGlobalChord(event.nativeEvent)) return flushSync(() => finish(true));
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      } else if (event.key === "Enter" && !(multiline && event.shiftKey)) {
        event.preventDefault();
        finish(true);
      }
    },
  };

  return multiline ? <textarea {...common} rows={3} /> : <input {...common} />;
}
