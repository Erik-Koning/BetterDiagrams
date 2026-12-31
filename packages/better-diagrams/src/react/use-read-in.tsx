/**
 * use-read-in.tsx — bringing other formats into an editor: what both editors
 * do with a file, a pasted block or the start screen's box once it turns out
 * to be written in something else.
 *
 * One diagram of the kind this editor draws lands where the editor puts it.
 * Anything else needs a file of its own from the host: a diagram of the other
 * kind, or several out of one page, which it asks about first.
 */
import { useCallback, useRef, useState, type ReactNode } from "react";

import type { ArrangeOptions } from "../contract/arrange";
import type { ValidateOptions } from "../contract/schema";
import { handOffImportReport, type ImportReport, type StudioFileInit } from "./chrome";
import { PickDiagramsModal } from "./PickDiagramsModal";
import { readIn, saidOf, type ReadIn, type ReadInOptions, type TextRead } from "./read-in";

/** `own` is `How.own`. */
type Land = (one: ReadIn, source: string, report: ImportReport, own?: boolean) => void;

interface ReadInHost {
  draws: ReadIn["kind"];
  onFileCreate: ((init: StudioFileInit) => void) | undefined;
  showToast: (message: string) => void;
  setNotes: (notes: string[]) => void;
  arrange: () => ArrangeOptions;
  validate?: ValidateOptions;
  place?: ReadInOptions["place"];
  /** Where one diagram of this editor's own kind goes. */
  land: Land;
}

interface How {
  /** What it was read from, as the person knows it; "" for what they have just typed or pasted themselves. */
  source: string;
  /** The file's name, where it has one: its ending says what it is, and it names what has no title. */
  file?: string;
  /** The name typed for it, which a title in the text doesn't replace. */
  name?: string;
  /** It goes into a file of its own, whichever is open by the time it lands; otherwise it is for the one open now. */
  own?: boolean;
  /** Another place for a diagram of this editor's kind than `host.land`. */
  land?: Land;
  /** Said once anything has landed. */
  then?: () => void;
}

export function useReadIn(host: ReadInHost): {
  /** Read a text and land it, asking which when it holds several. Rejects with why it can't be. */
  bringIn: (text: string, how: How) => Promise<void>;
  /** The same for one that is read already. */
  offer: (read: TextRead, how: How) => void;
  /** Read, not landed. */
  read: (text: string, file?: string, own?: boolean) => Promise<TextRead>;
  asking: boolean;
  dialog: ReactNode;
} {
  const hostRef = useRef(host);
  hostRef.current = host;
  const [asked, setAsked] = useState<{ read: TextRead; how: How } | null>(null);

  const put = useCallback((picked: readonly ReadIn[], unread: readonly string[], how: How) => {
    const { draws, onFileCreate, showToast, setNotes, land } = hostRef.current;
    const [first] = picked;
    if (!first) return;
    if (picked.length === 1 && first.kind === draws) {
      (how.land ?? land)(first, how.source, { message: saidOf(first, how.source), notes: [...first.notes, ...unread] }, how.own);
    } else {
      if (!onFileCreate) throw new Error(`it is ${first.kind === "sequence" ? "a sequence" : "an architecture"} diagram, which this editor doesn't draw`);
      const report =
        picked.length === 1
          ? { message: `${saidOf(first, how.source)} · in a new file`, notes: [...first.notes, ...unread] }
          : { message: `Opened ${picked.length} diagrams${how.source ? ` from ${how.source}` : ""}, each in a file of its own`, notes: [...picked.flatMap((d) => d.notes.map((n) => `${d.name}: ${n}`)), ...unread] };
      handOffImportReport(report);
      // Said here too, for a host that keeps this editor across files.
      setNotes(report.notes);
      showToast(report.message);
      for (const d of picked) onFileCreate({ name: (picked.length === 1 && how.name) || d.name, kind: d.kind, doc: d.doc });
    }
    how.then?.();
  }, []);

  const offer = useCallback(
    (read: TextRead, how: How) => {
      if (read.diagrams.length > 1) setAsked({ read, how });
      else put(read.diagrams, read.unread, how);
    },
    [put],
  );
  const read = useCallback((text: string, file = "", own = false) => {
    const { arrange, validate, place } = hostRef.current;
    return readIn(text, file, { arrange: arrange(), ...(validate ? { validate } : {}), ...(place ? { place, own } : {}) });
  }, []);
  const bringIn = useCallback(async (text: string, how: How) => offer(await read(text, how.file, how.own), how), [offer, read]);

  return {
    bringIn,
    offer,
    read,
    asking: !!asked,
    dialog: asked ? (
      <PickDiagramsModal
        source={asked.how.source || "what you pasted"}
        read={asked.read}
        several={!!host.onFileCreate}
        draws={host.draws}
        onCancel={() => setAsked(null)}
        onPick={(picked) => {
          setAsked(null);
          put(picked, asked.read.unread, asked.how);
        }}
      />
    ) : null,
  };
}
