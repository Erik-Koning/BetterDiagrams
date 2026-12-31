/**
 * chat.ts — a diagram in the chat itself, for the clients that show a tool's
 * page there (MCP Apps): the tool that shows one to the person, and the two
 * the page calls for itself. The page is src/chat/, built into app/chat.html.
 */
import { createHash } from "node:crypto";
import { drillableIds } from "../contract/scope";
import { CHAT_PAGE_URI, PAGE_TOOLS, SHOWN_KEY, type ShownDiagram } from "../chat/shown";
import { count, type AgentHost } from "./host";
import type { McpPage, McpTool } from "./mcp";
import { levelsOf, noLevel, openDiagram, type Opened } from "./render";

export interface ChatOptions {
  /** The built page: app/chat.html. */
  page(): Promise<string>;
  /** Serve the editor on a file, and answer with its address. */
  edit(path: string): Promise<string>;
  /** Open an address in this machine's browser; false where there is none. */
  browse(url: string): Promise<boolean>;
  /** The link that opens a file as a tab of the program the chat is in, by the name it gives itself: VS Code with the extension. */
  tab?(app: string, path: string): string | undefined;
}

/** The files the tools may read: as tools.ts has them. */
export interface ChatFiles {
  locate(file: unknown): { path: string; name: string };
  read(path: string, name: string): string;
}

/** Clients hold an answer to a million characters or so. */
const MOST = 900_000;

const FILE = { type: "string", description: "The diagram's path in the folder: docs/architecture.json" };

export const CHAT_INSTRUCTIONS =
  "This client can show the person a diagram in the chat. When one is ready, show it with show_better_diagram: they can search it, open its levels and press Edit there, so they need no command for that. Look at it yourself with render_better_diagram first.";

export const chatPages = (chat: ChatOptions): McpPage[] => [
  {
    uri: CHAT_PAGE_URI,
    name: "diagram",
    title: "Diagram",
    description: "A diagram to search, open and follow, in the chat.",
    ui: { prefersBorder: true, permissions: { clipboardWrite: {} } },
    read: () => chat.page(),
  },
];

const titleOf = (opened: Opened, name: string) => String(opened.doc.meta?.title || name);
const sizeOf = (opened: Opened) =>
  opened.kind === "sequence"
    ? `a sequence diagram of ${count(opened.doc.participants.length, "participant")} and ${count(opened.doc.messages.length, "message")}`
    : `${count(opened.doc.nodes.length, "box", "boxes")} and ${count(opened.doc.edges.length, "line")}`;

export function chatTools({ locate, read }: ChatFiles, host: AgentHost, chat: ChatOptions): McpTool[] {
  /** The file as the page is handed it, and as it was opened. */
  const shownOf = (file: unknown): { shown: ShownDiagram; opened: Opened; path: string; name: string } => {
    const { path, name } = locate(file);
    const text = read(path, name);
    const opened = openDiagram(host, name, text);
    if ("report" in opened) throw new Error(opened.report);
    const fits = JSON.stringify(opened.doc).length <= MOST;
    return { shown: { file: name, revision: createHash("sha256").update(text).digest("hex").slice(0, 16), ...(fits ? { diagram: opened.doc } : {}) }, opened, path, name };
  };

  return [
    {
      name: "show_better_diagram",
      title: "Show a diagram here",
      description:
        "Shows a diagram to the person, here in the chat, as a page they can search, follow and open level by level, with a button that opens the editor on it. Show one when it is ready, and again after a change they asked for; look at it yourself with render_better_diagram first. It answers you only that it was shown.",
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          level: { type: "string", description: "The id of a box to open it on the inside of. Default: the top level." },
        },
        required: ["file"],
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      ui: { resourceUri: CHAT_PAGE_URI },
      async run(args) {
        const { shown, opened, name } = shownOf(args.file);
        const level = args.level || undefined;
        if (level !== undefined) {
          if (typeof level !== "string") throw new Error("level is a box's id.");
          if (opened.kind === "sequence") throw new Error(`${name} is a sequence diagram: it has no levels.`);
          // Here a group opens too, which render_better_diagram draws in place.
          const open = [...new Set([...levelsOf(opened.doc, opened.kinds), ...drillableIds(opened.doc)])];
          if (!open.includes(level)) throw new Error(noLevel(name, level, open));
          shown.level = level;
        }
        const said = shown.diagram
          ? `The person now has "${titleOf(opened, name)}" (${name}, ${sizeOf(opened)}) in front of them. They may edit it from there: read the file again before you change it.`
          : `"${titleOf(opened, name)}" (${name}, ${sizeOf(opened)}) is too large to show here: the person sees a button that opens it in the editor.`;
        return { content: [{ type: "text", text: [said, ...opened.notes].join("\n") }], _meta: { [SHOWN_KEY]: shown } };
      },
    },
    {
      name: PAGE_TOOLS.latest,
      title: "The diagram as it is now",
      description: "For the page a diagram is shown in: the file as it is now, or that it hasn't changed.",
      inputSchema: { type: "object", properties: { file: FILE, revision: { type: "string", description: "The one the page has." } }, required: ["file"] },
      annotations: { readOnlyHint: true, openWorldHint: false },
      ui: { resourceUri: CHAT_PAGE_URI, visibility: ["app"] },
      async run(args) {
        const { shown } = shownOf(args.file);
        const same = shown.revision === args.revision;
        return { content: [{ type: "text", text: same ? "It hasn't changed." : "It has changed." }], structuredContent: { ...(same ? { file: shown.file, revision: shown.revision, same } : shown) } };
      },
    },
    {
      name: PAGE_TOOLS.edit,
      title: "Open the editor",
      description: "For the page a diagram is shown in: opens the file as a tab where the chat is, or serves the editor on it and answers with its address.",
      inputSchema: {
        type: "object",
        properties: { file: FILE, app: { type: "string", description: "The program the chat is in, as it calls itself." }, here: { type: "boolean", description: "true to open the address in this machine's browser too, where the client wouldn't." } },
        required: ["file"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      ui: { resourceUri: CHAT_PAGE_URI, visibility: ["app"] },
      async run(args) {
        const { path, name } = locate(args.file);
        read(path, name);
        const tab = typeof args.app === "string" ? chat.tab?.(args.app, path) : undefined;
        if (tab && (await chat.browse(tab))) return { content: [{ type: "text", text: `${name} is open in ${String(args.app)}.` }], structuredContent: { url: tab, opened: true } };
        const url = await chat.edit(path);
        const opened = args.here === true && (await chat.browse(url));
        return { content: [{ type: "text", text: `${name} is at ${url}${opened ? ", open in the browser" : ""}.` }], structuredContent: { url, opened } };
      },
    },
  ];
}
