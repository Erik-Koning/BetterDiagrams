/**
 * types.ts — the contracts shared by the registry and the exporters.
 *
 * These live in their own module so `exporters.ts` does not have to import
 * `registry.ts` (which imports the exporters to seed its defaults). Without
 * this split the two modules form a runtime import cycle.
 */
import type { IconPaths } from "./icons";
import type { FieldRef } from "../contract/fields";
import type { LegendSection } from "./legend-sections";
import type { DiagramTemplate, IconName, NodeKind, OwnVocabulary, ValidateOptions } from "../contract/schema";
import { isGlyphShape, type NodeShape } from "../contract/shapes";
import type { StyleRule } from "../contract/style-rules";
import { DEFAULT_ZONE_OPACITY, ownVocabulary } from "../contract/schema";
import type { DiagramZone } from "../contract/zones";
import type { LintRuleDef } from "../contract/lint";
import { lookup } from "../contract/lookup";
import { FALLBACK_RELATION, type RelationKindDef } from "../contract/relations";
// `shapes.ts` imports only TYPES from this module, so the pair is a
// type-level cycle that erases at build time, not a runtime one.
import { stableColor } from "./shapes";

// ─── Node kinds ──────────────────────────────────────────────────────────────

// The contract owns the vocabulary: validation measures a wrapped card inside
// its shape, so it has to know them too.
export type { NodeShape } from "../contract/shapes";

export interface NodeKindDef {
  /** Shown in the inspector dropdown and as the small caps label on the node. */
  label: string;
  /** Node body background. Ignored for container/annotation kinds. */
  fill: string;
  /**
   * Left accent bar, icon tint, selection colour.
   *
   * These are dark-canvas values and they are the FALLBACK, not the last
   * word: a theme names its own per-kind accents (`Theme.nodeAccents`), which
   * fan out to `--as-node-<kind>` custom properties, and any kind a theme does
   * not name — a cloud pack's, a host's own — keeps the one declared here.
   * Anything the stylesheet then draws as TEXT (the kind eyebrow, a key badge,
   * the icon) is additionally pulled toward the body ink by
   * `--as-node-ink-mix`, so even an unthemed kind's label clears AA on a
   * light card, where the raw hue lands near 2.4:1.
   */
  accent: string;
  /** Title text colour. */
  text: string;
  /** Icon used when a node of this kind is created. */
  icon: IconName;
  /**
   * Silhouette: `person` (actor), `cylinder` (data store), `pipe` (queue/bus),
   * or the default `card`. Registry-level — shape follows kind, so a document
   * never stores it and a registry override restyles every node of the kind.
   */
  shape?: NodeShape;
  /** A glyph's icon is filled in rather than outlined: an event that sends rather than waits. */
  solidIcon?: boolean;
  /** Other nodes may nest inside this one via `parentId`. */
  container?: boolean;
  /**
   * The kind this container is when it is closed: an element that can be drawn
   * open, with its parts in it (contract/open-frames.ts). It keeps that kind's
   * outline, colour and icon, and pickers offer the card, not this.
   */
  frameOf?: string;
  /** Its words are all it says: no line over them naming its kind. */
  quiet?: boolean;
  /** Rendered as bare text with no box or icon. */
  annotation?: boolean;
  /**
   * This kind's substance is its rows (`node.fields`) — a database table, a
   * class, a message schema. It gets the field editor in the inspector, and
   * an icon would only crowd the list, so it renders without one.
   *
   * A flag rather than a hard-coded kind list, so a host or cloud pack can
   * declare its own record-bearing kinds — the same escape the `container`
   * and `annotation` flags give.
   */
  record?: boolean;
  /**
   * Rendered as a bare dot: the free end of a dangling arrow. Same escape as
   * `container`/`annotation` — a flag, not a hard-coded kind list.
   */
  point?: boolean;
  /**
   * Cloud pack tag ("aws" | "azure" | "gcp" | …). Registry-level metadata:
   * the UI groups the kind under its provider and demotes it when the
   * document doesn't reference that provider. Documents never store it.
   */
  provider?: string;
  /**
   * The diagramming method (contract/methods.ts) the kind belongs to
   * ("idef0", "archimate" …). Registry-level like `provider`: the picker
   * groups the kind under its method, and a prompt teaches it with it.
   */
  method?: string;
  /** A document's own word that nobody registered: drawn, and never offered. See `learnKinds`. */
  unregistered?: boolean;
}

/** Used for kinds that are referenced but not registered. */
export const FALLBACK_KIND: NodeKindDef = {
  label: "Node",
  fill: "#1e293b",
  accent: "#64748b",
  text: "#e2e8f0",
  icon: "none",
};

// ─── Infra providers ─────────────────────────────────────────────────────────

export interface ProviderDef {
  /** Shown in the zone toggle, the legend, and the scenario control. */
  label: string;
  /** Zone tint and legend swatch. The zone fill is this at low opacity. */
  color: string;
  /** Optional glyph for the legend row. */
  icon?: IconName;
}

/** Used for provider ids referenced by a zone but not registered. */
export const FALLBACK_PROVIDER: ProviderDef = {
  label: "Unknown",
  color: "#64748b",
};

// ─── Exporters ───────────────────────────────────────────────────────────────

export interface ExportContext<TDoc = DiagramTemplate> {
  /** The current document, already validated. */
  template: TDoc;
  /** The resolved registry, so exporters can read kind colours and icon paths. */
  registry: ResolvedRegistry;
  /** Base filename with no extension, e.g. "architecture". */
  filename: string;
  /**
   * Colours for image exports, derived from the editor's theme so a light-mode
   * app exports light images. Untyped here to keep this module cycle-free;
   * the concrete shape is `ExportPalette` from the exporters.
   */
  palette?: Record<string, string>;
  /**
   * Which presentation mode the editor is showing — `"technical"` (the
   * default) or `"marketing"`. A picture exporter has to dress the drawing the
   * way the screen is dressing it; a document exporter ignores it, because a
   * mode changes nothing the document stores. Untyped as a plain string to
   * keep this module cycle-free; `StudioMode` in theme.ts is the shape.
   */
  mode?: string;
  /**
   * Marketing's one setting: whether its cards wear their gradients
   * (`true`, the default) or the flat coat the editor shows with
   * `gradients={false}`. A picture exporter passes it on beside `mode`, so
   * the file has no gradient in it when the screen has none; a document
   * exporter ignores it for the same reason it ignores `mode`.
   */
  gradients?: boolean;
  /**
   * The host's own style rules (`ArchitectureStudio`'s `styleRules`),
   * validated — applied after the document's `settings.styleRules`, so a
   * picture exporter draws the look the canvas shows. Absent when the host
   * has none; a document exporter ignores it.
   */
  styleRules?: readonly StyleRule[];
  /**
   * The whole document, when `template` is a part of it — the drilled level,
   * timeline slice or selection on screen. A picture exporter reads the
   * document-wide settings a part doesn't carry from it, and judges style
   * rules against it as the canvas does (a node's parent, children and lines
   * are its real ones). Absent when `template` is the whole document.
   */
  wholeDocument?: TDoc;
  /**
   * The compare baseline while Compare is open — what a change report is
   * against. Absent otherwise.
   */
  diffBase?: TDoc;
  /**
   * Which way the screen draws the level: `"hierarchy"` while the Hierarchy
   * view is up. An exporter that draws both opens on it (the interactive
   * HTML page); a picture exporter draws the diagram either way.
   */
  view?: "diagram" | "hierarchy";
  /**
   * `false` when the host has switched the hierarchy off
   * (`controls={{ hierarchy: false }}`): the interactive HTML page leaves it
   * out too. Absent, it is offered.
   */
  hierarchy?: boolean;
  /**
   * The legend's sections folded on screen (`LegendSection`). The
   * interactive HTML page opens with them folded too; a picture has every
   * row whatever the screen shows.
   */
  legendFolded?: readonly LegendSection[];
  /** The column whose lineage the screen is tracing: the interactive HTML page opens tracing it. */
  trace?: FieldRef;
}

export interface ExportResult {
  blob: Blob;
  /** Full filename including extension. */
  filename: string;
}

/**
 * What an exporter throws of a document it has nothing to write for, when the
 * menu offers it all the same: the message is said as a notice, and no file is
 * made. Any other error is a failure, and reported as one.
 */
export class NothingToExport extends Error {
  override name = "NothingToExport";
}

export interface ExporterDef<TDoc = DiagramTemplate> {
  /** Menu entry text. */
  label: string;
  /** Secondary line under the label. */
  hint?: string;
  /**
   * Receive the WHOLE document even while the editor is scrubbed with later
   * elements hidden. Static formats export the slice on screen — a PNG of the
   * June view should look like June — but an exporter that carries its own
   * timeline (the interactive HTML) needs every element and every date, or
   * the file it produces would have nothing left to scrub.
   */
  fullDocument?: boolean;
  /**
   * Draw the document dressed as the screen shows it even with
   * `fullDocument`: the key to the notation a host (`legend="symbols"`) or a
   * viewer turned on, and a read-only viewer's own say on the assignees. A
   * page of the whole document — the interactive HTML — is still a picture,
   * and the boundary maps sheet lists the maps that viewer sees; a document
   * format never takes the dress, and doesn't set this.
   */
  dressed?: boolean;
  /**
   * The titled section of the Export menu it is listed in. Sections come after
   * everything without one; exporters that name the same section share it.
   */
  section?: string;
  /**
   * Whether the Export menu offers it for this document; absent means always.
   * A data dictionary needs tables; a schema change report needs a baseline.
   * Asked as the menu opens, with the document `run` would be given.
   */
  available?(ctx: { template: TDoc; diffBase?: TDoc; registry?: ResolvedRegistry }): boolean;
  /**
   * Produce a file to download, or return void/undefined if the exporter
   * delivered the result itself (clipboard, postMessage, a network upload).
   */
  run(ctx: ExportContext<TDoc>): ExportResult | void | Promise<ExportResult | void>;
}

// ─── Registry ────────────────────────────────────────────────────────────────

export interface RegistryExtensions {
  /**
   * Add or override node kinds. A partial value merges over the built-in of
   * the same key; `null` removes a built-in.
   */
  nodeKinds?: Record<string, (Partial<NodeKindDef> & { label?: string }) | null>;
  /**
   * Add or override icons. An icon is path data on a 24x24 viewBox, stroked
   * in the node's colour like the built-ins — or a whole SVG as a string,
   * for a logo or a mark that has colours of its own (checked and shown as
   * a picture; see `svgIconDataUrl`, which says whether one is taken).
   * `null` removes one.
   */
  icons?: Record<string, IconPaths | string | null>;
  /** Add or override export formats. `null` removes a built-in. */
  exporters?: Record<string, ExporterDef | null>;
  /** Add or override infra providers for zones. `null` removes a built-in. */
  providers?: Record<string, (Partial<ProviderDef> & { label?: string }) | null>;
  /** Add or override lint rules for the Checks menu. `null` removes a built-in. */
  lintRules?: Record<string, LintRuleDef | null>;
  /**
   * Add or override relationship kinds — what a data model's lines MEAN
   * (`composition`, `reference`, `hierarchy`, `polymorphic` built in; see
   * `contract/relations.ts`). A dialect relabels the built-ins in its own
   * terms (a CRM may call a composition "Master-detail"); a host adds
   * kinds of its own. `null` removes a built-in.
   */
  relationKinds?: Record<string, (Partial<RelationKindDef> & { label?: string }) | null>;
  /** Appended verbatim to the generated LLM system prompt. */
  promptExtraRules?: string;
}

export interface ResolvedRegistry {
  nodeKinds: Record<string, NodeKindDef>;
  kindOrder: string[];
  icons: Record<string, IconPaths>;
  /** The icons registered as whole SVG pictures, by name: each a `data:` URL. */
  iconImages: Record<string, string>;
  iconNames: string[];
  exporters: Record<string, ExporterDef>;
  exporterOrder: string[];
  providers: Record<string, ProviderDef>;
  providerOrder: string[];
  lintRules: Record<string, LintRuleDef>;
  relationKinds: Record<string, RelationKindDef>;
  relationOrder: string[];
  containerKinds: string[];
  annotationKinds: string[];
  pointKinds: string[];
  /** Kinds whose boxes hold rows (`record`): a data model's, which has no C4 level. */
  recordKinds: string[];
  promptExtraRules?: string;
  /** One open editor's own: validating with its options teaches it the document's unknown kinds. See `learnKinds`. */
  learns?: boolean;
}

// ─── Lookups ─────────────────────────────────────────────────────────────────

/** Look up a kind. One nobody registered is a plain card in a neutral colour, with its own name on the kind line. */
export function kindDef(registry: ResolvedRegistry, kind: NodeKind): NodeKindDef {
  const own = Object.hasOwn(registry.nodeKinds, kind as string) ? registry.nodeKinds[kind as string] : undefined;
  if (own) return own;
  const word = typeof kind === "string" ? kind : "";
  let def = unregistered.get(word);
  if (!def) unregistered.set(word, (def = { ...FALLBACK_KIND, ...(word ? { label: word } : {}) }));
  return def;
}
const unregistered = new Map<string, NodeKindDef>();

/** Whether a kind is one this registry has: neither a document's own word, nor a misspelt one. */
export const knowsKind = (registry: ResolvedRegistry, kind: string): boolean => Object.hasOwn(registry.nodeKinds, kind) && !registry.nodeKinds[kind]!.unregistered;

/**
 * Teach a registry the words of a document that it has none for, so that a
 * frame or a note of a kind nobody registered is drawn as one. The words are
 * known from then on and never offered: they aren't in `kindOrder`. Only for a
 * registry of one's own, such as the one an open editor has: it is changed.
 */
export function learnKinds(registry: ResolvedRegistry, own: OwnVocabulary): void {
  for (const kind of own.kinds) {
    if (Object.hasOwn(registry.nodeKinds, kind)) continue;
    const container = !!own.options.containerKinds?.includes(kind);
    const annotation = !!own.options.annotationKinds?.includes(kind);
    registry.nodeKinds[kind] = { ...FALLBACK_KIND, label: kind, unregistered: true, ...(container ? { container, fill: "transparent" } : {}), ...(annotation ? { annotation } : {}) };
    if (container) registry.containerKinds.push(kind);
    if (annotation) registry.annotationKinds.push(kind);
  }
}

/** The registry to draw a document with: the one given, or one like it that has learned the document's own kinds. */
export function registryFor(registry: ResolvedRegistry, template: DiagramTemplate): ResolvedRegistry {
  if (template.nodes.every((n) => Object.hasOwn(registry.nodeKinds, n.kind))) return registry;
  const copy = { ...registry, nodeKinds: { ...registry.nodeKinds }, containerKinds: [...registry.containerKinds], annotationKinds: [...registry.annotationKinds] };
  learnKinds(copy, ownVocabulary(template, { knownKinds: Object.keys(registry.nodeKinds), containerKinds: registry.containerKinds, annotationKinds: registry.annotationKinds }));
  return copy;
}

/** The kinds that are a mark with a name, and never open on a level of their own. */
export function closedKindsOf(registry: ResolvedRegistry): string[] {
  return Object.entries(registry.nodeKinds).flatMap(([kind, def]) => (def.annotation || def.point || isGlyphShape(def.shape) ? [kind] : []));
}

/** Look up icon path data; returns undefined for "none", unknown names, and an icon that is a picture. */
export function iconPaths(registry: ResolvedRegistry, icon: IconName): IconPaths | undefined {
  if (!icon || icon === "none") return undefined;
  return iconArt(registry, icon)?.paths;
}

/** An icon as it is drawn: stroke paths in the node's colour, or a picture with its own. */
export type IconArt = { paths: IconPaths; image?: undefined } | { image: string; paths?: undefined };

/**
 * Look up an icon either way it can be registered — what every renderer
 * asks, so a picture icon shows wherever a path icon would. Undefined for
 * "none" and unknown names.
 */
export function iconArt(registry: ResolvedRegistry, icon: IconName | undefined): IconArt | undefined {
  if (!icon || icon === "none") return undefined;
  // Own entries only: a name like "toString" or "constructor" is no icon, not
  // the record's inherited function.
  const name = icon as string;
  const image = Object.hasOwn(registry.iconImages, name) ? registry.iconImages[name] : undefined;
  if (typeof image === "string" && image) return { image };
  const paths = Object.hasOwn(registry.icons, name) ? registry.icons[name] : undefined;
  return Array.isArray(paths) ? { paths } : undefined;
}

/** Look up a provider, falling back to a neutral grey for unregistered ids. */
/**
 * The definition for a provider id, falling back for one a host never
 * registered — which is what every provider typed into the zone inspector's
 * free-text box starts life as.
 *
 * The fallback used to hand back the raw id and one shared grey, so a
 * hand-added "render" sat in the toggle as lowercase `render` in exactly the
 * same colour as a hand-added "vercel". It now reads as a name and carries a
 * colour of its own, derived from the id so it is stable across sessions,
 * exports and machines. A host that registers the provider still wins
 * outright; this only fills the gap until it does.
 */
export function providerDef(registry: ResolvedRegistry, provider: string): ProviderDef {
  const known = registry.providers[provider];
  if (known) return known;
  if (!provider) return FALLBACK_PROVIDER;
  return { ...FALLBACK_PROVIDER, label: titleCase(provider), color: stableColor(provider) };
}

/**
 * Every line kind in reading order: those listed, then the diagramming
 * methods' (methods.ts), which are only for the lines of their own diagrams.
 */
export function everyRelation(registry: Pick<ResolvedRegistry, "relationKinds" | "relationOrder">): string[] {
  const listed = new Set(registry.relationOrder);
  return [...registry.relationOrder, ...Object.keys(registry.relationKinds).filter((id) => !listed.has(id) && registry.relationKinds[id]!.method)];
}

/**
 * The definition for a relationship kind, falling back for one nobody
 * registered — named after its id, drawn as the plain reference line — so a
 * document that names a kind the host never declared still lists it in the
 * legend rather than vanishing from it.
 */
export function relationDef(registry: ResolvedRegistry, relation: string): RelationKindDef {
  return lookup(registry.relationKinds, relation) ?? { ...FALLBACK_RELATION, label: titleCase(relation) };
}

/** "render" → "Render", "my-cloud" → "My Cloud". Ids are slugs; names are not. */
function titleCase(id: string): string {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// ─── Zone colour resolution ──────────────────────────────────────────────────
//
// One resolver for every surface that paints a zone — the canvas, the minimap,
// and the image emitter. The model: a zone stores (or inherits) its INK, the
// vivid outline colour a human actually reads; the background fill is DERIVED
// from it as the same colour at low alpha, which composites duller against
// either theme's canvas. Inlining this in three places is how the editor and
// the exports would drift apart.

/** The zone's ink: its own override, else its provider's colour. */
export function zoneInk(
  registry: ResolvedRegistry,
  zone: Pick<DiagramZone, "color" | "provider">,
): string {
  return zone.color ?? providerDef(registry, zone.provider).color;
}

/**
 * The derived background fill, as a CSS `rgba()` string.
 *
 * Byte-for-byte the same arithmetic as the canvas exporter's `rgba()` helper
 * in draw.ts, so what the editor paints and what a PNG shows cannot disagree.
 * Returns `transparent` when the zone opts out of a fill entirely.
 */
export function zoneFill(
  registry: ResolvedRegistry,
  zone: Pick<DiagramZone, "color" | "provider" | "opacity" | "fill">,
): string {
  if (zone.fill === false) return "transparent";
  const ink = zoneInk(registry, zone);
  const alpha = zone.opacity ?? DEFAULT_ZONE_OPACITY;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(ink.trim());
  if (!m) return ink; // non-hex ink (host-supplied provider colour) — use as-is
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * The validation options a registry implies: its kinds, icons, container and
 * annotation kinds, providers, and the shape each kind draws as. Validate a
 * document anywhere but the editor — a server, a pipeline, a test — with
 * these, or a custom kind is "repaired" into a service, its frame styling
 * dropped, and a wrapped one sized as a card rather than its shape. A kind or
 * an icon the registry doesn't have either is reported and replaced; the
 * editor keeps those, which `keepUnknown: true` beside these does too:
 *
 *   const opts = registryValidateOptions(createRegistry(myExtensions));
 *   validateTemplateReport(doc, opts);
 *   diagramJsonSchema(opts); // the JSON Schema that accepts the same kinds
 */
export function registryValidateOptions(registry: ResolvedRegistry): ValidateOptions {
  const learned = Object.keys(registry.nodeKinds).filter((kind) => registry.nodeKinds[kind]!.unregistered);
  return {
    knownKinds: learned.length ? [...registry.kindOrder, ...learned] : registry.kindOrder,
    knownIcons: registry.iconNames,
    containerKinds: registry.containerKinds,
    annotationKinds: registry.annotationKinds,
    knownProviders: registry.providerOrder,
    kindShapes: Object.fromEntries(
      Object.entries(registry.nodeKinds).flatMap(([kind, def]) =>
        def.shape && def.shape !== "card" ? [[kind, def.shape] as const] : [],
      ),
    ),
  };
}

/** The same for a document that is open or on its way to a file, whose unknown words are its own: they are kept, and an open editor's registry learns them. */
export const documentOptions = (registry: ResolvedRegistry): ValidateOptions => ({
  ...registryValidateOptions(registry),
  keepUnknown: registry.learns ? (own) => learnKinds(registry, own) : true,
});
