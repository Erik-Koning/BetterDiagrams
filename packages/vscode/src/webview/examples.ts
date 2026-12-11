/// <reference types="vite/client" />
/**
 * The use-case examples — templates/examples/<use>/*.json, the same files the
 * web app's Settings → Templates lists by folder — bundled into the webview,
 * so Settings → Examples offers each one here too.
 */
import type { DiagramTemplate } from "@mosphere/better-diagrams";

const files = import.meta.glob("../../../../templates/examples/*/*.json", { eager: true, import: "default" }) as Record<string, DiagramTemplate>;

export interface UseExample {
  /** "software-factory/agent-pipeline": its folder and name. */
  key: string;
  /** The folder it lives in, in words: "Software factory". */
  use: string;
  /** Its own title. */
  title: string;
  doc: DiagramTemplate;
}

const words = (slug: string) => slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

export const USE_EXAMPLES: readonly UseExample[] = Object.entries(files)
  .filter(([, doc]) => Array.isArray(doc?.nodes))
  .map(([path, doc]) => {
    const [folder, file] = path.split("/").slice(-2) as [string, string];
    const name = file.replace(/\.json$/, "");
    return { key: `${folder}/${name}`, use: words(folder), title: String(doc.meta?.title ?? words(name)), doc };
  })
  .sort((a, b) => a.key.localeCompare(b.key));
