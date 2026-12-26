import { useEffect, useRef } from "react";
import { UiIcon } from "@mosphere/better-diagrams";

/**
 * Settings, as a sheet down the right side of the window: as tall as the
 * window whatever is in it, its heading in place and the rest scrolling under
 * it. It covers nothing in shade, so a view setting is seen to take effect on
 * the diagram as it is ticked.
 *
 * It goes on Escape, on its ✕, and on a press anywhere else. `opener` is the
 * button that opens it: a press there is the button's own to answer, and it
 * has the focus back when the sheet is dismissed from the keyboard.
 */
export function SettingsSheet({ opener, onClose, children }) {
  const sheet = useRef(null);
  const body = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  // A form that opens the sheet has focus on its field already; otherwise the
  // part that scrolls takes it, so the keys scroll it and Tab goes into it.
  useEffect(() => {
    if (!sheet.current?.contains(document.activeElement)) body.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (!sheet.current?.contains(event.target) && !opener.current?.contains(event.target)) close.current();
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [opener]);

  const dismiss = () => {
    opener.current?.focus({ preventScroll: true });
    onClose();
  };

  return (
    <aside
      ref={sheet}
      className="app__sheet"
      role="dialog"
      aria-label="Settings"
      // Keys pressed in here are the sheet's: Escape closes it and leaves the
      // editor on the level it is on, and Delete leaves its selection alone.
      // ⌘S, ⌘L and the like are the app's wherever they are pressed.
      onKeyDown={(event) => {
        if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
        if (event.key === "Escape") dismiss();
      }}
    >
      <div className="app__sheet-head">
        <h2 className="app__sheet-title">Settings</h2>
        <button type="button" className="app__sheet-close" aria-label="Close settings" title="Close (Esc)" onClick={dismiss}>
          <UiIcon name="close" size={16} />
        </button>
      </div>
      <div ref={body} className="app__sheet-body" tabIndex={-1}>
        {children}
      </div>
    </aside>
  );
}
