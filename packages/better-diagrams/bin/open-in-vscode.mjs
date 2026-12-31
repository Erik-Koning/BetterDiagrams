/**
 * `better-diagrams <file.json> --vscode` — the file as a tab in VS Code, for a
 * person (or an agent) already working there: no browser, and no server to
 * leave running, since the extension follows the file itself.
 *
 * It goes through the extension's own link,
 * vscode://mosphere.better-diagrams-vscode/open?path=…, which VS Code asks
 * about the first time. An editor without the extension, or with one from
 * before it answered links, would open a window and nothing in it, so that is
 * looked for first.
 */
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";

export const EXTENSION = "mosphere.better-diagrams-vscode";

/** The editors that take the extension: what each calls itself, the scheme it answers to, and where it keeps its extensions. */
const EDITORS = [
  { name: "VS Code", app: "Visual Studio Code", scheme: "vscode", folder: ".vscode" },
  { name: "VS Code Insiders", app: "Visual Studio Code - Insiders", scheme: "vscode-insiders", folder: ".vscode-insiders" },
  { name: "Cursor", app: "Cursor", scheme: "cursor", folder: ".cursor" },
];

/** Whether an editor has the extension: undefined for none, "old" for one that answers no links. */
function extensionIn(folder, home) {
  let found;
  let dirs = [];
  try {
    dirs = readdirSync(join(home, folder, "extensions")).filter((dir) => dir.startsWith(`${EXTENSION}-`));
  } catch {
    return undefined; // That editor isn't on this computer.
  }
  for (const dir of dirs) {
    try {
      const { activationEvents } = JSON.parse(readFileSync(join(home, folder, "extensions", dir, "package.json"), "utf8"));
      if (activationEvents?.includes("onUri")) return "ready";
      found = "old";
    } catch {
      // One being installed, or half removed.
    }
  }
  return found;
}

/** The link that opens `path`, and the editor it is for; or why there is none. `app`: in the editor that calls itself that, and no other. */
export function vscodeLink(path, { home = homedir(), env = process.env, app } = {}) {
  // The editor this was started in comes first: a terminal in Cursor says which it is by its bundle or its path.
  const here = `${env.__CFBundleIdentifier ?? ""} ${env.VSCODE_GIT_ASKPASS_NODE ?? ""} ${env.TERM_PROGRAM_VERSION ?? ""}`.toLowerCase();
  const near = (editor) => (editor.scheme === "vscode" ? 0 : here.includes(editor.scheme === "cursor" ? "cursor" : "insider") ? 1 : -1);
  const seen = EDITORS.filter((editor) => app === undefined || editor.app === app).sort((a, b) => near(b) - near(a)).map((editor) => ({ ...editor, has: extensionIn(editor.folder, home) }));
  const ready = seen.find((editor) => editor.has === "ready");
  if (ready) return { editor: ready.name, url: `${ready.scheme}://${EXTENSION}/open?path=${encodeURIComponent(path)}` };
  if (seen.some((editor) => editor.has === "old")) return { error: "the Better Diagrams extension in VS Code is from before it could be opened from here: update it" };
  return { error: `VS Code doesn't have the Better Diagrams extension: code --install-extension ${EXTENSION}` };
}

/** How long an opener has to say it can't, ms: one that is still there after that has it, or is the browser. */
const OPENER_MS = 1500;

/**
 * Hand the system a link to open. Resolves to whether it took it. The opener
 * is let go of: on some systems it is the browser itself, which outlives
 * whoever asked for the page and isn't closed with them.
 */
export const openLink = (url) =>
  new Promise((done) => {
    // Not through cmd: it would read an & or a % in the link as its own.
    const [command, args] = platform() === "darwin" ? ["open", [url]] : platform() === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
    try {
      const child = spawn(command, args, { stdio: "ignore", detached: true });
      const slow = setTimeout(() => done(true), OPENER_MS);
      const over = (took) => {
        clearTimeout(slow);
        done(took);
      };
      child.once("error", () => over(false));
      child.once("exit", (code) => over(code === 0));
      child.unref();
    } catch {
      done(false);
    }
  });
