/**
 * chat.js — the page `better-diagrams mcp` shows a diagram in, in the chats
 * that show a tool's page (MCP Apps): the interactive HTML page, with this
 * app's own kinds and icons. build-chat.mjs makes it one file, app/chat.html.
 */
import * as documents from "./documents.js";
import { drawChatPage } from "../../packages/better-diagrams/src/chat/draw.ts";
import { startChatPage } from "../../packages/better-diagrams/src/chat/page.ts";

startChatPage({ win: window, version: __BD_VERSION__, draw: (shown, dark) => drawChatPage(documents, shown, dark) });
