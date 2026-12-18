/**
 * embed.jsx — the editor inside another product, in one file.
 *
 * `npm run dev`, then http://localhost:5173/embed.html. Where App.jsx is the
 * whole workspace (files, settings, AI), this is what a host product does
 * when the editor is one panel of its own page:
 *
 *   - its own light or dark, passed as `colorScheme` — the editor never
 *     reads the operating system's unless the host says "system";
 *   - its own colours for each, as a `{ light, dark }` theme read from JSON
 *     with `parseTheme`;
 *   - only the controls it wants (`controls`), down to none at all;
 *   - its own Export and Save buttons, run through the `ref`;
 *   - an icon of its own, registered as a whole SVG.
 *
 * The diagram is a C4 model in one document: a context level (people, the
 * system, its neighbours) with the system's containers one drill down, and
 * the key to its notation switched on. The people and the clinic are icons
 * standing on their own — no box — each at its own size, with its name on
 * the side that suits it.
 */
import React, { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArchitectureStudio, parseTheme } from "@mosphere/better-diagrams";
import "@mosphere/better-diagrams/styles.css";

/** What the host keeps in its settings: plain JSON, checked by `parseTheme` before it is used. */
const HOST_COLOURS = {
  light: {
    accent: "#0f62fe",
    bg: "#f4f4f4",
    surface: "#ffffff",
    surface2: "#e8e8e8",
    border: "#c6c6c6",
    text: "#161616",
    textDim: "#525252",
    radius: "4px",
    controlRadius: "4px",
    edgeColors: { amber: "#8a3800", violet: "#6929c4" },
  },
  dark: {
    accent: "#78a9ff",
    bg: "#161616",
    surface: "#262626",
    surface2: "#393939",
    border: "#525252",
    text: "#f4f4f4",
    textDim: "#c6c6c6",
    accentInk: "#161616",
    radius: "4px",
    controlRadius: "4px",
  },
};

/**
 * An icon of the host's own, as SVG. A logo keeps its own colours; the
 * registry checks it and shows it as a picture (`svgIconDataUrl`).
 */
const REGISTRY = {
  icons: {
    "regional-ehr":
      '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#0f766e"/><path d="M12 6.5v11M6.5 12h11" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>',
  },
};

// Handed to the editor as it is: the editor checks it against the registry
// it was given, so the host's own icon name is one the document may use.
const DIAGRAM = {
  version: 1,
  meta: { title: "Clinic booking", level: "context", routing: "orthogonal" },
  settings: {
    legend: { symbols: "show", lineColors: { amber: "Patient data", violet: "Notifications" } },
  },
  nodes: [
    // Icons on their own: an actor is its figure, the clinic its building.
    // `w`/`h` are the icon's size, `captionSide` where its name stands.
    { id: "patient", label: "Patient", kind: "actor", x: 40, y: 40, w: 64, h: 64 },
    { id: "staff", label: "Clinic staff", kind: "actor", icon: "headset", x: 40, y: 280, w: 64, h: 64 },
    { id: "clinic", label: "Riverside clinic", kind: "icon", icon: "hospital", captionSide: "right", x: 48, y: 420 },
    { id: "booking", label: "Booking system", kind: "system", description: "Appointments for every clinic", x: 320, y: 150, w: 200, h: 84 },
    { id: "records", label: "Health records", kind: "external", icon: "regional-ehr", description: "Regional EHR", x: 660, y: 40, w: 180, h: 76 },
    { id: "sms", label: "SMS gateway", kind: "external", description: "Reminders", x: 660, y: 270, w: 180, h: 76 },
    // One drill down: the system's containers.
    { id: "web", label: "Web app", kind: "client", icon: "window", description: "React", parentId: "booking", x: 0, y: 0, w: 170, h: 76 },
    { id: "api", label: "Booking API", kind: "service", description: "Node.js", parentId: "booking", x: 260, y: 0, w: 170, h: 76 },
    { id: "db", label: "Appointments", kind: "database", description: "Postgres", parentId: "booking", x: 520, y: 0, w: 170, h: 84 },
    { id: "jobs", label: "Reminders", kind: "queue", description: "Daily and same-day", parentId: "booking", x: 260, y: 160, w: 170, h: 76 },
  ],
  edges: [
    { id: "e1", source: "patient", target: "web", label: "books a visit" },
    { id: "e2", source: "staff", target: "web", label: "manages the schedule" },
    { id: "e0", source: "clinic", target: "staff", label: "employs", style: "dotted" },
    { id: "e3", source: "web", target: "api", label: "calls", tech: "JSON/HTTPS" },
    { id: "e4", source: "api", target: "db", label: "reads and writes", color: "amber" },
    { id: "e5", source: "api", target: "records", label: "looks up the patient", color: "amber" },
    { id: "e6", source: "api", target: "jobs", label: "queues", style: "dashed", color: "violet" },
    { id: "e7", source: "jobs", target: "sms", label: "sends reminders", style: "dashed", color: "violet" },
  ],
};

const { theme: HOST_THEME } = parseTheme(HOST_COLOURS);

function Host() {
  const params = new URLSearchParams(window.location.search);
  const [mode, setMode] = useState(params.get("mode") ?? "light");
  // "all" | "some" | "none" — how much of the editor's own chrome this host shows.
  const [chrome, setChrome] = useState(params.get("chrome") ?? "some");
  const [template, setTemplate] = useState(DIAGRAM);
  const [note, setNote] = useState("");
  const studio = useRef(null);

  const controls = useMemo(
    () =>
      chrome === "all"
        ? true
        : chrome === "none"
          ? false
          : { brand: false, import: false, export: false, compare: false, save: false, analyses: false, checks: false },
    [chrome],
  );

  const exportPng = async () => {
    // The editor's own export, from the host's button; `download: false` hands the file back instead.
    const file = await studio.current.exportAs("png", { download: false });
    setNote(file ? `${file.filename} · ${Math.round(file.blob.size / 1024)} kB, ready to upload` : "");
  };

  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", fontFamily: "system-ui, sans-serif", background: dark ? "#161616" : "#f4f4f4", color: dark ? "#f4f4f4" : "#161616" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: `1px solid ${dark ? "#393939" : "#c6c6c6"}` }}>
        <strong>Host product</strong>
        <span style={{ opacity: 0.7 }}>Architecture ▸ {template.meta?.title}</span>
        <span style={{ flex: 1 }} />
        <span role="status" style={{ fontSize: 12, opacity: 0.8 }}>{note}</span>
        <label>
          Mode{" "}
          <select aria-label="Host mode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">System</option>
          </select>
        </label>
        <label>
          Editor controls{" "}
          <select aria-label="Editor controls" value={chrome} onChange={(event) => setChrome(event.target.value)}>
            <option value="all">All</option>
            <option value="some">Some</option>
            <option value="none">None</option>
          </select>
        </label>
        <button type="button" onClick={exportPng}>Export PNG</button>
        <button type="button" onClick={() => studio.current.save()}>Save</button>
      </header>
      <main style={{ flex: 1, minHeight: 0 }}>
        <ArchitectureStudio
          ref={studio}
          value={template}
          onChange={setTemplate}
          onSave={() => setNote("Saved by the host")}
          colorScheme={mode}
          theme={HOST_THEME}
          controls={controls}
          mode={params.get("look") ?? "technical"}
          registry={REGISTRY}
          welcome={false}
          minimap={false}
          filename="clinic-booking"
        />
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Host />);
