/** The prompt a command or a server builds is the one the editor copies. */
import { describe, expect, it } from "vitest";
import { CLOUD_PROVIDER_IDS } from "../contract/cloud";
import { buildDiagramPrompt } from "../contract/diagram-prompt";
import { METHOD_PACK_IDS } from "../contract/methods";
import { buildSystemPrompt } from "../contract/schema";
import { buildSequencePrompt } from "../contract/sequence";
import { resolveRegistry } from "./registry";
import { promptForCloudSelection } from "./template-prompt";

describe("buildDiagramPrompt", () => {
  const registry = resolveRegistry({});
  const choices: Array<[clouds: readonly string[], methods: readonly string[]]> = [
    [[], []],
    ...CLOUD_PROVIDER_IDS.map((id): [string[], string[]] => [[id], []]),
    ...METHOD_PACK_IDS.map((id): [string[], string[]] => [[], [id]]),
    [["aws", "gcp"], ["idef0", "archimate"]],
    [CLOUD_PROVIDER_IDS, METHOD_PACK_IDS],
  ];

  it("is the editor's own prompt, whatever clouds and methods are chosen", () => {
    for (const [clouds, methods] of choices) {
      for (const geometry of [undefined, false] as const) {
        expect(buildDiagramPrompt({ clouds, methods, geometry }) === promptForCloudSelection(registry, clouds, { methods, geometry }), `${clouds} ${methods} ${geometry}`).toBe(true);
      }
      expect(buildDiagramPrompt({ type: "tasks", clouds, methods }) === promptForCloudSelection(registry, clouds, { methods, focus: "tasks" }), `tasks ${clouds} ${methods}`).toBe(true);
    }
  });

  it("is the bare schema prompt with nothing chosen, and the sequence one for a sequence", () => {
    expect(buildDiagramPrompt()).toBe(buildSystemPrompt());
    expect(buildDiagramPrompt({ type: "sequence", clouds: ["aws"] })).toBe(buildSequencePrompt());
  });

  it("takes clouds in any order, ignores one it doesn't know, and adds kinds of your own", () => {
    expect(buildDiagramPrompt({ clouds: ["gcp", "aws", "oracle"] })).toBe(buildDiagramPrompt({ clouds: ["aws", "gcp"] }));
    expect(buildDiagramPrompt({ kinds: ["hsm"] })).toBe(buildSystemPrompt({ kinds: ["hsm"] }));
  });
});
