/**
 * raster.ts — an SVG as a PNG, on a machine this package knows nothing about.
 *
 * The package carries no rasteriser: one is megabytes of native code, and
 * most who install it embed the editor in a page. So it uses what is there:
 * `@resvg/resvg-js` when it is installed beside it, else a Chromium browser
 * (Chrome, Edge, Brave, or a Playwright or Puppeteer one), headless, for a
 * moment. The browser is spoken to over a pipe, so no port is opened; the
 * picture is a page of its own with scripts off and nothing to load.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Readable, Writable } from "node:stream";

export interface RasterRequest {
  /** The SVG's size, in CSS pixels. */
  width: number;
  height: number;
  /** Pixels to a CSS pixel. */
  scale: number;
}

/** Why there is no PNG, for the person or the agent to put right. */
export class NoRaster extends Error {}

const HOW =
  "Making a PNG needs a Chromium browser (Chrome, Edge, Chromium or Brave; BD_BROWSER names one that is somewhere else) or @resvg/resvg-js installed: " +
  "npx -y -p @mosphere/better-diagrams -p @resvg/resvg-js better-diagrams render <file.json>. An .svg needs neither.";

/** How long a browser gets to start and draw. */
const BROWSER_MS = 30_000;

/** The largest scale up to `scale` whose picture is at most `most` pixels on its longer side. */
export const fittedScale = ({ width, height }: { width: number; height: number }, scale: number, most: number): number =>
  Math.min(scale, most / Math.max(width, height, 1));

/** The parts of @resvg/resvg-js used here. */
interface Resvg {
  Resvg: new (svg: string, options: Record<string, unknown>) => { render(): { asPng(): Uint8Array }; getBBox(): { width: number } | undefined };
}

/**
 * resvg draws a generic family (sans-serif) in one weight only, so bold names come out plain.
 * The fonts each system does have are named ahead of it.
 */
export const namedFonts = (svg: string): string =>
  svg
    .replace(/(\sfont-family="[^"]*?)\bsans-serif"/g, '$1Helvetica Neue, Arial, Liberation Sans, DejaVu Sans, Noto Sans, sans-serif"')
    .replace(/(\sfont-family="[^"]*?)\bmonospace"/g, '$1Consolas, DejaVu Sans Mono, Liberation Mono, Noto Sans Mono, monospace"');

async function withResvg(svg: string, { scale }: RasterRequest): Promise<Uint8Array | null> {
  // A variable specifier: bundlers leave it alone, and so does tsc. It is optional.
  const specifier = "@resvg/resvg-js";
  let resvg: Resvg;
  try {
    const module = await import(/* @vite-ignore */ specifier);
    resvg = (module.default?.Resvg ? module.default : module) as Resvg;
  } catch {
    return null;
  }
  const options = { fitTo: { mode: "zoom", value: scale }, font: { loadSystemFonts: true } };
  // Without a font it draws every box and not one word, and says nothing.
  const word = new resvg.Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="99" height="20"><text y="15" font-family="sans-serif">word</text></svg>', options);
  if (!word.getBBox()?.width) throw new NoRaster("This machine has no fonts, so the picture would have no words. Install some (fonts-dejavu-core on Debian or Ubuntu).");
  return new resvg.Resvg(namedFonts(svg), options).render().asPng();
}

/** Where a Playwright browser is kept: each build in a folder of its own, the newest last. */
function playwrightBrowsers(): string[] {
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === "darwin"
      ? join(homedir(), "Library", "Caches", "ms-playwright")
      : process.platform === "win32"
        ? join(process.env.LOCALAPPDATA ?? homedir(), "ms-playwright")
        : join(homedir(), ".cache", "ms-playwright"));
  let builds: string[];
  try {
    builds = readdirSync(cache).filter((name) => /^chromium(_headless_shell)?-\d+$/.test(name));
  } catch {
    return [];
  }
  const within = [
    "chrome-linux/chrome",
    "chrome-linux64/chrome",
    "chrome-linux/headless_shell",
    "chrome-headless-shell-linux64/chrome-headless-shell",
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
    "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-headless-shell-mac-arm64/chrome-headless-shell",
    "chrome-headless-shell-mac-x64/chrome-headless-shell",
    "chrome-win/chrome.exe",
    "chrome-win64/chrome.exe",
    "chrome-headless-shell-win64/chrome-headless-shell.exe",
  ];
  const build = (name: string) => Number(name.split("-").pop());
  return builds.sort((a, b) => build(b) - build(a)).flatMap((name) => within.map((path) => join(cache, name, path)));
}

/** The Chromium browsers this machine may have, the likeliest first; a caller checks each is there. */
function browsers(): string[] {
  const named = [process.env.BD_BROWSER, process.env.CHROME_PATH, process.env.PUPPETEER_EXECUTABLE_PATH].filter((path): path is string => !!path);
  if (process.platform === "darwin") {
    const apps = ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser", "Google Chrome Canary"];
    return [...named, ...["/Applications", join(homedir(), "Applications")].flatMap((at) => apps.map((app) => join(at, `${app}.app`, "Contents", "MacOS", app))), ...playwrightBrowsers()];
  }
  if (process.platform === "win32") {
    const roots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter((path): path is string => !!path);
    const paths = ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe", "Chromium/Application/chrome.exe", "BraveSoftware/Brave-Browser/Application/brave.exe"];
    return [...named, ...paths.flatMap((path) => roots.map((root) => join(root, path))), ...playwrightBrowsers()];
  }
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser"];
  const folders = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  return [...named, ...names.flatMap((name) => folders.map((folder) => join(folder, name))), ...playwrightBrowsers()];
}

/** One DevTools conversation over the browser's pipe: messages are JSON, ended by a zero byte. */
function devTools(out: Writable, back: Readable) {
  let last = 0;
  const waiting = new Map<number, { done: (result: Record<string, unknown>) => void; failed: (error: Error) => void }>();
  let held = Buffer.alloc(0);
  back.on("data", (chunk: Buffer) => {
    held = Buffer.concat([held, chunk]);
    for (let end = held.indexOf(0); end >= 0; end = held.indexOf(0)) {
      const message = JSON.parse(held.subarray(0, end).toString("utf8")) as { id?: number; result?: Record<string, unknown>; error?: { message: string } };
      held = held.subarray(end + 1);
      const call = message.id === undefined ? undefined : waiting.get(message.id);
      if (!call) continue;
      waiting.delete(message.id!);
      if (message.error) call.failed(new Error(message.error.message));
      else call.done(message.result ?? {});
    }
  });
  return (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<Record<string, unknown>>((done, failed) => {
      const id = ++last;
      waiting.set(id, { done, failed });
      out.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`, (error) => error && failed(error));
    });
}

async function withBrowser(browser: string, svg: string, { width, height, scale }: RasterRequest, sandbox = true): Promise<Uint8Array> {
  const profile = mkdtempSync(join(tmpdir(), "bd-render-"));
  const child = spawn(
    browser,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-gpu",
      "--hide-scrollbars",
      // Nothing in the picture is fetched, whatever the file put in it.
      "--host-resolver-rules=MAP * ~NOTFOUND",
      ...(sandbox ? [] : ["--no-sandbox"]),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
  );
  const gone = new Promise<never>((_, failed) => {
    child.once("error", failed);
    child.once("exit", (code) => failed(new Error(`it stopped (${code ?? "killed"})`)));
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), BROWSER_MS);
  try {
    const send = devTools(child.stdio[3] as Writable, child.stdio[4] as Readable);
    (child.stdio[3] as Writable).on("error", () => {}); // `gone` says so
    const draw = async () => {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
      const page = (method: string, params?: Record<string, unknown>) => send(method, params, sessionId);
      await page("Emulation.setScriptExecutionDisabled", { value: true });
      await page("Emulation.setDeviceMetricsOverride", { width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: scale, mobile: false });
      const { frameTree } = (await page("Page.getFrameTree")) as { frameTree: { frame: { id: string } } };
      await page("Page.setDocumentContent", { frameId: frameTree.frame.id, html: `<!doctype html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>${svg}` });
      const { data } = (await page("Page.captureScreenshot", { format: "png" })) as { data: string };
      return Buffer.from(data, "base64");
    };
    const png = await Promise.race([draw(), gone]);
    void send("Browser.close").catch(() => {});
    return png;
  } finally {
    clearTimeout(timer);
    gone.catch(() => {});
    const left = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>((done) => child.once("exit", () => done()));
    // It is asked to close first; one that lingers is ended.
    const nudge = setTimeout(() => child.kill("SIGKILL"), 2_000);
    await left;
    clearTimeout(nudge);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** `svg` as a PNG. Throws a NoRaster that says what to install when nothing here can make one. */
export async function svgToPng(svg: string, request: RasterRequest): Promise<Uint8Array> {
  const drawn = await withResvg(svg, request);
  if (drawn) return drawn;
  const failures: string[] = [];
  for (const browser of [...new Set(browsers())]) {
    if (!existsSync(browser)) continue;
    // Chromium's sandbox can't start as root, nor on a Linux that keeps user namespaces from
    // programs it doesn't know (Ubuntu, for a Playwright build), so a container has none. The
    // page is this package's own drawing, with its scripts off and nothing loaded.
    const root = process.platform === "linux" && process.getuid?.() === 0;
    for (const sandbox of process.platform === "linux" ? (root ? [false] : [true, false]) : [true]) {
      try {
        return await withBrowser(browser, svg, request, sandbox);
      } catch (error) {
        failures.push(`${browser}: ${(error as Error).message}`);
      }
    }
  }
  throw new NoRaster(failures.length ? `No browser here could draw it (${failures.join("; ")}). ${HOW}` : HOW);
}
