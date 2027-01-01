/** What example/src/documents.js hands the agent tools, with no kinds of an app's own but one. */
import { validateTemplateReport } from "../contract/validation-report";
import { validateTemplate, type ValidateOptions } from "../contract/schema";
import { validateSequence, validateSequenceReport } from "../contract/sequence";
import { createRegistry } from "../react/create-registry";
import { registryValidateOptions } from "../react/registry-types";
import type { AgentDocuments, AgentHost, DocumentKind } from "./host";

const registry = { nodeKinds: { vault: { label: "Vault", accent: "#eab308" } } };
const VALIDATE = { ...registryValidateOptions(createRegistry(registry)), keepUnknown: true };

export const DOCUMENTS = {
  registry,
  VALIDATE,
  kindOf: (doc: unknown): DocumentKind => (Array.isArray((doc as { participants?: unknown } | null)?.participants) ? "sequence" : "architecture"),
  validateDoc: (kind: DocumentKind, doc: unknown, options: ValidateOptions = VALIDATE) => (kind === "sequence" ? validateSequence(doc) : validateTemplate(doc, options)),
  lossOf: (kind: DocumentKind, raw: unknown, options: ValidateOptions = VALIDATE) =>
    (kind === "sequence" ? validateSequenceReport(raw) : validateTemplateReport(raw, options)).issues.map((issue) => issue.message),
} as AgentDocuments;

export const HOST: AgentHost = { ...DOCUMENTS, says: { confirm: "the test asks", undo: false } };
