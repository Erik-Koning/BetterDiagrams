/**
 * shown.ts — what the server hands the page it shows a diagram in, and the
 * names both ends use. Read by both: nothing here may need Node or a DOM.
 */

/** The page, as tools and `resources/read` name it. */
export const CHAT_PAGE_URI = "ui://better-diagrams/diagram.html";

/** Where a tool's answer keeps it: in `_meta`, which no model reads. */
export const SHOWN_KEY = "better-diagrams/diagram";

/** The tools of the page's own. */
export const PAGE_TOOLS = { latest: "better_diagram_for_page", edit: "open_better_diagram_editor" } as const;

export interface ShownDiagram {
  /** Its path in the server's folder: what the tools call it. */
  file: string;
  /** What the file said, in short: another one is another drawing. */
  revision: string;
  /** The document, read and with everything placed; absent when it is too large to hand over. */
  diagram?: unknown;
  /** The level to open on. */
  level?: string;
}
