/** draw.ts — the interactive page of a diagram, as it is shown in a chat. */
import { ownVocabulary } from "../contract/schema";
import type { AgentDocuments } from "../agent/host";
import { exportHtmlPage } from "../react/html-pipeline";
import { resolveRegistry } from "../react/registry";
import { BUILTIN_SEQUENCE_EXPORTERS } from "../react/sequence-exporters";
import { DARK_THEME, LIGHT_THEME, paletteFromTheme } from "../react/theme";
import type { ShownDiagram } from "./shown";

export async function drawChatPage(documents: AgentDocuments, { file, diagram }: ShownDiagram, dark: boolean): Promise<string> {
  const dress = {
    registry: resolveRegistry(documents.registry),
    filename: file.replace(/^.*[\\/]/, "").replace(/\.json$/i, ""),
    palette: paletteFromTheme(dark ? DARK_THEME : LIGHT_THEME) as Record<string, string>,
    mode: "marketing",
    gradients: false,
  };
  const { blob } = (
    documents.kindOf(diagram) === "sequence"
      ? await BUILTIN_SEQUENCE_EXPORTERS.html!.run({ ...dress, template: documents.validateDoc("sequence", diagram) })
      : exportHtmlPage({ ...dress, template: documents.validateDoc("architecture", diagram, ownVocabulary(diagram, documents.VALIDATE).options) })
  ) as { blob: Blob };
  // A tick has nowhere to be kept: html-tasks.ts holds them still.
  return (await blob.text()).replace("<body>", "<body data-still>");
}
