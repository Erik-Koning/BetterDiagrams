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
export { compareLayouts, optionLines, type LayoutComparison, type LayoutOption, type LayoutPick } from "./compare";
export { OUTLINE_STYLES, importOutline, type ImportRequest, type ImportResult, type OutlineStyle } from "./exchange";
export { committedAt, standingOf, type DiagramHistory, type DiagramStanding } from "./history";
export { formatDiagram } from "../disk/format";
export type { AgentDocuments, AgentHost } from "./host";
export { createMcpServer, serveStdio, type McpContent, type McpServer, type McpServerOptions, type McpTool } from "./mcp";
export { CLOUDS, DIAGRAM_KINDS, methodsOf, promptKindOf, schemaAnswer, schemaPrompt, type DiagramKind, type SchemaRequest } from "./prompt";
export { NoRaster, fittedScale, svgToPng } from "./raster";
export { PICTURE_LOOKS, PICTURE_THEMES, drawDiagram, type Picture, type PictureRequest } from "./render";
export { MCP_INSTRUCTIONS, folderTools, servable, type FolderToolsOptions } from "./tools";
