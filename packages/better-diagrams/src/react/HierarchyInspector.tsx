/**
 * HierarchyInspector.tsx — what the inspector adds while the hierarchy is up:
 * for one box, what building there does to it, and the size switch between
 * its main controls and all of them; for several, what can be done to them
 * together. The editor lays these into its own inspector bar.
 */
import { InspectorSection } from "./chrome";
import { isMac } from "./keys";

/** One picked box: start or open its inside, duplicate it, and — with "More" — add a user or group its row; delete it. */
export function HierarchyBuildSection({
  frame,
  hasInside,
  rowSize,
  full,
  onOpenInside,
  onDuplicate,
  onAddPerson,
  onGroupRow,
  onDelete,
}: {
  /** The box is a frame (a group, a lane): it has no level of its own to open. */
  frame: boolean;
  hasInside: boolean;
  /** How many boxes stand on its row with it, itself included. */
  rowSize: number;
  /** The inspector is showing every control. */
  full: boolean;
  onOpenInside: () => void;
  onDuplicate: () => void;
  onAddPerson: () => void;
  onGroupRow: () => void;
  onDelete: () => void;
}) {
  const mod = isMac() ? "⌘" : "Ctrl+";
  return (
    <InspectorSection caption="Build">
      {!frame ? (
        <button
          type="button"
          className="as-btn"
          onClick={onOpenInside}
          title={hasInside ? "Open the level inside this box" : "Give this box a level of its own, and start it with a first box"}
        >
          {hasInside ? "Open inside" : "Start inside"}
        </button>
      ) : null}
      <button type="button" className="as-btn" onClick={onDuplicate} title={`A copy beside it, fed by what feeds it (${mod}D)`}>
        Duplicate
      </button>
      {full ? (
        <>
          <button type="button" className="as-btn" onClick={onAddPerson} title="Someone who uses this box, beside the hierarchy">
            Add a user
          </button>
          {rowSize > 1 ? (
            <button type="button" className="as-btn" onClick={onGroupRow} title={`Frame this box and the ${rowSize - 1} beside it in a new group`}>
              Group the row
            </button>
          ) : null}
        </>
      ) : null}
      <button type="button" className="as-btn as-btn--danger" onClick={onDelete} title="Delete this box and its lines (⌫)">
        Delete
      </button>
    </InspectorSection>
  );
}

/** The switch between a box's main controls and every control it has, remembered from box to box. */
export function HierarchyInspectorSize({ full, onChange }: { full: boolean; onChange: (full: boolean) => void }) {
  return (
    <button
      type="button"
      className="as-btn as-inspector__size"
      aria-expanded={full}
      aria-label={full ? "Less: only this box's main controls" : "More: every control this box has"}
      onClick={() => onChange(!full)}
      title={full ? "Back to the main controls" : "Every control this box has"}
    >
      {full ? "Less" : "More"}
    </button>
  );
}

/** Several boxes picked in the hierarchy (⇧ or ⌘ and a press): group them, or delete them. */
export function HierarchyMultiSection({ count, onGroup, onDelete }: { count: number; onGroup: () => void; onDelete: () => void }) {
  return (
    <InspectorSection caption={`${count} boxes`}>
      <button type="button" className="as-btn" onClick={onGroup} title="Frame these boxes in a new group">
        Group them
      </button>
      <button type="button" className="as-btn as-btn--danger" onClick={onDelete} title="Delete these boxes and their lines (⌫)">
        Delete
      </button>
    </InspectorSection>
  );
}
