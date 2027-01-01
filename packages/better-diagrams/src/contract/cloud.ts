/**
 * cloud.ts — the cloud provider component packs, as DATA.
 *
 * Each big cloud gets a curated set of first-class node kinds ("aws-lambda",
 * "azure-functions", "gcp-pubsub") with the one-line hints the system prompt
 * teaches an LLM with. This file is the single source of truth for WHICH
 * components exist and what the prompt says about them; the react registry
 * (react/cloud-kinds.ts) maps the same ids to colors. Shapes are here
 * (`CLOUD_ROLE_SHAPES`) because validation measures a wrapped card inside its
 * shape, and icons because it gives a box its kind's when the file names none.
 *
 * Zero dependencies, like everything in contract/ — safe for a backend or an
 * LLM pipeline. Kind ids are provider-prefixed so two clouds' same-named
 * services ("api-gateway") can never collide.
 */
import { frameKindOf } from "./open-frames";
import type { NodeShape } from "./shapes";

export const CLOUD_PROVIDER_IDS = ["aws", "azure", "gcp"] as const;
export type CloudProviderId = (typeof CLOUD_PROVIDER_IDS)[number];

/** Visual/semantic family — the react layer picks icon and silhouette by it. */
export type CloudComponentRole =
  | "compute"
  | "containers"
  | "storage"
  | "database"
  | "cache"
  | "queue"
  | "events"
  | "gateway"
  | "cdn"
  | "ai"
  | "security"
  | "identity"
  | "network"
  | "workflow"
  | "monitoring";

export interface CloudComponentDef {
  /** The node kind id a document stores — always provider-prefixed. */
  id: string;
  /** Display label, shown on the node's small-caps kind line. */
  label: string;
  /** One line for the system prompt: what the service is for. */
  hint: string;
  role: CloudComponentRole;
}

export const CLOUD_COMPONENTS: Record<CloudProviderId, CloudComponentDef[]> = {
  aws: [
    { id: "aws-lambda", label: "Lambda", hint: "serverless function", role: "compute" },
    { id: "aws-ec2", label: "EC2", hint: "virtual machine / instance", role: "compute" },
    { id: "aws-eks", label: "EKS", hint: "managed Kubernetes cluster", role: "containers" },
    { id: "aws-ecs", label: "ECS", hint: "container service, on Fargate or EC2", role: "containers" },
    { id: "aws-s3", label: "S3", hint: "object storage bucket", role: "storage" },
    { id: "aws-dynamodb", label: "DynamoDB", hint: "serverless NoSQL table", role: "database" },
    { id: "aws-rds", label: "RDS", hint: "managed relational database", role: "database" },
    { id: "aws-redshift", label: "Redshift", hint: "data warehouse / analytics", role: "database" },
    { id: "aws-elasticache", label: "ElastiCache", hint: "managed in-memory cache", role: "cache" },
    { id: "aws-sqs", label: "SQS", hint: "message queue", role: "queue" },
    { id: "aws-sns", label: "SNS", hint: "pub/sub topic and fan-out", role: "events" },
    { id: "aws-eventbridge", label: "EventBridge", hint: "event bus, rules and schedules", role: "events" },
    { id: "aws-kinesis", label: "Kinesis", hint: "high-throughput event streaming", role: "events" },
    { id: "aws-step-functions", label: "Step Functions", hint: "workflow of steps, with retries and waits", role: "workflow" },
    { id: "aws-api-gateway", label: "API Gateway", hint: "managed API front door", role: "gateway" },
    { id: "aws-elb", label: "Load Balancer", hint: "L4/L7 load balancer (ALB, NLB)", role: "gateway" },
    { id: "aws-cloudfront", label: "CloudFront", hint: "CDN / edge distribution", role: "cdn" },
    { id: "aws-route53", label: "Route 53", hint: "DNS", role: "network" },
    { id: "aws-vpc", label: "VPC", hint: "private network", role: "network" },
    { id: "aws-subnet", label: "Subnet", hint: "part of a VPC, public or private", role: "network" },
    { id: "aws-bedrock", label: "Bedrock", hint: "hosted foundation models / LLM inference", role: "ai" },
    { id: "aws-cognito", label: "Cognito", hint: "sign-up, sign-in and user pools", role: "identity" },
    { id: "aws-secrets-manager", label: "Secrets Manager", hint: "secrets and credentials", role: "security" },
    { id: "aws-cloudwatch", label: "CloudWatch", hint: "logs, metrics and alarms", role: "monitoring" },
  ],
  azure: [
    { id: "azure-functions", label: "Functions", hint: "serverless function", role: "compute" },
    { id: "azure-app-service", label: "App Service", hint: "managed web app / API hosting", role: "compute" },
    { id: "azure-vm", label: "Virtual Machine", hint: "virtual machine / instance", role: "compute" },
    { id: "azure-container-apps", label: "Container Apps", hint: "serverless container service", role: "containers" },
    { id: "azure-aks", label: "AKS", hint: "managed Kubernetes cluster", role: "containers" },
    { id: "azure-blob", label: "Blob Storage", hint: "object storage container", role: "storage" },
    { id: "azure-cosmos", label: "Cosmos DB", hint: "globally distributed NoSQL database", role: "database" },
    { id: "azure-sql", label: "Azure SQL", hint: "managed relational database", role: "database" },
    { id: "azure-synapse", label: "Synapse", hint: "data warehouse / analytics", role: "database" },
    { id: "azure-redis", label: "Cache for Redis", hint: "managed in-memory cache", role: "cache" },
    { id: "azure-service-bus", label: "Service Bus", hint: "message queue / broker", role: "queue" },
    { id: "azure-event-grid", label: "Event Grid", hint: "event routing and fan-out", role: "events" },
    { id: "azure-event-hubs", label: "Event Hubs", hint: "high-throughput event streaming ingestion", role: "events" },
    { id: "azure-logic-apps", label: "Logic Apps", hint: "workflow of steps and connectors", role: "workflow" },
    { id: "azure-apim", label: "API Management", hint: "managed API front door", role: "gateway" },
    { id: "azure-load-balancer", label: "Load Balancer", hint: "L4 load balancer", role: "gateway" },
    { id: "azure-app-gateway", label: "Application Gateway", hint: "L7 load balancer and web firewall", role: "gateway" },
    { id: "azure-front-door", label: "Front Door", hint: "CDN / global entry point", role: "cdn" },
    { id: "azure-dns", label: "Azure DNS", hint: "DNS", role: "network" },
    { id: "azure-vnet", label: "Virtual Network", hint: "private network", role: "network" },
    { id: "azure-subnet", label: "Subnet", hint: "part of a virtual network", role: "network" },
    { id: "azure-openai", label: "Azure OpenAI", hint: "hosted foundation models / LLM inference", role: "ai" },
    { id: "azure-entra", label: "Entra ID", hint: "sign-in, directory and permissions", role: "identity" },
    { id: "azure-key-vault", label: "Key Vault", hint: "secrets, keys, and certificates", role: "security" },
    { id: "azure-monitor", label: "Monitor", hint: "logs, metrics and alerts", role: "monitoring" },
  ],
  gcp: [
    { id: "gcp-cloud-run", label: "Cloud Run", hint: "serverless container service", role: "compute" },
    { id: "gcp-functions", label: "Cloud Functions", hint: "serverless function", role: "compute" },
    { id: "gcp-compute", label: "Compute Engine", hint: "virtual machine / instance", role: "compute" },
    { id: "gcp-gke", label: "GKE", hint: "managed Kubernetes cluster", role: "containers" },
    { id: "gcp-storage", label: "Cloud Storage", hint: "object storage bucket", role: "storage" },
    { id: "gcp-firestore", label: "Firestore", hint: "serverless NoSQL document database", role: "database" },
    { id: "gcp-cloud-sql", label: "Cloud SQL", hint: "managed relational database", role: "database" },
    { id: "gcp-spanner", label: "Spanner", hint: "globally consistent relational database", role: "database" },
    { id: "gcp-bigquery", label: "BigQuery", hint: "serverless data warehouse / analytics", role: "database" },
    { id: "gcp-memorystore", label: "Memorystore", hint: "managed in-memory cache (Redis)", role: "cache" },
    { id: "gcp-pubsub", label: "Pub/Sub", hint: "message queue / pub-sub topic", role: "queue" },
    { id: "gcp-tasks", label: "Cloud Tasks", hint: "queue of jobs, each sent to one worker", role: "queue" },
    { id: "gcp-eventarc", label: "Eventarc", hint: "event routing and fan-out", role: "events" },
    { id: "gcp-dataflow", label: "Dataflow", hint: "stream and batch processing", role: "events" },
    { id: "gcp-workflows", label: "Workflows", hint: "workflow of steps, with retries and waits", role: "workflow" },
    { id: "gcp-api-gateway", label: "API Gateway", hint: "managed API front door", role: "gateway" },
    { id: "gcp-load-balancing", label: "Load Balancing", hint: "global L4/L7 load balancer entry point", role: "gateway" },
    { id: "gcp-cdn", label: "Cloud CDN", hint: "CDN / edge caching", role: "cdn" },
    { id: "gcp-dns", label: "Cloud DNS", hint: "DNS", role: "network" },
    { id: "gcp-vpc", label: "VPC", hint: "private network", role: "network" },
    { id: "gcp-subnet", label: "Subnet", hint: "part of a VPC, in one region", role: "network" },
    { id: "gcp-vertex-ai", label: "Vertex AI", hint: "ML platform / model training and inference", role: "ai" },
    { id: "gcp-identity-platform", label: "Identity Platform", hint: "sign-up and sign-in", role: "identity" },
    { id: "gcp-secret-manager", label: "Secret Manager", hint: "secrets and credentials", role: "security" },
    { id: "gcp-monitoring", label: "Cloud Monitoring", hint: "logs, metrics and alerts", role: "monitoring" },
  ],
};

const PROVIDER_LABEL: Record<CloudProviderId, string> = {
  aws: "AWS",
  azure: "Azure",
  gcp: "GCP",
};

const isCloudProviderId = (value: string): value is CloudProviderId =>
  (CLOUD_PROVIDER_IDS as readonly string[]).includes(value);

/** Every kind id the given providers contribute, in pack order. */
export function cloudKindIds(providers: readonly string[]): string[] {
  return providers
    .filter(isCloudProviderId)
    .flatMap((provider) => CLOUD_COMPONENTS[provider].flatMap(({ id }) => [id, ...(frameKindOf(id) ? [frameKindOf(id)!] : [])]));
}

/** One component, carrying the provider it came from — the row a picker renders. */
export interface CloudResource extends CloudComponentDef {
  provider: CloudProviderId;
}

/**
 * The given providers' components as flat rows, in pack order. This is the
 * menu behind "which resources should the schema teach?" — the caller shows
 * them, and hands the chosen ids back as `components` below.
 */
export function cloudResources(providers: readonly string[]): CloudResource[] {
  return providers
    .filter(isCloudProviderId)
    .flatMap((provider) => CLOUD_COMPONENTS[provider].map((component) => ({ ...component, provider })));
}

/** How much of each pack a prompt should teach. */
export interface CloudSectionOptions {
  /**
   * Restrict every section to these kind ids — the "which resources" half of
   * a scope. Absent = the provider's whole pack. A provider left with nothing
   * gets no section at all, so an empty selection can never smuggle a cloud
   * back in through its heading.
   */
  components?: readonly string[];
}

/**
 * Every cloud kind id, all providers. Part of `validateTemplate`'s base
 * vocabulary — a document that uses aws-lambda survives validation in a
 * backend or a host that never touches the react registry.
 */
export const ALL_CLOUD_KIND_IDS: readonly string[] = cloudKindIds(CLOUD_PROVIDER_IDS);

/**
 * The icon a role gets when its components have nothing more specific to say.
 *
 * A role is a coarse bucket by design — it is what keeps a newly added
 * component from landing with no glyph at all — so this is the FALLBACK half
 * of a two-layer map. `COMPONENT_ICON` below is the other half, for the
 * services a bucket cannot tell apart.
 */
const ROLE_ICON: Record<CloudComponentRole, string> = {
  compute: "bolt",
  // A container is a box. `gear` used to stand for this whole role, which
  // meant a Kubernetes cluster wore the universal SETTINGS glyph and said
  // nothing about containers to a reader.
  containers: "box",
  // A bucket is a folder, and this frees `box` for the containers above.
  storage: "folder",
  database: "database",
  cache: "layers",
  queue: "layers",
  // Fan-out, not correspondence: SNS and Event Grid deliver one event to many
  // subscribers, which is what the three-node `share` glyph draws.
  events: "share",
  gateway: "shield",
  cdn: "globe",
  ai: "sparkle",
  security: "lock",
  identity: "user",
  // Where one name leads: the way in to a network, and the ways through it.
  network: "branch",
  workflow: "sync",
  monitoring: "activity",
};

/**
 * Per-service icons, for the places a role is too coarse to be useful.
 *
 * The `compute` role is the reason this exists: a virtual machine, a
 * serverless function and a serverless container service all sit in it, and
 * all three drew the same lightning bolt — so a GCP diagram could not tell
 * Compute Engine, Cloud Functions and Cloud Run apart at a glance. The roles
 * stay as they are (they feed the generated prompt, not just the picture);
 * only the glyph is overridden.
 *
 * Anything absent falls back to its role, so a new component still gets a
 * sensible icon without an entry here.
 */
const COMPONENT_ICON: Record<string, string> = {
  // A machine you rent by the hour. `server` was unused by every cloud role.
  "aws-ec2": "server",
  "azure-vm": "server",
  "gcp-compute": "server",
  // A managed Kubernetes cluster is a FLEET — a set of identical nodes, which
  // is what the four squares of `grid` draw. This is also what separates a
  // cluster from the single container service above it.
  "aws-eks": "grid",
  "azure-aks": "grid",
  "gcp-gke": "grid",
  // Cloud Run is a serverless container service filed under `compute`, where
  // Azure files the same idea under `containers`. Until those two agree, the
  // icon is what makes them look alike, which is the part a reader sees.
  "gcp-cloud-run": "box",
  // A managed web app, not a function: it serves pages and APIs.
  "azure-app-service": "window",
  // The one glyph that means "shared evenly across the back ends", rather
  // than the `shield` its API-gateway role-mates wear.
  "gcp-load-balancing": "balance",
  "aws-elb": "balance",
  "azure-load-balancer": "balance",
  // A name looked up for an address.
  "aws-route53": "globe",
  "azure-dns": "globe",
  "gcp-dns": "globe",
};

/** The icon of every cloud kind: what a box of it wears when the document names none. */
export const CLOUD_KIND_ICONS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ CLOUD_PROVIDER_IDS.flatMap((provider) =>
    CLOUD_COMPONENTS[provider].flatMap(({ id, role }) => {
      const icon = COMPONENT_ICON[id] ?? ROLE_ICON[role];
      return [[id, icon] as const, ...(frameKindOf(id) ? [[frameKindOf(id)!, icon] as const] : [])];
    }),
  ),
);

/** The silhouette a role draws as, where it is not a card. */
export const CLOUD_ROLE_SHAPES: Readonly<Partial<Record<CloudComponentRole, NodeShape>>> = {
  database: "cylinder",
  queue: "pipe",
};

/** Every cloud kind that draws as something other than a card, and its shape. */
export const CLOUD_KIND_SHAPES: Readonly<Record<string, NodeShape>> = Object.fromEntries(
  CLOUD_PROVIDER_IDS.flatMap((provider) =>
    CLOUD_COMPONENTS[provider].flatMap((component) => {
      const shape = CLOUD_ROLE_SHAPES[component.role];
      return shape ? [[component.id, shape] as const] : [];
    }),
  ),
);

/**
 * The prompt appendix for the selected clouds — appended AFTER the base
 * system prompt, one section per provider. Teaches the model the component
 * ids and when to prefer them over the generic kinds. Empty selection ⇒ "".
 *
 * `opts.components` narrows each section to a chosen subset, so a prompt can
 * teach "Azure, but only App Service, Blob, and Postgres" without inventing a
 * second source of truth for what those services are.
 */
export function buildCloudPromptSections(
  providers: readonly string[],
  opts: CloudSectionOptions = {},
): string {
  const wanted = opts.components ? new Set(opts.components) : null;
  const sections = providers.filter(isCloudProviderId).flatMap((provider) => {
    const label = PROVIDER_LABEL[provider];
    const components = wanted
      ? CLOUD_COMPONENTS[provider].filter((component) => wanted.has(component.id))
      : CLOUD_COMPONENTS[provider];
    if (!components.length) return [];
    const lines = components
      .map((component) => `  ${component.id} — ${component.label} (${component.hint})`)
      .join("\n");
    const frames = components.flatMap(({ id }) => frameKindOf(id) ?? []);
    return (
      `### ${label} components\n` +
      `Available node kinds for ${label}-hosted architectures:\n${lines}\n` +
      (frames.length ? `- To draw a network or a cluster round what runs in it, use its frame, a container like "group": ${frames.join(", ")}. What is inside names it as "parentId".\n` : "") +
      `- Prefer these ${provider}-* kinds over generic service/database/queue for components hosted on ${label}.\n` +
      `- When the diagram spans providers, pair them with a zone whose providers include "${provider}" or set the node's "providers":["${provider}"].`
    );
  });
  return sections.join("\n");
}
