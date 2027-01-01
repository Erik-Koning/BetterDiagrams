/**
 * react/ — the rendering half.
 *
 * Everything that needs React or @xyflow/react: the editor component, its
 * custom nodes and edges, the registry that makes it extensible, and the
 * exporters (which need a DOM canvas for the raster formats).
 */

export { ArchitectureStudio } from "./ArchitectureStudio";
export type {
  ArchitectureStudioProps,
  StudioHandle,
  StudioConnection,
  StudioMenuItem,
  StudioMenuTarget,
  StudioSelection,
  StudioSlotContext,
  StudioUpdateOptions,
  StudioViewport,
  TaskStateChangeDetail,
} from "./ArchitectureStudio";
export type { NodeDecoration } from "./context";
export type { StudioDataField } from "./studio-shared";
export { DiffCanvas } from "./DiffCanvas";
// The hierarchy view on its own: `<HierarchyCanvas view={hierarchyView(doc)} />`.
export { HierarchyCanvas } from "./HierarchyCanvas";
export type { HierarchyAddPlace, HierarchyCanvasProps, HierarchyNameKey, HierarchyNextBox, HierarchyNextEvent, HierarchyPane, StudioView } from "./HierarchyCanvas";
// The field grid on its own, for a host that opens it from chrome of its own.
export { FieldGridModal } from "./FieldGridModal";
export type { FieldGridModalProps } from "./FieldGridModal";

export { SequenceStudio } from "./sequence/SequenceStudio";
export type { SequenceSelection, SequenceStudioHandle, SequenceStudioProps } from "./sequence/SequenceStudio";
export {
  BUILTIN_SEQUENCE_EXPORTERS,
  renderSequenceToCanvas,
  renderSequenceToSvg,
  renderSequenceToMermaid,
  renderSequenceToPlantUml,
} from "./sequence-exporters";
export { emitSequence } from "./sequence-draw";

export { createRegistry } from "./create-registry";
export {
  resolveRegistry,
  BUILTIN_NODE_KINDS,
  BUILTIN_PROVIDERS,
  kindDef,
  iconPaths,
  iconArt,
  providerDef,
  relationDef,
  zoneInk,
  zoneFill,
  registryValidateOptions,
  FALLBACK_KIND,
  FALLBACK_PROVIDER,
} from "./registry";
export type {
  RegistryExtensions,
  ResolvedRegistry,
  NodeKindDef,
  NodeShape,
  ProviderDef,
  ExporterDef,
  ExportContext,
  ExportResult,
} from "./registry";

export { BUILTIN_ICON_PATHS, SvgIcon } from "./icons";
export type { IconPaths } from "./icons";
export type { IconArt } from "./registry-types";
export { NothingToExport } from "./registry-types";
// A host's own icon as a whole SVG: the check it passes, and the loading a
// canvas export needs before it can draw one.
export { MAX_SVG_ICON_BYTES, svgIconDataUrl, loadIconImage, loadIconImages } from "./svg-icon";
export { KindSwatch, LineSwatch } from "./chrome";
/* The chrome's own icon set, so a host filling `toolbarExtras` or
   `inspectorExtras` draws its buttons in the same hand as the ones beside
   them instead of reaching for a second icon library. */
export { UI_ICONS, UiIcon } from "./ui-icons";
export type { UiIconName, UiIconProps } from "./ui-icons";

export {
  BUILTIN_EXPORTERS,
  FOLDER_EXPORTERS,
  renderTemplateToCanvas,
  renderTemplateToSvg,
  renderTemplateToMermaid,
  renderTemplateToC4Puml,
  renderTemplateToPlantUml,
  emitTemplate,
  DARK_EXPORT_PALETTE,
  LIGHT_EXPORT_PALETTE,
} from "./exporters";
export type { ExportPalette, DrawCmd, DrawTag, Emitted } from "./draw";
export { buildTimelineHtml, buildMultiViewHtml } from "./html-export";
// What the page's search and relationship analysis read — pass as `explorer`.
export { htmlExplorerData } from "./html-pipeline";
export type { HtmlExplorerData, ExplorerDocument, ExplorerLevel } from "./html-explorer";
// Transient route colours, for a host lighting its own found paths.
export { transientPathColors } from "./path-view";
export type { ViewEntry, MultiViewHtmlOptions } from "./html-export";
export {
  buildTemplateSystemPrompt,
  templatePromptContext,
  cloudResourceOptions,
  methodOptionsFor,
  usedCloudResources,
} from "./template-prompt";
export type {
  CloudOption,
  CloudResourceOption,
  MethodOption,
  PromptScopeOptions,
  TemplatePromptContext,
} from "./template-prompt";
export type { TimelineHtmlOptions } from "./html-export";
export { silhouettePath } from "./shapes";
export type { Silhouette } from "./shapes";

export {
  themeToStyle,
  paletteFromTheme,
  themeColorToHex,
  DARK_THEME,
  LIGHT_THEME,
  STUDIO_MODES,
  DEFAULT_STUDIO_MODE,
  resolveStudioMode,
  modeClassName,
  modeLayoutOptions,
  isThemeSet,
  mergeThemes,
  resolveTheme,
  resolveColorSchemeSetting,
  useColorScheme,
  useResolvedTheme,
  parseTheme,
  themeJsonSchema,
  THEME_TOKENS,
} from "./theme";
export type { Theme, ThemeSet, ThemeInput, ThemeIssue, ColorScheme, ColorSchemeSetting, StudioMode } from "./theme";
export { STUDIO_CONTROLS, resolveControls } from "./controls";
export type { StudioControls, StudioControlsInput, ResolvedControls } from "./controls";
export { LEGEND_SECTIONS, legendSections } from "./legend-sections";
export type { LegendSection } from "./legend-sections";

export { BrandMark, DateChip, TimelineScrubber, ToolbarMenu } from "./chrome";
export { WelcomeModal } from "./WelcomeModal";
export type { WelcomeModalProps } from "./WelcomeModal";
export { SchemaCopyModal } from "./SchemaCopyModal";
export type { SchemaCopyModalProps, SchemaFocus, SchemaForm } from "./SchemaCopyModal";
export { CloudScopePicker, scopeFor, EMPTY_SCOPE } from "./CloudScopePicker";
export type { CloudScope, CloudScopePickerProps } from "./CloudScopePicker";
export type { HostHistory, StudioFile, StudioFileInit } from "./chrome";
