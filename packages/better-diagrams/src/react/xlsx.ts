/**
 * xlsx.ts — one sheet of text as an Excel workbook.
 *
 * Hand-written OOXML with no dependency, like the .pptx writer whose escaping
 * and package parts it shares. A cell is text and a style; there are no
 * numbers, no formulas and nothing a cell's text could turn into one. The same
 * sheet always gives the same bytes.
 */
import { corePropsXml, relsXml } from "../pptx/package";
import { esc, NS_R, XML_HEAD } from "../pptx/xml";
import { zipBytes, type ZipEntry } from "./zip";

/** In the order of `cellXfs` below: a style's place there is its number in a cell. */
const STYLES = ["plain", "header", "title", "about", "body", "strong", "link"] as const;
export type CellStyle = (typeof STYLES)[number];

export interface SheetCell {
  text: string;
  style: CellStyle;
  /** Where a click goes: a `linkAddress`. */
  link?: string;
}

export interface Sheet {
  /** The tab's name: 31 characters at most, and none of `[]:*?/\`. */
  name: string;
  /** Each column's width, in characters. */
  widths: readonly number[];
  /** The first row stays in view and is repeated on every printed page. An empty row is a gap. */
  rows: ReadonlyArray<readonly SheetCell[]>;
}

/** The most text a cell holds, and the longest address and most links Excel opens without a repair. */
const CELL_MAX = 32767;
const LINK_MAX = 2000;
const LINKS_MAX = 65000;

/**
 * A web or mail address as a workbook can hold it, or nothing for what it
 * can't: another scheme, a relative link, or one that is no address. Excel
 * offers to repair a file with a space or a bracket in one, so those are
 * written as escapes.
 */
export function linkAddress(url: string): string | undefined {
  if (!/^(https?|mailto):/i.test(url) || !URL.canParse(url)) return undefined;
  const { href, host } = new URL(url);
  const safe = href.replace(/[\s"<>[\]\\^`{|}]/g, encodeURIComponent).replace(/%(?![0-9a-f]{2})/gi, "%25");
  return safe.length <= LINK_MAX && !host.startsWith("[") ? safe : undefined;
}

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** A column's letters: 0 is A, 26 is AA. */
const letters = (column: number): string => (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + (column % 26));

/** Text as a shared string holds it, where `_x0041_` would be read as an "A". */
const stringXml = (text: string) => `<si><t xml:space="preserve">${esc(text.replace(/\r\n?/g, "\n").slice(0, CELL_MAX)).replace(/_(?=x[0-9a-fA-F]{4}_)/g, "_x005F_")}</t></si>`;

const STYLES_XML = (() => {
  const font = (size: number, color: string, more = "") => `<font>${more}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`;
  const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf = (fontId: number, fillId: number, borderId: number, align: string) =>
    `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  const list = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join("")}</${tag}>`;
  const wrapped = 'vertical="top" wrapText="1"';
  return (
    XML_HEAD +
    `<styleSheet xmlns="${NS}">` +
    list("fonts", [
      font(11, "1F2937"),
      font(11, "FFFFFF", "<b/>"),
      font(13, "0F172A", "<b/>"),
      font(10, "475569"),
      font(11, "1F2937", "<b/>"),
      font(11, "1D4ED8", "<u/>"),
    ]) +
    // The first two are Excel's own, whatever is written there.
    list("fills", ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill("334155"), fill("E2E8F0")]) +
    list("borders", [
      "<border><left/><right/><top/><bottom/><diagonal/></border>",
      '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    ]) +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    list("cellXfs", [
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
      xf(1, 2, 0, 'vertical="center"'),
      xf(2, 3, 0, 'vertical="center"'),
      xf(3, 3, 0, 'vertical="center"'),
      xf(0, 0, 1, wrapped),
      xf(4, 0, 1, wrapped),
      xf(5, 0, 1, wrapped),
    ]) +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>"
  );
})();

/** The workbook as `.xlsx` bytes. `title` is the file's own, in its properties. */
export function xlsxBytes(sheet: Sheet, title: string): Uint8Array<ArrayBuffer> {
  const strings = new Map<string, number>();
  const links: Array<{ ref: string; url: string }> = [];
  let used = 0;
  const cellXml = ({ text, style, link }: SheetCell, ref: string): string => {
    const s = STYLES.indexOf(style);
    // Left empty rather than holding "", so that the text before it can run on over it.
    if (!text) return `<c r="${ref}" s="${s}"/>`;
    if (link && links.length < LINKS_MAX) links.push({ ref, url: link });
    used++;
    const at = strings.get(text) ?? strings.size;
    strings.set(text, at);
    return `<c r="${ref}" s="${s}" t="s"><v>${at}</v></c>`;
  };
  const rows = sheet.rows.map((cells, r) => (cells.length ? `<row r="${r + 1}">${cells.map((cell, c) => cellXml(cell, `${letters(c)}${r + 1}`)).join("")}</row>` : "")).join("");

  const sheetXml =
    XML_HEAD +
    `<worksheet xmlns="${NS}" xmlns:r="${NS_R}">` +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    '<sheetViews><sheetView showGridLines="0" tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${rows}</sheetData>` +
    (links.length ? `<hyperlinks>${links.map(({ ref }, i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`).join("")}</hyperlinks>` : "") +
    '<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToHeight="0"/>' +
    "</worksheet>";
  const parts: Array<[string, string]> = [
    [
      "[Content_Types].xml",
      XML_HEAD +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
        `<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/>` +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        "</Types>",
    ],
    [
      "_rels/.rels",
      relsXml([
        { id: "rId1", type: `${REL}/officeDocument`, target: "xl/workbook.xml" },
        { id: "rId2", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", target: "docProps/core.xml" },
      ]),
    ],
    ["docProps/core.xml", corePropsXml(title)],
    [
      "xl/workbook.xml",
      XML_HEAD +
        `<workbook xmlns="${NS}" xmlns:r="${NS_R}"><sheets><sheet name="${esc(sheet.name)}" sheetId="1" r:id="rId1"/></sheets>` +
        `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${esc(sheet.name.replace(/'/g, "''"))}'!$1:$1</definedName></definedNames></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      relsXml([
        { id: "rId1", type: `${REL}/worksheet`, target: "worksheets/sheet1.xml" },
        { id: "rId2", type: `${REL}/styles`, target: "styles.xml" },
        { id: "rId3", type: `${REL}/sharedStrings`, target: "sharedStrings.xml" },
      ]),
    ],
    ["xl/worksheets/sheet1.xml", sheetXml],
    ...(links.length
      ? [["xl/worksheets/_rels/sheet1.xml.rels", relsXml(links.map(({ url }, i) => ({ id: `rId${i + 1}`, type: `${REL}/hyperlink`, target: url, external: true })))] as [string, string]]
      : []),
    ["xl/styles.xml", STYLES_XML],
    ["xl/sharedStrings.xml", XML_HEAD + `<sst xmlns="${NS}" count="${used}" uniqueCount="${strings.size}">${[...strings.keys()].map(stringXml).join("")}</sst>`],
  ];
  const encoder = new TextEncoder();
  return zipBytes(parts.map(([name, xml]): ZipEntry => ({ name, data: encoder.encode(xml) })));
}
