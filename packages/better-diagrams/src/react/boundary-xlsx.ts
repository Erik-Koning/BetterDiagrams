/**
 * boundary-xlsx.ts — the boundary maps of a document as an Excel sheet: a
 * titled section for each box or group that has one, and under it a row for
 * each source, API and technology.
 *
 * Every section shares one set of columns, named once at the top. A neighbour
 * is one row however many lines join it to the map: its lines are stacked in
 * their cells, in one order across the row, so what a line says stands level
 * with what it goes to.
 */
import type { BoundaryConnection, BoundaryRow, BoundarySection } from "../contract/boundary-table";
import { saidStatus, type DiagramNode, type LevelSide } from "../contract/schema";
import { relationDef, type ResolvedRegistry } from "./registry-types";
import { linkAddress, xlsxBytes, type SheetCell } from "./xlsx";

/** What one thing on each side is called; round an IDEF0 function, what its arrow is. */
const TYPES: Record<LevelSide, string> = { left: "Source", right: "API", bottom: "Technology", top: "Control" };
const FUNCTION_TYPES: Record<LevelSide, string> = { left: "Input", right: "Output", bottom: "Mechanism", top: "Control" };

interface Column {
  title: string;
  width: number;
  text: (row: BoundaryRow, section: BoundarySection) => string;
  strong?: boolean;
  /** Where a click on the cell goes. */
  link?: (row: BoundaryRow) => string | undefined;
  /** Left out of a sheet where no row has it. */
  optional?: boolean;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const nameOf = (node: DiagramNode) => oneLine(node.label) || "Unnamed";
const pathText = (path: readonly DiagramNode[]) => path.map(nameOf).join(" › ");
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Something of every line, a line of the cell each. */
const stacked = ({ connections }: BoundaryRow, of: (c: BoundaryConnection) => string): string =>
  connections.map((c) => oneLine(of(c))).join("\n").trimEnd();

/** A node's links as its card has them: `url` is the first. */
const linksOf = ({ url, links = [] }: DiagramNode) => [...(url ? [{ url, label: undefined }] : []), ...links.filter((link) => link.url !== url)];

export function boundaryXlsx(sections: readonly BoundarySection[], registry: ResolvedRegistry, title: string): Uint8Array<ArrayBuffer> {
  const kindOf = (node: DiagramNode) => registry.nodeKinds[node.kind as string]?.label ?? String(node.kind);
  /** What a line says, or, where it has no words, the kind of relationship it is. */
  const saidBy = ({ label, relation }: BoundaryConnection) => label || (relation ? relationDef(registry, relation).label : "");
  const every: Column[] = [
    { title: "Type", width: 13, text: ({ side }, { functions }) => (functions ? FUNCTION_TYPES : TYPES)[side] },
    {
      title: "Name",
      width: 30,
      strong: true,
      // The loose end of an arrow has no name: what the arrow says is what it is.
      text: ({ node, connections }) => oneLine(node.label) || [...new Set(connections.map((c) => oneLine(c.label)).filter(Boolean))].join(" · ") || "Unnamed",
    },
    { title: "Kind", width: 18, text: ({ node }) => kindOf(node) },
    { title: "Description", width: 44, text: ({ node }) => node.description.trim(), optional: true },
    { title: "Relationship", width: 30, text: (row) => stacked(row, saidBy), optional: true },
    { title: "Protocol", width: 18, text: (row) => stacked(row, (c) => c.tech), optional: true },
    { title: "Connects to", width: 28, text: (row) => stacked(row, (c) => nameOf(c.to)) },
    { title: "Part of", width: 28, text: ({ path }) => pathText(path), optional: true },
    { title: "Status", width: 13, text: ({ node }) => capital(saidStatus(node.status) ?? ""), optional: true },
    { title: "Team", width: 18, text: ({ node }) => node.team ?? "", optional: true },
    {
      title: "Links",
      width: 40,
      text: ({ node }) => linksOf(node).map(({ url, label }) => (label ? `${label}: ${url}` : url)).join("\n"),
      // A cell opens one address: the first there is a page for.
      link: ({ node }) => linksOf(node).flatMap(({ url }) => linkAddress(url) ?? [])[0],
      optional: true,
    },
  ];
  const columns = every.filter((c) => !c.optional || sections.some((s) => s.rows.some((row) => c.text(row, s))));

  const cell = (column: Column, row: BoundaryRow, section: BoundarySection): SheetCell => {
    const [text, link] = [column.text(row, section), column.link?.(row)];
    return link ? { text, style: "link", link } : { text, style: column.strong ? "strong" : "body" };
  };
  /** Text that runs on across the sheet, on a band as wide as it. */
  const band = (text: string, style: "title" | "about"): SheetCell[] => columns.map((_, i) => ({ text: i ? "" : text, style }));

  const rows: SheetCell[][] = [columns.map((c) => ({ text: c.title, style: "header" }))];
  sections.forEach((section, i) => {
    const { node, path } = section;
    const about = [kindOf(node), path.length ? `in ${pathText(path)}` : "", oneLine(node.description)].filter(Boolean).join(" · ");
    if (i) rows.push([]);
    rows.push(band(nameOf(node), "title"), band(about, "about"), ...section.rows.map((row) => columns.map((c) => cell(c, row, section))));
  });
  return xlsxBytes({ name: "Boundary maps", widths: columns.map((c) => c.width), rows }, title);
}
