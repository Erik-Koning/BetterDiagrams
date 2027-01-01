/**
 * icons.tsx — icon glyphs as raw SVG path data.
 *
 * Paths are stored as strings rather than JSX so the same data drives both the
 * on-screen <svg> and the Canvas2D export (via `new Path2D(d)`). A registry can
 * contribute more entries; anything with a 24x24 viewBox works.
 */
import type { CSSProperties } from "react";

export type IconPaths = readonly string[];

export const BUILTIN_ICON_PATHS: Record<string, IconPaths> = {
  user: ["M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"],
  users: [
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M2 21c0-3.9 3.1-7 7-7s7 3.1 7 7",
    "M16 3.5a4 4 0 0 1 0 7.4",
    "M17.5 14.5c2.7 1 4.5 3.4 4.5 6.5",
  ],
  database: [
    "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3",
    "M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6",
    "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  ],
  server: ["M3 4h18v6H3z", "M3 14h18v6H3z", "M7 7h0.01", "M7 17h0.01"],
  layers: ["M12 2l10 6-10 6L2 8z", "M2 16l10 6 10-6"],
  globe: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20",
    "M2 12h20",
    "M12 2c3 3.5 3 16.5 0 20",
    "M12 2c-3 3.5-3 16.5 0 20",
  ],
  cloud: ["M7 18a5 5 0 1 1 1.2-9.9A6 6 0 0 1 19.7 10.5 4 4 0 0 1 19 18z"],
  window: ["M3 5h18v14H3z", "M3 9h18", "M6 7h0.01"],
  mobile: ["M8 3h8v18H8z", "M11 18h2"],
  lock: ["M6 11h12v10H6z", "M9 11V8a3 3 0 0 1 6 0v3"],
  gear: [
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M12 2v3",
    "M12 19v3",
    "M2 12h3",
    "M19 12h3",
    "M4.5 4.5l2.2 2.2",
    "M17.3 17.3l2.2 2.2",
    "M19.5 4.5l-2.2 2.2",
    "M4.5 19.5l2.2-2.2",
  ],
  bolt: ["M13 2L4 14h6l-1 8 9-12h-6z"],
  doc: ["M6 2h9l4 4v16H6z", "M15 2v4h4", "M9 13h6", "M9 17h6"],
  code: ["M8 6l-5 6 5 6", "M16 6l5 6-5 6"],
  mail: ["M3 5h18v14H3z", "M3 6l9 7 9-7"],
  box: ["M12 2l9 5v10l-9 5-9-5V7z", "M3 7l9 5 9-5", "M12 12v10"],
  shield: ["M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5z"],
  // Two sparkles — the glyph everything AI-shaped has converged on, and the
  // one thing on this list that reads as "a model" without a brain cliché.
  sparkle: [
    "M11 3l1.7 4.3L17 9l-4.3 1.7L11 15l-1.7-4.3L5 9l4.3-1.7z",
    "M18 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  ],

  // ── Second wave ────────────────────────────────────────────────────────
  //
  // The original nineteen covered the C4 primitives — a box, a cylinder, a
  // person, a cloud — and nothing else, so every scheduler, load balancer,
  // dashboard and webhook in a real diagram wore `gear` or `box`. These are
  // the roles that kept coming up, drawn in the same 24x24 stroke-only
  // idiom (no fills: SvgIcon sets `fill="none"`, and the Canvas2D exporter
  // strokes the same `d` strings).

  // Access and secrets.
  key: ["M7 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6", "M10 12h11", "M17 12v3.5", "M20.5 12v3"],
  // Analytics, reporting, a BI surface.
  chart: ["M3 20h18", "M6 20V11", "M12 20V4", "M18 20v-6"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16", "M21 21l-4.35-4.35"],
  // A transform stage — the ETL step a plain arrow never showed.
  filter: ["M3 4h18l-7 8v7l-4 2v-9z"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  // Replication, a sync job, anything that runs both ways on a schedule.
  sync: ["M20.5 12a8.5 8.5 0 0 1-14.6 5.9", "M3.5 12A8.5 8.5 0 0 1 18.1 6.1", "M21 5v5h-5", "M3 19v-5h5"],
  cpu: [
    "M5 5h14v14H5z",
    "M9.5 9.5h5v5h-5z",
    "M9 2v3",
    "M15 2v3",
    "M9 19v3",
    "M15 19v3",
    "M2 9h3",
    "M2 15h3",
    "M19 9h3",
    "M19 15h3",
  ],
  // A job runner, a CLI, anything you shell into.
  terminal: ["M3 4h18v16H3z", "M7 9.5l3 2.5-3 2.5", "M12.5 15H17"],
  // A load balancer, and the only glyph here that says "shared evenly".
  balance: ["M12 3v18", "M4 7h16", "M7 7l-3 6h6z", "M17 7l-3 6h6z"],
  // Fan-out: pub/sub, a topic, a mesh.
  share: [
    "M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M8.6 10.6l6.8-4.1",
    "M8.6 13.4l6.8 4.1",
  ],
  // A fleet: replicas, shards, a node pool.
  grid: ["M3 3h8v8H3z", "M13 3h8v8h-8z", "M3 13h8v8H3z", "M13 13h8v8h-8z"],
  // A repo, a pipeline, an environment that forks and merges back.
  branch: [
    "M6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M6 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M6 8v8",
    "M18 8v2a4 4 0 0 1-4 4H6",
  ],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20", "M12 6.5V12l3.5 2"],
  calendar: ["M3 5h18v16H3z", "M3 10h18", "M8 3v4", "M16 3v4"],
  bell: ["M18 16v-5a6 6 0 1 0-12 0v5l-2 3h16z", "M10 22h4"],
  card: ["M2 6h20v12H2z", "M2 10h20", "M6 15h4"],
  cart: [
    "M2 3h3l2.6 12h11L21 7H6",
    "M9.5 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
    "M17.5 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
  ],
  // Monitoring: the heartbeat line every dashboard opens with.
  activity: ["M2 12h4l3 8 4-16 3 8h6"],
  eye: [
    "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7",
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  ],
  warning: ["M12 3l10 18H2z", "M12 10v4.5", "M12 18h0.01"],
  check: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20", "M8 12.5l3 3 5-6"],
  // A webhook, an integration, a link between two systems.
  link: [
    "M10.5 13.5a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11.6 5.2",
    "M13.5 10.5a5 5 0 0 0-7.1 0L4 12.9a5 5 0 0 0 7.1 7.1l1.3-1.3",
  ],
  image: ["M3 5h18v14H3z", "M3 16l5-5 4 4 3-3 6 6", "M8.5 9.5h0.01"],
  video: ["M3 6h12v12H3z", "M15 10l6-3v10l-6-3z"],
  // A region, a point of presence, an edge location.
  pin: ["M12 22s7-6.4 7-12a7 7 0 1 0-14 0c0 5.6 7 12 7 12", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6"],
  // An agent. `sparkle` is the model itself; this is the thing acting on it.
  robot: [
    "M5 9h14v10H5z",
    "M12 6.5V9",
    "M12 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3",
    "M9.5 13h0.01",
    "M14.5 13h0.01",
    "M2 12v4",
    "M22 12v4",
  ],
  // A test environment, a lab, anything not yet production.
  flask: ["M9.5 2v7L4.6 18.9A2 2 0 0 0 6.4 22h11.2a2 2 0 0 0 1.8-3.1L14.5 9V2", "M8 2h8", "M7.5 15h9"],
  // ── Third wave: what stands on a diagram WITHOUT being a box ──────────────
  // People, places, devices, things that move, the network, and the odd
  // object. These are what a `person` or an `icon` node wears — drawn alone,
  // as large as the node — though any card can carry one too. Grouped by
  // what they are; appended, like the wave before.
  //
  // People. `actor` is UML's stick figure, for a role; `admin` has a shield,
  // for whoever has more rights than most; `headset` is a support desk;
  // `developer` has the brackets; `guest` is someone not yet known; `badge`
  // is an identity card.
  actor: ["M12 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5", "M12 7.5v8", "M6 11h12", "M12 15.5l-5 6", "M12 15.5l5 6"],
  admin: [
    "M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7",
    "M3 21c0-3.9 3.1-7 7-7 .8 0 1.5.1 2.2.3",
    "M18 13l4 1.5v3c0 2.3-1.6 4.2-4 5-2.4-.8-4-2.7-4-5v-3z",
  ],
  headset: [
    "M4 14v-2a8 8 0 0 1 16 0v2",
    "M4 13h3v6H5a1 1 0 0 1-1-1z",
    "M20 13h-3v6h2a1 1 0 0 0 1-1z",
    "M19 19v1a2 2 0 0 1-2 2h-4",
  ],
  developer: [
    "M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7",
    "M2.5 21c0-3.6 2.9-6.5 6.5-6.5 1 0 1.9.2 2.7.6",
    "M16 15l-2.5 3 2.5 3",
    "M19.5 15l2.5 3-2.5 3",
  ],
  guest: [
    "M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7",
    "M2.5 21c0-3.6 2.9-6.5 6.5-6.5 1.1 0 2.1.3 3 .7",
    "M16 14.8a2.3 2.3 0 1 1 3.5 2c-.8.5-1.2 1-1.2 1.7",
    "M18.3 21.5h0.01",
  ],
  badge: [
    "M4 5h16v14H4z",
    "M9 12.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
    "M6 16.5c.4-1.4 1.6-2.2 3-2.2s2.6.8 3 2.2",
    "M14.5 10h3.5",
    "M14.5 13.5h3.5",
  ],
  // Places and organisations.
  building: [
    "M5 21V4h10v17",
    "M15 9h4v12",
    "M3 21h18",
    "M8.5 8h0.01",
    "M11.5 8h0.01",
    "M8.5 12h0.01",
    "M11.5 12h0.01",
    "M8.5 16h0.01",
    "M11.5 16h0.01",
  ],
  bank: ["M3 9.5L12 4l9 5.5z", "M6 10v7", "M10 10v7", "M14 10v7", "M18 10v7", "M4 17.5h16", "M3 20.5h18"],
  factory: ["M3 21V10l6 4v-4l6 4V4h4l1 17z", "M7 17.5h0.01", "M11.5 17.5h0.01", "M16 17.5h0.01"],
  store: [
    "M3 9l2-5h14l2 5",
    "M3 9v1a3 3 0 0 0 6 0V9",
    "M9 9v1a3 3 0 0 0 6 0V9",
    "M15 9v1a3 3 0 0 0 6 0V9",
    "M5 13v8h14v-8",
    "M10 21v-5h4v5",
  ],
  hospital: ["M5 21V5h14v16", "M3 21h18", "M12 8v6", "M9 11h6", "M10 21v-3h4v3"],
  school: ["M2 9l10-5 10 5-10 5z", "M6 11.5v4.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-4.5", "M22 9v5"],
  home: ["M3 11l9-8 9 8", "M5 9.5V21h14V9.5", "M10 21v-6h4v6"],
  warehouse: ["M3 21V9l9-5 9 5v12", "M7 21v-8h10v8", "M7 17h10"],
  // Devices.
  laptop: ["M5 5h14v10H5z", "M2.5 19h19", "M5 15l-2 4", "M19 15l2 4"],
  desktop: ["M3 4h18v12H3z", "M12 16v4", "M8 20h8"],
  tablet: ["M5 3h14v18H5z", "M11 18h2"],
  watch: [
    "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10",
    "M9.5 7.5L10 3h4l.5 4.5",
    "M9.5 16.5L10 21h4l.5-4.5",
    "M12 10v2l1.5 1",
  ],
  printer: ["M7 8V3h10v5", "M5 17H3V8h18v9h-2", "M7 14h10v7H7z", "M17.5 11h0.01"],
  camera: ["M3 8h4l2-3h6l2 3h4v11H3z", "M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7"],
  microphone: ["M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3", "M6 11a6 6 0 0 0 12 0", "M12 17v4", "M9 21h6"],
  router: [
    "M3 14h18v6H3z",
    "M7 17h0.01",
    "M11 17h0.01",
    "M12 14v-3",
    "M9.5 8.5a3.5 3.5 0 0 1 5 0",
    "M7 6a7 7 0 0 1 10 0",
  ],
  sensor: [
    "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2",
    "M8.5 8.5a5 5 0 0 0 0 7",
    "M15.5 8.5a5 5 0 0 1 0 7",
    "M5.5 5.5a9 9 0 0 0 0 13",
    "M18.5 5.5a9 9 0 0 1 0 13",
  ],
  disk: ["M3 14l3-9h12l3 9v5H3z", "M3 14h18", "M7 17h0.01", "M11 17h0.01"],
  // Things that move.
  truck: [
    "M2 6h12v11H2z",
    "M14 10h4l4 4v3h-8",
    "M6.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
    "M17.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  ],
  car: ["M4 13l2-5.5h12l2 5.5", "M3 13h18v5H3z", "M6.5 18v2", "M17.5 18v2", "M6.5 15.5h0.01", "M17.5 15.5h0.01"],
  plane: [
    "M12 3c1 0 1.5 1 1.5 2.5V9l7 4v2l-7-2v4.5l2 1.5v1l-3.5-1-3.5 1v-1l2-1.5V13l-7 2v-2l7-4V5.5C10.5 4 11 3 12 3z",
  ],
  ship: ["M3 17l1.5 4h15l1.5-4z", "M6 17v-5h12v5", "M9 12V8h6v4", "M12 8V4"],
  // The network.
  wifi: ["M2.5 9a14 14 0 0 1 19 0", "M5.5 12.5a9.5 9.5 0 0 1 13 0", "M8.5 16a5 5 0 0 1 7 0", "M12 19.5h0.01"],
  antenna: [
    "M12 10v11",
    "M8 21l4-11 4 11",
    "M9.5 17h5",
    "M8.8 4.8a4.5 4.5 0 0 0 0 6.4",
    "M15.2 4.8a4.5 4.5 0 0 1 0 6.4",
    "M12 8h0.01",
  ],
  satellite: [
    "M4.5 10.5a9 9 0 0 0 9 9z",
    "M9 15l5-5",
    "M15 5.5a3.5 3.5 0 0 1 3.5 3.5",
    "M15 2.5a6.5 6.5 0 0 1 6.5 6.5",
  ],
  firewall: [
    "M3 5h18v14H3z",
    "M3 9.7h18",
    "M3 14.3h18",
    "M9 5v4.7",
    "M15 5v4.7",
    "M6 9.7v4.6",
    "M12 9.7v4.6",
    "M18 9.7v4.6",
    "M9 14.3V19",
    "M15 14.3V19",
  ],
  plug: ["M9 3v5", "M15 3v5", "M6 8h12v3a6 6 0 0 1-12 0z", "M12 17v4"],
  // Everyday things.
  chat: ["M4 5h16v11H10l-5 4v-4H4z", "M8.5 10.5h0.01", "M12 10.5h0.01", "M15.5 10.5h0.01"],
  phone: ["M6 3h4l1.5 5L9 9.5a11 11 0 0 0 5.5 5.5L16 12.5l5 1.5v4a2 2 0 0 1-2 2C10.7 20 4 13.3 4 5a2 2 0 0 1 2-2z"],
  coin: [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18",
    "M14.5 9.5C14.1 8.5 13.1 8 12 8c-1.5 0-2.5.8-2.5 2s1 1.8 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2.1-.5-2.5-1.5",
    "M12 6.5V8",
    "M12 16v1.5",
  ],
  wrench: [
    "M14.5 4.5a4 4 0 0 0-3.3 5.9L4 17.6V20h2.4l7.2-7.2a4 4 0 0 0 5.9-3.3l-2.5 2-2.5-.5-.5-2.5z",
  ],
  bug: [
    "M8 9h8v6a4 4 0 0 1-8 0z",
    "M9 9a3 3 0 0 1 6 0",
    "M4 13h4",
    "M16 13h4",
    "M5 7l3 3",
    "M19 7l-3 3",
    "M5 19l3-3",
    "M19 19l-3-3",
    "M12 12v7",
  ],
  lightbulb: ["M9 16.5a6 6 0 1 1 6 0V18H9z", "M10 21h4"],
  tag: ["M3 12V4h8l10 10-8 8z", "M7.5 8h0.01"],
  flag: ["M5 21V3", "M5 4h12l-2.5 4 2.5 4H5"],
  star: ["M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"],
  receipt: ["M6 3h12v18l-3-2-3 2-3-2-3 2z", "M9 8h6", "M9 12h6"],
  briefcase: ["M3 8h18v12H3z", "M9 8V5h6v3", "M3 13h18"],
  // Six for software the set had no picture of. `sparkle` is a model and
  // `robot` an agent; a brain is what either reasons or remembers with.
  brain: [
    "M12 5a2.5 2.5 0 0 0-4.5 1a3 3 0 0 0-3 4a3 3 0 0 0 .5 5a3 3 0 0 0 3.5 3.5a2.5 2.5 0 0 0 3.5-.5",
    "M12 5a2.5 2.5 0 0 1 4.5 1a3 3 0 0 1 3 4a3 3 0 0 1-.5 5a3 3 0 0 1-3.5 3.5a2.5 2.5 0 0 1-3.5-.5",
    "M12 5v13",
    "M12 9.5a2.5 2.5 0 0 1-2.5 2.5H8.5",
    "M12 13a2.5 2.5 0 0 0 2.5 2.5h1",
  ],
  // An API, a schema, a payload: the braces its JSON is written in.
  braces: [
    "M9 4H8a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h1",
    "M15 4h1a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-1",
  ],
  // A serverless function, by the letter it is named for.
  function: ["M6 4h2l8.5 16H18", "M11.4 10.5L6 20"],
  webhook: ["M15.5 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z", "M14 6v9a5 5 0 0 1-10 0v-3", "M1.5 14.5L4 12l2.5 2.5"],
  // A plugin, an integration, a tool an agent is given: the piece that fits.
  puzzle: ["M4 6h4.5a2.5 2.5 0 1 1 5 0H18v4.5a2.5 2.5 0 1 1 0 5V20H4z"],
  // What an event is, as a process model marks it. Closed outlines, so that
  // each can also be filled in, for an event that sends (`solidIcon`).
  error: ["M4.5 20L9 4.5l5 8.5 5.5-9L15 19.5 10 11.5z"],
  signal: ["M12 3.5L21 19.5H3z"],
  escalation: ["M12 3l6.5 18L12 14.5 5.5 21z"],
  compensation: ["M12 5L3 12l9 7z", "M21 5l-9 7 9 7z"],
  condition: ["M5 3h14v18H5z", "M8 7.5h8", "M8 12h8", "M8 16.5h8"],
  cancel: ["M6 3.5l6 6 6-6L20.5 6l-6 6 6 6-2.5 2.5-6-6-6 6L3.5 18l6-6-6-6z"],
  "arrow-right": ["M3 9h10V4l8.5 8L13 20v-5H3z"],
  multiple: ["M12 3l9 6.6-3.4 10.9H6.4L3 9.6z"],
  // Who or what does a task: a hand for work done without software, a paper
  // plane for sending, a ruled table for a decision made by rules.
  hand: [
    "M7 12V6.2a1.6 1.6 0 0 1 3.2 0V11",
    "M10.2 10.5V4.1a1.6 1.6 0 0 1 3.2 0v6.4",
    "M13.4 10.8V5.4a1.6 1.6 0 0 1 3.2 0V12",
    "M16.6 12V8.4a1.5 1.5 0 0 1 3 0v6.1c0 4.1-2.7 7-6.6 7-3 0-4.6-1.2-6.2-3.7l-3-4.7c-1-1.7 1.2-3.2 2.5-1.7L7 12",
  ],
  send: ["M3 11.5L21 3l-6.5 18-3.6-7.4z", "M21 3L10.9 13.6"],
  rules: ["M3 4h18v16H3z", "M3 9h18", "M3 14.5h18", "M9 9v11"],
  // A pipeline or an orchestration: one step handing on to the next.
  workflow: ["M3 4h6v5H3z", "M15 15h6v5h-6z", "M9 6.5h7a2 2 0 0 1 2 2v6", "M15.5 12L18 14.5l2.5-2.5"],
};

export interface SvgIconProps {
  paths: IconPaths | undefined;
  /**
   * A picture icon instead of paths: the `data:` URL of an SVG the host
   * registered whole (see svg-icon.ts). It keeps its own colours, so `color`
   * and `strokeWidth` don't apply to it.
   */
  image?: string;
  size?: number;
  color?: string;
  /** Filled in with `color`, its lines drawn in this colour: the one behind it. */
  solid?: string;
  /** The stroke's weight on the 24×24 grid. 1.8, the weight of an icon in a card. */
  strokeWidth?: number;
  style?: CSSProperties;
  className?: string;
}

export function SvgIcon({ paths, image, size = 22, color = "currentColor", strokeWidth = 1.8, solid, style, className }: SvgIconProps) {
  if (image) {
    return (
      <img
        src={image}
        width={size}
        height={size}
        alt=""
        draggable={false}
        style={{ flexShrink: 0, objectFit: "contain", ...style }}
        className={className}
        aria-hidden="true"
      />
    );
  }
  if (!paths || paths.length === 0) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={solid ? color : "none"}
      stroke={solid ?? color}
      strokeWidth={solid ? 1.4 : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, ...style }}
      className={className}
      aria-hidden="true"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
