/**
 * The same tools reach an agent two ways: as this extension's language model tools, and from
 * `better-diagrams mcp`. Their reports name each other's tools, so the names and the arguments
 * have to agree.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { folderTools } from "@mosphere/better-diagrams/agent";
import { describe, expect, it } from "vitest";
import * as documents from "@app/documents.js";

const { contributes } = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8"));
const extension = new Map<string, any>(contributes.languageModelTools.map((tool: any) => [tool.name, tool.inputSchema]));
const mcp = new Map<string, any>(folderTools({ root: __dirname, home: __dirname, documents: documents as never }).map((tool) => [tool.name, tool.inputSchema]));

/** What a schema lets an agent say: each argument's type and choices, not the words that explain it. */
const shape = (schema: any): any => ({
  type: schema.type,
  ...(schema.enum ? { enum: [...schema.enum] } : {}),
  ...(schema.items ? { items: shape(schema.items) } : {}),
  ...(schema.properties ? { properties: Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, shape(value)]).sort()) } : {}),
  ...(schema.required ? { required: [...schema.required].sort() } : {}),
});

describe("the MCP server's tools and the extension's", () => {
  it("are the same but for what only one place needs", () => {
    const only = (a: Map<string, any>, b: Map<string, any>) => [...a.keys()].filter((name) => !b.has(name)).sort();
    // In VS Code the agent has its own ways to read and write a file; the prompt tab is for the person.
    expect(only(mcp, extension)).toEqual(["read_better_diagram", "write_better_diagram"]);
    expect(only(extension, mcp)).toEqual(["show_better_diagrams_prompt"]);
  });

  it("take the same arguments", () => {
    for (const name of ["get_better_diagrams_schema", "update_better_diagram_state", "arrange_better_diagram", "build_better_diagram", "render_better_diagram", "compare_better_diagram_layouts", "import_better_diagram", "export_better_diagram"]) {
      const [ours, theirs] = [shape(extension.get(name)), shape(mcp.get(name))];
      // VS Code asks the person itself; over MCP the agent asks, and says that it has.
      delete theirs.properties.confirmed;
      expect(theirs, name).toEqual(ours);
    }
    const { json, ...rest } = shape(extension.get("validate_better_diagram")).properties;
    expect(shape(mcp.get("validate_better_diagram")).properties).toEqual(rest);
    expect(json).toBeDefined();
  });
});
