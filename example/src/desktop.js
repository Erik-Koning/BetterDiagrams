/**
 * desktop.js — the server inside better-diagrams.mcpb: what `better-diagrams
 * mcp` is, on the folder the person chose when they installed it. build-mcpb.mjs
 * makes it one file, which needs Node and nothing else.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as documents from "./documents.js";
import { folderServer, servable, serveStdio } from "../../packages/better-diagrams/src/agent/index.ts";

// stdout carries the protocol and nothing else.
console.log = console.info = console.debug = console.error;

const chosen = process.argv[2];
// Left as it was written when nobody chose one.
const root = resolve(chosen && !chosen.startsWith("${") ? chosen : join(homedir(), "Diagrams"));
try {
  mkdirSync(root, { recursive: true });
} catch (error) {
  console.error(`${root} couldn't be made: ${error.message}`);
}
if (!servable(root)) {
  console.error(`${root} isn't a folder that diagrams can be kept in. Choose another in this extension's settings.`);
  process.exit(1);
}

const browse = (url) =>
  new Promise((done) => {
    const [command, args] = platform() === "darwin" ? ["open", [url]] : platform() === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
    const child = spawn(command, args, { stdio: "ignore" });
    child.once("error", () => done(false));
    child.once("exit", (code) => done(code === 0));
  });

const home = resolve(process.env.BD_HOME || join(homedir(), ".better-diagrams"));
const server = folderServer({ root, home, documents, version: __BD_VERSION__, appDir: fileURLToPath(new URL("../app/", import.meta.url)), browse });
await serveStdio(server, process.stdin, process.stdout);
// The editor, if it was opened, goes with the chat that opened it: once all that was said is written.
process.stdout.write("", () => process.exit(0));
