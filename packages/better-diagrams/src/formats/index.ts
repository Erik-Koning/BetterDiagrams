/**
 * formats — diagrams in from other formats and out to them, without the editor:
 * `@mosphere/better-diagrams/formats`.
 *
 *     import { readDiagrams, writeDiagram } from "@mosphere/better-diagrams/formats";
 *
 *     const { diagrams } = readDiagrams(source, { name: "flow.mmd" });
 *     const text = writeDiagram(diagrams[0].doc, "mermaid");
 *
 * Runs anywhere: no React, no DOM, no Node.
 */
import type { DiagramTemplate } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";
import { writeSequenceText, writeText } from "../react/text-exports";
import { SEQUENCE_TEXT_FORMATS, TEXT_FORMATS, type SequenceTextFormatId, type TextFormat, type TextFormatId } from "../react/text-formats";

export { DIAGRAM_FORMATS, diagramFormatOf, noteText, readDiagrams, type DiagramFormat, type DiagramsRead } from "../contract/import/read";
export { UnreadableDiagram, type ImportNote, type ImportedDiagram } from "../contract/import/imported";
export { placeImported } from "../contract/import/place";
export { SEQUENCE_TEXT_FORMATS, TEXT_FORMATS };
export type { SequenceTextFormatId, TextFormat, TextFormatId };

const isSequence = (doc: DiagramTemplate | SequenceTemplate): doc is SequenceTemplate => Array.isArray((doc as SequenceTemplate).participants) && !Array.isArray((doc as DiagramTemplate).nodes);

/**
 * A diagram as text, in one of `TEXT_FORMATS`, or of `SEQUENCE_TEXT_FORMATS`
 * for a sequence diagram. Throws for a format the diagram can't be written in,
 * or that it has nothing for: `TEXT_FORMATS[format].needs` says what that takes.
 */
export function writeDiagram(
  doc: DiagramTemplate | SequenceTemplate,
  format: TextFormatId | SequenceTextFormatId,
  { name = "Diagram", containerKinds }: { name?: string; containerKinds?: readonly string[] } = {},
): string {
  const formats: Readonly<Record<string, TextFormat>> = isSequence(doc) ? SEQUENCE_TEXT_FORMATS : TEXT_FORMATS;
  const known = Object.hasOwn(formats, format) ? formats[format] : undefined;
  if (!known) throw new Error(`${isSequence(doc) ? "A sequence diagram" : "A diagram"} isn't written as ${format}: one of ${Object.keys(formats).join(", ")}`);
  if (isSequence(doc)) return writeSequenceText(format as SequenceTextFormatId, doc, name);
  if (known.needs && !known.needs.has(doc)) throw new Error(`Nothing to write as ${known.label}: that takes ${known.needs.what}`);
  return writeText(format as TextFormatId, doc, name, containerKinds);
}
