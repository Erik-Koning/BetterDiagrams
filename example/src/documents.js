/**
 * documents.js — what a host does with a diagram file, shared by every place
 * Better Diagrams shows one: this app (which the `better-diagrams` command
 * serves) and the VS Code extension's editor (packages/vscode). Both read a
 * file through these, render it with the same registry and the same view
 * settings, and warn about the same losses, so a diagram looks and behaves
 * the same wherever it is opened.
 */
import {
  DARK_THEME,
  LIGHT_THEME,
  createRegistry,
  registryValidateOptions,
  validateSequence,
  validateSequenceReport,
  validateTemplate,
  validateTemplateReport,
} from "@mosphere/better-diagrams";
import { registry } from "./extensions.js";

export { registry };

/**
 * Registry-aware, like the folder import in App.jsx: a plain
 * `validateTemplate` knows only the built-in kinds and rewrites every other
 * one to "service", so a data model read back from localStorage or a
 * template file would lose its entities before the studio ever saw it. With
 * `keepUnknown`, as the studio has it, so nothing it keeps (another app's
 * kind, a region folded away) is lost on the way to it.
 */
export const VALIDATE = { ...registryValidateOptions(createRegistry(registry)), keepUnknown: true };

/** Which editor a document read from a file belongs in — as the disk store's listing says. */
export const kindOf = (doc) => (Array.isArray(doc?.participants) ? "sequence" : "architecture");

/** `options` other than the app's own: for a tool that writes the file back, `ownVocabulary(raw, VALIDATE).options`. */
export const validateDoc = (kind, doc, options = VALIDATE) =>
  kind === "sequence" ? validateSequence(doc) : validateTemplate(doc, options);

/**
 * What saving the document read from `raw`, a file on disk, would drop from
 * that file: one sentence each. Validation repairs rather than rejects, so a
 * key this editor doesn't know, a value outside its vocabulary or an edge to
 * nowhere loads fine and is simply gone from the next save.
 */
export const lossOf = (kind, raw, options = VALIDATE) =>
  (kind === "sequence" ? validateSequenceReport(raw) : validateTemplateReport(raw, options)).issues.map((issue) => issue.message);

/**
 * `Payments flow` → `payments-flow.json`. The client owns naming: the disk
 * store only checks that what arrives is a plain slug (see `safePath`), so
 * this is the one place the rule lives — the VS Code editor finds a
 * `file:Payments flow` link's diagram by it too.
 */
export function templateFile(name, fallback) {
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || fallback}.json`;
}

/**
 * How the editors are first shown. The app's Settings menu starts here. The
 * VS Code editor's Settings menu keeps the same choices as VS Code settings
 * (packages/vscode/src/protocol.ts, VIEW_DEFAULTS, defaults the same as
 * these), with light or dark following VS Code's own theme to begin with.
 */
export const DEFAULT_VIEW = {
  /** "light" | "dark" */
  mode: "light",
  /** The studio's presentation mode, independent of light/dark. */
  studioMode: "marketing",
  /** Marketing's one setting: its gradients, or one flat coat per card. */
  gradients: false,
  minimap: false,
  /** Draw a connection only while the pointer is over a node it touches. */
  edgesOnHover: false,
  /** With lines on hover: still draw a line that touches a group, or joins two boxes outside every group. */
  keepGroupLines: false,
};

/**
 * The studio's `theme` for a mode. LIGHT_THEME is a complete token set; dark
 * is the stylesheet's default, so it needs no theme at all. Either way a
 * hand-picked accent wins.
 */
export const studioTheme = (mode, accent) => ({
  ...(mode === "light" ? LIGHT_THEME : {}),
  ...(accent ? { accent } : {}),
});

/**
 * A COMPLETE token set, for anything rendered OUTSIDE the studio roots (a
 * modal of the host's own): the empty-dark shorthand above would leave every
 * --as-* variable undefined out there.
 */
export const completeTheme = (mode, accent) => ({
  ...(mode === "light" ? LIGHT_THEME : DARK_THEME),
  ...(accent ? { accent } : {}),
});
