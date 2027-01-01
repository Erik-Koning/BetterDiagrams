/**
 * page.ts — the page a diagram is shown in, in a chat: the interactive HTML
 * page (react/html-export.ts), drawn here from the document the tool's answer
 * carries, and fitted to a frame that isn't a window of its own.
 *
 * It keeps the page it draws as it is, and only changes what a frame can't
 * do: full screen, links and files go through the client; what has no
 * meaning there (a link to the page) is taken away. What it adds is Edit, and
 * a line that says when the file has changed since.
 */
import { createBridge } from "./bridge";
import { PAGE_TOOLS, SHOWN_KEY, type ShownDiagram } from "./shown";

type Json = Record<string, any>;

export interface ChatPageOptions {
  win: Window & typeof globalThis;
  version: string;
  /** The page of a diagram, as HTML. */
  draw(shown: ShownDiagram, dark: boolean): Promise<string>;
}

const PROTOCOL = "2026-01-26";
/** The least and the most height it asks for: past it the picture scrolls. */
const LEAST = 280;
const MOST = 640;
/** How soon after one look at the file the next may follow. */
const LOOK_MS = 3000;
/** How long the pointer has been still, or elsewhere, when it is said to come back. */
const AWAY_MS = 1200;
/** By when the frame has the height that was asked for. */
const FRAMED_MS = 250;
/** What the agent is told waits until the person has settled. */
const SETTLE_MS = 700;

const CSS = `
  .bd-sub, #bd-linkbtn { display: none !important; }
  .bd-timeline .bd-sub { display: inline !important; }
  body:has(#bd-crumbbar) .bd-title { display: none; }
  .bd-bar { flex-wrap: wrap; row-gap: 6px; padding: 6px 10px; }
  .bd-searchwrap { flex: 1000 1 100px; max-width: 226px; }
  .bd-search { flex: 1 1 auto; width: auto; min-width: 90px; }
  .bd-spacer { min-width: 0; }
  .bd-title { flex: 0 1 auto; min-width: 8ch; max-width: 34ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bd-el[data-part^="check"] { cursor: default; }
  #bd-dropdown { max-height: calc(100vh - 56px); overflow-y: auto; }
  /* A side panel's width: what a panel of its own would need is for full screen, where it comes back. */
  @media (max-width: 480px) {
    .bd-bar { gap: 6px; padding: 5px 8px; }
    .bd-btn { height: 26px; padding: 0 8px; }
    .bd-title { max-width: 16ch; }
    .bd-searchwrap { flex-basis: 70px; }
    .bd-search { height: 26px; min-width: 60px; }
    #bd-hier, #bd-usagebtn, #bd-threatsbtn, #bd-checksbtn, #bd-analysesbtn, .bd-levelpill { display: none; }
  }
  /* The picture has its title too. */
  @media (max-width: 340px) { .bd-title { display: none; } }
  .bd-chatnote { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; padding: 5px 12px; font-size: 12px; background: color-mix(in srgb, currentcolor 7%, transparent); }
  .bd-chatnote span { overflow-wrap: anywhere; user-select: text; }
`;

export function startChatPage({ win, version, draw }: ChatPageOptions): void {
  const doc = win.document;
  const bridge = createBridge(win);
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T | null;

  let can: Json = {};
  let context: Json = {};
  /** What the client calls itself. */
  let app = "";
  /** What the tool was asked for, until its answer is here. */
  let asked: Json = {};
  let shown: ShownDiagram | null = null;
  /** The file as it is by now, when that isn't what is shown. */
  let newer: ShownDiagram | null = null;
  let level = "";
  let picked: string[] = [];
  let height = 0;
  /** Edit was pressed here: what changes from now on is the person's own, and is shown as it comes. */
  let editing = false;
  let lookedAt = 0;
  let pointedAt = 0;
  let drawing = 0;
  /** The files the page has made, by the address it would download them from. */
  const made = new Map<string, Blob>();
  const makeUrl = win.URL?.createObjectURL?.bind(win.URL);
  if (makeUrl) {
    win.URL.createObjectURL = (of: Blob | MediaSource) => {
      const url = makeUrl(of);
      if (of instanceof Blob) made.set(url, of);
      return url;
    };
  }

  const dark = () => (context.theme ? context.theme === "dark" : (win.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false));
  const full = () => context.displayMode === "fullscreen";
  const call = async (name: string, args: Json, ms?: number): Promise<Json> => {
    const answer: Json = await bridge.request("tools/call", { name, arguments: args }, ms);
    if (answer.isError) throw new Error(answer.content?.[0]?.text ?? "It didn't work");
    return answer;
  };

  /** One line, before there is a picture. */
  function say(text: string): void {
    const line = $("bd-wait");
    if (line) line.textContent = text;
    askHeight();
  }

  /** A line under the bar, with something to press or without. */
  function note(text: string | null, act?: { label: string; run(): void }): void {
    $("bd-chatnote")?.remove();
    if (!text) return;
    const line = doc.createElement("div");
    line.id = "bd-chatnote";
    line.className = "bd-chatnote";
    line.setAttribute("role", "status");
    const words = doc.createElement("span");
    words.textContent = text;
    line.append(words);
    if (act) line.append(button(act.label, act.run));
    const bar = doc.querySelector(".bd-bar");
    if (bar) bar.after(line);
    else doc.body.append(line);
  }
  function button(label: string, run: () => void): HTMLButtonElement {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "bd-btn";
    b.textContent = label;
    b.addEventListener("click", run);
    return b;
  }

  // ── The frame ──

  function askHeight(): void {
    const room: Json = context.containerDimensions ?? {};
    // A frame of a fixed height, or the whole window: nothing to ask for.
    if (full() || typeof room.height === "number") return;
    const stage = $("bd-stage");
    const svg = [...(stage?.querySelectorAll("svg") ?? [])].find((s) => s.getClientRects().length > 0 && Number(s.getAttribute("height")) > 0);
    let wanted = stage ? LEAST : 72;
    if (stage && svg) {
      const width = Number(svg.getAttribute("width")) || 1;
      const scale = Math.min(1, Math.max(1, stage.clientWidth - 32) / width);
      wanted = stage.getBoundingClientRect().top + Number(svg.getAttribute("height")) * scale + 34;
    }
    const most = Math.min(typeof room.maxHeight === "number" ? room.maxHeight : MOST, MOST);
    // Going into a level and out again doesn't move the chat about: it grows, and stays.
    const next = Math.round(Math.max(height, Math.min(most, Math.max(stage ? LEAST : 0, wanted))));
    if (next === height) return;
    height = next;
    bridge.notify("ui/notifications/size-changed", { width: Math.round(win.innerWidth), height });
  }

  // ── The picture ──

  async function redraw(): Promise<void> {
    if (!shown) return;
    const turn = ++drawing;
    if (!shown.diagram) {
      say("This diagram is too large to show here.");
      // Drawn again for a new theme or a new size, it has its button already.
      if (can.serverTools && !$("bd-open")) {
        const open = button("Open it in the editor", () => void edit());
        open.id = "bd-open";
        $("bd-wait")?.after(open);
      }
      return;
    }
    let html: string;
    try {
      html = await draw(shown, dark());
    } catch (error) {
      return say(`This diagram couldn't be drawn: ${(error as Error).message}`);
    }
    if (turn !== drawing) return;
    const at = level;
    made.clear();
    // The page is one document with its own script: written whole, it starts as it does in a window.
    doc.open();
    doc.write(html);
    doc.close();
    dress();
    if (at) doc.dispatchEvent(new CustomEvent("bd:show", { detail: at }));
    askHeight();
    win.setTimeout(() => turn === drawing && clearKey(), FRAMED_MS);
  }

  /**
   * The legend hangs in the frame's corner, whatever size the picture has: in
   * a small frame it can lie on a box or a line. Its sections then fold to their titles,
   * from the last, until it doesn't.
   */
  function clearKey(): void {
    const key = [...doc.querySelectorAll<HTMLElement>(".bd-key")].find((k) => k.getClientRects().length > 0);
    if (!key) return;
    const boxes = [...doc.querySelectorAll('#bd-stage .bd-el[data-el^="node:"]:not([data-part])')].map((g) => g.getBoundingClientRect()).filter((r) => r.width > 0);
    const inside = (a: DOMRect, b: DOMRect) => a !== b && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
    // A frame's ground may be covered; what stands on it may not.
    const cards = boxes.filter((b) => !boxes.some((a) => inside(a, b)));
    // A line is where it runs, not the box around it: a point every so often.
    const points = [...doc.querySelectorAll<SVGPathElement>('#bd-stage .bd-el[data-el^="edge:"] > path:first-of-type')].flatMap((path) => {
      const to = path.getClientRects().length > 0 && path.getScreenCTM();
      if (!to) return [];
      const long = path.getTotalLength();
      const steps = Math.min(60, Math.ceil(long / 24));
      return Array.from({ length: steps }, (_, i) => path.getPointAtLength((long * i) / steps).matrixTransform(to));
    });
    const covers = () => {
      const k = key.getBoundingClientRect();
      return cards.some((c) => c.right > k.left && c.left < k.right && c.bottom > k.top && c.top < k.bottom) || points.some((p) => p.x > k.left && p.x < k.right && p.y > k.top && p.y < k.bottom);
    };
    for (const title of [...key.querySelectorAll('.bd-el[data-title][aria-expanded="true"]')].reverse()) {
      if (!covers()) return;
      title.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
  }

  /** What a page written anew needs of the frame it is in. */
  function dress(): void {
    bridge.listen();
    const style = doc.createElement("style");
    style.textContent = CSS;
    doc.head.append(style);
    const title = doc.querySelector<HTMLElement>(".bd-title");
    if (title) title.title = `${title.textContent} — ${shown?.file ?? ""}`;
    const modes: string[] = context.availableDisplayModes ?? [];
    const fullButtons = [$("bd-full"), $("bd-full2")];
    for (const b of fullButtons) if (b) b.hidden = !modes.includes("fullscreen");
    if (!can.downloadFile) for (const id of ["bd-dictbtn", "bd-task-save"]) $(id)?.remove();
    if (can.serverTools) {
      const b = button("Edit", () => void edit());
      b.id = "bd-edit";
      b.title = "Open this diagram in the editor";
      $("bd-full")?.before(b);
    }
    win.addEventListener("click", onClick, true);
    win.addEventListener("resize", askHeight);
    doc.addEventListener("bd:view", (event) => {
      level = (event as CustomEvent<string>).detail;
      picked = [];
      win.requestAnimationFrame(askHeight);
      tell();
    });
    doc.addEventListener("bd:picked", (event) => {
      picked = (event as CustomEvent<string[]>).detail;
      tell();
    });
    // Looked at again when the person comes back to it, from the editor say. Not by the
    // pointer entering: a frame that was covered when it left still has it inside.
    doc.addEventListener("pointermove", () => {
      const away = Date.now() - pointedAt > AWAY_MS;
      pointedAt = Date.now();
      if (away) void look();
    });
    doc.addEventListener("visibilitychange", () => void (doc.hidden || look()));
  }

  /** What only the client can do, taken before the page's own handlers have it. */
  function onClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (!target?.closest) return;
    const stop = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (target.closest("#bd-full, #bd-full2")) {
      stop();
      $("bd-dropdown")!.hidden = true;
      const mode = full() ? "inline" : "fullscreen";
      bridge.request("ui/request-display-mode", { mode }).then(({ mode: now }) => {
        context = { ...context, displayMode: now ?? mode };
        askHeight();
      }, () => {});
      return;
    }
    const link = target.closest("a[href]");
    const href = link?.getAttribute("href") ?? link?.getAttribute("xlink:href") ?? "";
    if (link?.hasAttribute("download") && made.has(href)) {
      stop();
      void keep(link.getAttribute("download") || "file.txt", made.get(href)!);
    } else if (/^(https?|mailto):/i.test(href)) {
      stop();
      openLink(href).catch(() => note(`The link goes to ${href}`));
    }
  }
  async function openLink(url: string): Promise<void> {
    const answer = await bridge.request("ui/open-link", { url });
    if (answer.isError) throw new Error("It wasn't opened");
  }
  async function keep(name: string, blob: Blob): Promise<void> {
    const resource = { uri: `file:///${encodeURIComponent(name)}`, mimeType: blob.type || "text/plain", text: await blob.text() };
    await bridge.request("ui/download-file", { contents: [{ type: "resource", resource }] }).catch(() => note(`${name} couldn't be saved from here.`));
  }

  // ── The editor, and what it changes ──

  async function edit(): Promise<void> {
    if (!shown) return;
    const { file } = shown;
    const b = $<HTMLButtonElement>("bd-edit");
    if (b) b.disabled = true;
    let url = "";
    try {
      const at: Json = (await call(PAGE_TOOLS.edit, { file, app })).structuredContent ?? {};
      url = String(at.url ?? "");
      if (!at.opened) {
        // A client may not open an address on this machine: the server, which is on it, then does.
        const refused = await openLink(url).then(() => false, () => true);
        if (refused && !(await call(PAGE_TOOLS.edit, { file, here: true })).structuredContent?.opened) note(`The editor is at ${url}`);
      }
      editing = true;
      tell();
    } catch (error) {
      note(url ? `The editor is at ${url}` : `The editor didn't open: ${(error as Error).message}`);
    }
    if (b) b.disabled = false;
  }

  async function look(): Promise<void> {
    if (!shown || !can.serverTools || Date.now() - lookedAt < LOOK_MS) return;
    lookedAt = Date.now();
    const now = (await call(PAGE_TOOLS.latest, { file: shown.file, revision: (newer ?? shown).revision }).catch(() => null))?.structuredContent;
    if (!now || now.same || !now.revision) return;
    newer = now as ShownDiagram;
    if (editing) return showNewer();
    note("This diagram has changed since.", { label: "Show it as it is now", run: showNewer });
  }
  function showNewer(): void {
    if (!newer) return;
    shown = newer;
    newer = null;
    void redraw();
  }

  /** What is in front of the person, for the agent to go by, where the client passes that on. */
  let telling = 0;
  let told = "";
  function tell(): void {
    if (!can.updateModelContext) return;
    win.clearTimeout(telling);
    telling = win.setTimeout(() => {
      if (!shown) return;
      const says = [
        `The person is looking at ${shown.file}${level ? `, inside the box "${level}"` : ""}.`,
        ...(picked.length ? [`Picked there: ${picked.slice(0, 20).join(", ")}.`] : []),
        ...(editing ? ["They have opened it in the editor: read the file again before you change it."] : []),
      ].join(" ");
      if (says === told) return;
      told = says;
      void bridge.request("ui/update-model-context", { content: [{ type: "text", text: says }] }).catch(() => {});
    }, SETTLE_MS);
  }

  // ── What the client says ──

  async function take(answer: Json): Promise<void> {
    if (answer.isError) return say(answer.content?.[0]?.text ?? "There is nothing to show.");
    let next = answer._meta?.[SHOWN_KEY] as ShownDiagram | undefined;
    // A client that keeps `_meta` to itself, or a chat opened again without it: the file is there to ask for.
    if (!next && typeof asked.file === "string" && can.serverTools) {
      next = (await call(PAGE_TOOLS.latest, { file: asked.file }).catch(() => null))?.structuredContent as ShownDiagram | undefined;
      if (next && typeof asked.level === "string") next = { ...next, level: asked.level };
    }
    if (!next) return say("The client didn't pass the diagram on.");
    shown = next;
    lookedAt = Date.now();
    newer = null;
    level = next.level ?? "";
    await redraw();
  }

  bridge.on("ui/notifications/tool-input", (params) => {
    asked = (params.arguments as Json) ?? {};
    if (!shown && asked.file) say(`Drawing ${String(asked.file)}…`);
  });
  bridge.on("ui/notifications/tool-result", (params) => void take(params));
  bridge.on("ui/notifications/tool-cancelled", () => void (shown || say("It was stopped.")));
  bridge.on("ui/notifications/host-context-changed", (params) => {
    const was = { dark: dark(), full: full() };
    context = { ...context, ...params };
    if (shown && was.dark !== dark()) void redraw();
    else if (was.full !== full()) {
      height = 0;
      askHeight();
    }
  });
  bridge.on("ui/resource-teardown", () => ({}));
  bridge.on("ping", () => ({}));
  bridge.listen();

  bridge
    .request("ui/initialize", { protocolVersion: PROTOCOL, appInfo: { name: "better-diagrams", title: "Better Diagrams", version }, appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] } })
    .then((answer: Json) => {
      can = answer.hostCapabilities ?? {};
      app = String(answer.hostInfo?.name ?? "");
      context = { ...answer.hostContext, ...context };
      doc.documentElement.style.colorScheme = dark() ? "dark" : "light";
      bridge.notify("ui/notifications/initialized");
    })
    .catch(() => say("This page shows a diagram in a chat, and was opened on its own."));
}
