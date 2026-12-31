/**
 * What The Open Group's schema for the exchange file (version 3.1) asks of
 * one, as far as this package writes it: every tag in its place and order,
 * the attributes each must have and may have, ids that are ids and used once,
 * and references to what is there. Written from the published schema; not it.
 */
import { parseXml, type XmlElement } from "../xml-text";

export const ELEMENT_TYPES = `
  BusinessActor BusinessRole BusinessCollaboration BusinessInterface BusinessProcess BusinessFunction BusinessInteraction
  BusinessEvent BusinessService BusinessObject Contract Representation Product
  ApplicationComponent ApplicationCollaboration ApplicationInterface ApplicationFunction ApplicationInteraction
  ApplicationProcess ApplicationEvent ApplicationService DataObject
  Node Device SystemSoftware TechnologyCollaboration TechnologyInterface Path CommunicationNetwork TechnologyFunction
  TechnologyProcess TechnologyInteraction TechnologyEvent TechnologyService Artifact
  Equipment Facility DistributionNetwork Material
  Stakeholder Driver Assessment Goal Outcome Principle Requirement Constraint Meaning Value
  Resource Capability CourseOfAction ValueStream
  WorkPackage Deliverable ImplementationEvent Plateau Gap
  Grouping Location AndJunction OrJunction`.trim().split(/\s+/);
export const RELATION_TYPES = "Composition Aggregation Assignment Realization Serving Access Influence Triggering Flow Specialization Association".split(" ");
/** These may go without a name. */
const NAMELESS = new Set(["Grouping", "Location", "AndJunction", "OrJunction"]);

/** A tag's children in order, with how many of each: ? none or one, * any, + one or more. */
type Shape = { children: string; attrs: Record<string, string> };
const ID = "id!";
const SHAPES: Record<string, Shape> = {
  model: { children: "name+ documentation* properties? metadata? elements? relationships? organizations* propertyDefinitions? views?", attrs: { identifier: ID, version: "text" } },
  elements: { children: "element+", attrs: {} },
  element: { children: "name* documentation* properties?", attrs: { identifier: ID, type: `${ELEMENT_TYPES.join("|")}!` } },
  relationships: { children: "relationship+", attrs: {} },
  relationship: { children: "name* documentation* properties?", attrs: { identifier: ID, source: "concept!", target: "concept!", type: `${RELATION_TYPES.join("|")}!`, accessType: "Access|Read|Write|ReadWrite", modifier: "text", isDirected: "true|false" } },
  organizations: { children: "item+", attrs: {} },
  item: { children: "label* documentation* item*", attrs: { identifier: "id", identifierRef: "any" } },
  properties: { children: "property+", attrs: {} },
  property: { children: "value+", attrs: { propertyDefinitionRef: "definition!" } },
  propertyDefinitions: { children: "propertyDefinition+", attrs: {} },
  propertyDefinition: { children: "name+ documentation*", attrs: { identifier: ID, type: "string|boolean|currency|date|time|number!" } },
  views: { children: "viewpoints? diagrams?", attrs: {} },
  diagrams: { children: "view+", attrs: {} },
  view: { children: "name+ documentation* properties? node* connection*", attrs: { identifier: ID, type: "Diagram!", viewpoint: "text", viewpointRef: "any" } },
  "node Element": { children: "label* documentation* style? viewRef* node*", attrs: { identifier: ID, type: "Element!", elementRef: "element!", x: "whole!", y: "whole!", w: "size!", h: "size!" } },
  "node Container": { children: "label* documentation* style? viewRef* node*", attrs: { identifier: ID, type: "Container!", x: "whole!", y: "whole!", w: "size!", h: "size!" } },
  "node Label": { children: "label* documentation* style? viewRef*", attrs: { identifier: ID, type: "Label!", conceptRef: "concept", x: "whole!", y: "whole!", w: "size!", h: "size!" } },
  "connection Relationship": { children: "label* documentation* style? viewRef* sourceAttachment? bendpoint* targetAttachment?", attrs: { identifier: ID, type: "Relationship!", relationshipRef: "relationship!", source: "place!", target: "place!" } },
  "connection Line": { children: "label* documentation* style? viewRef* sourceAttachment? bendpoint* targetAttachment?", attrs: { identifier: ID, type: "Line!", source: "place", target: "place" } },
  viewRef: { children: "", attrs: { ref: "view!" } },
  style: { children: "lineColor? fillColor? font?", attrs: { lineWidth: "size" } },
  lineColor: { children: "", attrs: { r: "byte!", g: "byte!", b: "byte!", a: "percent" } },
  fillColor: { children: "", attrs: { r: "byte!", g: "byte!", b: "byte!", a: "percent" } },
  color: { children: "", attrs: { r: "byte!", g: "byte!", b: "byte!", a: "percent" } },
  font: { children: "color?", attrs: { name: "text", size: "text", style: "text" } },
  sourceAttachment: { children: "", attrs: { x: "whole!", y: "whole!" } },
  targetAttachment: { children: "", attrs: { x: "whole!", y: "whole!" } },
  bendpoint: { children: "", attrs: { x: "whole!", y: "whole!" } },
  ...Object.fromEntries(["name", "documentation", "label", "value"].map((name) => [name, { children: "", attrs: { lang: "text" } }])),
};

/** What is wrong with an exchange file; none when it holds together. */
export function exchangeProblems(xml: string): string[] {
  const root = parseXml(xml);
  const wrong: string[] = [];
  const say = (el: XmlElement, what: string) => wrong.push(`line ${el.line}, <${el.name}>: ${what}`);
  const everything: XmlElement[] = [];
  const walk = (el: XmlElement) => {
    everything.push(el);
    el.children.forEach(walk);
  };
  walk(root);
  if (root.name !== "model" || root.attrs.xmlns !== "http://www.opengroup.org/xsd/archimate/3.0/") say(root, "isn't a model of the exchange file");
  const idsOf = (...names: string[]) => new Set(everything.filter((el) => names.includes(el.name)).map((el) => el.attrs.identifier));
  const refs: Record<string, Set<string | undefined>> = { element: idsOf("element"), relationship: idsOf("relationship"), concept: idsOf("element", "relationship"), definition: idsOf("propertyDefinition"), view: idsOf("view"), any: idsOf("element", "relationship", "view") };
  const used = new Map<string, XmlElement>();
  let places = new Set<string | undefined>();
  for (const el of everything) {
    if (el.name === "view") {
      const list: XmlElement[] = [];
      const under = (e: XmlElement) => e.children.forEach((c) => (list.push(c), under(c)));
      under(el);
      places = new Set(list.filter((c) => c.name === "node" || c.name === "connection").map((c) => c.attrs.identifier));
    }
    const attrs = Object.fromEntries(Object.entries(el.attrs).filter(([k]) => !k.startsWith("xmlns") && k !== "xsi:schemaLocation").map(([k, v]) => [k.replace(/^.*:/, ""), v]));
    const shape = SHAPES[`${el.name} ${attrs.type}`] ?? SHAPES[el.name];
    if (!shape) {
      say(el, `there is no such tag${attrs.type ? ` of type ${attrs.type}` : ""}`);
      continue;
    }
    for (const [name, rule] of Object.entries(shape.attrs)) if (rule.endsWith("!") && attrs[name] === undefined) say(el, `has no ${name}`);
    for (const [name, value] of Object.entries(attrs)) {
      const rule = shape.attrs[name]?.replace(/!$/, "");
      const n = Number(value);
      const whole = /^\d+$/.test(value);
      const fits =
        rule === undefined ? false
        : rule === "text" ? true
        : rule === "id" ? /^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(value) && !used.has(value) && !!used.set(value, el)
        : rule === "whole" ? whole
        : rule === "size" ? whole && n >= 1
        : rule === "byte" ? whole && n <= 255
        : rule === "percent" ? whole && n <= 100
        : rule === "place" ? places.has(value)
        : refs[rule] ? refs[rule].has(value)
        : rule.split("|").includes(value);
      if (!fits) say(el, `${name}="${value}" ${rule === undefined ? "isn't one of its attributes" : `isn't a ${rule.slice(0, 40)}`}`);
    }
    const order = shape.children.split(" ").filter(Boolean).map((c) => [c.slice(0, -1), c.slice(-1)] as const);
    let at = 0;
    for (const c of el.children) {
      const to = order.findIndex(([name]) => name === c.name);
      if (to < 0) say(c, `can't be in <${el.name}>`);
      else if (to < at) say(c, `comes after <${order[at]![0]}> in <${el.name}>`);
      else at = to;
    }
    for (const [name, many] of order) {
      const count = el.children.filter((c) => c.name === name).length;
      if (many === "?" && count > 1) say(el, `has ${count} of <${name}>`);
      if (many === "+" && !count) say(el, `has no <${name}>`);
    }
    if (el.name === "element" && !NAMELESS.has(attrs.type ?? "") && !el.children.some((c) => c.name === "name")) say(el, "has no <name>");
  }
  return wrong;
}
