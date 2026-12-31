/**
 * export-menu.ts — the rows of the Export menu: what this document can be
 * exported as, the exporters that name a `section` last, under its title.
 */
import type { ExporterDef, ResolvedRegistry } from "./registry-types";

export interface ExportMenuRow {
  key: string;
  exporter: ExporterDef;
  /** The title of the section this row is the first of. */
  heading?: string;
}

export function exportMenuRows(registry: ResolvedRegistry, offered: (exporter: ExporterDef) => boolean): ExportMenuRow[] {
  const sections = new Map<string, ExportMenuRow[]>([["", []]]);
  for (const key of registry.exporterOrder) {
    const exporter = registry.exporters[key]!;
    if (!offered(exporter)) continue;
    const title = exporter.section ?? "";
    const rows = sections.get(title) ?? sections.set(title, []).get(title)!;
    rows.push({ key, exporter, ...(title && !rows.length ? { heading: title } : {}) });
  }
  return [...sections.values()].flat();
}
