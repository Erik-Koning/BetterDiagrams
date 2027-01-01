/**
 * The agent tools, for the two places that offer them: the VS Code extension
 * (packages/vscode/src/agent-tools.ts) and `better-diagrams mcp` and `render`
 * (bin/). Built to dist/agent.js, and not in the package's exports: what a
 * tool answers is written for a model to read, and changes when that reads
 * better, so it is no API.
 */
export { ARRANGE_SCOPES, arrangeDiagram, arrangePlan, type ArrangePlan, type ArrangeRequest, type ArrangeScope } from "./arrange";
export { BUILD_OPS, buildDiagram, type BuildRefusal, type BuildRequest, type BuildResult } from "./build";
export { checkDiagram, fixDiagram, unplacedIds, updateDiagramState } from "./check";
export type { ChatOptions } from "./chat";
export { compareLayouts, optionLines, type LayoutComparison, type LayoutOption, type LayoutPick } from "./compare";
export {
  EXPORT_FORMATS,
  IMPORT_FORMATS,
  OUTLINE_STYLES,
  exportDiagram,
  fileNameFor,
  fileNamesFor,
  formatFor,
  formatsOf,
  importDiagrams,
  importOutline,
  importReport,
  importSource,
  notForExport,
  planImport,
  type ExportFormat,
  type ExportRequest,
  type Exported,
  type ImportArgs,
  type ImportRequest,
  type ImportResult,
  type ImportedFile,
  type OutlineStyle,
  type PlannedImport,
} from "./exchange";
export { isNumberTable } from "../contract/import/numbers-csv";
export { DIAGRAM_FORMATS, diagramFormatOf, type DiagramFormat } from "../contract/import/read";
export { committedAt, standingOf, type DiagramHistory, type DiagramStanding } from "./history";
export { formatDiagram } from "../disk/format";
export { writeFileAtomic } from "../disk/files";
export type { AgentDocuments, AgentHost } from "./host";
export { createMcpServer, serveStdio, type McpAnswer, type McpContent, type McpPage, type McpServer, type McpServerOptions, type McpTool } from "./mcp";
export { CLOUDS, DIAGRAM_KINDS, methodsOf, promptKindOf, schemaAnswer, schemaPrompt, type DiagramKind, type SchemaRequest } from "./prompt";
export { NoRaster, fittedScale, svgToPng } from "./raster";
export { PICTURE_LOOKS, PICTURE_THEMES, drawDiagram, type Picture, type PictureRequest } from "./render";
export { folderServer, type FolderServerOptions } from "./serve";
export { fileNumbers, type NumbersRequest, type NumbersResult } from "./numbers-in";
export { buildHelp, inShell } from "./shell";
export { MCP_INSTRUCTIONS, folderTools, servable, type FolderToolsOptions } from "./tools";
