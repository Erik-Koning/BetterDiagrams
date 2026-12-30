/**
 * bpmn-elements.ts — BPMN's own names for things, beside this package's: one
 * table the XML reader and the XML writer both go by, so that neither can say
 * something the other doesn't understand.
 */

/** The namespaces of a BPMN 2.0 file. The last is ours: what BPMN has no word for. */
export const BPMN_NAMESPACES = {
  bpmn: "http://www.omg.org/spec/BPMN/20100524/MODEL",
  bpmndi: "http://www.omg.org/spec/BPMN/20100524/DI",
  dc: "http://www.omg.org/spec/DD/20100524/DC",
  di: "http://www.omg.org/spec/DD/20100524/DI",
  color: "http://www.omg.org/spec/BPMN/non-normative/color/1.0",
  bd: "urn:better-diagrams:bpmn",
} as const;

/** The element of a task, by the icon that says who or what does it. */
export const TASK_ICONS: Readonly<Record<string, string>> = {
  userTask: "user",
  serviceTask: "gear",
  scriptTask: "code",
  manualTask: "hand",
  sendTask: "send",
  receiveTask: "mail",
  businessRuleTask: "rules",
};

/** The element inside an event that says what it is about, by the event's icon. */
export const EVENT_ICONS: Readonly<Record<string, string>> = {
  messageEventDefinition: "mail",
  timerEventDefinition: "clock",
  errorEventDefinition: "error",
  escalationEventDefinition: "escalation",
  cancelEventDefinition: "cancel",
  compensateEventDefinition: "compensation",
  conditionalEventDefinition: "condition",
  linkEventDefinition: "link",
  signalEventDefinition: "signal",
};

export const GATEWAYS: Readonly<Record<string, string>> = {
  exclusiveGateway: "exclusive",
  parallelGateway: "parallel",
  inclusiveGateway: "inclusive",
  eventBasedGateway: "bpmn-event-gateway",
  complexGateway: "bpmn-complex",
};

export const EVENTS: Readonly<Record<string, string>> = {
  startEvent: "bpmn-start",
  intermediateCatchEvent: "bpmn-catch",
  boundaryEvent: "bpmn-catch",
  intermediateThrowEvent: "bpmn-throw",
  endEvent: "bpmn-end",
};

export const DATA: Readonly<Record<string, string>> = {
  dataObjectReference: "bpmn-data",
  dataObject: "bpmn-data",
  dataInput: "bpmn-data",
  dataOutput: "bpmn-data",
  dataStoreReference: "bpmn-store",
};

/** The box a pool's lanes stand in, wider than they are: its name is on top here, and at the left in BPMN. */
export const POOL_INSET = { left: 10, top: 30, right: 10, bottom: 10 } as const;
/** The strip at the left of a BPMN pool that carries its name. */
export const POOL_STRIP = 30;
