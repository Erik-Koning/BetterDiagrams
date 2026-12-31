/**
 * package.ts — every part of the .pptx that isn't a slide.
 *
 * A .pptx is an OPC package: a ZIP of XML parts, a `[Content_Types].xml`
 * naming each part's type, and `_rels/*.rels` files wiring them together.
 * PowerPoint opens a package without a repair prompt only when the set is
 * complete and consistent — a presentation, one slide master with its theme,
 * a layout per slide, and the presentation/view/table-style properties parts
 * it expects beside them — so they are all written, even the ones that say
 * nothing (presProps, tableStyles).
 *
 * Every part is a pure function of its inputs. Timestamps are fixed (the same
 * instant the ZIP writer stamps), ids count from fixed bases, and nothing
 * reads a clock — the same document exports the same bytes.
 */
import { esc, PML_NS, XML_HEAD, NS_A, type Rgba } from "./xml";

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT_PML = "application/vnd.openxmlformats-officedocument.presentationml";

/** The one instant every export is stamped with — the ZIP writer's DOS date. */
const FIXED_TIME = "2026-01-01T00:00:00Z";

export interface Relationship {
  id: string;
  type: string;
  target: string;
  /** The target is an address rather than a part. */
  external?: boolean;
}

export const REL_TYPE = {
  officeDocument: `${REL}/officeDocument`,
  coreProps: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
  extendedProps: `${REL}/extended-properties`,
  slideMaster: `${REL}/slideMaster`,
  slideLayout: `${REL}/slideLayout`,
  slide: `${REL}/slide`,
  theme: `${REL}/theme`,
  presProps: `${REL}/presProps`,
  viewProps: `${REL}/viewProps`,
  tableStyles: `${REL}/tableStyles`,
  notesMaster: `${REL}/notesMaster`,
  notesSlide: `${REL}/notesSlide`,
} as const;

export function relsXml(rels: readonly Relationship[]): string {
  return (
    XML_HEAD +
    `<Relationships xmlns="${REL_NS}">` +
    rels.map((r) => `<Relationship Id="${esc(r.id)}" Type="${esc(r.type)}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("") +
    "</Relationships>"
  );
}

/**
 * Every part's type. `notesCount` notes pages (`notesSlide1..n`) bring the
 * notes master and its own theme with them.
 */
export function contentTypesXml(slideCount: number, notesCount = 0): string {
  const theme = "application/vnd.openxmlformats-officedocument.theme+xml";
  const overrides: Array<[string, string]> = [
    ["/ppt/presentation.xml", `${CT_PML}.presentation.main+xml`],
    ["/ppt/slideMasters/slideMaster1.xml", `${CT_PML}.slideMaster+xml`],
    ["/ppt/slideLayouts/slideLayout1.xml", `${CT_PML}.slideLayout+xml`],
    ...Array.from({ length: slideCount }, (_, i): [string, string] => [`/ppt/slides/slide${i + 1}.xml`, `${CT_PML}.slide+xml`]),
    ...(notesCount
      ? [
          ["/ppt/notesMasters/notesMaster1.xml", `${CT_PML}.notesMaster+xml`] as [string, string],
          ...Array.from({ length: notesCount }, (_, i): [string, string] => [`/ppt/notesSlides/notesSlide${i + 1}.xml`, `${CT_PML}.notesSlide+xml`]),
          ["/ppt/theme/theme2.xml", theme] as [string, string],
        ]
      : []),
    ["/ppt/theme/theme1.xml", theme],
    ["/ppt/presProps.xml", `${CT_PML}.presProps+xml`],
    ["/ppt/viewProps.xml", `${CT_PML}.viewProps+xml`],
    ["/ppt/tableStyles.xml", `${CT_PML}.tableStyles+xml`],
    ["/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"],
    ["/docProps/app.xml", "application/vnd.openxmlformats-officedocument.extended-properties+xml"],
  ];
  return (
    XML_HEAD +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join("") +
    "</Types>"
  );
}

export function rootRelsXml(): string {
  return relsXml([
    { id: "rId1", type: REL_TYPE.officeDocument, target: "ppt/presentation.xml" },
    { id: "rId2", type: REL_TYPE.coreProps, target: "docProps/core.xml" },
    { id: "rId3", type: REL_TYPE.extendedProps, target: "docProps/app.xml" },
  ]);
}

export function corePropsXml(title: string): string {
  return (
    XML_HEAD +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title>` +
    "<dc:creator>Better Diagrams</dc:creator>" +
    "<cp:lastModifiedBy>Better Diagrams</cp:lastModifiedBy>" +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${FIXED_TIME}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${FIXED_TIME}</dcterms:modified>` +
    "</cp:coreProperties>"
  );
}

export function appPropsXml(slideCount: number, notesCount = 0): string {
  return (
    XML_HEAD +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    "<TotalTime>0</TotalTime>" +
    "<Application>Better Diagrams</Application>" +
    "<PresentationFormat>Custom</PresentationFormat>" +
    `<Slides>${slideCount}</Slides>` +
    `<Notes>${notesCount}</Notes>` +
    "<HiddenSlides>0</HiddenSlides>" +
    "<ScaleCrop>false</ScaleCrop>" +
    "<LinksUpToDate>false</LinksUpToDate>" +
    "<SharedDoc>false</SharedDoc>" +
    "<HyperlinksChanged>false</HyperlinksChanged>" +
    "</Properties>"
  );
}

/**
 * The presentation part. Slide ids start at 256 (the lowest PowerPoint
 * accepts); the master's id and its layout's share one range from
 * 2147483648, which is where PowerPoint requires them to live.
 */
export function presentationXml(slideCount: number, size: { cx: number; cy: number }, notesMaster = false): string {
  const slides = Array.from({ length: slideCount }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
  return (
    XML_HEAD +
    `<p:presentation ${PML_NS} saveSubsetFonts="1">` +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    // The notes master's relationship comes after the property parts' (see below).
    (notesMaster ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${slideCount + 6}"/></p:notesMasterIdLst>` : "") +
    `<p:sldIdLst>${slides}</p:sldIdLst>` +
    `<p:sldSz cx="${size.cx}" cy="${size.cy}"/>` +
    '<p:notesSz cx="6858000" cy="9144000"/>' +
    `<p:defaultTextStyle>${levelStyles(1800, "tx1")}</p:defaultTextStyle>` +
    "</p:presentation>"
  );
}

/** The presentation's relationships: master first, then slides, then the property parts, then the notes master. */
export function presentationRelsXml(slideCount: number, notesMaster = false): string {
  const rels: Relationship[] = [{ id: "rId1", type: REL_TYPE.slideMaster, target: "slideMasters/slideMaster1.xml" }];
  for (let i = 0; i < slideCount; i++) rels.push({ id: `rId${i + 2}`, type: REL_TYPE.slide, target: `slides/slide${i + 1}.xml` });
  const n = slideCount + 2;
  rels.push(
    { id: `rId${n}`, type: REL_TYPE.presProps, target: "presProps.xml" },
    { id: `rId${n + 1}`, type: REL_TYPE.viewProps, target: "viewProps.xml" },
    { id: `rId${n + 2}`, type: REL_TYPE.theme, target: "theme/theme1.xml" },
    { id: `rId${n + 3}`, type: REL_TYPE.tableStyles, target: "tableStyles.xml" },
  );
  if (notesMaster) rels.push({ id: `rId${n + 4}`, type: REL_TYPE.notesMaster, target: "notesMasters/notesMaster1.xml" });
  return relsXml(rels);
}

/** Nine outline levels of one text style — what every txStyles/defaultTextStyle entry is. */
function levelStyles(size: number, color: string, bullets = false): string {
  let out = "";
  for (let lvl = 1; lvl <= 9; lvl++) {
    const indent = (lvl - 1) * 457200;
    out +=
      `<a:lvl${lvl}pPr marL="${indent}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">` +
      (bullets ? "" : "<a:buNone/>") +
      `<a:defRPr sz="${size}" kern="1200"><a:solidFill><a:schemeClr val="${color}"/></a:solidFill>` +
      '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr>' +
      `</a:lvl${lvl}pPr>`;
  }
  return out;
}

const EMPTY_TREE =
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>';

/**
 * The colour map: which theme slots are the background and the text. A dark
 * deck swaps them (`bg1` is `dk1`), so a shape a reader adds in PowerPoint
 * comes out in the deck's own ink rather than black on navy.
 */
function clrMap(dark: boolean): string {
  return dark
    ? '<p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
    : '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
}

export function slideMasterXml(dark: boolean): string {
  return (
    XML_HEAD +
    `<p:sldMaster ${PML_NS}>` +
    `<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${EMPTY_TREE}</p:cSld>` +
    clrMap(dark) +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
    "<p:txStyles>" +
    `<p:titleStyle>${levelStyles(2800, "tx1")}</p:titleStyle>` +
    `<p:bodyStyle>${levelStyles(1800, "tx1")}</p:bodyStyle>` +
    `<p:otherStyle>${levelStyles(1800, "tx1")}</p:otherStyle>` +
    "</p:txStyles>" +
    "</p:sldMaster>"
  );
}

export function slideMasterRelsXml(): string {
  return relsXml([
    { id: "rId1", type: REL_TYPE.slideLayout, target: "../slideLayouts/slideLayout1.xml" },
    { id: "rId2", type: REL_TYPE.theme, target: "../theme/theme1.xml" },
  ]);
}

/** The one layout every slide uses: blank. Each slide draws everything it shows. */
export function slideLayoutXml(): string {
  return (
    XML_HEAD +
    `<p:sldLayout ${PML_NS} type="blank" preserve="1">` +
    `<p:cSld name="Blank">${EMPTY_TREE}</p:cSld>` +
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>" +
    "</p:sldLayout>"
  );
}

export function slideLayoutRelsXml(): string {
  return relsXml([{ id: "rId1", type: REL_TYPE.slideMaster, target: "../slideMasters/slideMaster1.xml" }]);
}

export function presPropsXml(): string {
  return XML_HEAD + `<p:presentationPr ${PML_NS}/>`;
}

export function viewPropsXml(): string {
  return (
    XML_HEAD +
    `<p:viewPr ${PML_NS}>` +
    '<p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr>' +
    '<p:slideViewPr><p:cSldViewPr snapToGrid="0"><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr>' +
    '<p:gridSpacing cx="76200" cy="76200"/>' +
    "</p:viewPr>"
  );
}

export function tableStylesXml(): string {
  // The GUID is PowerPoint's own "Medium Style 2 - Accent 1", the default it writes.
  return XML_HEAD + `<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;
}

/** The deck's colours, read off the export palette — what a shape a reader adds picks up. */
export interface ThemeColors {
  dark1: Rgba;
  light1: Rgba;
  dark2: Rgba;
  light2: Rgba;
  accents: [Rgba, Rgba, Rgba, Rgba, Rgba, Rgba];
  hlink: Rgba;
}

/**
 * A complete theme. PowerPoint insists each format-scheme list holds at least
 * three entries (subtle, moderate, intense), so they are all here even though
 * every shape on a slide states its own fill and line.
 */
export function themeXml(c: ThemeColors): string {
  const clr = (tag: string, color: Rgba) => `<a:${tag}><a:srgbClr val="${color.hex.toUpperCase()}"/></a:${tag}>`;
  const fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
  const line = (w: number) =>
    `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  return (
    XML_HEAD +
    `<a:theme xmlns:a="${NS_A}" name="Better Diagrams">` +
    "<a:themeElements>" +
    '<a:clrScheme name="Better Diagrams">' +
    clr("dk1", c.dark1) +
    clr("lt1", c.light1) +
    clr("dk2", c.dark2) +
    clr("lt2", c.light2) +
    c.accents.map((a, i) => clr(`accent${i + 1}`, a)).join("") +
    clr("hlink", c.hlink) +
    clr("folHlink", c.hlink) +
    "</a:clrScheme>" +
    '<a:fontScheme name="Better Diagrams">' +
    // Arial: on every machine PowerPoint, Keynote and Quick Look run on, and
    // the width the picture's text estimate is a model of (0.52 em a glyph).
    '<a:majorFont><a:latin typeface="Arial" panose="020B0604020202020204"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Arial" panose="020B0604020202020204"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>' +
    "</a:fontScheme>" +
    '<a:fmtScheme name="Better Diagrams">' +
    `<a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst>` +
    `<a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst>` +
    "<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>" +
    `<a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst>` +
    "</a:fmtScheme>" +
    "</a:themeElements>" +
    "<a:objectDefaults/><a:extraClrSchemeLst/>" +
    "</a:theme>"
  );
}

// ─── Speaker notes ───────────────────────────────────────────────────────────

/** One paragraph of a notes page: a name set bold before its text, or the text alone. */
export interface NoteLine {
  name?: string;
  text: string;
}

/**
 * The notes page's frame: the slide's picture across the top half (16:9, as
 * every deck's slides are) and the notes under it — PowerPoint's own layout
 * of a portrait page, the one it prints and the presenter view reads.
 */
const NOTES_IMAGE = '<a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/>';
const NOTES_BODY = '<a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/>';
const IMAGE_LOCKS = '<a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/>';

/**
 * The notes master. Notes are printed matter, read on paper or beside the
 * slide in the presenter view — so it is black on white in its own plain
 * theme (`theme2`), whatever the deck's dress.
 */
export function notesMasterXml(): string {
  return (
    XML_HEAD +
    `<p:notesMaster ${PML_NS}>` +
    '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' +
    EMPTY_TREE.replace(
      "</p:spTree>",
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr>${IMAGE_LOCKS}</p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>` +
        `<p:spPr><a:xfrm>${NOTES_IMAGE}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>` +
        '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr>' +
        `<p:spPr><a:xfrm>${NOTES_BODY}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
        '<p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>' +
        '<a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-US"/><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody></p:sp>' +
        "</p:spTree>",
    ) +
    "</p:cSld>" +
    clrMap(false) +
    `<p:notesStyle>${levelStyles(1200, "tx1")}</p:notesStyle>` +
    "</p:notesMaster>"
  );
}

export function notesMasterRelsXml(): string {
  return relsXml([{ id: "rId1", type: REL_TYPE.theme, target: "../theme/theme2.xml" }]);
}

/** The notes master's theme: the deck's accents, on paper. */
export function notesThemeColors(accents: ThemeColors["accents"]): ThemeColors {
  return {
    dark1: { hex: "000000", alpha: 1 },
    light1: { hex: "ffffff", alpha: 1 },
    dark2: { hex: "44546a", alpha: 1 },
    light2: { hex: "e7e6e6", alpha: 1 },
    accents,
    hlink: { hex: "0563c1", alpha: 1 },
  };
}

/** One slide's notes page: its picture, and the notes in the master's body style. */
export function notesSlideXml(lines: readonly NoteLine[]): string {
  const run = (text: string, bold = false) =>
    text
      .split(/\r?\n/)
      .map((piece, i) => (i ? '<a:br><a:rPr lang="en-US" dirty="0"/></a:br>' : "") + (piece ? `<a:r><a:rPr lang="en-US"${bold ? ' b="1"' : ""} dirty="0"/><a:t>${esc(piece)}</a:t></a:r>` : ""))
      .join("");
  const paras = lines
    .map((l) => `<a:p>${l.name ? run(l.name, true) + run(l.text ? ` — ${l.text}` : "") : run(l.text)}<a:endParaRPr lang="en-US" dirty="0"/></a:p>`)
    .join("");
  return (
    XML_HEAD +
    `<p:notes ${PML_NS}>` +
    "<p:cSld>" +
    EMPTY_TREE.replace(
      "</p:spTree>",
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr>${IMAGE_LOCKS}</p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
        '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>' +
        `<p:txBody><a:bodyPr/><a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>'}</p:txBody></p:sp>` +
        "</p:spTree>",
    ) +
    "</p:cSld>" +
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>" +
    "</p:notes>"
  );
}

/** A notes page belongs to its master and to its slide. */
export function notesSlideRelsXml(slide: number): string {
  return relsXml([
    { id: "rId1", type: REL_TYPE.notesMaster, target: "../notesMasters/notesMaster1.xml" },
    { id: "rId2", type: REL_TYPE.slide, target: `../slides/slide${slide}.xml` },
  ]);
}
