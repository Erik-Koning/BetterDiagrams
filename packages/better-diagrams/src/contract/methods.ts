/**
 * methods.ts — the diagramming methods a document can be drawn in, as DATA.
 *
 * Two tables. `METHODS` is the catalogue: every methodology this package
 * supports, what it is for, and how it is supported — with the built-in
 * vocabulary, or with a pack. `METHOD_PACKS` is the packs: for a notation
 * whose elements the built-in kinds don't have (IDEF0's functions, ArchiMate's
 * elements, an event storm's stickies), its node kinds, its line kinds, and
 * what the system prompt says about them.
 *
 * A pack works as a cloud's components do (cloud.ts): its kinds are always
 * valid data, so any document validates without a registry, and relevance
 * shapes only what the editor offers and what a prompt teaches. The react
 * registry (react/method-kinds.ts) draws the same ids.
 *
 * A boundary that is only a boundary (a trust boundary, a platform grouping)
 * is the built-in `group`. An element that can be drawn with its parts in it
 * has a frame of its own (`open-frames.ts`), which is that element's kind with
 * "-frame" after it: listed with the pack's kinds everywhere but the picker.
 *
 * Zero dependencies, like every contract module.
 */
import { frameKindOf } from "./open-frames";
import type { RelationKindDef } from "./relations";
import type { NodeShape } from "./shapes";

// ─── Packs ───────────────────────────────────────────────────────────────────

export const METHOD_PACK_IDS = [
  "bpmn",
  "idef0",
  "dfd",
  "archimate",
  "uml",
  "sysml",
  "ddd",
  "event-storming",
  "wardley",
  "team-topologies",
  "agentic",
  "gsn",
  "fault-tree",
  "causal-loop",
  "discovery",
  "chart",
  "mind-map",
  "fishbone",
  "org-chart",
] as const;
export type MethodPackId = (typeof METHOD_PACK_IDS)[number];

export interface MethodKindDef {
  /** The node kind a document stores — always prefixed with its pack's `prefix`. */
  id: string;
  /** Shown on the node's kind line and in the picker. */
  label: string;
  /** One line for the system prompt: what the element is. */
  hint: string;
  /** The element's colour. */
  accent: string;
  icon?: string;
  /** Absent means a plain card. */
  shape?: NodeShape;
  /** Its icon is filled in: an event that sends rather than waits. */
  solidIcon?: boolean;
  /** Its words start at the left, in a pack whose words are centred. */
  leftAligned?: boolean;
  /**
   * It can be put on a box's edge (`DiagramNode.attached`) by dragging it
   * there: on a step, or on any box.
   */
  sitsOn?: "step" | "box";
  /** It is only there to say something about what it is joined to, and is placed beside that rather than as a step of the flow. */
  beside?: boolean;
  /** A step: a name in the middle of a box, wrapped rather than widened, the steps of one process one size. */
  step?: boolean;
  /** Its substance is its rows (`fields`): a class, a block. */
  record?: boolean;
  /** Its words are all it says: no line over them naming its kind. */
  quiet?: boolean;
  /** Default size, where it isn't an ordinary card's. */
  size?: { w: number; h: number };
}

/** A pack's line kind: a relationship kind (relations.ts) that also has a line for the prompt. */
export interface MethodRelationDef extends RelationKindDef {
  id: string;
}

export interface MethodPack {
  id: MethodPackId;
  /** The pack's name in the picker and over its prompt section. */
  label: string;
  /** What people call it, in lower case: how a request for one is recognised (`methodsNamedIn`). */
  names: readonly string[];
  /** What every kind and line kind id of the pack starts with. */
  prefix: string;
  color: string;
  kinds: readonly MethodKindDef[];
  relations: readonly MethodRelationDef[];
  /** How to draw one, for the system prompt: a line each. */
  guide: readonly string[];
  /** Which way such a diagram reads when nobody has said. Absent, the layout that measures best. */
  reads?: "right" | "down";
  /**
   * Its elements are software someone runs, so the architecture checks
   * (owners, cycles, C4 levels) speak to them. Absent, they pass it by.
   */
  software?: boolean;
  /** Its words are set in the middle of its boxes. An ellipse's always are. */
  centred?: boolean;
  /** An element standing alone is ordinary here, not something left over. */
  loose?: boolean;
  /** Its elements are steps in a procedure, as the built-in process kinds are (`PROCESS_KINDS`). */
  process?: boolean;
  /** Built-in kinds that are this notation's as well: beside its own they count as its (`mainMethod`). */
  shares?: readonly string[];
}

const SMALL = { w: 150, h: 76 };
const STICKY = { w: 150, h: 96 };
const GLYPH = { w: 48, h: 48 };
/** A mark on a line or on a box's edge. */
const DOT = { w: 20, h: 20 };

// ArchiMate's customary layer colours: a convention, not part of the standard.
const BUSINESS = "#eab308";
const APPLICATION = "#38bdf8";
const TECHNOLOGY = "#4ade80";
const MOTIVATION = "#a78bfa";
const STRATEGY = "#d9a05b";
const IMPLEMENTATION = "#f472b6";
const COMMON = "#b5a99a";

/** One ArchiMate element: what is done is a rounded box, what does it a card, as the notation draws them. */
const am = (id: string, label: string, hint: string, accent: string, icon: string, shape?: NodeShape): MethodKindDef => ({
  id: `archimate-${id}`,
  label,
  hint,
  accent,
  icon,
  ...(shape ? { shape } : {}),
});

/** ArchiMate 3's three layers of one behaviour element: version 4 has the one, without a layer. */
const layered = (id: string, label: string, icon: string, shape?: NodeShape): MethodKindDef[] => [
  am(`business-${id}`, `Business ${label.toLowerCase()}`, `ArchiMate 3: ${label.toLowerCase()} in the business layer`, BUSINESS, icon, shape),
  am(`application-${id}`, `Application ${label.toLowerCase()}`, `ArchiMate 3: ${label.toLowerCase()} in the application layer`, APPLICATION, icon, shape),
  am(`technology-${id}`, `Technology ${label.toLowerCase()}`, `ArchiMate 3: ${label.toLowerCase()} in the technology layer`, TECHNOLOGY, icon, shape),
];

const BPMN_EVENT = { w: 40, h: 40 };
const BPMN_TASK = { w: 170, h: 70 };

const packs: Record<MethodPackId, MethodPack> = /* @__PURE__ */ (() => ({
  bpmn: {
    id: "bpmn",
    label: "BPMN",
    names: ["bpmn", "business process model", "business process model and notation", "business process diagram"],
    prefix: "bpmn-",
    color: "#38bdf8",
    centred: true,
    process: true,
    reads: "right",
    shares: ["start", "end", "event", "exclusive", "parallel", "inclusive", "process", "subprocess", "document"],
    kinds: [
      { id: "bpmn-task", label: "Task", hint: 'one piece of work; its label is a verb phrase. "icon" says who or what does it: "user" a person with the software, "gear" a service, "code" a script, "hand" a person without software, "send" sends a message, "mail" waits for one, "rules" a decision table', accent: "#38bdf8", size: BPMN_TASK, step: true },
      { id: "bpmn-subprocess", label: "Subprocess", hint: "a piece of work with steps of its own: they are its children, one level down. Drawn with a plus at its foot", accent: "#38bdf8", size: BPMN_TASK, step: true },
      { id: "bpmn-call", label: "Call activity", hint: "a process or a task that is defined elsewhere and used here", accent: "#38bdf8", shape: "heavy", size: BPMN_TASK, step: true },
      { id: "bpmn-start", label: "Start event", hint: 'what begins the process. "icon" says what it is: "mail" a message, "clock" a time, "condition", "signal"', accent: "#34d399", shape: "circle", size: { w: 36, h: 36 } },
      { id: "bpmn-catch", label: "Catching event", hint: 'something waited for on the way, or on the edge of a task ("attached"): "mail", "clock", "error", "escalation", "cancel", "compensation", "condition", "link", "signal", "multiple"', accent: "#fbbf24", shape: "circle-double", sitsOn: "step", size: BPMN_EVENT },
      { id: "bpmn-throw", label: "Throwing event", hint: 'something the process does on the way: "mail" sends a message, "signal" broadcasts, "escalation", "compensation", "link"', accent: "#fbbf24", shape: "circle-double", solidIcon: true, size: BPMN_EVENT },
      { id: "bpmn-end", label: "End event", hint: 'where a path ends, and with what result: no icon, or "mail", "error", "escalation", "cancel", "compensation", "signal"', accent: "#fb7185", shape: "circle-heavy", solidIcon: true, size: { w: 36, h: 36 } },
      { id: "bpmn-terminate", label: "Terminate end event", hint: "ends the whole process at once, whatever else is still going on", accent: "#fb7185", shape: "circle-bold", size: { w: 36, h: 36 } },
      { id: "bpmn-event-gateway", label: "Event-based gateway", hint: "takes the path of whichever event after it happens first; every edge out of it goes to a \"bpmn-catch\"", accent: "#fb923c", shape: "diamond-event", size: { w: 52, h: 52 } },
      { id: "bpmn-complex", label: "Complex gateway", hint: "a rule of its own decides which paths, or how many, are taken or waited for: the label says it", accent: "#fb923c", shape: "diamond-star", size: { w: 52, h: 52 } },
      { id: "bpmn-data", label: "Data object", hint: "information a task needs or makes, with its state in brackets (\"Order [paid]\")", accent: "#94a3b8", shape: "note", beside: true, size: { w: 130, h: 60 } },
      { id: "bpmn-store", label: "Data store", hint: "where information is kept beyond the process", accent: "#94a3b8", shape: "cylinder", beside: true, size: { w: 140, h: 70 } },
      { id: "bpmn-annotation", label: "Annotation", hint: "a remark on whatever it is joined to", accent: "#94a3b8", shape: "bracket", beside: true, leftAligned: true, size: { w: 170, h: 56 } },
    ],
    relations: [
      { id: "bpmn-message", label: "Message flow", description: "From one pool to another: what passes between them. Never inside one pool", style: "dashed", color: "slate", startHead: "circle", endHead: "triangle" },
      { id: "bpmn-conditional", label: "Conditional flow", description: "Out of a task, taken when its label is true; no gateway needed", style: "solid", color: "slate", startHead: "diamond" },
      { id: "bpmn-default", label: "Default flow", description: "Out of a gateway or a task, taken when no other condition holds", style: "solid", color: "slate", startHead: "slash" },
      { id: "bpmn-data-flow", label: "Data association", description: "From information to the task that reads it, or from a task to what it makes", style: "dotted", color: "slate", endHead: "open" },
      { id: "bpmn-association", label: "Association", description: "Joins an annotation to what it is about", style: "dotted", color: "slate", direction: "none" },
    ],
    guide: [
      'A BPMN 2.0 process, left to right. Each organisation is a "group" (its pool), with a "lane" for each role in it. The order of work is a plain edge with no "relation" (a sequence flow), inside one pool; between two pools it is always "bpmn-message". Every path starts at a "bpmn-start" and ends at a "bpmn-end".',
      'Gateways: "exclusive" (one path, a question as its label, an answer on each edge out), "parallel" (all paths), "inclusive" (one or more), "bpmn-event-gateway" (whichever event comes first). What splits is joined by one of the same kind. Labels go under events and gateways, so keep them short.',
      'An event ON A TASK\'S EDGE says what happens if something comes up while the task runs (it takes too long, it fails): a "bpmn-catch" with "attached":{"to":"<the task\'s id>"} and an edge from the event to what happens then. It needs no edge from the task and no place. The task is broken off, unless "markers":["non-interrupting"].',
      '"markers" on a task or a subprocess: "loop" (again until done), "parallel" (several at once, one for each item), "sequential" (several in turn), "ad-hoc" (in any order), "compensation" (undoes another). A "bpmn-start" or a "bpmn-catch" that lets what it interrupts carry on has ["non-interrupting"].',
      'Information is "bpmn-data" or "bpmn-store", joined to the tasks that read or make it by "bpmn-data-flow"; a remark is a "bpmn-annotation" joined by "bpmn-association". Neither is a step, and neither is ever in the order of work. Give each the same parentId as the task it is joined to. Set meta.routing "orthogonal".',
    ],
  },
  idef0: {
    id: "idef0",
    label: "IDEF0",
    names: ["idef0", "idef 0", "icom", "function model"],
    prefix: "idef0-",
    color: "#38bdf8",
    centred: true,
    kinds: [
      { id: "idef0-function", label: "Function", hint: "an activity; its label is a verb phrase (\"Assemble order\")", accent: "#38bdf8", size: { w: 190, h: 96 } },
      { id: "idef0-boundary", label: "Boundary arrow", hint: "where an arrow comes onto or leaves the diagram; its label is the noun it carries (\"Customer order\")", accent: "#94a3b8", shape: "circle", size: { w: 16, h: 16 } },
    ],
    relations: [
      { id: "idef0-input", label: "Input", description: "What the function transforms or uses up: enters on the left", style: "solid", color: "slate", startSide: "right", endSide: "left" },
      { id: "idef0-control", label: "Control", description: "What governs how it is done (rules, plans, standards): enters at the top", style: "solid", color: "amber", startSide: "right", endSide: "top" },
      { id: "idef0-output", label: "Output", description: "What the function produces, on its way off the diagram: leaves on the right", style: "solid", color: "emerald", startSide: "right" },
      { id: "idef0-mechanism", label: "Mechanism", description: "Who or what does it (people, systems, tools): enters from below", style: "solid", color: "violet", startSide: "right", endSide: "bottom" },
    ],
    guide: [
      'A function model: every box is an "idef0-function" and every arrow is a thing (data, material, a rule, a person), never a step in time.',
      'Every arrow has a "relation" that says what it is TO THE BOX IT ENTERS, and that decides its side: "idef0-input" (left), "idef0-control" (top), "idef0-mechanism" (bottom). One function\'s output is another\'s input, control or mechanism: one edge, with the relation of the box it enters and its noun as the label. "idef0-output" is only for an arrow from a function to an "idef0-boundary".',
      'An arrow from or to outside the diagram ends on an "idef0-boundary" node whose label is the noun; leave that edge\'s own label empty.',
      "Every function needs at least one control and one output. Inputs and mechanisms are optional.",
      'The top canvas is the A-0 context diagram: ONE function, the whole subject, with its boundary arrows. Its decomposition is its children (parentId): 3 to 6 functions, in order of dominance (the one that governs the others first). A boundary arrow of the parent goes on to the child it is for with "targetPart" (or "sourcePart" for an output); do not draw it twice. Decompose further only when asked.',
      "Box numbers (A0, A1, A12) and the diagonal layout come from the order the functions are listed in: do not write either. Set meta.routing \"orthogonal\". Put the model's purpose and viewpoint in a \"text\" node on the top canvas.",
    ],
  },
  dfd: {
    id: "dfd",
    label: "Data flow",
    names: ["dfd", "data flow diagram", "threat model", "threat modelling", "threat modeling", "stride", "trust boundary", "trust boundaries"],
    prefix: "dfd-",
    color: "#22d3ee",
    centred: true,
    reads: "right",
    kinds: [
      { id: "dfd-process", label: "Process", hint: "something that transforms data; its label is a verb phrase", accent: "#22d3ee", shape: "ellipse", size: { w: 170, h: 100 } },
      { id: "dfd-store", label: "Data store", hint: "data at rest: a table, a file, a queue", accent: "#fbbf24", shape: "store", size: { w: 170, h: 60 } },
      { id: "dfd-entity", label: "External entity", hint: "a person or system outside the scope that data comes from or goes to", accent: "#94a3b8", size: { w: 160, h: 68 } },
    ],
    relations: [],
    guide: [
      'A data flow diagram (Yourdon/DeMarco, and what STRIDE threat modelling draws on): "dfd-process", "dfd-store" and "dfd-entity" nodes, and one edge per flow whose label is the DATA that moves ("Card details"), never a verb.',
      "Data moves only through a process: no edge joins two stores, two external entities, or an entity and a store. Every process has at least one flow in and one out.",
      'The top canvas is the context diagram: one process, the whole system, with its entities. Its children (parentId) are the level 1 diagram. Process numbers (1, 2, 2.1) come from the order the processes are listed in: do not write them.',
      'THREAT MODEL: a trust boundary is a "group" with "trustBoundary":true, "color":"#fb7185", "outline":"dashed" and "fill":false round what is trusted alike; put the protocol in "tech" of every flow that crosses one ("HTTPS, mTLS"). What was found goes in "threats" on the box or the line it was found at: [{"type":"tampering","text":"A changed price is sent to checkout","severity":"high"}]. type is STRIDE\'s word ("spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege") or one of your own; severity is "low", "medium", "high" or "critical". A threat is open, and every picture says so, until it has "status":"mitigated" or "accepted" with an "answer" (what was done, or why it is lived with): give those only for what the user, or the code, says was done. Ask of an entity: spoofing, repudiation; of a store: tampering, information-disclosure, denial-of-service; of a flow that crosses a boundary: tampering, information-disclosure; of a process: all six.',
    ],
  },
  archimate: {
    id: "archimate",
    label: "ArchiMate",
    names: ["archimate", "togaf"],
    prefix: "archimate-",
    color: "#eab308",
    kinds: [
      // Motivation: the octagons.
      am("stakeholder", "Stakeholder", "a role with an interest in the outcome", MOTIVATION, "users", "octagon"),
      am("driver", "Driver", "a condition that makes the organisation change", MOTIVATION, "bolt", "octagon"),
      am("assessment", "Assessment", "what analysing a driver found", MOTIVATION, "search", "octagon"),
      am("goal", "Goal", "an end state that is wanted", MOTIVATION, "flag", "octagon"),
      am("outcome", "Outcome", "a result that was, or is to be, achieved", MOTIVATION, "check", "octagon"),
      am("principle", "Principle", "a general rule that holds everywhere", MOTIVATION, "flag", "octagon"),
      am("requirement", "Requirement", "a need the architecture has to meet", MOTIVATION, "doc", "octagon"),
      am("meaning", "Meaning", "what something stands for to someone", MOTIVATION, "none", "octagon"),
      am("value", "Value", "what something is worth to someone", MOTIVATION, "none", "octagon"),
      // Strategy.
      am("resource", "Resource", "an asset the organisation has", STRATEGY, "box"),
      am("capability", "Capability", "something the organisation is able to do", STRATEGY, "grid", "rounded"),
      am("value-stream", "Value stream", "the activities that create a result for someone", STRATEGY, "workflow", "rounded"),
      am("course-of-action", "Course of action", "an approach chosen to reach a goal", STRATEGY, "flag", "rounded"),
      // Common: version 4's behaviour elements, for every layer.
      am("role", "Role", "the part someone or something plays", COMMON, "user"),
      am("collaboration", "Collaboration", "several working together as one", COMMON, "users"),
      am("process", "Process", "a sequence of behaviour with a result", COMMON, "workflow", "rounded"),
      am("function", "Function", "behaviour grouped by the skill or resource it takes", COMMON, "gear", "rounded"),
      am("service", "Service", "behaviour offered to others", COMMON, "none", "pipe"),
      am("event", "Event", "a change of state", COMMON, "bolt", "rounded"),
      am("path", "Path", "a link through which nodes exchange things", COMMON, "link"),
      am("location", "Location", "a place", COMMON, "building"),
      // Business.
      am("business-actor", "Business actor", "a person, a department or an organisation", BUSINESS, "user"),
      am("business-interface", "Business interface", "a channel a service is offered through", BUSINESS, "none"),
      am("business-object", "Business object", "a concept the business works with", BUSINESS, "doc"),
      am("product", "Product", "services sold or given as one", BUSINESS, "box"),
      // Application.
      am("application-component", "Application component", "a deployable, replaceable part of software", APPLICATION, "puzzle"),
      am("application-interface", "Application interface", "a point of access: an API, a screen", APPLICATION, "none"),
      am("data-object", "Data object", "data an application works on", APPLICATION, "doc"),
      // Technology, and the physical elements.
      am("node", "Node", "a computational or physical resource that hosts others", TECHNOLOGY, "none", "cube"),
      am("device", "Device", "a physical IT resource", TECHNOLOGY, "server"),
      am("system-software", "System software", "the platform software runs on", TECHNOLOGY, "layers"),
      am("technology-interface", "Technology interface", "a point of access to a technology service", TECHNOLOGY, "none"),
      am("communication-network", "Communication network", "what connects nodes", TECHNOLOGY, "share"),
      am("artifact", "Artifact", "a piece of data deployed or produced: a file, an image", TECHNOLOGY, "none", "note"),
      am("equipment", "Equipment", "machines, tools", TECHNOLOGY, "gear"),
      am("facility", "Facility", "a physical site: a factory, a data centre", TECHNOLOGY, "building"),
      am("distribution-network", "Distribution network", "what moves material or energy", TECHNOLOGY, "truck"),
      am("material", "Material", "physical matter or energy", TECHNOLOGY, "box"),
      // Implementation and migration.
      am("work-package", "Work package", "work with a result, by a date", IMPLEMENTATION, "check", "rounded"),
      am("deliverable", "Deliverable", "the result of a work package", IMPLEMENTATION, "none", "note"),
      am("plateau", "Plateau", "a state of the architecture that holds for a while", IMPLEMENTATION, "layers"),
      // Version 3's, which version 4 folded into those above.
      ...layered("process", "Process", "workflow", "rounded"),
      ...layered("function", "Function", "gear", "rounded"),
      ...layered("service", "Service", "none", "pipe"),
      ...layered("event", "Event", "bolt", "rounded"),
      ...layered("collaboration", "Collaboration", "users"),
      ...layered("interaction", "Interaction", "share", "rounded"),
      am("business-role", "Business role", "ArchiMate 3: the part a business actor plays", BUSINESS, "user"),
      am("contract", "Contract", "ArchiMate 3: an agreement, a kind of business object", BUSINESS, "doc"),
      am("representation", "Representation", "ArchiMate 3: the form information takes: a letter, a report", BUSINESS, "none", "document"),
      am("constraint", "Constraint", "ArchiMate 3: a limit on how goals are reached", MOTIVATION, "lock", "octagon"),
      am("implementation-event", "Implementation event", "ArchiMate 3: a change of state in a migration", IMPLEMENTATION, "bolt", "rounded"),
      am("gap", "Gap", "ArchiMate 3: the difference between two plateaus", IMPLEMENTATION, "none"),
      // Not elements: where lines of one kind join or part.
      { ...am("junction", "And junction", "lines of one relationship meet, and all of them hold: no label", COMMON, "none", "dot"), size: DOT },
      { ...am("or-junction", "Or junction", "lines of one relationship meet, and one or more of them hold: no label", COMMON, "none", "circle"), size: DOT },
    ],
    relations: [
      { id: "archimate-composition", label: "Composition", description: "Consists of; the part goes with the whole. From the whole to the part", style: "solid", color: "slate", direction: "none", startHead: "diamond-filled" },
      { id: "archimate-aggregation", label: "Aggregation", description: "Combines; the part can stand alone. From the whole to the part", style: "solid", color: "slate", direction: "none", startHead: "diamond" },
      { id: "archimate-assignment", label: "Assignment", description: "Is responsible for, performs, or stores. From who does it to what is done", style: "solid", color: "slate", startHead: "circle-filled", endHead: "arrow" },
      { id: "archimate-realization", label: "Realization", description: "Plays a critical part in making. From the concrete to the abstract", style: "dotted", color: "slate", endHead: "triangle" },
      { id: "archimate-serving", label: "Serving", description: "Offers what it does to. From the server to the served", style: "solid", color: "slate", endHead: "open" },
      { id: "archimate-access", label: "Access", description: "Reads or writes. From behaviour to the object it works on", style: "dotted", color: "slate", endHead: "open" },
      { id: "archimate-influence", label: "Influence", description: "Affects how well something is achieved; say + or − in its label", style: "dashed", color: "violet", endHead: "open" },
      { id: "archimate-triggering", label: "Triggering", description: "Comes before in time, or causes", style: "solid", color: "slate", endHead: "arrow" },
      { id: "archimate-flow", label: "Flow", description: "Passes something on; say what in its label", style: "dashed", color: "slate", endHead: "arrow" },
      { id: "archimate-specialization", label: "Specialization", description: "Is a kind of. From the particular to the general", style: "solid", color: "slate", endHead: "triangle" },
      { id: "archimate-association", label: "Association", description: "Related, in a way no other relationship says", style: "solid", color: "slate", direction: "none" },
    ],
    guide: [
      'An ArchiMate view: nodes of the "archimate-*" kinds, and a "relation" on every edge, one of the eleven "archimate-*" relationships.',
      "Use the version 4 elements (the ones not marked ArchiMate 3 below) unless the user asks for ArchiMate 3 or names a layered element such as a business process; do not mix the two.",
      'Name elements as the standard does: a noun for structure ("Claims system"), a verb phrase for a process or function ("Assess claim"). A "group" is ArchiMate\'s Grouping: use one per layer or domain when the view spans several, motivation or business at the top and technology at the bottom, and set settings.layout {"direction":"up"} when the lower layers serve the higher ones.',
      'NESTING says composition, aggregation or assignment without a line: draw the whole open with its parts inside, instead of both the box and the edge.',
    ],
  },
  uml: {
    id: "uml",
    label: "UML",
    names: ["uml", "class diagram", "use case diagram", "use cases diagram", "object diagram", "package diagram"],
    prefix: "uml-",
    color: "#f59e0b",
    kinds: [
      { id: "uml-class", label: "Class", hint: "its attributes and operations are its \"fields\" (an operation's name ends in \"()\")", accent: "#f59e0b", record: true, size: { w: 220, h: 96 } },
      { id: "uml-interface", label: "«interface»", hint: "operations only, as \"fields\"", accent: "#38bdf8", record: true, size: { w: 220, h: 96 } },
      { id: "uml-object", label: "Object", hint: "an instance; label \"name : Class\", slots as \"fields\"", accent: "#a3e635", record: true, size: { w: 200, h: 84 } },
      { id: "uml-usecase", label: "Use case", hint: "something an actor does with the system, a verb phrase", accent: "#a78bfa", shape: "ellipse", size: { w: 180, h: 84 } },
      { id: "uml-component", label: "Component", hint: "a replaceable part with interfaces", accent: "#fb923c", icon: "puzzle" },
      { id: "uml-package", label: "Package", hint: "a namespace, as one box; its contents are its children", accent: "#94a3b8", shape: "folder", size: { w: 180, h: 90 } },
      { id: "uml-node", label: "Node", hint: "a device or an execution environment in a deployment diagram", accent: "#4ade80", shape: "cube", size: { w: 180, h: 90 } },
      { id: "uml-port", label: "Port", hint: "a point of interaction on a component's or a node's edge (\"attached\"), named or not", accent: "#fb923c", shape: "square", size: DOT, sitsOn: "box" },
      { id: "uml-artifact", label: "Artifact", hint: "a file deployed to a node", accent: "#94a3b8", shape: "note" },
      { id: "uml-note", label: "Note", hint: "a comment on an element, joined with \"uml-anchor\"", accent: "#fbbf24", shape: "note" },
    ],
    relations: [
      { id: "uml-association", label: "Association", description: "Knows about; multiplicity in startLabel and endLabel", style: "solid", color: "slate", direction: "none" },
      { id: "uml-composition", label: "Composition", description: "Owns: the part goes with the whole. From the whole to the part", style: "solid", color: "slate", direction: "none", startHead: "diamond-filled" },
      { id: "uml-aggregation", label: "Aggregation", description: "Shares: the part outlives the whole. From the whole to the part", style: "solid", color: "slate", direction: "none", startHead: "diamond" },
      { id: "uml-generalization", label: "Generalization", description: "Is a kind of. From the subclass to the superclass", style: "solid", color: "slate", endHead: "triangle" },
      { id: "uml-realization", label: "Realization", description: "Implements. From the class to the interface", style: "dashed", color: "slate", endHead: "triangle" },
      { id: "uml-dependency", label: "Dependency", description: "Uses, so a change there can break it", style: "dashed", color: "slate", endHead: "open" },
      { id: "uml-include", label: "Include", description: "One use case always does another", style: "dashed", color: "slate", endHead: "open", keyword: "«include»" },
      { id: "uml-extend", label: "Extend", description: "One use case adds to another, sometimes. From the extension to what it extends", style: "dashed", color: "slate", endHead: "open", keyword: "«extend»" },
      { id: "uml-deploy", label: "Deploy", description: "From an artifact to the node it runs on", style: "dashed", color: "slate", endHead: "open", keyword: "«deploy»" },
      { id: "uml-anchor", label: "Note anchor", description: "From a note to what it is about", style: "dotted", color: "slate", direction: "none" },
    ],
    guide: [
      'CLASS DIAGRAM: "uml-class" and "uml-interface" nodes, attributes and operations as "fields" with their visibility in the name ("+ email", "- hash()") and the type in "type", attributes first and operations after them; multiplicities go in "startLabel" and "endLabel" of the line.',
      'USE CASES: an "actor" for each role, the use cases as "uml-usecase" inside a "group" named for the system, plain edges (direction "none") from an actor to what they do, and from a use case to whoever it calls on: the first stand left of the system, the second right.',
      'COMPONENT and DEPLOYMENT: draw a node open ("uml-node-frame") with its artifacts and components inside, a component open with the parts it is made of; join them with "uml-dependency", or with a plain edge naming the protocol. A provided interface is an edge end with "endHead":"circle"; a "uml-port" sits on the edge of the box it belongs to ("attached":{"to":"<id>","side":"left"}).',
      'A UML STATE MACHINE or ACTIVITY uses the built-in kinds ("state", "start", "end", "process", "decision", "parallel"); a UML SEQUENCE diagram is the sequence document, not this one.',
    ],
  },
  sysml: {
    id: "sysml",
    label: "SysML",
    names: ["sysml", "requirements diagram", "requirement diagram", "block definition diagram", "internal block diagram", "mbse"],
    prefix: "sysml-",
    color: "#2dd4bf",
    kinds: [
      { id: "sysml-requirement", label: "«requirement»", hint: "a requirement; its description is the text, its \"id\" a field", accent: "#fb7185", record: true, size: { w: 230, h: 96 } },
      { id: "sysml-block", label: "«block»", hint: "a part of the system, hardware or software; values, parts and ports as \"fields\" (SysML 2: part def)", accent: "#2dd4bf", record: true, size: { w: 220, h: 96 } },
      { id: "sysml-port", label: "Port", hint: "where a block meets the outside, on its edge (\"attached\"), named", accent: "#2dd4bf", shape: "square", size: DOT, sitsOn: "box" },
      { id: "sysml-constraint", label: "«constraint»", hint: "an equation or rule its parameters must satisfy", accent: "#a78bfa", record: true, size: { w: 220, h: 84 } },
      { id: "sysml-test-case", label: "«testCase»", hint: "how a requirement is checked", accent: "#4ade80", icon: "check" },
    ],
    relations: [
      { id: "sysml-satisfy", label: "Satisfy", description: "From the block to the requirement it meets", style: "dashed", color: "emerald", endHead: "open", keyword: "«satisfy»" },
      { id: "sysml-verify", label: "Verify", description: "From the test case to the requirement it checks", style: "dashed", color: "sky", endHead: "open", keyword: "«verify»" },
      { id: "sysml-derive", label: "Derive", description: "From the derived requirement to the one it comes from", style: "dashed", color: "slate", endHead: "open", keyword: "«deriveReqt»" },
      { id: "sysml-refine", label: "Refine", description: "From what makes it precise to the requirement", style: "dashed", color: "slate", endHead: "open", keyword: "«refine»" },
      { id: "sysml-trace", label: "Trace", description: "A weaker link between two elements", style: "dotted", color: "slate", endHead: "open", keyword: "«trace»" },
      { id: "sysml-composition", label: "Has part", description: "From the whole block to its part; multiplicity in endLabel", style: "solid", color: "slate", direction: "none", startHead: "diamond-filled" },
      { id: "sysml-connector", label: "Connector", description: "Joins two ports; what flows is the label", style: "solid", color: "slate", direction: "none" },
    ],
    guide: [
      'REQUIREMENTS: "sysml-requirement" nodes with fields {"name":"id","type":"R1.2"} and, when given, {"name":"risk"…}; the text goes in "description" with "wrap":true. Trace every requirement: a "sysml-satisfy" edge from the block that meets it, a "sysml-verify" edge from the test case that checks it.',
      'BLOCK DEFINITION: "sysml-block" nodes joined by "sysml-composition". INTERNAL BLOCK: draw the block open ("sysml-block-frame") with its parts inside, each a "sysml-block"; a "sysml-port" sits on the edge of the block it belongs to ("attached":{"to":"<id>","side":"right"}), and "sysml-connector" edges join port to port.',
    ],
  },
  ddd: {
    id: "ddd",
    label: "Domain-driven design",
    names: ["ddd", "domain driven design", "bounded context", "context map", "context mapping", "subdomain"],
    prefix: "ddd-",
    color: "#f472b6",
    kinds: [
      { id: "ddd-core", label: "Core domain", hint: "a subdomain that sets the business apart: build it, with the best people", accent: "#f472b6", icon: "sparkle" },
      { id: "ddd-supporting", label: "Supporting domain", hint: "a subdomain the core needs, particular to this business but no advantage", accent: "#38bdf8", icon: "puzzle" },
      { id: "ddd-generic", label: "Generic domain", hint: "a subdomain everyone has: buy it", accent: "#94a3b8", icon: "box" },
      { id: "ddd-context", label: "Bounded context", hint: "a boundary inside which one model and its language hold", accent: "#a78bfa", shape: "ellipse", size: { w: 190, h: 100 } },
    ],
    relations: [
      { id: "ddd-customer-supplier", label: "Customer / supplier", description: "The downstream team's needs are planned for upstream. From upstream to downstream, like every pattern here", style: "solid", color: "sky", direction: "none", startBadge: { text: "S", shape: "circle", fill: "solid" }, endBadge: { text: "C", shape: "circle" } },
      { id: "ddd-conformist", label: "Conformist", description: "Downstream takes the upstream model as it is", style: "solid", color: "amber", direction: "none", startBadge: { text: "U" }, endBadge: { text: "CF" } },
      { id: "ddd-acl", label: "Anti-corruption layer", description: "Downstream translates, so the upstream model stays out of its own", style: "solid", color: "emerald", direction: "none", startBadge: { text: "U" }, endBadge: { text: "ACL" } },
      { id: "ddd-open-host", label: "Open host, published language", description: "Upstream offers one documented protocol to everyone", style: "solid", color: "violet", direction: "none", startBadge: { text: "OHS PL" }, endBadge: { text: "D" } },
      { id: "ddd-partnership", label: "Partnership", description: "Two teams succeed or fail together", style: "solid", color: "rose", direction: "none", startBadge: { text: "P", shape: "circle" }, endBadge: { text: "P", shape: "circle" } },
      { id: "ddd-shared-kernel", label: "Shared kernel", description: "Two contexts share a small part of one model", style: "solid", color: "rose", direction: "none", startBadge: { text: "SK", fill: "solid" }, endBadge: { text: "SK", fill: "solid" } },
      { id: "ddd-separate-ways", label: "Separate ways", description: "No integration, on purpose", style: "dotted", color: "slate", direction: "none", startHead: "bar", endHead: "bar" },
    ],
    guide: [
      'A strategic context map: one "ddd-context" per bounded context (or a "system" or "group" when the diagram already has them), and one edge per pair that integrates, from UPSTREAM to DOWNSTREAM, whose "relation" is the pattern. The badges at its ends come from the relation: do not write them.',
      'SUBDOMAINS: "ddd-core", "ddd-supporting" and "ddd-generic" nodes, with the contexts that serve them. For everything round ONE context, use settings.arrange "context-map" as described above.',
    ],
  },
  "event-storming": {
    id: "event-storming",
    label: "Event storming",
    names: ["event storming", "eventstorming", "event storm"],
    prefix: "es-",
    color: "#fb923c",
    reads: "right",
    loose: true,
    centred: true,
    kinds: [
      { id: "es-event", label: "Domain event", hint: "something that happened, in the past tense (\"Order placed\")", accent: "#fb923c", shape: "note", size: STICKY },
      { id: "es-command", label: "Command", hint: "a decision or an intention (\"Place order\")", accent: "#38bdf8", shape: "note", size: STICKY },
      { id: "es-actor", label: "Actor", hint: "who gives the command", accent: "#fde047", icon: "user", shape: "note", size: { w: 130, h: 72 } },
      { id: "es-aggregate", label: "Aggregate", hint: "the constraint or thing that takes the command and makes the event", accent: "#facc15", shape: "note", size: STICKY },
      { id: "es-policy", label: "Policy", hint: "\"whenever this happens, then…\": turns an event into a command", accent: "#c084fc", shape: "note", size: STICKY },
      { id: "es-read-model", label: "Read model", hint: "what someone looks at to decide", accent: "#4ade80", shape: "note", size: STICKY },
      { id: "es-external", label: "External system", hint: "a system outside that takes commands or makes events", accent: "#f9a8d4", shape: "note", size: STICKY },
      { id: "es-hotspot", label: "Hotspot", hint: "a question, a conflict, a risk", accent: "#fb3f7a", icon: "warning", shape: "note", size: STICKY },
      { id: "es-opportunity", label: "Opportunity", hint: "an idea worth keeping", accent: "#34d399", icon: "sparkle", shape: "note", size: STICKY },
    ],
    relations: [],
    guide: [
      'Time runs left to right. The usual chain: "es-actor" reads an "es-read-model" and gives an "es-command", which an "es-aggregate" or "es-external" takes, making an "es-event"; an "es-policy" turns that event into the next command. Join them with plain edges in that order.',
      'BIG PICTURE: only "es-event" nodes in time order, with "es-hotspot", "es-opportunity", "es-actor" and "es-external" beside them; leave out commands and aggregates. A pivotal event starts a new "group", one per phase. DESIGN LEVEL: a "group" per bounded context.',
      'Name events in the past tense and commands as orders. An "es-hotspot" needs no edge.',
    ],
  },
  wardley: {
    id: "wardley",
    label: "Wardley map",
    names: ["wardley", "wardley map"],
    prefix: "wardley-",
    color: "#f87171",
    reads: "down",
    kinds: [
      { id: "wardley-anchor", label: "Anchor", hint: "whose need the map is drawn from: a user, a customer", accent: "#64748b", icon: "user", shape: "icon", size: GLYPH },
      { id: "wardley-component", label: "Component", hint: "a need, a capability, or something it depends on", accent: "#94a3b8", shape: "circle", size: { w: 26, h: 26 } },
      { id: "wardley-pipeline", label: "Pipeline", hint: "a component made of several at different stages, its children", accent: "#94a3b8", size: { w: 180, h: 48 } },
    ],
    relations: [
      { id: "wardley-needs", label: "Needs", description: "From a component to what it depends on, further down the chain", style: "solid", color: "slate", direction: "none", routing: "straight" },
      { id: "wardley-evolves", label: "Evolves to", description: "From where a component is to where it is going", style: "dashed", color: "rose", endHead: "arrow", routing: "straight" },
    ],
    guide: [
      'A Wardley map is one "chart" node, {"id":"map","kind":"chart","label":"…","axes":"wardley"}, and every other node is on it: "parentId":"map" and "at":{"x":…,"y":…}, with NEVER x, y, w or h. "x" is how evolved the component is: Genesis up to 0.17, Custom built to 0.4, Product (+rental) to 0.7, Commodity (+utility) from there to 1. "y" is how visible it is to the user, 0 to 1.',
      'The "wardley-anchor" is highest, near 0.95. A "wardley-needs" edge runs from each component to what it depends on, which stands lower than it does; utilities such as power are near 0.1. Give components that share a stage different values of x, so their names have room.',
      'Movement is a second "wardley-component" with the same "y" further right, "status":"planned", and a "wardley-evolves" edge to it.',
      'A map that is already drawn in four "lane" columns stays that way: put what you add in the lane of its stage.',
    ],
  },
  "team-topologies": {
    id: "team-topologies",
    label: "Team Topologies",
    names: ["team topologies", "team topology", "stream aligned"],
    prefix: "tt-",
    color: "#ffd966",
    reads: "right",
    loose: true,
    kinds: [
      { id: "tt-stream-aligned", label: "Stream-aligned team", hint: "owns one flow of work for a user or a business domain, end to end", accent: "#ffd966", shape: "rounded", size: { w: 240, h: 72 } },
      { id: "tt-platform", label: "Platform team", hint: "offers internal products the others use by themselves", accent: "#6d9eeb", size: { w: 240, h: 72 } },
      { id: "tt-enabling", label: "Enabling team", hint: "helps another team learn what it is missing, then leaves", accent: "#d09cb7", shape: "rounded", size: { w: 130, h: 120 } },
      { id: "tt-complicated-subsystem", label: "Complicated-subsystem team", hint: "owns a part that takes rare specialist knowledge", accent: "#e88814", shape: "octagon", size: { w: 190, h: 90 } },
      { id: "tt-undefined", label: "Undefined team", hint: "a team that is none of the four yet", accent: "#9b99af", shape: "rounded", size: { w: 200, h: 72 } },
    ],
    relations: [
      { id: "tt-x-as-a-service", label: "X-as-a-Service", description: "One team uses what another offers, with little need to talk. From the provider to the consumer", style: "solid", color: "slate", direction: "none", endBadge: { shape: "triangle", fill: "solid" } },
      { id: "tt-collaboration", label: "Collaboration", description: "Two teams work closely together for a while, to find something out", style: "dashed", color: "violet", direction: "both" },
      { id: "tt-facilitating", label: "Facilitating", description: "One team helps another learn. From the helper to the helped", style: "dashed", color: "emerald", endBadge: { shape: "circle" }, direction: "none" },
    ],
    guide: [
      'One node per team, of its type\'s "tt-*" kind, and one edge per interaction with its mode as the "relation". Say how long a collaboration or a facilitation lasts in its label ("until Q3"): both are temporary, X-as-a-Service is not.',
      'Put stream-aligned teams first, one under another, with the platform they use after them. A "group" is a platform grouping made of several teams, or a value stream.',
    ],
  },
  agentic: {
    id: "agentic",
    label: "AI agents",
    names: ["ai agent", "agentic", "multi agent", "agent architecture", "mcp server"],
    prefix: "ai-",
    color: "#d946ef",
    software: true,
    kinds: [
      { id: "ai-agent", label: "Agent", hint: "a model in a loop with tools, choosing its own next step", accent: "#d946ef", icon: "sparkle" },
      { id: "ai-orchestrator", label: "Orchestrator", hint: "an agent that splits the work and hands it to others", accent: "#c084fc", icon: "workflow" },
      { id: "ai-router", label: "Router", hint: "classifies the input and sends it one way", accent: "#fb923c", icon: "share" },
      { id: "ai-evaluator", label: "Evaluator", hint: "judges an output, and sends it back or lets it through", accent: "#38bdf8", icon: "check" },
      { id: "ai-tool", label: "Tool", hint: "a function or an API an agent can call", accent: "#22d3ee", icon: "gear" },
      { id: "ai-mcp-server", label: "MCP server", hint: "tools and data offered over the Model Context Protocol", accent: "#2dd4bf", icon: "plug" },
      { id: "ai-memory", label: "Memory", hint: "what an agent keeps between turns or sessions", accent: "#fbbf24", icon: "layers", shape: "cylinder" },
      { id: "ai-knowledge", label: "Knowledge base", hint: "documents an agent retrieves from: a vector store, an index", accent: "#f59e0b", icon: "database", shape: "cylinder" },
      { id: "ai-guardrail", label: "Guardrail", hint: "a check on what goes into or comes out of a model", accent: "#fb7185", icon: "shield" },
      { id: "ai-human", label: "Human in the loop", hint: "a person who approves, corrects or takes over", accent: "#fb923c", icon: "user", shape: "icon", size: GLYPH },
    ],
    relations: [
      { id: "ai-calls", label: "Calls", description: "An agent uses a tool, a model or an MCP server", style: "solid", color: "sky" },
      { id: "ai-delegates", label: "Delegates", description: "One agent gives another a task and waits for its answer", style: "solid", color: "violet" },
      { id: "ai-hands-off", label: "Hands off", description: "Control passes to the other for good", style: "dashed", color: "violet", endHead: "open" },
      { id: "ai-retrieves", label: "Reads and writes", description: "Context goes to or from memory or a knowledge base", style: "dotted", color: "amber", direction: "both" },
      { id: "ai-escalates", label: "Escalates", description: "Goes to a person to approve or decide", style: "dashed", color: "rose" },
    ],
    guide: [
      'Use an "llm", "lm-medium" or "lm-small" node for a model itself, an "ai-agent" for a model in a loop with tools, and a "relation" on every edge between them.',
      'The usual shapes: PROMPT CHAIN (steps in a row, with a "decision" as the gate), ROUTING ("ai-router" to one of several), PARALLEL (one to several and back to one that joins them), ORCHESTRATOR AND WORKERS ("ai-orchestrator" with "ai-delegates" to each worker), EVALUATOR AND OPTIMIZER (a loop between an "ai-agent" and an "ai-evaluator").',
      'Show what bounds it: an "ai-guardrail" where untrusted content or an answer passes, an "ai-human" where a person approves, and a "group" round what runs with the same permissions.',
    ],
  },
  gsn: {
    id: "gsn",
    label: "GSN assurance case",
    names: ["gsn", "goal structuring notation", "assurance case", "safety case", "security case"],
    prefix: "gsn-",
    color: "#4ade80",
    centred: true,
    reads: "down",
    kinds: [
      { id: "gsn-goal", label: "Goal", hint: "a claim, as a statement that is true or false", accent: "#4ade80", size: { w: 200, h: 84 } },
      { id: "gsn-strategy", label: "Strategy", hint: "how a goal is argued from the goals under it", accent: "#38bdf8", shape: "parallelogram", size: { w: 220, h: 76 } },
      { id: "gsn-solution", label: "Solution", hint: "evidence: a test report, an analysis", accent: "#fbbf24", shape: "ellipse", size: { w: 130, h: 110 } },
      { id: "gsn-context", label: "Context", hint: "what a claim is to be read against: a scope, a definition", accent: "#94a3b8", shape: "rounded", size: { w: 180, h: 76 } },
      { id: "gsn-assumption", label: "Assumption", hint: "taken as true, not argued", accent: "#fb923c", shape: "ellipse", size: { w: 170, h: 90 } },
      { id: "gsn-justification", label: "Justification", hint: "why a strategy or a goal is the right one", accent: "#a78bfa", shape: "ellipse", size: { w: 170, h: 90 } },
    ],
    relations: [
      { id: "gsn-supported-by", label: "Supported by", description: "From a goal or a strategy down to what backs it", style: "solid", color: "slate", endHead: "arrow" },
      { id: "gsn-in-context-of", label: "In context of", description: "From a goal or a strategy to a context, an assumption or a justification", style: "solid", color: "slate", endHead: "triangle" },
    ],
    guide: [
      'A safety, security or AI assurance case in Goal Structuring Notation. One top "gsn-goal"; "gsn-supported-by" edges run DOWN from each goal to a "gsn-strategy", to goals under it, or to a "gsn-solution"; every branch ends in a solution. "gsn-in-context-of" edges go to contexts, assumptions and justifications, which support nothing.',
      'Write a goal as a claim ("The model refuses requests for X"), never as a task. Tag a goal nobody has argued yet "undeveloped".',
    ],
  },
  "fault-tree": {
    id: "fault-tree",
    label: "Fault and attack trees",
    names: ["fault tree", "attack tree", "fta", "fault tree analysis"],
    prefix: "ft-",
    color: "#fb7185",
    centred: true,
    reads: "down",
    kinds: [
      { id: "ft-event", label: "Event", hint: "a failure, or an attacker's goal, that the things below it cause", accent: "#fb7185", size: { w: 180, h: 72 } },
      { id: "ft-basic", label: "Basic event", hint: "a cause that isn't broken down further", accent: "#fbbf24", shape: "circle", size: GLYPH },
      { id: "ft-undeveloped", label: "Undeveloped event", hint: "a cause nobody has looked into", accent: "#94a3b8", shape: "diamond", size: { w: 150, h: 90 } },
      { id: "ft-and", label: "AND gate", hint: "happens only when everything below it does", accent: "#38bdf8", shape: "gate-and", size: GLYPH },
      { id: "ft-or", label: "OR gate", hint: "happens when anything below it does", accent: "#fb923c", shape: "gate-or", size: GLYPH },
    ],
    relations: [{ id: "ft-causes", label: "Caused by", description: "From an event or a gate down to its causes", style: "solid", color: "slate", direction: "none" }],
    guide: [
      'A fault tree or an attack tree, drawn downward: the top "ft-event" is the failure or the attacker\'s goal, then a gate, then the gate\'s causes, each an "ft-event" with a gate of its own or an "ft-basic" that ends the branch. Edges are "ft-causes", from the effect DOWN to the cause.',
      'Every gate ("ft-and", "ft-or") has label "" and two or more edges out of it. Put a probability, a rate, or an attack\'s cost in an event\'s "description", and at the end of an "ft-basic"\'s label ("Pump seizes (1e-4)"): its name is all that is drawn of it.',
    ],
  },
  "causal-loop": {
    id: "causal-loop",
    label: "Causal loop",
    names: ["causal loop", "causal loop diagram", "systems thinking", "stock and flow"],
    prefix: "cl-",
    color: "#34d399",
    centred: true,
    loose: true,
    kinds: [
      { id: "cl-variable", label: "Variable", hint: "a quantity that goes up and down (\"Technical debt\"), a noun", accent: "#34d399", shape: "rounded", size: SMALL },
      { id: "cl-stock", label: "Stock", hint: "a quantity that builds up over time", accent: "#38bdf8", size: SMALL },
      { id: "cl-loop", label: "Loop", hint: "names a feedback loop: label \"R1 …\" when it reinforces, \"B1 …\" when it balances", accent: "#fbbf24", icon: "sync", shape: "icon", size: GLYPH },
    ],
    relations: [
      { id: "cl-same", label: "Same way (+)", description: "When one goes up, so does the other", style: "solid", color: "emerald", endBadge: { text: "+", shape: "circle" } },
      { id: "cl-opposite", label: "Opposite way (−)", description: "When one goes up, the other goes down", style: "solid", color: "rose", endBadge: { text: "−", shape: "circle" } },
      { id: "cl-delay", label: "Same way, after a delay", description: "When one goes up, so does the other, but later", style: "dashed", color: "emerald", endBadge: { text: "+", shape: "circle" } },
    ],
    guide: [
      'A causal loop diagram: "cl-variable" nodes, and an edge for each influence, "cl-same" or "cl-opposite" (or "cl-delay"). Name variables so that "more" and "less" of them make sense. Close the loops, and name each with a "cl-loop" node: an even number of opposite edges reinforces (R), an odd number balances (B). It needs no edge.',
      'Set settings.layout {"algorithm":"organic"} so the loops read as loops.',
    ],
  },
  discovery: {
    id: "discovery",
    label: "Opportunity tree",
    names: ["opportunity solution tree", "opportunity tree", "impact map", "impact mapping", "okr tree"],
    prefix: "ost-",
    color: "#a3e635",
    reads: "down",
    kinds: [
      { id: "ost-outcome", label: "Outcome", hint: "the measurable result the team is after (an OKR's objective)", accent: "#a3e635", icon: "flag", size: { w: 200, h: 80 } },
      { id: "ost-opportunity", label: "Opportunity", hint: "a customer's need, pain or wish, in their words", accent: "#38bdf8", icon: "user", size: { w: 190, h: 80 } },
      { id: "ost-solution", label: "Solution", hint: "something that could be built for an opportunity", accent: "#c084fc", icon: "puzzle", size: { w: 180, h: 76 } },
      { id: "ost-experiment", label: "Experiment", hint: "a test of an assumption a solution stands on", accent: "#fbbf24", icon: "search", size: { w: 180, h: 76 } },
    ],
    relations: [],
    guide: [
      'An opportunity solution tree, drawn downward with plain edges: one "ost-outcome", the "ost-opportunity" nodes under it (and smaller ones under those), the "ost-solution" nodes for each, and the "ost-experiment" nodes that test them. Set settings.layout {"algorithm":"tree","direction":"down"}.',
      "The same kinds draw an impact map or an OKR tree: the goal, who can move it, how, and what to deliver.",
    ],
  },
  chart: {
    id: "chart",
    label: "Charts and maps",
    names: ["quadrant", "quadrant chart", "2x2", "two by two", "journey map", "customer journey", "user journey", "service blueprint", "experience map", "prioritisation matrix", "prioritization matrix"],
    prefix: "chart-",
    color: "#38bdf8",
    loose: true,
    kinds: [
      { id: "chart-point", label: "Point", hint: "a thing with a value on each axis: a dot, its name beside it", accent: "#38bdf8", shape: "dot", size: { w: 16, h: 16 } },
      { id: "chart-note", label: "Note", hint: "something said in a cell: what is done, thought, shown or wrong", accent: "#94a3b8", quiet: true, size: { w: 156, h: 48 } },
    ],
    relations: [],
    guide: [
      'A "chart" node is a frame whose boxes stand where their values say. Its "axes" say what runs across (x) and up (y). Each box in it has the chart\'s id as its parentId and "at":{"x":…,"y":…}, and NEVER x, y, w or h: places and sizes follow from the values.',
      'An axis is a SCALE, {"label":"Effort","from":"Low","to":"High"}, where a box\'s value is a number between 0 and 1 (or between the axis\'s own "min" and "max"), y going UP; or BANDS, {"bands":["Search","Book","Ride"]}, named columns (x) or rows (y, top first), where a box\'s value is the band\'s name.',
      'QUADRANT: "axes":{"use":"quadrant","x":{"label":"Effort","from":"Low","to":"High"},"y":{"label":"Value","from":"Low","to":"High"},"quadrants":["Do first","Plan","Fill in","Leave"]}; the four names are top left, top right, bottom left, bottom right. One "chart-point" for each thing, spread over the whole scale.',
      'JOURNEY MAP: "axes":{"use":"journey","x":{"bands":[the stages, in order]}}. Its rows are "Doing", "Thinking", "Feeling", "Pains" and "Ideas". Put a "chart-note" or two in each cell that has something to say, and in "Feeling" one "chart-point" a stage, its label the feeling in a word or two and "at":{"x":stage,"y":"Feeling","level":0 (worst) to 1 (best)}: a curve joins them.',
      'SERVICE BLUEPRINT: "axes":{"use":"blueprint","x":{"bands":[the steps, in order]}}. Its rows are "Evidence", "Customer", "Front of stage", "Back of stage" and "Support". "chart-note" nodes, one or two to a cell, with an edge from each to what it sets off, along a row or to the row under it.',
      'Any other rows, columns or scales: leave out "use" and give both axes. A band may be {"name":"Pains","color":"#fb7185"}, with "line":"Line of visibility" to draw a named line under it. Any kind of node can stand on a chart, a chart can stand beside other boxes, and edges join its boxes like any others.',
    ],
  },
  "mind-map": {
    id: "mind-map",
    label: "Mind map",
    names: ["mind map", "mindmap", "mind mapping", "idea map", "brainstorm", "topic tree"],
    prefix: "mind-",
    color: "#0ea5e9",
    loose: true,
    kinds: [
      { id: "mind-topic", label: "Topic", hint: "a word or a short phrase: the middle of the map, a main branch, or what is under one", accent: "#64748b", quiet: true, size: { w: 120, h: 34 } },
    ],
    relations: [
      { id: "mind-branch", label: "Branch", description: "from a topic to one under it", style: "solid", color: "slate", direction: "none", routing: "curved" },
      { id: "mind-link", label: "Relates to", description: "between two topics on different branches, where that is worth saying", style: "dashed", color: "slate" },
    ],
    guide: [
      'A mind map is "mind-topic" nodes, each with an edge from the topic it is under ("relation":"mind-branch"). The one that nothing leads to is the middle. Every topic is under exactly one other.',
      "NEVER give a topic x, y, w or h: the map lays itself out, the branches on both sides of the middle, each main branch in a colour of its own. Topics under one topic stand in the order their edges are written.",
      "Labels are a word to five words, never sentences; put more in the topic's \"description\". Four to seven main branches, two or three levels under them. A \"mind-link\" edge joins two topics across branches, one or two in a whole map.",
      '"collapsed":true on a topic folds away what is under it. "color" on one colours its whole branch.',
    ],
  },
  fishbone: {
    id: "fishbone",
    label: "Fishbone",
    names: ["fishbone", "fish bone", "ishikawa", "cause and effect", "cause and effect diagram", "root cause analysis", "5 whys", "five whys", "6m"],
    prefix: "fish-",
    color: "#be123c",
    loose: true,
    kinds: [
      { id: "fish-cause", label: "Cause", hint: "the problem at the head, a category on the spine, or a cause: what it is under says which", accent: "#64748b", quiet: true, size: { w: 120, h: 34 } },
    ],
    relations: [
      { id: "fish-bone", label: "Cause of", description: "from the problem to a category, from a category to a cause, from a cause to what is behind it", style: "solid", color: "slate", direction: "none", routing: "straight" },
      { id: "fish-link", label: "Also plays into", description: "between two causes on different bones", style: "dashed", color: "slate" },
    ],
    guide: [
      'A fishbone (Ishikawa) diagram is "fish-cause" nodes joined by "relation":"fish-bone" edges, each from the thing explained to what explains it: from the PROBLEM (the one that nothing leads to) to four to six CATEGORIES, from each category to its causes, and from a cause to the causes behind it.',
      "NEVER give one x, y, w or h: the spine, the ribs and every cause are laid out from what is under what, in the order the edges are written, the first half of the categories over the spine.",
      "Usual categories: People, Process, Equipment, Materials, Measurement, Environment for making things; People, Policy, Process, Place for a service. Use the subject's own where they fit better. A cause is three to six words, and says what is wrong, not what to do.",
    ],
  },
  "org-chart": {
    id: "org-chart",
    label: "Organisation chart",
    names: ["organisation chart", "organization chart", "org chart", "orgchart", "organigram", "organogram", "reporting lines", "reporting structure", "team structure", "who reports to whom"],
    prefix: "org-",
    color: "#475569",
    loose: true,
    kinds: [
      { id: "org-person", label: "Person", hint: "somebody in an organisation, or a post nobody is in yet", accent: "#64748b", quiet: true, size: { w: 160, h: 48 } },
    ],
    relations: [
      { id: "org-line", label: "Manages", description: "from a manager to somebody who reports to them", style: "solid", color: "slate", direction: "none", routing: "orthogonal" },
      { id: "org-dotted", label: "Also manages", description: "from a second manager to somebody who also answers to them (a dotted line)", style: "dashed", color: "slate" },
    ],
    guide: [
      'An organisation chart is "org-person" nodes, each with an edge from who they report to ("relation":"org-line"). Everybody has at most one; the head of the chart has none. A second manager is an "org-dotted" edge from that manager.',
      'Name in "label", job title in "description", department in "team" (people are coloured by it once anybody has one). A post nobody is in: "label":"Vacant" and "status":"planned", drawn dashed.',
      "NEVER give a person x, y, w or h: the chart lays itself out, in rows, columns or lists by how many there are. People stand in the order their edges are written.",
      '"collapsed":true folds away everybody under a person.',
    ],
  },
}))();

// Every table made from the packs is marked pure, so that a bundle that never
// asks about a method (the exported page's) leaves all of them out.

/** Every pack, by id. */
export const METHOD_PACKS: Readonly<Record<MethodPackId, MethodPack>> = packs;

const PACKS: readonly MethodPack[] = /* @__PURE__ */ METHOD_PACK_IDS.map((id) => packs[id]);

const isPackId = (id: string): id is MethodPackId => (METHOD_PACK_IDS as readonly string[]).includes(id);

/** A kind, and its frame when it is one that opens. */
function withFrame(kind: string): string[] {
  const frame = frameKindOf(kind);
  return frame ? [kind, frame] : [kind];
}

/** Every pack's kinds, all packs, the frames among them: part of `validateTemplate`'s base vocabulary, as the clouds' are. */
export const ALL_METHOD_KIND_IDS: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => withFrame(kind.id)));

const KIND_PACK: ReadonlyMap<string, MethodPack> = /* @__PURE__ */ new Map(/* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => withFrame(kind.id).map((id) => [id, pack] as const))));
const RELATION_PACK: ReadonlyMap<string, MethodPack> = /* @__PURE__ */ new Map(/* @__PURE__ */ PACKS.flatMap((pack) => pack.relations.map((r) => [r.id, pack] as const)));

/** The pack a node kind is of, if it is of one. */
export const methodOfKind = (kind: string): MethodPack | undefined => KIND_PACK.get(kind);
/** The pack a line kind is of, if it is of one. */
export const methodOfRelation = (relation: string | undefined): MethodPack | undefined => (relation === undefined ? undefined : RELATION_PACK.get(relation));

/**
 * The line kind a new line between two of a pack's elements is, where the
 * method leaves no choice: what is drawn to the top of an IDEF0 function is a
 * control, and everything in a fault tree is a cause. Undefined where the
 * person has to say, or the ends are of no one pack.
 */
export function methodRelationFor(source: string, target: string, side?: "top" | "right" | "bottom" | "left"): string | undefined {
  const pack = KIND_PACK.get(target);
  if (!pack || KIND_PACK.get(source) !== pack) return undefined;
  switch (pack.id) {
    case "bpmn": {
      const either = (kind: string) => source === kind || target === kind;
      if (either("bpmn-annotation")) return "bpmn-association";
      return either("bpmn-data") || either("bpmn-store") ? "bpmn-data-flow" : undefined;
    }
    case "idef0":
      if (target === "idef0-boundary") return "idef0-output";
      return side === "top" ? "idef0-control" : side === "bottom" ? "idef0-mechanism" : "idef0-input";
    case "gsn":
      return ["gsn-context", "gsn-assumption", "gsn-justification"].includes(target) ? "gsn-in-context-of" : "gsn-supported-by";
    case "fault-tree":
      return "ft-causes";
    case "wardley":
      return "wardley-needs";
    case "causal-loop":
      return "cl-same";
    default:
      return undefined;
  }
}

/** Every pack's line kinds, by id, as `RELATION_KINDS` holds the built-in ones. */
export const METHOD_RELATION_KINDS: Readonly<Record<string, RelationKindDef>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) => pack.relations.map(({ id, ...def }) => [id, { ...def, method: pack.id }] as const)),
);

/** The outline an element keeps when it is drawn open, where a frame can have it. The others are a plain frame. */
const FRAME_SHAPES: Partial<Record<NodeShape, NodeShape>> = { cube: "cube", folder: "folder", rounded: "rounded", pipe: "rounded" };

/** The silhouette of each pack kind that isn't a card. */
export const METHOD_KIND_SHAPES: Readonly<Record<string, NodeShape>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) =>
    pack.kinds.flatMap((kind) => {
      const frame = frameKindOf(kind.id);
      const open = kind.shape && FRAME_SHAPES[kind.shape];
      return [...(kind.shape ? [[kind.id, kind.shape] as const] : []), ...(frame && open ? [[frame, open] as const] : [])];
    }),
  ),
);

/** The default size of each pack kind that has one of its own. */
export const METHOD_KIND_SIZES: Readonly<Record<string, { w: number; h: number }>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.size ? [[kind.id, kind.size] as const] : []))),
);

/** What an element drawn open shows in its corner when the document doesn't say: its card's icon. */
export const METHOD_FRAME_ICONS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) =>
    pack.kinds.flatMap((kind) => {
      const frame = frameKindOf(kind.id);
      return frame && kind.icon ? [[frame, kind.icon] as const] : [];
    }),
  ),
);

/** The icon of every pack kind that has one: what a box of it wears when the document names none. */
export const METHOD_KIND_ICONS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.icon ? [[kind.id, kind.icon] as const] : []))),
);

/** The pack kinds whose text is centred unless the document says otherwise. */
export const METHOD_CENTRED_KINDS: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) =>
  pack.kinds.flatMap((kind) => (kind.shape === "ellipse" || (pack.centred && !kind.record && !kind.leftAligned) ? [kind.id] : [])),
);

/** The pack kinds that say only their own words: see `MethodKindDef.quiet`. */
export const METHOD_QUIET_KINDS: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.quiet ? [kind.id] : [])));

/** The pack kinds that are steps in a procedure, and those of them that are plain steps: see `PROCESS_KINDS` and `STEP_KINDS`. */
export const METHOD_PROCESS_KINDS: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) => (pack.process ? pack.kinds.map((kind) => kind.id) : []));
/** What stands beside what it is joined to: see `MethodKindDef.beside`. */
export const METHOD_BESIDE: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.beside ? [kind.id] : [])));
/** What may be dragged onto a box's edge, and onto which boxes. */
export const METHOD_SITS_ON: Readonly<Record<string, "step" | "box">> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.sitsOn ? [[kind.id, kind.sitsOn] as const] : []))),
);
export const METHOD_STEP_KINDS: readonly string[] = /* @__PURE__ */ PACKS.flatMap((pack) => pack.kinds.flatMap((kind) => (kind.step ? [kind.id] : [])));

/** The packs a document uses, by its elements and its lines, in pack order. */
export function referencedMethods(template: {
  nodes: ReadonlyArray<{ kind: string }>;
  edges: ReadonlyArray<{ relation?: string }>;
}): MethodPackId[] {
  const used = new Set<string>();
  for (const node of template.nodes) {
    const pack = KIND_PACK.get(node.kind);
    if (pack) used.add(pack.id);
  }
  for (const edge of template.edges) {
    const pack = methodOfRelation(edge.relation);
    if (pack) used.add(pack.id);
  }
  return METHOD_PACK_IDS.filter((id) => used.has(id));
}

/**
 * The packs a request asks for by name — "draw an IDEF0 of our intake",
 * "threat model this" — so a prompt can teach one before a document uses it.
 */
export function methodsNamedIn(text: string): MethodPackId[] {
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}+/]+/gu, " ").trim()} `;
  return METHOD_PACK_IDS.filter((id) => packs[id].names.some((name) => words.includes(` ${name} `) || words.includes(` ${name}s `)));
}

/**
 * The one pack most of a document is drawn with, or undefined: what decides
 * how it reads and what its levels are called. Frames and notes don't count.
 */
export function mainMethod(template: { nodes: ReadonlyArray<{ kind: string }> }): MethodPack | undefined {
  const counts = new Map<MethodPack, number>();
  const plain = new Map<string, number>();
  let drawn = 0;
  for (const { kind } of template.nodes) {
    if (kind === "group" || kind === "lane" || kind === "chart" || kind === "text" || kind === "point") continue;
    drawn += 1;
    const pack = KIND_PACK.get(kind);
    if (pack) counts.set(pack, (counts.get(pack) ?? 0) + 1);
    else plain.set(kind, (plain.get(kind) ?? 0) + 1);
  }
  for (const [pack, own] of counts) {
    const count = (pack.shares ?? []).reduce((sum, kind) => sum + (plain.get(kind) ?? 0), own);
    if (count * 2 > drawn) return pack;
  }
  return undefined;
}

/**
 * The prompt appendix for the chosen packs, one section each, appended after
 * the base prompt. An id that is no pack's contributes nothing; none ⇒ "".
 */
export function buildMethodPromptSections(methods: readonly string[]): string {
  return methods
    .filter(isPackId)
    .map((id) => {
      const pack = packs[id];
      const kinds = pack.kinds.map((k) => `  ${k.id} — ${k.label} (${k.hint}${k.icon ? `; icon "${k.icon}"` : ""})`).join("\n");
      const opening = pack.kinds.flatMap((k) => (frameKindOf(k.id) ? [k.id] : []));
      const relations = pack.relations.map((r) => `  ${r.id} — ${r.description}`).join("\n");
      return [
        `### ${pack.label}`,
        `Node kinds:\n${kinds}`,
        ...(relations
          ? [`Edge "relation" values. Set the relation and leave out the edge's style, color, heads, badges and direction: each is drawn its own way.\n${relations}`]
          : []),
        ...(opening.length
          ? [`- DRAWN OPEN, with its parts inside it on this canvas (each part's parentId is its id, as in a "group"), an element's kind takes "-frame" at the end: "${frameKindOf(opening[0]!)}". So can: ${opening.map((k) => k.slice(pack.prefix.length)).join(", ")}. Without it the parts are a level down, seen only when the box is opened.`]
          : []),
        ...pack.guide.map((line) => `- ${line}`),
      ].join("\n");
    })
    .join("\n");
}

// ─── The catalogue ───────────────────────────────────────────────────────────

export const METHOD_FAMILIES = ["software", "process", "data", "domain", "enterprise", "systems", "strategy", "delivery"] as const;
export type MethodFamily = (typeof METHOD_FAMILIES)[number];

/** What each family is called, in the catalogue's order. */
export const METHOD_FAMILY_NAMES: Readonly<Record<MethodFamily, string>> = {
  software: "Software architecture",
  process: "Process and function",
  data: "Data",
  domain: "Domain-driven design",
  enterprise: "Enterprise architecture",
  systems: "Systems, safety and security",
  strategy: "Strategy and organisation",
  delivery: "Planning and delivery",
};

export interface MethodDef {
  id: string;
  name: string;
  family: MethodFamily;
  /** What someone draws one to find out. */
  use: string;
  /** How it is drawn here: the kinds, the settings, the view. */
  how: string;
  /** The pack that has its vocabulary; absent when the built-in kinds do. */
  pack?: MethodPackId;
  /** An example under `templates/examples/`, without `.json`. */
  example?: string;
  /** What of it is not covered, said plainly. */
  gap?: string;
}

/**
 * Every methodology supported. The README's table is this list, and a test
 * holds the two together, so neither can promise what the other doesn't.
 */
export const METHODS: readonly MethodDef[] = [
  { id: "c4", name: "C4 model (C1–C4)", family: "software", use: "How a system fits its surroundings, and what it is made of, a level at a time", how: "`actor`, `system`, `service`…; `meta.level`; drill into any box for the next level", example: "inside-a-box" },
  { id: "c4-landscape", name: "C4 system landscape", family: "software", use: "Every system in an organisation, and who uses them", how: "A context diagram with several `system` nodes, framed by `group`" },
  { id: "c4-dynamic", name: "C4 dynamic diagram", family: "software", use: "Which parts work together, in what order, for one feature", how: "Numbered lines (`seq`) and named `paths`" },
  { id: "deployment", name: "Deployment and cloud architecture", family: "software", use: "What runs where", how: "Zones, provider switching and the AWS, Azure and GCP packs", example: "multi-cloud-deployment" },
  { id: "uml-sequence", name: "UML sequence diagram", family: "software", use: "Who calls whom, and when", how: "The sequence editor: lifelines, participants made and ended on the way, activations, references to other sequences, and alt, opt, loop, par, break and critical frames", example: "methods/uml-sequence", gap: "The rarer fragments (`neg`, `strict`, `ignore` and the like)" },
  { id: "uml-class", name: "UML class and object diagrams", family: "software", pack: "uml", use: "Types, what they hold and how they relate", how: "`uml-class`, `uml-interface`; an operation is a field whose name ends in brackets", example: "methods/uml-class" },
  { id: "uml-use-case", name: "UML use case diagram", family: "software", pack: "uml", use: "What a system does, and for whom", how: "`uml-usecase` and `actor`; a `group` for the system's boundary", example: "methods/uml-use-cases" },
  { id: "uml-structure", name: "UML component, package and deployment diagrams", family: "software", pack: "uml", use: "How a system is divided up, and where each part of it runs", how: "`uml-component`, `uml-package`, `uml-node`, `uml-artifact`, each drawn open with `-frame` after its kind; `uml-port` on an edge", example: "methods/uml-deployment" },
  { id: "uml-state", name: "State machines (UML, Harel)", family: "software", use: "The states a thing can be in, and what moves it", how: "`state`, `start`, `end`; a state's own machine is one drill in", example: "state-machine-turnstile", gap: "Side-by-side regions are plain `group`s inside a `state-frame`, and a history state is a `state` named H" },
  { id: "agentic", name: "AI agent architecture", family: "software", pack: "agentic", use: "How agents, tools, memory, guardrails and people fit together", how: "`ai-*` kinds beside the language-model kinds. There is no standard notation for this yet: the pack follows the workflow patterns practitioners name", example: "methods/ai-agents" },
  { id: "flowchart", name: "Flow chart (ISO 5807)", family: "process", use: "The steps and decisions of a procedure", how: "`terminator`, `process`, `decision`, `io`, `document`, `subprocess`", example: "flowchart-euclid" },
  { id: "bpmn", name: "Business process models (BPMN 2.0)", family: "process", pack: "bpmn", use: "A business process, from what sets it off to how each path ends, and what happens when a step runs late or fails", how: "`bpmn-*` kinds with the plain gateways (`exclusive`, `parallel`, `inclusive`); pools and lanes; events on a task's edge (`attached`); `markers` along its foot", example: "methods/bpmn-refund", gap: "No choreographies, conversations or transactions" },
  { id: "swimlane", name: "Swimlane, cross-functional flow chart", family: "process", use: "Who does which step", how: "`lane` containers, across the page or down it", example: "swimlane-approvals" },
  { id: "idef0", name: "IDEF0 function model", family: "process", pack: "idef0", use: "What an operation does, and what feeds, governs and performs each function", how: "`idef0-*` kinds; inputs left, controls top, outputs right, mechanisms below; numbered boxes on the diagonal; decomposition by drilling in", example: "methods/idef0-order-fulfilment", gap: "No call arrows and no tunnel parentheses" },
  { id: "dfd", name: "Data flow diagram (Yourdon–DeMarco)", family: "process", pack: "dfd", use: "Where data comes from, what changes it and where it rests", how: "`dfd-*` kinds, numbered processes, context to level n by drilling in", example: "methods/dfd-threat-model", gap: "A process's flows aren't checked against the level inside it" },
  { id: "erd", name: "Entity–relationship diagram (crow's foot, UML)", family: "data", use: "Entities, keys and cardinality", how: "`table`, `enum` and `fields`; `settings.notation`; import from a SQL script or a dbt project", example: "bakery-data-model" },
  { id: "lineage", name: "Data lineage", family: "data", use: "Which column a column comes from", how: "The document's `lineage`, a line from row to row; `settings.lineage: \"show\"` draws all of it, and one column's is traced from its menu", example: "methods/data-lineage" },
  { id: "context-map", name: "Context map (strategic DDD)", family: "domain", pack: "ddd", use: "How bounded contexts, and the teams behind them, integrate", how: "The seven integration patterns as line kinds; `settings.arrange: \"context-map\"` for one context", example: "methods/ddd-context-map" },
  { id: "event-storming", name: "Event storming", family: "domain", pack: "event-storming", use: "What happens in a domain, found out together", how: "`es-*` sticky notes in time order; a `group` per phase or context", example: "methods/event-storming" },
  { id: "domain-storytelling", name: "Domain storytelling", family: "domain", use: "A domain, as its people tell it", how: "`actor` and `icon` nodes, and lines numbered with `seq`" },
  { id: "archimate", name: "ArchiMate 3.2 and 4", family: "enterprise", pack: "archimate", use: "Motivation, strategy, business, applications and technology in one model", how: "`archimate-*` kinds, junctions and the eleven relationships; an element round its parts with `-frame` after its kind", example: "methods/archimate-layers", gap: "Which relationship may join which elements isn't checked, and there is no Open Exchange file" },
  { id: "capability-map", name: "Capability map", family: "enterprise", use: "What an organisation can do", how: "Nested boxes in the hierarchy view, or the tree layout" },
  { id: "views", name: "4+1 views, arc42", family: "enterprise", use: "One architecture described for several readers", how: "A document for each view: a context diagram, a component diagram, a sequence, a deployment", gap: "The views are separate documents; arc42's text belongs in your docs" },
  { id: "sysml", name: "SysML requirement diagram", family: "systems", pack: "sysml", use: "Hardware and software as one system, traced to its requirements", how: "`sysml-*` kinds; satisfy, verify, derive, refine, trace", example: "methods/sysml-requirements", gap: "The diagrams, not the SysML 2 language: no textual notation" },
  { id: "sysml-blocks", name: "SysML block diagrams", family: "systems", pack: "sysml", use: "What a system is made of, and what passes between its parts", how: "`sysml-block`, its parts inside a `sysml-block-frame`, `sysml-port` on its edge, `sysml-connector` between ports", example: "methods/sysml-internal-block", gap: "No parametric diagrams" },
  { id: "stride", name: "Threat model (STRIDE)", family: "systems", pack: "dfd", use: "Where a system can be attacked", how: "A data flow diagram with trust boundaries (a `group` with **Trust boundary** on), and `threats` on the boxes and lines they were found at; every picture marks what is still open, and the checks name it", example: "methods/dfd-threat-model" },
  { id: "fault-tree", name: "Fault tree, attack tree", family: "systems", pack: "fault-tree", use: "What combination of causes leads to a failure, or to a breach", how: "`ft-*` kinds with AND and OR gates", example: "methods/attack-tree", gap: "Probabilities are written, not computed" },
  { id: "gsn", name: "Assurance case (GSN)", family: "systems", pack: "gsn", use: "Why a system, or an AI model, is safe enough: claims down to evidence", how: "`gsn-*` kinds; the checks find a claim with no evidence", example: "methods/gsn-assurance-case", gap: "No modules or patterns" },
  { id: "fishbone", name: "Fishbone (Ishikawa, cause and effect)", family: "systems", pack: "fishbone", use: "What may be behind a problem, by category", how: "`fish-cause`, on a spine and ribs that lay themselves out", example: "methods/fishbone" },
  { id: "causal-loop", name: "Causal loop diagram", family: "systems", pack: "causal-loop", use: "The feedback that makes a system behave as it does", how: "`cl-*` kinds; + and − at the lines' ends", example: "methods/causal-loop" },
  { id: "wardley", name: "Wardley map", family: "strategy", pack: "wardley", use: "What users need, what that stands on, and how evolved each part is", how: "`wardley-*` kinds on a `chart` of evolution and visibility, each where its values say", example: "methods/wardley-map" },
  { id: "quadrant", name: "Quadrant chart, prioritisation matrix", family: "strategy", pack: "chart", use: "Where things stand on two scales at once", how: "A `chart` with two axes and four named corners; a `chart-point` for each thing, placed by its values", example: "methods/quadrant" },
  { id: "journey-map", name: "Customer journey map", family: "strategy", pack: "chart", use: "What somebody does, thinks and feels at each stage", how: "A `chart` with a column for each stage and a row for each question; `chart-note` in the cells, and a curve through the feelings", example: "methods/journey-map" },
  { id: "service-blueprint", name: "Service blueprint", family: "strategy", pack: "chart", use: "What a service shows its customer, and what has to happen behind it", how: "A `chart` with a column for each step and rows parted by the lines of interaction and visibility; `chart-note` in the cells, joined by lines", example: "methods/service-blueprint" },
  { id: "mind-map", name: "Mind map", family: "strategy", pack: "mind-map", use: "What belongs to one subject, branch by branch", how: "`mind-topic`; the map lays itself out, a colour to each main branch", example: "methods/mind-map" },
  { id: "org-chart", name: "Organisation chart", family: "strategy", pack: "org-chart", use: "Who reports to whom, by team, with the posts still to fill", how: "`org-person` joined by `org-line`, `org-dotted` for a second manager; lays itself out, from a list, a CSV of people or by hand", example: "methods/org-chart" },
  { id: "team-topologies", name: "Team Topologies", family: "strategy", pack: "team-topologies", use: "Which kind each team is, and how they work together", how: "`tt-*` kinds and the three interaction modes", example: "methods/team-topologies" },
  { id: "opportunity-tree", name: "Opportunity solution tree, impact map, OKR tree", family: "strategy", pack: "discovery", use: "How the things a team builds serve an outcome", how: "`ost-*` kinds and the tree layout", example: "methods/opportunity-tree" },
  { id: "task-graph", name: "Task graph (PERT, critical path)", family: "delivery", use: "What has to be done before what", how: "`task` and `milestone`; the critical path, by dates or by points, is lit", example: "task-flow", gap: "No resource levelling: who is free doesn't move a date" },
  { id: "roadmap", name: "Roadmap (Gantt)", family: "delivery", use: "What happens when", how: "Dates and `settings.arrange: \"roadmap\"`, with percent complete and a baseline", example: "roadmap", gap: "No calendar of holidays: work planned on weekdays stays on them, and no more" },
  { id: "software-factory", name: "Software factory, agent work", family: "delivery", use: "What agents are working on, and what waits for a person", how: "Tasks with states, gates and events", example: "software-factory/agent-factory" },
];
