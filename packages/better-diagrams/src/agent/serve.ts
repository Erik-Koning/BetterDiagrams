/**
 * serve.ts — the whole server for one folder: what `better-diagrams mcp`
 * starts, and the one inside better-diagrams.mcpb (example/src/desktop.js).
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startStandalone, type Standalone } from "../disk/standalone";
import { CHAT_INSTRUCTIONS, chatPages, type ChatOptions } from "./chat";
import type { AgentDocuments } from "./host";
import { createMcpServer, type McpServer } from "./mcp";
import { MCP_INSTRUCTIONS, folderTools } from "./tools";

export interface FolderServerOptions {
  /** The folder the tools work in. */
  root: string;
  /** Where links and notes are kept: `~/.better-diagrams`. */
  home: string;
  documents: AgentDocuments;
  version: string;
  /** The built app: the editor, and chat.html beside it. */
  appDir: string;
  /** Opens an address in this machine's browser; false where there is none. */
  browse(url: string): Promise<boolean>;
  /** See `ChatOptions.tab`. */
  tab?(app: string, path: string): string | undefined;
}

export function folderServer({ root, home, documents, version, appDir, browse, tab }: FolderServerOptions): McpServer {
  /** The editor, started the first time someone asks for it, and gone with this server. */
  let editor: Promise<Standalone> | undefined;
  const chat: ChatOptions = {
    page: () => readFile(join(appDir, "chat.html"), "utf8"),
    async edit(path) {
      editor ??= startStandalone({ appDir, home, linked: [root], logger: { info: () => {}, warn: (message) => console.error(message.trim()) } });
      const { url, store } = await editor.catch((error) => {
        editor = undefined;
        throw error;
      });
      const linked = store.linkFile(path);
      if ("error" in linked) throw new Error(linked.error);
      return `${url}/?open=${encodeURIComponent(`${linked.entry.folder}/${linked.entry.file}`)}`;
    },
    browse,
    tab,
  };
  // A build without the page (a checkout before `npm run build:app`) is a server of tools.
  const paged = existsSync(join(appDir, "chat.html"));
  return createMcpServer({
    name: "better-diagrams",
    title: "Better Diagrams",
    version,
    instructions: MCP_INSTRUCTIONS,
    tools: folderTools({ root, home, documents, ...(paged ? { chat } : {}) }),
    ...(paged ? { pages: chatPages(chat), pageInstructions: CHAT_INSTRUCTIONS } : {}),
  });
}
