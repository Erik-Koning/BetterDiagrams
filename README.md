# BetterDiagrams

Embeddable React diagram editors — **architecture** diagrams (nodes, groups, infra zones with
provider switching) and **sequence** diagrams (participants, messages, activation bars,
combined fragments) — in C4, UML, BPMN, IDEF0, ArchiMate, data flow, event storming and
[more methods](#diagramming-methods). An LLM authors a JSON document, React Flow renders it, a human drags it
into shape, and the edits save back to the same JSON.

```bash
npm install @mosphere/better-diagrams
```

```
packages/better-diagrams/
  src/contract/    zero-dependency: the document, validation, prompt, layout, clipboard
  src/react/       the editor component, registry, exporters
example/           a small React JS app that integrates it (the `better-diagrams` command serves it)
packages/vscode/   the VS Code extension: the same editor, for a diagram's .json in VS Code
legacy/            the original single-file prototype, superseded
```

The package is two halves. `contract/` has **no dependencies at all** — no React, no
@xyflow/react, no DOM — so it runs in a backend, a Lambda, or an LLM pipeline:

```js
import { validateTemplate, buildSystemPrompt, autoLayout } from "@mosphere/better-diagrams/contract";
```

That's about 47 kB gzipped versus about 165 kB for the full editor, and the separation is
enforced by a test that walks the import graph rather than trusted to a comment.

## Quick start

```bash
npm install
npm run dev        # example app on http://localhost:5173
npm test           # unit tests (Vitest)
npm run test:e2e   # Playwright, end to end through the example app (see e2e/)
npm run build      # builds the library to packages/better-diagrams/dist
```

A repo that keeps its diagrams beside its code opens them without a checkout of this one:
`npx @mosphere/better-diagrams docs/BetterDiagram.json` serves the editor with that file live — see
**Diagrams in another repo, without this one** below, beside **Live files on disk**. In VS Code,
the extension opens the same file in the same editor, in a tab — see **VS Code** below.
To have Claude or another agent draw them, see [With Claude, or another agent](#with-claude-or-another-agent).

The end-to-end suite starts its own dev server on :5174 and drives the example in
Chromium — first run `npx playwright install chromium`. It never writes to
`/templates`: the auto-save route is blocked for the duration of a test.

The example runs fully offline. AI is optional: start the dev server with a key in its
environment and the **Adjust with AI** panel turns itself on — no second terminal.

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # Claude Opus 5.5; add ANTHROPIC_BASE_URL for a gateway
# with no Anthropic key, OpenAI is the fallback:
export OPENAI_API_KEY=sk-...          # GPT-6 Astra; OPENAI_KEY works too, OPENAI_BASE_URL for a gateway
npm run dev
```

The panel's **Model** picker chooses among the models your keys open up: Claude Fable 5.2 and 5.1, Opus
5.6 and 5.5, Sonnet 5.6 and 5.5 and Haiku 5.5 with an Anthropic key, and GPT-6 Astra, GPT-6.1 Sol, GPT-6.1
Terra and GPT-6 Luna with an OpenAI one. Set both to choose across all of them. The choice is kept for your
next visit, and the server refuses any model it doesn't offer. Fable and Opus 5.6 need an Anthropic account
that keeps data for 30 days: one with zero data retention can get an error from them, and Opus 5.5, the default,
works for both. With `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` both set, the key is used.

`ANTHROPIC_MODEL` or `OPENAI_MODEL` changes the default on that side, and `BD_AI=off` turns the route
off. Behind a custom base URL only the model set for it is offered, since a gateway's names are its
own. The dev server says which model it found when it starts. The keys stay in the server
(`@mosphere/better-diagrams/server`); the browser only ever sees `/api/diagram`.

## With Claude, or another agent

A diagram is a JSON file in your repo. The agent writes it; you open it in the editor, in your browser,
and drag, rename and connect things; both of you go on changing the same file. There is no website to
sign in to and no checkout of this repo to keep: everything comes from the npm package.

**In Claude Code**, install the skill, then ask for a diagram ("draw how the services in this repo talk
to each other"):

```
/plugin marketplace add Erik-Koning/BetterDiagrams
/plugin install better-diagrams@better-diagrams
```

It has Claude read the format, find out what is true in your code, write the file, check it, say in
[rows](#rows-an-arrangement-in-words) how it should be arranged and compare that with the editor's own
arrangements, look at a picture of it, and open it in your browser, or in a tab when you are in VS Code. The page follows the file as Claude changes it, and what you
move is saved to the file. The skill is one file, `plugins/better-diagrams/skills/better-diagrams/SKILL.md`,
for any agent that reads skills: `npx skills add Erik-Koning/BetterDiagrams` installs it in the others.

**In Claude Desktop**, download `better-diagrams.mcpb` from the
[latest release](https://github.com/Erik-Koning/BetterDiagrams/releases) and open it (or drag it into Settings >
Extensions). It asks for one folder, where your diagrams are kept, and needs nothing else installed.

**In Cursor and other apps that take MCP servers**, where the agent has no terminal, add `better-diagrams mcp`
with the folder your diagrams are in:

```json
{
  "mcpServers": {
    "better-diagrams": {
      "command": "npx",
      "args": ["-y", "@mosphere/better-diagrams", "mcp", "/path/to/your/repo"]
    }
  }
}
```

**The diagram is in the chat**, in the apps that show a tool's own page (MCP Apps: Claude, VS Code and others).
Claude shows you a diagram when it is ready, and you search it, open its levels, follow its timeline and read its
Checks right there. **Edit** opens the editor on that file, in your browser, or in a tab beside the chat in VS Code
with the extension; what you change shows in the chat when you come back to it. If anyone else has changed the file
since, the page says so. Where the app passes it on, Claude knows which level you have open and what you
have picked, so "what does this one do?" has an answer.

**In VS Code**, the extension gives its chat the same tools: see [VS Code](#vs-code).

**Anything else** can run the commands itself: `prompt`, `check`, `render`, `build`, `import` and `export`, `bd-layout` and
`bd-state`. They do what the tools above do. See
[For an agent, or a CI job](#for-an-agent-or-a-ci-job).

## Diagramming methods

41 methods and notations, in 8 families. Some are drawn with the built-in kinds. The rest have a **method pack**: the
node kinds and line kinds of that notation, ready to pick. All of them are the same document, so
drill-down, the hierarchy view, Tidy, Checks, Compare, the timeline, folders and every export work on
each. **Not covered** says where a notation goes further than this package does.

#### Software architecture

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **C4 model (C1–C4)** | How a system fits its surroundings, and what it is made of, a level at a time | `actor`, `system`, `service`…; `meta.level`; drill into any box for the next level · [example](templates/examples/inside-a-box.json) |  |
| **C4 system landscape** | Every system in an organisation, and who uses them | A context diagram with several `system` nodes, framed by `group` |  |
| **C4 dynamic diagram** | Which parts work together, in what order, for one feature | Numbered lines (`seq`) and named `paths` |  |
| **Deployment and cloud architecture** | What runs where | Zones, provider switching and the AWS, Azure and GCP packs · [example](templates/examples/multi-cloud-deployment.json) |  |
| **UML sequence diagram** | Who calls whom, and when | The sequence editor: lifelines, participants made and ended on the way, activations, references to other sequences, and alt, opt, loop, par, break and critical frames · [example](templates/examples/methods/uml-sequence.json) | The rarer fragments (`neg`, `strict`, `ignore` and the like) |
| **UML class and object diagrams** | Types, what they hold and how they relate | `uml-class`, `uml-interface`; an operation is a field whose name ends in brackets · [example](templates/examples/methods/uml-class.json) |  |
| **UML use case diagram** | What a system does, and for whom | `uml-usecase` and `actor`; a `group` for the system's boundary · [example](templates/examples/methods/uml-use-cases.json) |  |
| **UML component, package and deployment diagrams** | How a system is divided up, and where each part of it runs | `uml-component`, `uml-package`, `uml-node`, `uml-artifact`, each drawn open with `-frame` after its kind; `uml-port` on an edge · [example](templates/examples/methods/uml-deployment.json) |  |
| **State machines (UML, Harel)** | The states a thing can be in, and what moves it | `state`, `start`, `end`; a state's own machine is one drill in · [example](templates/examples/state-machine-turnstile.json) | Side-by-side regions are plain `group`s inside a `state-frame`, and a history state is a `state` named H |
| **AI agent architecture** | How agents, tools, memory, guardrails and people fit together | `ai-*` kinds beside the language-model kinds. There is no standard notation for this yet: the pack follows the workflow patterns practitioners name · [example](templates/examples/methods/ai-agents.json) |  |

#### Process and function

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **Flow chart (ISO 5807)** | The steps and decisions of a procedure | `terminator`, `process`, `decision`, `io`, `document`, `subprocess` · [example](templates/examples/flowchart-euclid.json) |  |
| **Business process models (BPMN 2.0)** | A business process, from what sets it off to how each path ends, and what happens when a step runs late or fails | `bpmn-*` kinds with the plain gateways (`exclusive`, `parallel`, `inclusive`); pools and lanes; events on a task's edge (`attached`); `markers` along its foot · [example](templates/examples/methods/bpmn-refund.json) | No choreographies, conversations or transactions |
| **Swimlane, cross-functional flow chart** | Who does which step | `lane` containers, across the page or down it · [example](templates/examples/swimlane-approvals.json) |  |
| **IDEF0 function model** | What an operation does, and what feeds, governs and performs each function | `idef0-*` kinds; inputs left, controls top, outputs right, mechanisms below; numbered boxes on the diagonal; decomposition by drilling in · [example](templates/examples/methods/idef0-order-fulfilment.json) | No call arrows and no tunnel parentheses |
| **Data flow diagram (Yourdon–DeMarco)** | Where data comes from, what changes it and where it rests | `dfd-*` kinds, numbered processes, context to level n by drilling in · [example](templates/examples/methods/dfd-threat-model.json) | A process's flows aren't checked against the level inside it |

#### Data

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **Entity–relationship diagram (crow's foot, UML)** | Entities, keys and cardinality | `table`, `enum` and `fields`; `settings.notation`; import from a SQL script or a dbt project · [example](templates/examples/bakery-data-model.json) |  |
| **Data lineage** | Which column a column comes from | The document's `lineage`, a line from row to row; `settings.lineage: "show"` draws all of it, and one column's is traced from its menu · [example](templates/examples/methods/data-lineage.json) |  |

#### Domain-driven design

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **Context map (strategic DDD)** | How bounded contexts, and the teams behind them, integrate | The seven integration patterns as line kinds; `settings.arrange: "context-map"` for one context · [example](templates/examples/methods/ddd-context-map.json) |  |
| **Event storming** | What happens in a domain, found out together | `es-*` sticky notes in time order; a `group` per phase or context · [example](templates/examples/methods/event-storming.json) |  |
| **Domain storytelling** | A domain, as its people tell it | `actor` and `icon` nodes, and lines numbered with `seq` |  |

#### Enterprise architecture

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **ArchiMate 3.2 and 4** | Motivation, strategy, business, applications and technology in one model | `archimate-*` kinds, junctions and the eleven relationships; an element round its parts with `-frame` after its kind · [example](templates/examples/methods/archimate-layers.json) |  |
| **Capability map** | What an organisation can do | Nested boxes in the hierarchy view, or the tree layout |  |
| **4+1 views, arc42** | One architecture described for several readers | A document for each view: a context diagram, a component diagram, a sequence, a deployment | The views are separate documents; arc42's text belongs in your docs |

#### Systems, safety and security

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **SysML requirement diagram** | Hardware and software as one system, traced to its requirements | `sysml-*` kinds; satisfy, verify, derive, refine, trace · [example](templates/examples/methods/sysml-requirements.json) | The diagrams, not the SysML 2 language: no textual notation |
| **SysML block diagrams** | What a system is made of, and what passes between its parts | `sysml-block`, its parts inside a `sysml-block-frame`, `sysml-port` on its edge, `sysml-connector` between ports · [example](templates/examples/methods/sysml-internal-block.json) | No parametric diagrams |
| **Threat model (STRIDE)** | Where a system can be attacked | A data flow diagram with trust boundaries (a `group` with **Trust boundary** on), and `threats` on the boxes and lines they were found at; every picture marks what is still open, and the checks name it · [example](templates/examples/methods/dfd-threat-model.json) | |
| **Fault tree, attack tree** | What combination of causes leads to a failure, or to a breach | `ft-*` kinds with AND and OR gates · [example](templates/examples/methods/attack-tree.json) | Probabilities are written, not computed |
| **Assurance case (GSN)** | Why a system, or an AI model, is safe enough: claims down to evidence | `gsn-*` kinds; the checks find a claim with no evidence · [example](templates/examples/methods/gsn-assurance-case.json) | No modules or patterns |
| **Fishbone (Ishikawa, cause and effect)** | What may be behind a problem, by category | `fish-cause`, on a spine and ribs that lay themselves out · [example](templates/examples/methods/fishbone.json) |  |
| **Causal loop diagram** | The feedback that makes a system behave as it does | `cl-*` kinds; + and − at the lines' ends · [example](templates/examples/methods/causal-loop.json) |  |

#### Strategy and organisation

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **Wardley map** | What users need, what that stands on, and how evolved each part is | `wardley-*` kinds on a `chart` of evolution and visibility, each where its values say · [example](templates/examples/methods/wardley-map.json) |  |
| **Quadrant chart, prioritisation matrix** | Where things stand on two scales at once | A `chart` with two axes and four named corners; a `chart-point` for each thing, placed by its values · [example](templates/examples/methods/quadrant.json) |  |
| **Customer journey map** | What somebody does, thinks and feels at each stage | A `chart` with a column for each stage and a row for each question; `chart-note` in the cells, and a curve through the feelings · [example](templates/examples/methods/journey-map.json) |  |
| **Service blueprint** | What a service shows its customer, and what has to happen behind it | A `chart` with a column for each step and rows parted by the lines of interaction and visibility; `chart-note` in the cells, joined by lines · [example](templates/examples/methods/service-blueprint.json) |  |
| **Mind map** | What belongs to one subject, branch by branch | `mind-topic`; the map lays itself out, a colour to each main branch · [example](templates/examples/methods/mind-map.json) |  |
| **Organisation chart** | Who reports to whom, by team, with the posts still to fill | `org-person` joined by `org-line`, `org-dotted` for a second manager; lays itself out, from a list, a CSV of people or by hand · [example](templates/examples/methods/org-chart.json) |  |
| **Team Topologies** | Which kind each team is, and how they work together | `tt-*` kinds and the three interaction modes · [example](templates/examples/methods/team-topologies.json) |  |
| **Opportunity solution tree, impact map, OKR tree** | How the things a team builds serve an outcome | `ost-*` kinds and the tree layout · [example](templates/examples/methods/opportunity-tree.json) |  |

#### Planning and delivery

| Method | What it shows | How it is drawn here | Not covered |
|---|---|---|---|
| **Task graph (PERT, critical path)** | What has to be done before what | `task` and `milestone`; the critical path, by dates or by points, is lit · [example](templates/examples/task-flow.json) | No resource levelling: who is free doesn't move a date |
| **Roadmap (Gantt)** | What happens when | Dates and `settings.arrange: "roadmap"`, with percent complete and a baseline · [example](templates/examples/roadmap.json) | No calendar of holidays: work planned on weekdays stays on them, and no more |
| **Software factory, agent work** | What agents are working on, and what waits for a person | Tasks with states, gates and events · [example](templates/examples/software-factory/agent-factory.json) |  |

Whole frameworks such as TOGAF and Zachman are not notations: draw their diagrams with ArchiMate, BPMN
and the entity–relationship kinds. There is no support for technology radars, value stream maps or
Petri nets.

### Method packs

- **Picking one.** The node picker lists the methods a document already uses straight after the core
  kinds, and the others under **Diagram methods**. Its lines are offered in **Relationship kind** when
  either end is one of its boxes, and choosing one draws the line the way the notation does: dash,
  colour, heads, badges and `«keyword»`. Changing the kind takes off what the last one put on.
- **For an LLM.** The base prompt says nothing about them. The copy dialogs have a row of methods to
  tick, starting with the ones the document uses; the AI panel teaches the ones it uses or that the
  request names ("draw an IDEF0 of our intake"). In code, from the contract:
  `buildDiagramPrompt({ methods: ["idef0"] })`, or `buildMethodPromptSections(["idef0"])` for that part alone.
- **Always valid data.** Their kinds validate without a registry, as the cloud packs' do. A partial
  definition in `registry.nodeKinds` or `registry.relationKinds` changes one, and `null` removes it.
- **As data.** `METHODS` is the table above. `METHOD_PACKS` is the packs, `referencedMethods(doc)` says
  which a document uses, and `methodsNamedIn(text)` which a request asks for.

**IDEF0** has rules of its own, and follows them:

- An arrow's side is its meaning: inputs enter on the left, controls at the top and mechanisms from
  below, and outputs leave on the right. Draw a line to the top of a function and it is a control;
  move its end to the left and it is an input. No layout or router moves it to another side.
- **Tidy** sets the functions on the diagonal in the order the document lists them, with right-angle
  arrows: a control that comes back goes up and over, an input or a mechanism down and under.
  Another **Algorithm** in Arrange lays it out as an ordinary diagram.
- Boxes are numbered by that order (`A0`, `A1`, `A11`), and the level is named for the function that is
  open: *A-0 · Context*, *A0 · Decomposition*. The numbers are worked out, never stored
  (`methodNumbers`). Data flow diagrams number their processes the same way (`0`, `1`, `1.1`).
- Inside a function, what stands above it is a control (`"outside": "top"`), with a **+** of its own.
  A line that says which part it goes on to (`targetPart`) comes in at that part.

**Checks** a method is firm on run by themselves, and say nothing about other diagrams:

| Rule | Finds |
|---|---|
| `idef0-arrows` | a function with no control, or no output |
| `idef0-box-count` | a function broken down into fewer than three others, or more than six |
| `dfd-flow` | data moving between stores or external entities with no process |
| `dfd-process-balance` | a process with flows only in, or only out |
| `dfd-boundary` | a flow that crosses a trust boundary without saying how it is protected (`tech`) |
| `threat-open` | a box or a line with a threat nothing has been decided about yet |
| `threat-answer` | a threat marked as mitigated or accepted that doesn't say how, or why |
| `gsn-unsupported` | a goal or strategy with nothing under it, unless tagged `undeveloped` |
| `ft-gate-causes` | a gate with fewer than two causes |
| `flow-decision` | a question with one way out, or an answer that doesn't say which it is |
| `flow-unreached` | a step nothing leads to, once the chart says where it starts |
| `flow-dead-end` | a step or a state that leads nowhere, once the chart says where it ends |
| `lane-missing` | a step of a pool that is in none of its lanes |
| `state-ambiguous` | a state with two ways out on one event |
| `bpmn-ends` | work that goes into a start, or on from an end |
| `bpmn-pools` | the order of work crossing from one pool to another, or a message inside one *(fix)* |
| `bpmn-gateway` | a gateway that neither parts the work nor brings it together, or that waits for what is no event |
| `bpmn-boundary` | an event on a step's edge with nothing after it, or with work going into it |
| `uml-circle` | a class that is, through others, a kind of itself |
| `uml-interface` | a class that extends an interface, or a line from an interface to a class *(fix)* |
| `uml-count` | a multiplicity that can't be, such as `5..2` *(fix)* |
| `archimate-relation` | a relationship ArchiMate doesn't have between two kinds of element *(fix, when it is only the wrong way round)* |
| `sysml-open` | a requirement nothing satisfies or verifies, where the others are |
| `same-id` | two requirements or claims with one id |
| `dfd-levels` | a flow into a process that nothing on the level inside takes, or out of it that nothing gives |
| `map-loose` | a topic beside a mind map or a fishbone, and on no branch of it; somebody in an organisation chart who reports to nobody, and nobody to them |

They ask only what the notation is firm on, are warnings and never errors, and leave a diagram that is only begun
alone. Where there is one right answer the finding has a **Fix**; an agent makes them with the build tool's
`fix_checks`, and a terminal with `better-diagrams check --fix`.

## Using it

```jsx
import { ArchitectureStudio } from "@mosphere/better-diagrams";
import "@mosphere/better-diagrams/styles.css";

<ArchitectureStudio
  value={template}          // controlled; or defaultValue for uncontrolled
  onChange={setTemplate}    // fires on every committed edit
  onSave={persistToDb}      // adds a Save button (⌘S)
/>
```

The component **fills its parent box**. Give it a sized container — it never assumes the viewport,
so it embeds in a panel, a modal, or a split view without fighting your layout. In a narrow box
the toolbar wraps to more rows rather than clipping its last buttons, and its type scale is in
`rem`, so a reader who has raised their browser font size gets a bigger editor rather than a
bigger page around the same 8px labels. Keyboard focus is visible on every control, and a
`forced-colors` block restates the states that are otherwise carried only by a background or a
shadow.

### Props

| Prop | Type | Notes |
|---|---|---|
| `value` | `DiagramTemplate` | Controlled document. Pair with `onChange`. A new `value` from the host is an **edit**: it lands as one undo step, so the person's own history survives a JSON pane, an agent or a collaborator writing to it. A change of `activeFileId` starts a fresh history (without files, remount with a `key` to do the same). |
| `defaultValue` | `DiagramTemplate` | Initial document when uncontrolled. |
| `onChange` | `(t) => void` | Every committed edit, already validated. Typing in an inspector field fires per keystroke, so a host that persists on every call should debounce; the UNDO stack does not — a run of typing in one field is one entry. |
| `onSave` | `(t) => void \| Promise` | Shows a Save button; `⌘S` also triggers it, from inside a text field too, and never twice at once. The button reads `Save •` while the document differs from what was last saved. A rejected promise is surfaced to the user rather than swallowed. |
| `readOnly` | `boolean` | Hides editing affordances; pan/zoom/export still work. |
| `registry` | `RegistryExtensions` | Add node kinds, icons, exporters. See below. |
| `theme` | `Theme \| { light?, dark? }` | Overrides `--as-*` design tokens: one theme, or one per scheme for `colorScheme` to choose between. `LIGHT_THEME` / `DARK_THEME` are complete presets — `theme={LIGHT_THEME}` flips the whole editor **and** its image exports (the export palette derives from the theme). `parseTheme` reads one from JSON. See [In a host product](#in-a-host-product). |
| `exportTheme` | `Theme \| { light?, dark? }` | What pictures, pages and slides are drawn in, when that isn't what the editor wears: a host whose own theme is brown sends out a plain diagram with `exportTheme={LIGHT_THEME}`. Absent, they look as the editor does. Both editors take it. |
| `colorScheme` | `"light" \| "dark" \| "system"` | The host's light or dark. With it the editor is that scheme's complete look, exports included, with `theme` laid over it — so a host passes its own mode and nothing else. `"system"` follows the operating system's setting, live; the editor never reads that setting otherwise. Absent, nothing changes. Both editors take it. |
| `controls` | `boolean \| StudioControls` | Which of the editor's own controls to show: `false` for none (the canvas alone, driven through the `ref`), or each by name, on unless it says `false` — `{ import: false, export: false }`. Both editors take it. See [In a host product](#in-a-host-product). |
| `mode` | `"technical" \| "marketing"` | Presentation mode. Default `"technical"`. `"marketing"` restyles the same document for a slide or a landing page — see **Marketing mode** below. Both editors take it; unknown values fall back to technical. |
| `gradients` | `boolean` | Marketing's one setting. Default `true`. `false` paints every fade the mode draws as one flat coat — on screen and in every picture export, which then carry no gradient at all. Ignored in technical. Both editors take it; see **Without gradients** under Marketing mode. |
| `generate` | `DiagramGenerator` | Enables the AI panel. Omitted ⇒ no network code runs. |
| `aiLabel` | `string` | Names what answers `generate` ("Claude Opus 5.5") in the AI panel when it offers no choice. Informative only. |
| `aiModels` | `AiModelOption[]` | The models the AI panel can choose between; two or more show a picker. `GET /api/ai` on the server lists its own as `models`. |
| `aiModel` | `string` | The chosen `id` in `aiModels`, sent as `model` on each request. With none, or one not listed, the first is used. |
| `onAiModelChange` | `(id: string) => void` | A different model was chosen. Keep it and pass it back as `aiModel`. |
| `minimap` | `boolean` | Default `true`. |
| `edgesOnHover` | `boolean \| "structure"` | Default `false`. Hide every connection until the pointer is over a node it touches. Hovering a group draws its members' lines; a selected node, or a selected connection, keeps its lines while the pointer moves on. `"structure"` does the same but always draws a connection that touches a group, or joins two nodes outside every group. A view setting only — the document, the inspector and every export still carry every connection. Task **dependency** lines hide this way whatever the setting says (see [Task graphs](#task-graphs)). |
| `welcome` | `boolean` | Default `true`. Shows the **welcome modal** over a brand-new document — see below. |
| `legend` | `boolean \| "symbols"` | Show the corner legend: the infra key when zones exist, the relationship kinds, the lit paths — and the [key to the notation](#the-key-to-the-notation) when the document asks for it. Defaults to `true`. `"symbols"` shows that key whatever the document says; `false` shows no legend, and takes **View → Legend** away with it. |
| `legendShown` / `defaultLegendShown` / `onLegendShownChange` | `boolean`, callback | Whether the legend is on show. **View → Legend** hides it and brings it back, for an editor and a reader alike; the check is offered while the canvas has a legend to hide, and while it is hidden. Controlled the same way as `view`: the callback fires for the check and for the `ref`. Turning **Symbol key** on brings a hidden legend back. Only the screen: the document is not touched, a picture exported keeps its legend, and the interactive HTML page has a setting of its own (`settings.htmlLegend`). `legend={false}` shows none whatever this says. Default `true`. |
| `legendFolded` / `defaultLegendFolded` / `onLegendFoldedChange` | `LegendSection[]`, callback | The legend's sections folded down to their titles. A click on a section's title folds it, and another opens it, for an editor and a reader alike. The sections are `LEGEND_SECTIONS`, top to bottom: `elements`, `lines` (the key to the notation), `infrastructure`, `relationships`, `paths`, `routes`, `critical`, `plan`, `people`, `styles`. A filter that is on (a Plan count, a person, a style) stays in view in a folded section, so there is always a way back. Controlled the same way as `view`: the callback fires for a click on a title and for the `ref`, with the whole list in the legend's order, and names a section can't have are dropped (`legendSections`). Only the screen: a picture exported keeps every row, and the interactive HTML page opens with the same sections folded and folds the same way. Default none. |
| `highlightBar` | `boolean` | Show the **Highlighting** strip above the canvas while something is lighting or dimming it, with a way off for each ([What is highlighted, and the way out](#what-is-highlighted-and-the-way-out)). Defaults to `true`; pass `false` when the host lights the canvas itself and draws its own label. `Esc` and `clearHighlights()` on the ref work either way. |
| `defaultShowHidden` | `boolean` | Start with provider-hidden nodes ghosted rather than omitted. Default `false`. |
| `view` / `defaultView` / `onViewChange` | `"diagram" \| "hierarchy" \| "hotspots"`, callback | Which way the canvas draws the level it shows: the diagram as it is laid out, or the same level as a [hierarchy](#the-hierarchy-view-a-level-as-what-goes-through-what) — each element as wide as everything that is only reached through it — or as [hotspots](#hotspots-what-to-work-on-first), what to work on first. View state: nothing is authored for it and switching edits nothing. `view` is controlled (pair it with `onViewChange`, which fires for the toolbar's **Hierarchy** and **Hotspots** buttons and the `ref`); `defaultView` is where an editor that keeps its own starts. Default `"diagram"`. |
| `hierarchyShowAll` / `defaultHierarchyShowAll` / `onHierarchyShowAllChange` | `boolean`, callback | The hierarchy view's **Show all**: every element and line of the level rather than only what shapes the hierarchy. Controlled the same way as `view`; the callback fires for its buttons, a search that finds an element the shorter reading leaves out, and the `ref`. Default `false`. |
| `hierarchyMaxCells` | `number` | How many boxes a level of the hierarchy view shows before it folds some away. Default `36` (`HIERARCHY_MAX_CELLS`); at least 4, and `Infinity` never folds. |
| `diffBase` | `DiagramTemplate` | Baseline to compare against: the canvas becomes a read-only diff view (added/removed/changed) while set. The toolbar's Compare button offers the same via a file picker. |
| `filename` | `string` | Base name for exports. Default `"architecture"`. |
| `files` / `activeFileId` / `onFileSelect` / `onFileCreate` / `onFileRename` / `onFileDelete` | `StudioFile[]`, callbacks | When `files` is provided the brand becomes a **file selector** (switch, new, rename, delete). The host owns all storage — the editor only calls back. Both editors take these. **The file name and the document's `meta.title` are one title with two homes**: renaming the active file writes `meta.title` (committed, emitted, undoable), and a document title arriving any other way — AI generation, import, a controlled `value` — is pushed back out through `onFileRename`, so the dropdown always shows what exports will print. The sync is a reconciler, not two blind pushes: on a mismatch, *which side moved since they last agreed* decides — a title edit (including undo) renames the file, while a **host-side rename** (another tab, the host's own UI, a changed `files` prop) is adopted as the document's new title rather than being reverted; when both moved at once, the document wins. The editor can only do this for the document it holds; a host that stores the other documents should mirror renames into them too (the example app does). Set `StudioFile.empty` and a blank file deletes straight away; anything else asks for confirmation first. `onFileCreate` receives an optional `StudioFileInit` (`{ name?, kind?, doc? }`): the menu's New file row passes nothing, the welcome modal passes a name and — when JSON was inserted — a validated document to seed the file with. **Imports open as new files through it too**: once the open diagram has more than one top-level node (sequence: participant), **Import → Open file…**, **Import folder…** and a dropped file pass the name and the document they read, rather than replacing the diagram; an emptier one is replaced in place, after asking if anything is there. Without `onFileCreate`, an import always replaces. |
| `removedFiles` / `onFileRestore` | `StudioFile[]`, `(id) => void` | Deleted documents the host still holds. The menu grows a **Recently removed…** entry opening a recovery modal. |
| `onLinkFile` | `() => void` | Offer **Link a file on disk…** in the Import menu (right after **Open file…**, whose hint then says it reads a copy) and on the welcome modal. The host does the picking and linking (the example app has its dev server show the system's file dialog, symlinks the pick into `templates/symlinks/` and opens it live); the editor only calls back. A diagram read in through **Open file…** while it's set gets an import note saying edits don't go back to that file. Both editors take it. |
| `onOpenFile` | `() => Promise<File \| null>` | Run **Open file…** through the host instead of the browser's picker, which never says where a file lives. The host shows its own dialog: a diagram JSON picked there it links and opens, as `onLinkFile` does, and resolves `null` (as it does on a cancel); any other file it resolves as a `File`, which the editor reads in as a copy, as Open file… always has. The example app has its dev server show the system's dialog for it. Both editors take it. |
| `onNewFileOnDisk` | `() => void` | Offer **New file on disk…** right after **Link a file on disk…**, in the Import menu and on the welcome modal: the same thing for a file that isn't there yet. The host does the picking, making and linking (the example app has its dev server show the system's save dialog, makes a blank diagram of the open file's kind there, titled after its name, and opens it live; a name picked that is there already is linked as it is, never written over); the editor only calls back. Both editors take it. |
| `onOpenPath` | `(path) => Promise<void>` | Open the diagram file at a path the person pasted into the welcome modal's JSON box, where it is: the box then offers **Open file** in place of Insert diagram. Reject with the reason when it can't be opened; the modal shows it. The host does the opening (the example app has its server link the file, as it does for **Link a file on disk…**, with no dialog in between, so edits save back to it and nothing is copied); the editor only calls back. Both editors take it. |
| `onSaveFileAs` | `() => void` | Offer **Save as…** in the file menu, and on `⇧⌘S`. The host does the picking and writing (the example app has its dev server show the system's save dialog, writes the file there and keeps editing it there, as if it had been opened from there); the editor only calls back. Both editors take it. |
| `hostHistory` | `HostHistory` | Leave the undo history to the host: the toolbar's Undo and Redo, and `⌘Z`, `⇧⌘Z` and `⌘Y`, call its `undo` and `redo` instead of stepping the editor's own, and the host's next `value` shows the result. For a host whose file already has an undo (the VS Code extension: the text's), so there is one history, not two. The buttons stay enabled unless `canUndo` / `canRedo` is `false`; the handle's `undo` and `redo` still step the editor's own. Both editors take it. |
| `onNavigateFile` | `(ref) => void` | Fired when a node url with the `file:` prefix (e.g. `file:Order flow`) has its ↗ clicked — resolve by id, then name, and switch documents. |
| `onSelectionChange` | `(sel) => void` | The canvas selection in **document terms** — ids bucketed by template section (`{ nodes, edges, zones }` here; `{ participants, messages, activations, fragments, notes }` on the sequence editor), so a host can mirror it, e.g. highlight the matching entries of a live JSON view (the example app does exactly this). Fires on mount too, so a host that remounts per file never keeps a stale selection. |
| `onTaskDoneChange` | `(nodeId, state, detail) => void` | A task changed state. `state` is `"done"` or `"notDone"` unless the document or the task names its own states; `detail` is `{ previous, done, states, node }`. Fires once per task, whatever changed it: the corner check, the inspector, undo, an AI reply, the `ref`, or a new `value`. See [Task states and events](#task-states-and-events). |
| `onDocumentChange` | `(diff: TemplateDiff, template) => void` | `onChange`, itemised: the nodes, edges and zones an edit added, removed or changed, and which of their fields (positions included). Fires for edits made in the editor or through the `ref`, not for a new `value`. |
| `onNodesMove` | `(moves: NodeMove[], template) => void` | Nodes were moved. Fires **once per finished move** with every node it moved: when a drag is let go (never during it), and for an arrow-key nudge, Align, Distribute, Tidy or an undo. Each entry is `{ nodeId, from, to }`, where `from` and `to` are the document's `{ x, y, parentId }`, so a card carried inside a dragged frame isn't listed; the frame is. Not fired for a new `value`. `nodeMoves(before, after)` in the contract gives the same list for any two versions. |
| `onNodeClick` / `onNodeDoubleClick` / `onEdgeClick` | `(id, event) => void` | A node or a connection was clicked, by its document id. A double-click still opens the box as well. |
| `onBeforeChange` | `(next, previous) => false \| string \| DiagramTemplate \| void` | Asked before an edit lands. `false` refuses it (a string words the notice), a document is committed in its place, anything else lets it through. See [Host hooks](#host-hooks-rules-menus-marks-and-fields). |
| `isValidConnection` | `({ source, target }, template) => boolean` | Whether a connection being drawn may be made, by the document ids of its ends. Asked for that gesture only; `onBeforeChange` sees every way a connection can arrive. |
| `onNodesAdd` / `onNodesDelete` | `(nodes, template) => void` | Nodes were added or removed. One call per edit; an undo that brings nodes back reports them as added. Not fired for a new `value`. |
| `onEdgesAdd` / `onEdgesDelete` | `(edges, template) => void` | Connections were added or removed, including those a deleted node took with it. One call per edit. |
| `onNodeHover` | `(nodeId \| null) => void` | The pointer is on a node, or left it. |
| `onViewportChange` | `(viewport) => void` | The view was panned or zoomed. Fires when the gesture ends. |
| `onError` | `(message) => void` | A save, an export, an import, opening a file or an AI request failed; the message is the one the editor showed. |
| `contextMenuItems` | `(target) => StudioMenuItem[]` | Rows to add to the right-click menu. `target` is `{ kind, selection, template }`. |
| `nodeDecorations` | `Record<nodeId, NodeDecoration>` | A badge and a ring on nodes that are the host's, not the document's: `{ badge, ring, title, className }`. Never saved, exported or undone. |
| `dataFields` | `StudioDataField[]` | Fields of the host's own in the node inspector, each editing one key of `node.data`. |
| `onPinsChange` | `(pins: Pin[]) => void` | The **pins** — a field (`{ nodeId, fieldId }`) or a whole table (`{ nodeId }`) — mirrored like the two above: fires on mount (empty) and on every change. View state — never in the document; a pin is dropped when its node leaves the document. See **Fields beyond the rows** below. |
| `onCoverageChange` | `(keys: FieldRef[]) => void` | The keys the **Key coverage** panel is scoring, mirrored like the pins. View state; pruned when a key's table leaves the document. |
| `onKeyUsageChange` | `(names: string[]) => void` | The field names the **Key usage** panel has picked, lowercased, mirrored like the pins. View state; a name no table carries is kept and scores nothing. |
| `onFocusChange` / `onActivePathsChange` | `(ids: string[]) => void` | The two pieces of **view state** the editor keeps outside the document, mirrored to the host: the drill-in stack (root first, `[]` at the top) and the ids of the lit paths. Both fire on mount and on every change, keyed by content, so a host can render its own breadcrumbs or path list. Neither is content — a drill never enters undo or `onChange`. |
| `ref` | `Ref<StudioHandle>` | **The document:** `getTemplate()`, `update(docOrFn, { fit? })` — one undo step, validated against the registry, reported through `onChange`, returning `{ template, issues }` — `undo()`, `redo()`, `canUndo()`, `canRedo()`, `getSelection()`, `select({ nodes, edges, zones })` and `fitView(nodeIds?)`; see [Editing the document from code](#editing-the-document-from-code). **The view:** imperative access to the same view state: `getFocus()`, `drillTo(stack)`, `navigateTo(nodeId)`, `getView()`, `setView("diagram" | "hierarchy")`, `getHierarchyShowAll()`, `setHierarchyShowAll(on)`, `getLegendShown()`, `setLegendShown(shown)`, `getLegendFolded()`, `setLegendFolded(sections)`, `getActivePaths()`, `setActivePaths(ids)`, `clearHighlights()` (back to the plain diagram — everything the Highlighting strip lists goes; `false` when nothing was highlighted). `drillTo` fits the view to the new level; the deepest id the document knows names the level and its real ancestry becomes the stack; `navigateTo` drills to whichever level shows a node, then selects and centres it. Fields: `getPins()`, `setPins(refs)` (a pin is `{ nodeId, fieldId? }` — a whole table when `fieldId` is absent), `navigateToField(ref)` (drill, select, mark the row), `openFieldGrid(nodeId, fieldId?)`, for the coverage panel `getCoverageKeys()`, `setCoverageKeys(refs)`, `openCoverage()`, and for the key-usage panel `getUsageKeys()`, `setUsageKeys(names)` (names are lowercased and deduped), `openKeyUsage()`. The slot context (`toolbarExtras` / `inspectorExtras`) carries the same reads and writes as `focus`, `drillTo`, `activePaths`, `setActivePaths`, `pins`, `setPins`, `coverageKeys`, `setCoverageKeys`, `usageKeys`, `setUsageKeys`. |
| `toolbarExtras` / `inspectorExtras` | `ReactNode \| (ctx) => ReactNode` | Slots for your own controls. |

### In a host product

Embedded in another product, the editor is one panel of someone else's page: the host has its
own light and dark, its own colours, its own Save, and its own idea of what a reader may do.
Four props and three methods cover that. `example/src/embed.jsx` (`/embed.html` under
`npm run dev`) is all of it in one file.

```jsx
<ArchitectureStudio
  ref={studio}
  value={doc}
  onChange={setDoc}
  onSave={persist}
  colorScheme={hostMode}                               // "light" | "dark" | "system"
  theme={{ light: { accent: "#0f62fe" }, dark: { accent: "#78a9ff" } }}
  controls={{ import: false, export: false, save: false, brand: false }}
/>
<button onClick={() => studio.current.exportAs("png")}>Export</button>
<button onClick={() => studio.current.save()}>Save</button>
```

**The host's mode.** `colorScheme` is the host's own light or dark. The editor never looks at
the operating system's setting unless it is told `"system"`, so a product with its own switch is
followed exactly, and a reader whose laptop is in dark mode doesn't get a dark panel in a light
page. With a scheme, the look is complete — `LIGHT_THEME` or `DARK_THEME`, the image exports
with it — and `theme` is laid over that. Without one, nothing changes from before: the
stylesheet's dark look, with whatever `theme` overrides.

**The host's colours.** `theme` is every colour the editor draws with, as one plain object:
backgrounds (`bg`, `surface`, `surface2`), text (`text`, `textDim`), lines (`border`, and the six
`edgeColors` a connection can wear), nodes (`nodeAccents`, by kind) and the rest
([Colour tokens](#colour-tokens)). Every token is optional; what a theme leaves out comes from
the scheme's preset. Pass one theme and it applies in both schemes, or `{ light, dark }` and
each half applies in its own. Because a theme is data, a host can keep one in its settings and
read it with `parseTheme`, which keeps only theme tokens whose values are what the token takes
(a CSS colour, a length, a font stack) and lists what it left out. A colour is a hex of any
length, `rgb()`, `hsl()`, `oklch()` and the like, a named colour, or a `var()` of the host's own
with a colour for its fallback; a word that isn't a colour, a bracket left open or a `url()` is
refused. The picture exports draw with the same colours: each is worked out to `#rrggbb`
first (`themeColorToHex`), so `#fff` and `rgb(255 255 255)` export exactly as `#ffffff` does. A
`var()` the page doesn't define at its root means nothing in a file, and that token exports as
the preset's.

```js
import { parseTheme, themeJsonSchema } from "@mosphere/better-diagrams";

const { theme, issues } = parseTheme(settings.diagramColours);   // JSON text, or the object
// issues: [{ path: "light.accent", message: "not a CSS colour" }]
themeJsonSchema();                                                 // for the settings file's editor
```

**The host's buttons.** The editor's buttons take the theme's `font` and `accent` like
everything else, and five tokens are the controls' own: `buttonBg`, `buttonText` and
`buttonBorder`, for a host whose own buttons are filled or outlined rather than ghosts, and
`controlRadius` and `controlHeight`, the corner and the height every control shares (`radius`
is the corner of cards and panels, not of buttons). For
anything past that, every button is `.as-btn` (`--primary`, `--on`, `--danger`) under
`.as-root`, and a host's stylesheet can restyle them.

**The controls a host shows.** `controls` switches the editor's own controls off by name:
`toolbar`, `brand` (the mark, or the file selector), `ai`, `tools`, `insert`, `arrange`, `view`,
`hierarchy` (the Hierarchy and Show all buttons; off, the reader can't switch views or leave the
hierarchy by double-clicking, though the host still can), `hotspots` (the Hotspots button), `paths`, `analyses`, `scenario`, `history` (Undo and Redo), `checks`, `search`, `zoom`, `export`,
`import`, `timeline`, `compare`, `save`, `inspector`, `contextMenu`, `canvasControls` (the
zoom buttons on the canvas) and `hints` (the line of gesture hints under the canvas, and `?`
for the shortcuts sheet, which View → Keyboard shortcuts still opens). Everything is on unless it is named `false`, so a control added
later appears without being asked for; `controls={false}` is the canvas alone, apart from the
minimap and the legend, which have props of their own (`minimap`, `legend`). What a control
did stays reachable from the keyboard and the `ref` — hiding the Undo buttons leaves `⌘Z`,
hiding Save leaves `⌘S` — with these exceptions, because a host that hides them means the
capability: `export: false` also switches off `⇧⌘E`; `import: false` also refuses a file
dropped on the canvas and doesn't open the welcome modal; `ai: false` never opens the AI panel,
so a failed save or export says so in the error bar; `search: false` leaves `⌘K` to the host
page; and `contextMenu: false` leaves a right-click on a box, a line or a table's row to the
browser (on the empty canvas a right-drag still pans). `export: false` is no files at all: the
fields grid's and the analysis panels' CSV and Markdown downloads go with the Export menu.
Copy and paste are editing, not export and import: a selection still copies as JSON, and
diagram JSON on the clipboard still pastes. `readOnly` is a different question: it says the
document can't be edited; `controls` says what this host offers in an editor that still edits.

**The host's own buttons.** With a control hidden, its action is on the `ref`:

| Method | Does |
|---|---|
| `exportAs(format, { download? })` | Runs an exporter by its key (`"png"`, `"svg"`, `"pdf"`, `"template"`…) on what the screen shows, as its Export menu row does. Downloads by default; `{ download: false }` resolves the file instead — a blob and a filename — for a host that uploads it. |
| `importFile(file)` | Reads a file in, as **Import ▸ Open file…** does with one picked there, asking before it replaces a diagram. |
| `save()` | Calls `onSave` with the document, as the Save button and `⌘S` do. Resolves `true` once `onSave` has taken it, `false` when it rejected (which is shown) or there is no `onSave`. |

All three act on the document as it stands, so `update()` followed at once by `save()` or
`exportAs()` carries that edit. `SequenceStudio` takes `colorScheme`, `theme` and `controls`
the same way (the controls it has), and its `ref` has the same three methods.

Between `controls` and the `ref` a host chooses how much of the editor is its own: every
control, a few, or none with the host's own buttons round a bare canvas.

### Marketing mode

```jsx
<ArchitectureStudio value={template} mode="marketing" />
```

The default, **technical**, is the dense, exact rendering: every kind eyebrow, column type and
technology label on screen, 8px corners, flat surfaces. **Marketing** dresses the *same document*
for a slide, a pitch deck or a landing page. Nothing in the document, the registry, the tools, the
exports or the keyboard changes — only the stylesheet's reading of it:

- **Bigger, rounder, softer.** Icon glyphs go from 17px to 22px in a 36px chip, titles and
  labels step up a size and switch to the UI sans, corners are 12px, and every card gets a quiet
  gradient derived from its kind's accent — so a database warms differently from a queue, and a
  node's own `color` or a host's custom kind gets a gradient of its own for free — under a soft
  accent-tinted shadow. Silhouette shapes (person, cylinder, pipe) get the same gradient as an
  SVG def.
- **Redundant labels tucked away.** A card's kind eyebrow when the icon has already said it (a
  status or a drill badge keeps the row), a column's type and required mark, an edge's
  technology sub-label, a sequence message's tech. They are all still in the document, the
  inspector, and every document export — only the picture stops printing them.
- **More air.** Every layout the editor performs spreads ranks and rank-mates wider — Tidy,
  the AI layout, and a never-placed document arriving by paste, Import, `value`, or as a compare
  baseline (`modeLayoutOptions` exposes the gaps if you run `autoLayout` yourself).

It composes with `theme`: `mode="marketing" theme={LIGHT_THEME}` is the light marketing look, and
the two schemes are *not* the same card at two brightnesses. Over the dark canvas a card is
already the bright object in the frame and its own glow does the lifting; on a white page nothing
is brighter than the paper, so the card earns its edge instead — more of its kind's hue, a firmer
border, a shadow you can actually see, and an icon chip that **inverts**: a pale tile carrying a
near-saturated glyph, rather than a pool of the kind's colour that would only wash an
already-tinted card twice. The stylesheet does this with `light-dark()`, which reads the
`colorScheme` token — `LIGHT_THEME` sets it; a partial theme that omits it is read as dark, exactly
as the browser already reads it for its own widgets. The root declares it as a literal
`color-scheme` too (from `data-color-scheme`), which is what `light-dark()` reads once a build has
compiled it for older browsers, as Vite's does; a host page needn't declare one of its own.

The root element carries `as-root--marketing`, `data-mode` and `data-color-scheme`, so a host
stylesheet can reach in; technical adds no class at all, so existing host CSS keeps matching
exactly what it matched before. Cards that are set to wrap keep their technical font sizes and chip width, because the stored
height was measured with those, and a sequence participant's name stops one step short of a card
title's for the same reason — its header is a fixed lane box.

#### Without gradients

```jsx
<ArchitectureStudio value={template} mode="marketing" gradients={false} />
```

Marketing has one setting of its own. `gradients={false}` keeps everything above — the bigger
type and chips, the 12px corners, the accent-tinted shadows, the wider layout, the tucked-away
labels — and replaces every fade with one flat coat: the card, the icon chip, a silhouette's SVG
def, a collapsed group's chip, a boxed note, a sequence participant header. The coat sits a
quarter of the way from the fade's pale end (`color-mix()` of its two ends at 25/75,
`--as-mk-flat`) rather than at its midpoint: a whole card at the fade's average reads heavier
than a fade that fell away to almost nothing, so the flat card is a wash of its kind's hue on
paper that still reads as paper. Use it for a brand that wants flat colour, or for a consumer
that mangles gradient defs — an SVG pasted into a slide deck or a design tool.

The root adds `as-root--no-gradients` beside `as-root--marketing`. Technical never had a gradient
to switch off, so the prop is inert there and still adds no class.

**Exports follow the mode — and the setting.** PNG, PDF, SVG and the interactive HTML all render
the dress the screen is wearing, gradients, shadows, tucked-away labels and all; with
`gradients={false}` the same files come back with no gradient in them (no `<linearGradient>` in
an SVG, no `createLinearGradient` on the canvas) — see **Exports** below.

### Starting from blank — the welcome modal

A brand-new document (no nodes, edges, or zones; no participants or messages on the sequence
editor) — or a workspace with zero files — greets with a centred, branded modal offering these
ways in:

- **Insert Node Manually** — dismisses the modal to build on the canvas (in an empty workspace
  it first calls `onFileCreate({ name })` so there is a file to land in).
- **Copy Schema & System Prompt** — puts the registry-aware system prompt on the clipboard, so
  an external LLM can author the document.
- **Paste JSON** — a CodeMirror editor with line numbers, folding, and live JSON linting.
  Anything `Import` accepts works here too: a template, a raw React Flow export, fenced LLM
  output, or [another format](#importing-mermaid-bpmn-dbml-and-the-rest) such as Mermaid or SQL, which is not linted as JSON. A name field sets the file's title on insert. Everything the validator repairs
  *silently* gets a **yellow warning** stating the real consequence — never an error, Insert
  always proceeds: unknown keys ("ignored"), unknown enum values (`"kind": "spaceship"` →
  "inserted as \"service\"" — registry-aware, so custom kinds lint clean), dangling references
  (`"target"` to a missing node → "the whole edge will be dropped"), a zone `provider` outside
  its own `providers` list, and dates `normalizeDate` can't read. Near misses get a
  "did you mean". The known-key lists live beside the schema interfaces (`TEMPLATE_KEYS`,
  `NODE_KEYS`, …), where `Record<keyof T, true>` maps make the compiler keep them in sync with
  the types. A paste with no coordinates (every node at the origin) is **auto-laid-out** on
  insert instead of stacking at (0,0); any explicitly placed node disables that.
- **Link a file on disk…** — when the host passes `onLinkFile`: the diagram already exists as a
  file in another folder, and the host opens that file rather than a pasted copy.
- **New file on disk…** — when the host passes `onNewFileOnDisk`: the diagram should be a file
  in another folder that isn't there yet, and the host makes it there and opens it in this
  one's place.
- **A file's path, pasted into the JSON box** — when the host passes `onOpenPath`: one line
  that starts the way a path does (`/`, `~/`, `./`, `../`, a drive letter or `file://`, quoted
  or with its spaces escaped as a shell hands it over) is no broken JSON. The primary button
  reads **Open file**, and the host opens that file where it is, in this one's place. When it
  can't (nothing there, not a diagram), the reason shows under the box.

Escape and a backdrop click behave like the manual CTA — the modal never traps. It reappears
for each new blank file, closes itself the moment the document gains content, and is suppressed
by `readOnly`, `diffBase`, or `welcome={false}`.

The editor is powered by `@codemirror/*` packages, which are declared dependencies but
**externalized** from the bundle (like `@xyflow/react`), so a host that already ships CodeMirror
keeps a single copy of `@codemirror/state`.

### Cloud provider packs

A curated set of components per big cloud ships as first-class node kinds — AWS (`aws-lambda`,
`aws-s3`, `aws-dynamodb`, `aws-bedrock`, …), Azure (`azure-functions`, `azure-app-service`, `azure-cosmos`,
`azure-openai`, …), GCP (`gcp-cloud-run`, `gcp-pubsub`, `gcp-bigquery`, `gcp-vertex-ai`, …) —
each styled in its provider's brand palette with a silhouette by role (databases are cylinders,
queues are pipes) and an icon chosen per service where the role is too coarse: a virtual machine
is a `server`, a serverless container is a `box`, a function is a `bolt`, and a managed
Kubernetes cluster is a `grid`, so Compute Engine, Cloud Run, Cloud Functions and GKE read
apart at a glance, and EC2, Azure VM and Compute Engine read alike across clouds. A box takes its
kind's icon when the file names none; `"icon": "none"` keeps it bare.

Each pack has something for every part of a deployment: compute, containers, storage, databases,
caches, queues, events and streams, workflows, gateways and load balancers, DNS and CDN, networks,
sign-in, secrets, monitoring and models. **Networks and clusters are drawn round what runs in
them**: `aws-vpc-frame`, `aws-subnet-frame`, `aws-ecs-frame`, `aws-eks-frame`, `azure-vnet-frame`,
`azure-subnet-frame`, `azure-aks-frame`, `azure-container-apps-frame`, `gcp-vpc-frame`,
`gcp-subnet-frame` and `gcp-gke-frame` are containers like `group`. Drop the plain kind, right-click
it and pick **Open in place** to turn it into its frame.
[`architecture/aws-network`](templates/examples/architecture/aws-network.json) has a network, two
subnets and a cluster.

- **Always valid data**: cloud kinds are registered built-ins, so pasting, validation, and the
  schema lint accept them in any document. Relevance only shapes the UI.
- **Relevance-aware kind picker**: the node inspector's type dropdown lists core kinds, then
  the clouds the document actually references — via zone/node/edge `providers`, or simply by
  **using any of that cloud's kinds** (one `aws-lambda` node makes the whole AWS pack
  first-class). Every other cloud's components sit in a grayed, darkened **Other clouds**
  section at the bottom, still selectable.
- **Adaptive prompts**: both copy surfaces ask which clouds — and which of their services —
  the schema should teach, and copy exactly that. The welcome modal grows an AWS/Azure/GCP
  multi-select under the title; ticking a cloud reveals its resource checklist (with
  **All / In this diagram / None** presets), and **Copy Schema & System Prompt** appends only
  the ticked components' sections after the base prompt. The AI panel's own prompt adapts
  automatically to the providers the document references.
- **No cloud by default**: nothing selected ⇒ the base prompt — no cloud ids in the kind enum,
  no component sections, and no provider standing in as the zone example (the skeleton shows
  the `providers` enum instead). That is the correct output when the user hasn't said which
  cloud they are on yet; they name it in their own prompt. The same rule runs deeper: a zone
  saved with no provider resolves to `onprem`, not to a cloud, so silence can't quietly make a
  document "reference" a cloud nobody chose.
- Registry extensions treat cloud kinds like any builtin: override with a partial def, remove
  with `null`. An extension kind tagged `provider: "aws"` is offered and advertised exactly
  when AWS is.

```jsx
// Copying the schema from an OPEN document: ask first, seeded with the
// document's own clouds. `templatePromptContext` derives everything the
// dialog needs from the doc + registry.
import { SchemaCopyModal, readsAsPlan, templatePromptContext } from "@mosphere/better-diagrams";

const ctx = templatePromptContext(doc, registry);
<SchemaCopyModal
  clouds={ctx.cloudOptions}
  resources={ctx.cloudResources}
  initialClouds={ctx.referencedClouds}   // ticked at open
  usedResources={ctx.usedResources}      // the "In this diagram" preset
  buildPrompt={(scope, { geometry }) =>
    ctx.promptForClouds(scope.clouds, { components: scope.components, geometry })
  }
  // Optional: an Architecture / Task flow choice, whatever the document holds.
  // Task flow hides the clouds and copies this; `initialFocus` picks the start.
  buildTaskPrompt={({ geometry }) => ctx.promptForClouds([], { geometry, focus: "tasks" })}
  initialFocus={readsAsPlan(doc) ? "tasks" : "architecture"}
  onClose={() => setOpen(false)}
/>
```

## Editing the document from code

A diagram is a plain JSON document (`DiagramTemplate`), and everything that edits it — the
canvas, an AI reply, an import — goes through the same validation. Code that edits it has three
tools, all in the dependency-free `contract` entry, so they run in a browser, a server or a test.

**Edit helpers.** Pure functions that return a new document and keep every reference consistent,
by the same rules the editor's gestures follow:

```ts
import { addNode, addEdge, updateNode, renameNode, removeNodes } from "@mosphere/better-diagrams/contract";

let doc = addNode(template, { label: "Redis Cache", kind: "database" }); // id "redis-cache", placed beside its siblings
doc = addEdge(doc, { source: "api", target: "redis-cache", label: "reads" });
doc = updateNode(doc, "redis-cache", { tags: ["cache"], url: undefined }); // undefined clears a key
doc = renameNode(doc, "api", "orders-api"); // edges, children, paths, lineage, analyses and per-view layout follow
doc = removeNodes(doc, ["legacy"]);         // with everything nested inside, and the edges touching any of it
```

There are the same for edges and zones (`updateEdge`, `removeEdges`, `addZone`, `updateZone`,
`removeZones`), `removeElements` for a mixed selection, and `uniqueId` for picking an id first. A
reference to an id the document doesn't have, an id already in use, or a parent that would contain
itself is refused with an `Error` — nothing is repaired behind your back. Removing a zone keeps its
members and clears their `zoneId`; removing an edge also removes an arrow-end dot it leaves with no
line, as Delete does.

**A validation report.** `validateTemplate` repairs rather than rejects, which is right for
rendering and wrong for a program that wants to know its edit lost something. `validateTemplateReport`
runs the same validation and lists every repair, each with a JSON Pointer into the input:

```ts
const { template, issues } = validateTemplateReport(json, registryValidateOptions(registry));
// [{ code: "missing-reference", path: "/edges/4",
//    message: 'The edge\'s target "paymnts" names no node, so the edge was left out.' }]
```

The codes are `dropped`, `duplicate-id`, `unknown-key`, `unknown-value`, `missing-reference`,
`parent-cycle`, `invalid-date` and `not-applicable` (`VALIDATION_ISSUE_CODES`). Defaults filled in
or stripped are not issues.

**A JSON Schema.** `diagramJsonSchema()` is the document as JSON Schema (draft 2020-12), built from
the same vocabularies and key lists validation uses and tested against them — closed enums, no
unknown keys, so a value the schema rejects is one validation would repair or drop. The package
ships it with the built-in vocabulary as `@mosphere/better-diagrams/schema.json`; point a file's
`$schema` at it (validation keeps the key) for autocompletion while hand-editing:

```json
{ "$schema": "./node_modules/@mosphere/better-diagrams/schema.json", "version": 1, "nodes": [], "edges": [] }
```

Custom kinds, icons and providers are accepted once passed in, exactly as validation takes them:
`diagramJsonSchema(registryValidateOptions(createRegistry(myExtensions)))`.

**In the editor.** The `ref` handle applies an edit as one undo step — validated against the
editor's registry, redrawn, reported through `onChange` — and hands back what validation repaired:

```tsx
const studio = useRef<StudioHandle>(null);

const { issues } = studio.current!.update((doc) => addNode(doc, { id: "cache", label: "Cache", kind: "database" }));
studio.current!.select({ nodes: ["cache"] });
studio.current!.undo(); // takes the whole edit back
```

The handle also reads and moves one task's state (`getTaskState(id)`, `setTaskState(id, state)`;
see [Task states and events](#task-states-and-events)) and the canvas view (`getViewport()`,
`setViewport({ x, y, zoom }, { duration? })`, for a host that keeps where each reader was looking).

A controlled host gets the same undo behaviour from `value`: a new document within the same
`activeFileId` is one undo step. The sequence editor has the same handle (`SequenceStudioHandle`:
`getTemplate`, `update`, `undo`, `redo`, `canUndo`, `canRedo`), and `removeMessages`,
`moveMessage` and `moveParticipant` are its edit helpers.

## The schema is the contract

`contract/schema.ts` is the single source of truth for the vocabulary, the validator, **and the
LLM system prompt** — the prompt is generated from the same constants the validator checks
against, so they cannot drift apart.

```ts
import { buildSystemPrompt, validateTemplate, parseLlmTemplate } from "@mosphere/better-diagrams";
```

`buildDiagramPrompt({ type, clouds, methods, kinds, geometry })` is the same prompt in one call for any
diagram (`"architecture"`, `"tasks"`, `"sequence"`), with the components of the clouds and methods named:
what the editor's Copy schema gives, without React. From a shell, `npx @mosphere/better-diagrams prompt`.

`validateTemplate` never throws on recoverable input — an unknown kind becomes `service`, a
duplicate id gets suffixed, an edge to a missing node is dropped, and **parent cycles are broken**
so every consumer can assume the parent graph is a forest. It throws only when there is no
`nodes` array at all.

"Repair rather than reject" is meant literally, and the awkward cases are the ones that matter:
a numeric `"id": 1` is coerced, not dropped (dropping the node would take its edges and its
children's parent links with it); a duplicate id is suffixed without ever *stealing* an id a
later element already claimed; `"providers": "aws"` is repaired into a one-element list rather
than discarded, because discarding it INVERTS the meaning and makes an AWS-only node visible
everywhere. Two things are refused outright, because keeping them would be worse than losing
them: a `url` whose scheme executes when clicked (`javascript:`, `data:` — only `http(s):`,
`mailto:`, `tel:`, `ftp:`, relative links and the internal `file:` form survive), and a date
that isn't one. Rows are never truncated: a load/save round-trip that quietly deleted a real
table's columns would be data loss with no error and no undo.

`parseLlmTemplateReport` (and `parseLlmSequenceReport`) return the healer's notes alongside the
document. One a caller must not swallow is `truncated`: a reply cut off by `max_tokens`
parses cleanly once its brackets are closed, so the elements that never arrived are
indistinguishable from elements the model chose to delete — and a refine merges that as a
deletion. The editor says so rather than applying it silently. The other is `issues`: what
validation dropped or changed in what did arrive, as `validateTemplateReport` lists it for an
architecture diagram and `validateSequenceReport` for a sequence.

```ts
const system = buildSystemPrompt({ kinds: ["vault"] });
const { template, issues, truncated } = parseLlmTemplateReport(reply, { knownKinds: ["vault"] });
// issues: [{ code: "missing-reference", path: "/edges/4", message: "The edge's target … names no node, …" }]
```

Kinds, icons and providers of your own go to both calls: a kind only the prompt was given is read
back as a `service`, and `issues` says so.

To write a repaired document back to its file, pass it through `keepUnplaced(template, raw)`.
Validation stands a box without a position at `0,0`; this leaves it without one, so whatever
arranges the file next places it rather than taking it for part of the picture.

The export surface is curated. Everything importable from the root entry or
`@mosphere/better-diagrams/contract` — the components, schema types, validators, migrations,
prompts, adapters, layout, lint, diff, clipboard, and timeline — is a deliberate API we intend
to keep stable. Layout maths, pixel constants, and id plumbing are intentionally unexported;
if you need one of them, open an issue rather than vendoring the source.

Text notes render **boxed by default** — a subtle outline and background, on screen and in image
exports. Set `plain: true` (or untick **Outline** in the inspector) for bare text. Like every
default, it is stored only when it differs, so pre-existing documents round-trip byte-identical.
A note's `description` renders as a dim sub-line under its sentence (canvas and image exports
alike, every line of it), sized against the note's own `fontSize`; the sentence itself is the
`label`. Double-clicking the note edits both — the sentence, and under it the description (the
caret goes to whichever you double-clicked; Tab moves between them, Escape puts both back) — as
one undo step, and a box the text then runs past grows to hold it. The inspector edits the
description too.

Every node and edge may carry a **`data` bag** — `data?: Record<string, unknown>` — for whatever
the host knows that the diagram doesn't: the record a node was generated from, an external id,
a foreign key's delete rule, the metadata a custom inspector shows. It is the one lenient field
on an otherwise strict element: any plain object is kept as-is (a shallow copy) and round-trips
untouched through validation, the canvas, the clipboard and every exporter, the way `meta` does
for the document; an array, a string or an empty object is dropped so the key is present exactly
when it carries something. Nothing in the editor reads it unless the document asks it to: its
[style rules](#style-rules-a-documents-own-look) style by it, and its `settings.dataFields` put
inputs for it in the inspector. `DiagramNodeData.data` /
`DiagramEdgeData.data` carry it on the React Flow side, so a custom node component can show it.

### Paths: named flows the reader can light up

A document may name **paths** — ordered walks through the diagram, each with a title — and the
toolbar's **Paths** menu lists them. Tick one and every node and arrow on it glows in that
path's colour; tick several and each keeps its own colour, with a key in the corner legend. The
nodes wear a still halo; the arrows of **one** lit path move — a bright spot travels the walk
from its first hop to its last while each arrow's dashes run the way the walk takes it, against
the arrowhead when the flow goes back up an edge. The path that moves is the route singled out
in the paths panel, else the shortest one lit; every other lit path keeps a still halo and a
still dash pattern. Which paths are lit is view state, like the tag filter: it never enters the
document.

#### What is highlighted, and the way out

A lit path is one of a dozen things that make some boxes stand out and the rest step back: the
routes between two pins, a shown or followed reference, key coverage, key usage, a
neighbourhood, an impact, a lineage trace, one domain of the model structure, the critical path,
one person's focus, a task filter, a tag filter. Each has its own way in, so the editor says
what is on in one place. While any of them is, a **Highlighting** strip sits above the canvas
with a chip per thing — *Path: Checkout* in the path's colour, *Paths between Users and
Products*, *References to Users · id*, *Marked: Orders · user_id and Users · id* for a followed
reference, *Focus: Ada*, *Tag: pii* — each with an **×** that turns that one off, and a **Clear**
button that turns them all off. It is the same strip in the web app, the VS Code extension and an
embedded `<ArchitectureStudio>`; `legend={false}` does not hide it, because a lit canvas with
neither is a canvas nobody can explain.

`Esc` gets to the same place: after the panels are closed and the selection dropped, one more
press clears whatever the strip still lists. A panel's chip closes its panel (the pins of a path
search stay in their own strip, and *Show paths* brings the routes back). Only what stays on is
listed — a row hovered in a panel lights the canvas while the pointer is there and needs no way
out. From code, `clearHighlights()` on the ref does what Clear does, and `highlightBar={false}`
leaves the labelling to the host.

```json
{
  "paths": [
    { "id": "checkout", "title": "Checkout charge", "steps": ["cdn", "api", "pay"] },
    { "id": "jobs", "title": "Background job", "steps": ["api", "z6", "q", "z7", "wrk"], "color": "violet" }
  ]
}
```

`steps` is one ordered list of ids. Node ids are the normal currency: the edge between two
consecutive nodes is inferred when exactly one joins them (and walked backwards when it points
the other way). Put an edge id between two nodes only when several edges join them; an edge
named on its own brings its endpoints with it. `color` is optional and comes from the edge
palette — unset paths take the next colour in a fixed cycle, by their position among *all* the
document's paths, so lighting a second path never recolours the first. `resolvePath(doc, path)`
exposes the expanded walk. A step naming nothing in the document is dropped on validation, and
so is a path left with no steps; deleting a node removes it from every path it was on.

The glow is themed: `LIGHT_THEME` ships a tighter, denser halo (`glowAlpha`, `glowBlur`) than the
dark default, because a glow on white has nothing to bloom into, and the hue itself follows the
theme's `edgeColors`. Under `prefers-reduced-motion` the halo stays and nothing travels. The
**Interactive HTML** export carries the paths too: its ⋯ menu lists them, lighting one adds the
same glow and dash flow to the exported SVG, with a key docked in the window's top-right corner.

### Finding paths: graph search

`paths.ts` resolves a walk someone has written down; `contract/graph.ts` **finds** one. Every
search reads the structural slice a `DiagramTemplate` already satisfies (`{ nodes, edges }`), so a
scoped view document serves too, and returns `GraphWalk`s — `{ nodes, edges }` interleaved, so
`nodes[i]` is joined to `nodes[i + 1]` by `edges[i]`.

```ts
import {
  shortestPath, shortestPaths, allSimplePaths, neighbourhood, walkToPath,
} from "@mosphere/better-diagrams/contract";

shortestPath(doc, "cdn", "db");                       // fewest hops (BFS), or null
shortestPaths(doc, "cdn", "db", 3);                   // the 3 best simple routes (Yen's), shortest first
allSimplePaths(doc, "cdn", "db", { maxDepth: 5, limit: 50 });
neighbourhood(doc, "orders", 2);                      // { nodes: Map<id, hops>, edges } within two hops
neighbourhood(doc, ["orders", "users"], 1, { undirected: true });

// Light a found route: make it a document path, then tick it.
const walk = shortestPath(doc, "cdn", "db")!;
const path = walkToPath(doc, walk, { id: "cdn-to-db", title: "CDN → DB", color: "rose" });
setTemplate({ ...doc, paths: [...(doc.paths ?? []), path] });
studioRef.current?.setActivePaths([path.id]);
```

Direction is honoured by default — an edge is walked source → target, except one whose
`direction` is `both` or `none`, which reads as a two-way link; `{ undirected: true }` ignores
arrows. `edgeFilter` and `nodeFilter` narrow the graph (the endpoints of a search are always
allowed). Parallel edges are distinct routes; self-loops are never walked. Ties break by document
order, so a result is stable across runs. `walkToPath` writes the shortest `steps` that
`resolvePath` expands back to exactly that walk — an edge id only where the pair is joined by
more than one.

#### Between fields

The same searches run **field to field**: a route leaves the first table through an edge anchored
at the pinned field (`startField`/`endField`, or the dialect's own record of the field when the
row isn't drawn — `edgeFieldIds` in `contract/fields.ts` is the one definition of "anchored") and
arrives on an edge anchored at the other.

```ts
import { fieldPaths, between, reachableFrom } from "@mosphere/better-diagrams/contract";

fieldPaths(doc, { nodeId: "contact", fieldId: "AccountId" }, { nodeId: "account", fieldId: "Id" }, { undirected: true });
// → { walks, constrained: { from, to }, truncated }     k = 10 routes, maxDepth = 10
between(doc, a, b, { undirected: true });
// → { onRoutes, corridor, routes, truncated }           two tiers, see below
reachableFrom(doc, [a, b, c]);
// → { nodes: Map<id, hops>, edges, constrained }        linear, no bound needed
```

`keyFrequency(doc, a, b)` shares one bounded enumeration with `between` and says, per key (a
referencing field, see `keyFields`), how many of the routes travel it — the "keys most routes use"
list. `keyCoverage(doc, keys, { scope })`, `marginalGains(doc, chosen)` and
`minimalKeyCover(doc, { scope, budgetMs, exactUpTo })` in `contract/coverage.ts` are what the
coverage panel draws: what a set of keys reaches, what each other key would add, and the fewest
keys that reach everything (`optimal` only when the exact pass finished).

Every result says when it was **cut short** (`truncated`) and whether an end was **held to its
field** (`constrained`) or fell back to the table because the field anchors nothing on this
document. `between` answers "which tables sit between these two fields" in two tiers, because
enumerating simple routes is exponential: `onRoutes` is exact under the bounds (on at least one
enumerated simple route — `maxDepth` 8, 20 000 expansions, 300 ms, an injectable clock), and
`corridor` is the cheap superset (within `maxDepth` of both ends by shortest distance, two
breadth-first searches) the panel can always show. A field that is two tables away in both
directions but a dead end sits in the corridor and on no route; the panel labels the two.

### Settings: how the whole document is shown

A root-level `settings` object holds rendering preferences that apply document-wide — how the
diagram is *shown*, never what it says. Unlike `meta`, it is strict: only the keys the schema
defines survive validation (the JSON editor lints the rest), and an object left saying nothing
is omitted, so a document that never set one round-trips byte-identical.

```json
{
  "settings": { "groupContents": "hide" }
}
```

`groupContents` decides what groups do with what they contain. `"show"` — the default, never
stored — is the canvas you know: every group is an open frame, or a chip when its own
`collapsed` flag says so. `"hide"` **folds every group that has contents** into a chip, whatever
its own flag says: contents leave the canvas, their edges re-route to the chip, and the stored
frame size survives — the same mechanics as collapsing one group by hand, applied to all of
them at once. An empty frame hides nothing, so it stays open. Image exports and the export crop
follow the fold; the whole-document exports (Template, React Flow) do not, and neither does a
Compare overlay — a diff shows the architecture inside every group.

The toolbar gets a **Fold groups** toggle whenever the document says something here and some
group has contents to fold — a diagram that never set `groupContents` keeps the toolbar it always
had. Pressed means folded; pressing it writes `"show"` (so the switch stays, and there is a way
back), and the flip is a document edit like any other: committed, undoable, emitted through
`onChange`. A **read-only** viewer gets the same toggle as a view-only override — it changes
what they see, never the document, and is dropped the moment editing is re-enabled. Under a fold
each chip loses its own ▸ expand toggle — flipping one group's flag underneath the document's
fold would change nothing on screen — and the groups' own `collapsed` flags are never written,
so unfolding reopens exactly what was open before.

**The fold never eats an edit.** Under `"hide"`, an edit that gives a group contents — a card
dropped into a frame, a selection wrapped in a group with `⌘G` — would fold that group at once
and take the very cards you just placed off the canvas. Instead the document flips to `"show"`
in the same undo entry (the toast says so), and **Fold groups** folds everything again when you
are done. Edits that arrive as whole documents — import, paste, an AI reply — fold as authored.
The setting is opt-in for the model too: the system prompt teaches it, but only for a request
that asks for folded groups or a summary view.

Four more settings sit in the **View** menu of every host (the web app, the npm component, the
VS Code extension), each a document edit like the fold:

- **`nodeLabels`** — `"fit"`, the default and never stored, grows every box to show its whole
  name and opens the layout out round it (see [Names that fit](#names-that-fit)). `"truncate"`
  (**View → Fit boxes to names**, off) keeps every box the size it was given, and a long name
  ends in "…".
- **`assignees`** — `"show"`, the default and never stored, hangs a task's people under its
  card. `"hide"` (**View → Show assignees**, off) leaves them off the canvas and every picture
  export. A read-only reader's tick is their own view, never written, like the fold's.
- **`threats`** — `"show"`, the default and never stored, marks each box and line that has
  [threats](#threats) with how many are open. `"hide"` (**View → Show threats**, off) leaves the marks
  and the list out of pictures, decks, pages and Markdown; the document, its Checks and the Threats
  panel keep them.
- **`lineage`** — `"hide"`, the default and never stored. `"show"` (**View → Show lineage**) draws the
  document's [column lineage](#data-model-analysis), a dashed line from row to row, on the canvas and in
  every export.
- **`shade`** — off when absent. `{ "by": "data.incidents" }` (**View → Shade by …**) shades the boxes by a
  number they have, with a key, on the canvas and in every export. See
  [Hotspots](#hotspots-what-to-work-on-first).

Another there, **`boundaryView`**, is how the inside of a box shows what is round it: as a map, as
icons and names close in (`"focus"`), or as a card a side (`"summary"`). **`inferBoundary`** (`true`,
off when absent) puts there everything the box is joined to on the level above. See
[Drill-down](#drill-down-c1c4-levels-in-one-document).

### Threats

What can go wrong with a box, or on the way along a line, is a list on it:

```json
{
  "id": "vault",
  "label": "Card vault",
  "kind": "dfd-store",
  "threats": [
    { "type": "information-disclosure", "text": "A copied backup gives away the cards", "severity": "critical",
      "status": "mitigated", "answer": "Only tokens are stored; the key is in the bank's module" },
    { "type": "tampering", "text": "A token is pointed at another card" }
  ]
}
```

`type` is one of STRIDE's six (`spoofing`, `tampering`, `repudiation`, `information-disclosure`,
`denial-of-service`, `elevation-of-privilege`) or a word of your own. `severity` is `low`, `medium`, `high`
or `critical`. A threat with no `status` is **open**; `mitigated` and `accepted` settle it, and `answer` says
how, or why. STRIDE types in a box's `tags`, as older documents have them, read as open threats.

Every picture says how many are open: a red mark on each box and under each line's name, green once all of
them are settled, and a row for each in the legend. A closed box speaks for everything inside it, and a line
that stands for others for theirs too. In the editor, pick a box or a line to add, settle and answer them in
the inspector, and **View → Threats** lists them all, worst first, each a click from where it is. A deck gets
a table of them, an interactive page a panel, a Markdown page a table, and `threats-csv` a spreadsheet. The
checks `threat-open` and `threat-answer` name what is still to be decided.

`threatsOf(element)`, `threatMark(element)`, `listThreats(doc)` and `threatsCsv(doc)` in the contract.

### The key to the notation

The legend explains what a document adds to the picture — its providers, its relationship kinds,
its lit paths, its people. **View → Legend** puts it away and brings it back (on screen only: a
picture exported keeps it; `legendShown` for a host). It opens in a corner with no box under it; where every
corner has one, the diagram is fitted beside it. `settings.legend` adds the part that
explains the picture itself, for a reader who was never told what a cylinder or a dashed line is:

```json
{
  "settings": {
    "legend": {
      "symbols": "show",
      "lineColors": { "amber": "Patient data", "violet": "Notifications" },
      "badges": { "ACL": "Anti-corruption layer" }
    }
  }
}
```

`symbols: "show"` (**View → Symbol key**) leads the legend with two sections. **Elements** lists
every kind of element on the canvas with its own shape, colour and icon — a cylinder for a
database, the figure for an actor — and how many there are. **Lines** says what the lines mean:
each style in use, once there are two to tell apart, and each colour and
[badge](#badges-a-word-in-a-shape-at-a-lines-end) the document has given a meaning. A line's style has a usual meaning (solid synchronous, dashed asynchronous, dotted
optional — the convention the system prompt gives a model); a colour has none until the
document says, so only named colours are listed, and badges likewise. In an editor, click a row's
words to say what it means here; that is `lineStyles`, `lineColors` and `badges`, and the only part of the key anyone writes.
Everything else is derived from what is drawn, so it is never out of date, and it is the
canvas's: drilled into a system, the key lists that level's elements.

The key is in every picture export too (PNG, SVG, PDF, the HTML page), in the legend's own
gutter beside the drawing. It is off unless asked for, on screen and in the document: a team that
draws these every day doesn't need it. A read-only reader's tick is their own view; a host
forces it with `legend="symbols"`; either way the pictures exported from that screen carry it,
the HTML page included (an exporter of the whole document that draws it says `dressed: true`;
a document format never takes the screen's dress); and the system prompt tells a model to switch it on when the
user asks for a legend, and to name every line colour it uses by concern. `symbolKey(drawn,
settings)` is the same derivation for a host's own legend.

## Node text: alignment and wrapping

A node's label is one line, left-aligned and vertically centred, in a box grown to hold it
(below), unless you say otherwise. Four optional fields change that, in the **Text** section of
the inspector or directly in the document:

```jsonc
{ "id": "api", "label": "Payment Reconciliation Worker",
  "textAlign": "center",     // left (default) · center · right
  "textVAlign": "middle",    // top · middle (default) · bottom
  "wrap": true,              // show all the text instead of ellipsising
  "fontSize": 16 }           // default 13
```

**`wrap` shows all of the text and grows the node.** The label wraps across as many lines as it
needs, and on a card the description stops clamping at two lines: it runs the card's full width
under the icon and title, every line of it, with its line breaks kept — the layout a user story
with its acceptance criteria wants, read straight off the canvas without opening anything.
Nothing is ever clipped: `validateTemplate` measures the wrapped text (`wrappedNodeHeight`) and
raises the stored `h` to hold every line and a date chip under them, the same way a table node
already grows to fit its rows. The editor re-fits the box on every edit that changes its lines —
the description, a rename in place, the size, the icon — shrinking it as well as growing it.
Width stays exactly as authored. The measurement lives in `contract/text.ts`, and validation, the
canvas and the PNG/SVG exporters all call it — which is the only reason an export can be trusted
to look like the screen. It errs a line long rather than ever clipping, so a long card can have a
little room under its last line.

**In a shape, the text stays inside the outline.** A pipe, cylinder, person or parallelogram is
measured in the room its outline leaves — the column narrows where the ends round off, the box
grows by the head or the lid. A diamond (a decision, a milestone) sets its text in its middle,
the one band wide enough, in the column that needs the shortest diamond: a line fewer is worth up
to a tenth more height, a long identifier is kept whole for up to a quarter more and broken past
that. Made taller than it needs, a diamond widens the column rather than leaving it empty. A
diamond too small for its text grows **in proportion, about its middle** — `validateTemplate`
scales its `w` and `h` together and moves `x`/`y` so its centre stays put, which keeps it a
decision's shape and the lines into its points straight; an edit fits it both ways, the same way.
Under `nodeLabels: "fit"` (the default) the layout makes room for that growth itself (see [Names
that fit](#names-that-fit)); a document that keeps its sizes can end up with neighbours touching a
grown diamond, and **Arrange → Tidy** makes the room. A host's own shaped kinds are measured in their shape when validation is
given the registry's shapes (`registryValidateOptions`, or `kindShapes`).

A wrapped card reads from the top, like a document, so vertical alignment is set aside while it
wraps (the inspector greys it out) and comes back when it unwraps. A record node is excluded from
vertical alignment too: its rows sit at offsets that field-anchored edges also compute, so moving
them would leave foreign-key lines pointing between columns — and its description stays one line
above its rows, wrapped or not.

Every value above is stored **only when it differs from the default**, so a document written
before these existed round-trips byte-identical.

### Names that fit

"Payment reconcili…" tells a reader nothing. Unless a document says `settings.nodeLabels:
"truncate"`, `validateTemplate` makes every box big enough for its whole name, as its last step
(`contract/fit-labels.ts`), so the canvas, every export, the AI's output and a file opened in
VS Code all agree:

- **A box widens until its name shows on one line** — measured for the bigger of the two looks
  (marketing sets titles at 16px with a 36px icon chip, technical at 13px), so the size holds
  whichever a reader picks, and by `titleWidthBound`, a per-character measure of the type as
  drawn: capitals and wide letters ("WAF", "AWS Lambda") draw up to two-thirds wider than the
  mean character width that spacing uses. A task keeps room for its corner check; a diamond
  widens about its middle.
- **Past a widest width it wraps** (`wrap` is set): a card at 320px (a flowchart step at 240)
  grows down, a diamond past 1.6× its height grows in proportion, about its middle, until the
  column its name is set in holds every word whole — a name its author wrapped is held to that
  too, so no word is ever broken in two. A box with rows (a table, a class) widens to its name up to
  the same 320px and doesn't wrap: its rows start right under the name.
- **The layout opens out round what grew.** Everything wholly right of a grown box moves right
  by as much as the boxes to its left grew, and everything wholly below it moves down the same
  way: every gap the author left stays, and rows and columns stay lined up. Growth in one column
  counts once, in two columns twice. It runs from the innermost level out: a group grows to keep
  holding what it holds (keeping its padding to the pixel, or letting a child grow into empty
  room first), then makes room among its siblings. At the top level, zones stretch over what
  they held and line waypoints move with the boxes. Boxes stacked on one spot — a provider's
  alternates — grow together, so a switch never changes the size. Rows and wrapped lines that
  validation grows a box for make room the same way.
- **Only ever grows, and only what is too small.** A document that fits comes back unchanged —
  validation stays idempotent — and a drag, which changes no size, never moves anything. A
  locked box keeps its size, and a roadmap is left alone: there a bar's width is its dates.

In the editor a card's resize handle stops where its name would be cut off (dragged narrower,
the box would grow straight back and push its neighbours), and renaming a box longer grows it
as you type. Turning **Fit boxes to names** off keeps the sizes boxes have then; turning it back
on is one undoable edit that grows whatever cuts its name off. Tidy follows the setting too:
`fitText` defaults to the document's choice.

## Transparent containers: boxes in boxes

Nesting is `parentId`, and any node can parent any other, to any depth — a `group` renders its
children inline inside its frame, and dropping a node on a group nests it while dragging it out
un-nests it. What a group looks like is now separately controllable, using the same four knobs a
zone has:

```jsonc
{ "id": "ctx", "label": "Bounded context", "kind": "group",
  "fill": false,          // drop the background         (default true)
  "outline": "none",      // solid · dashed (default) · dotted · none
  "color": "#8b5cf6",     // frame ink; the tint derives from it
  "fillColor": "#bae6fd", // optional: a fill of its own instead of the tint
  "opacity": 0.28 }       // fill strength
```

`color` is **not** container-only: on any other kind it overrides that kind's registry accent,
which is what `"color": "#ff0000"` on a service can only mean. The inspector's **Colour** row
sets it on any box — the six colours a line can take, so a cluster's boxes and lines can match,
or any colour in hex, and *Auto* gives back the kind's own. It colours a whole selection at
once, which is the quick way to group boxes by hue. `fill` and `outline` stay frame concepts —
a leaf draws its own silhouette — and the JSON editor's lint says so rather than letting them
vanish on save.

**Backgrounds work the same on a box and a group.** `fillColor` is any node's background — a
card's, a note's, or a frame's fill — and `opacity` (0–1) is how strong it is. It is stored as
`#rrggbb` and read from the same forms a zone colour is (`#rgb`, `#rrggbbaa`, `#rrggbb/NN`), any
alpha going to `opacity`. A `fillColor` without an `opacity` is drawn solid. A group without a
`fillColor` keeps the tint derived from `color`, at `opacity` (default 0.28), exactly as before;
a card without one keeps its kind's faint wash, and an `opacity` on it is dropped with a lint.
On a card the colour is laid over the card's surface, so a faint one tints the card rather than
showing the lines behind it. A style rule's `fill` still wins over it.

```jsonc
{ "id": "api", "label": "API", "kind": "service", "fillColor": "#fde68a", "opacity": 0.4 }
```

In the inspector a box's **Background** and a group's **Fill** are the same field: a swatch
(the platform's own picker), the colour in hex, and an opacity in percent. Hex is what it shows
first — in the studio, the example app and the VS Code extension alike — and the button beside
the swatch switches it to RGB, then HSL. The hex box takes `#rgb`, `#rrggbb` and `#rrggbbaa`
(the last two digits set the opacity), or a pasted `rgb(…)` or `hsl(…)`. Typing only an opacity
on a box that has no background gives it the colour its swatch shows; *Auto* clears it. A box's
**Colour**, a frame's **Colour** and a zone's colour use the same hex field, without the
opacity.

`fill: false` + `outline: "none"` is a **fully invisible grouping frame** — nothing renders on
screen or in exports except its name chip, but it still nests, still accepts drops, still
collapses to a chip, and still drills in. Selecting it restores a visible border so you can tell
you have hold of it. `⌘G` wraps the current selection in a new container and `⌘⇧G` unwraps one,
converting between absolute and parent-relative coordinates in the same pass.

Note the deliberate split: **groups nest, zones don't.** (And only groups can be nested a level
deeper — see below; a zone is a backdrop, not a box with insides.) A zone is a shaped infra *background*
that nodes reference by `zoneId` (so a node can be in one zone and one group at once); zones
resolve overlap by `z`, not by containment. If you want boxes inside boxes, they are groups.

## Drill-down: C1–C4 levels in one document

A node's children (`parentId`) are its next C4 level — any kind can have them, not just
groups. A `group` still renders its children inline inside its frame; a **card of any other
kind keeps its normal look** and its children live behind it, visible only by drilling in.
Double-click any box to open it, empty or not (one with something inside wears a `⊞ n` badge, which
opens it too; a viewer opens a box with something in it or round it). `F2`, `Enter` or a right-click names it. The box becomes an
open frame round its contents, and everything it talks to outside appears round the frame as dashed
**ghost** stand-ins — double-click a ghost to visit the real thing. A ghost wears the colours and the
style rules of what it stands for, answers a tag filter as that does, and is left out where the
provider selection hides it. Breadcrumbs, a
`C2 · Containers`-style level pill, and `Esc` step you back out.

**A level is a boundary map of its box**: the box's own boundary in the middle, and round it everything
that crosses it. What feeds the box stands on the left, what it serves on the
right, and the databases, queues and other technology it runs on below, spaced so that the words on
the lines fit. A line from inside it with other boxes in its way runs straight on behind them and
turns only once it is out of the frame. It is laid out each time from what is there: the frame grows
and shrinks with what is inside it, while you drag, and what stands round it makes way. Something
dragged to a place of its own stays there, and dragged right off its side to another it belongs to
that one; *Tidy* lets it all go again.

**View → Boundary map** shows it three ways, each for a question of its own:

- **Map** (the default): every neighbour a box, with what each line says on it. *How does this relate
  to what is round it?*
- **Compact** (`"focus"` in a document): every neighbour an icon and a name, close to the frame, with what its line says underneath.
  The room goes to the middle. Past a dozen on a side they stand two abreast, and past two dozen the ones with the fewest
  lines fold into one name, *and 13 more*: press it to see them all, and *show fewer* to fold them again. Searching for one of
  them, or adding to a full side, opens it. A page names them when you point at it, and a slide in its notes. *What is in here?*
- **Summary**: one card a side, listing what stands there, and one arrow for all of its lines. Point at a
  name, or at a box inside, to see its own lines, and press the arrow for all of that side's. *What does
  this depend on, and what depends on it?*

It is the document's setting, `settings.boundaryView` (`"focus"` or `"summary"`; the map is never
stored), so every level is seen that way and so is every export: PNG, SVG, PDF, PowerPoint and the web
page, where pointing works too. A read-only reader's choice is their own view, never written. All three
draw one document and edit it alike: the **+** buttons, names, copies, and dragging something to another
side. The places things were dragged to are the map's, kept while you look another way.
`scopedView(template, focusId, { boundaryView })` asks for one by hand.

**Who is on a level.** What has a line to something *inside* the box is always there, and so is what
you add or choose. What is joined only to the box itself, on the level above, is there when the
document says so: **View → Boundary map → Infer from the level above**, `settings.inferBoundary`, off
until you turn it on. With it on, a box drawn on C1 with nothing more said of it opens as a finished
boundary map, and follows C1 as that changes. With it off, the pill's neighbour says **3 not shown** and lists
them: click one to bring it in, or *Show all*. **Hide on this level**, in the inspector and on the
right-click menu, takes one off this level and no other. A reader's tick is their own view, never written.

**The detail is the level's own, and the level above keeps its picture.** Each thing added on a level is
saved in the same document, where it says no more than it needs to:

| You do this inside the box | The document keeps | The level above shows |
| --- | --- | --- |
| Add a part | a node with `parentId` | a count on the box |
| Point an arrow of the level above at a part | `targetPart` (or `sourcePart`) on that edge | the same arrow, words and route |
| Draw more arrows from a neighbour to parts | an edge for each | the arrow it had. With none of its own, one for them all |
| Add a source, an API or a technology | a node with `parentId` and `outside`, and its edge | nothing, until *Show on the level above* |
| Bring in or hide a neighbour | `meta.views[box].shown` | no change |
| Move a neighbour, or put it on another side | `meta.views[box].nodes`, `.sides` | no change |

An arrow on the level above that goes further in says where, under **Further in** in its inspector, and is
edited there like any other: one drawn to a part alone becomes the arrow between the two boxes when you
do, still going on to its part. Deleting the part gives it back to the box. Deleting an arrow deletes it on
both levels, which it says; to clear only this one, hide the neighbour. *Select all* takes what is the
level's own and no neighbours, so clearing out a box leaves it joined on the level above. An arrow drawn
between two neighbours is theirs: it shows on their own level, not in here.

A **+** on the left, the right and the foot of the frame fills that side:

- **Choose existing…** steps out to the level above with this box ringed. Click an element and you are
  back inside, with it connected; `⇧`-click takes several before you press *Done*, and `Esc` goes back.
  The line is an ordinary one: into the box for a source, out of it for the rest, and drawn above too.
- **New source / API / technology** adds something on that side with its arrow drawn, ready to be named,
  on this level alone; *…, no arrow* leaves it standing free. *Show on the level above*, in the
  inspector and on the right-click menu, puts it on the level above, joined to the box.

To make several, press `⇧Enter` instead of `Enter` when you have named one: the next opens below it. A
list pasted into the name makes one for each line. A copy (`⌘C` `⌘V`, or `⌘D`) goes to the same side,
with an arrow if the first had one and free if it hadn't, and pastes onto another box's level too. The
side arrows of something beside the frame add another like it; the one pointing away adds what it leads to.

**The frame is the box.** Click its name or its edge to select it, and the inspector edits the box
itself; double-click the name to rename it. Lines are drawn from it and to it like any other box's, and
one let go in the open beside it ends loose there. A line crossing the frame that stands for one line
is that line: its label, its badges and its style are edited here, and deleting it deletes it. How it
runs on this level is the level's own. One standing for several says so, and is edited where both of
its ends show. Something dragged from beside the frame into it becomes a part of the box, and the
inspector's **Inside / Left / Right / Below** moves it back.

**Which level is which.** The pill counts from the level the *top* canvas shows, which is not
always C1. `meta.level` states it — `"context"`, `"container"`, `"component"` or `"code"` — and
each drill is the next one down: a document that opens on its containers names the inside of
one **C3 · Components**. Absent, the top canvas's own contents decide, by C4's definitions: a
database, a queue, a gateway, a language model or a cloud service is a container, so a canvas
holding one is the container level; a canvas of actors, systems and plain boxes is the context,
as it always was. A plan, a process or a data model has no C4 level, and its levels are numbered
(**Level 2**). **View → Top level** states it by hand once a box has a level inside it, and the
system prompt has a model set it. A level is a box opened, not a frame: a `group` draws what it
holds on the canvas it sits on, so opening one is a closer look at the same level and the pill
doesn't count it. A host's own row-holding kinds (`record: true`) make a data model like the
built-in `table` does. A document that states its level is checked against it — an application
or a data store on a context canvas is a *Checks* finding (`c4-level`); the people and
neighbouring systems a container or component diagram shows are not — and is exported to
C4-PlantUML as the diagram on screen: `System` and `SystemDb` on a context, `Component` on a
component level, and the level drilled into as that level. `topLevel`, `levelAt`,
`levelLabelAt`, `drillDepth` and `setTopLevel` are the same logic for a host.

Levels are **views, never copies**: every derivation comes from `scopedView(template, focusId)`
and every edit inside a level writes straight back to the one document (a child's stored
parent-relative x/y *are* its coordinates in the focused view). Cross-level consistency is
derived rather than maintained — an edge from a grandchild to an outsider automatically appears
on every level between them, rerouted to whatever box represents each end. Deleting a ghost
disconnects it: the lines that bring it here go, and the element stays on its own level. Where one was
dragged to, and the side it was given, are saved per-view under `meta.views` and never count as an
architecture change in `diffTemplates`.

**Moving between the two shapes.** A group draws its children on this level; any other kind's
children are a level down. Those are the same relationship rendered two ways, so the editor
converts between them: with a container selected, *Arrange ▸ Nest contents a level deeper* (or
the inspector's **Nest…**) turns the frame into one card and pushes everything inside it to its
own C4 level, and *Show contents inline* brings them back. A confirmation dialog says how many
nodes move and lets you pick what the frame becomes — `service` by default, C4's "container".

No edge is rewritten by either direction: cross-level connections are derived, so arrows that
pointed into the contents simply land on the card, and the internal wiring reappears when you
drill in. That is also why it is exactly one undo. As transforms:

```ts
import { nestContents, inlineContents } from "@mosphere/better-diagrams";

nestContents(template, "vpc", { kind: "azure-app-service" });  // frame → card, contents a level down
inlineContents(template, "vpc");                               // card → frame, contents back inline
```

**Elements drawn open.** Some notations draw an element round its parts in the element's own shape: a UML
deployment node with the artifacts on it, a SysML block with its parts, an ArchiMate process with its steps.
`uml-node`, `uml-package`, `uml-component`, `sysml-block`, `bpmn-subprocess` and every ArchiMate element but a
junction (`OPENING_KINDS`) have a second kind for that, with `-frame` after the name:

```json
{ "id": "web", "label": "Web server", "kind": "uml-node-frame" }
```

It is the same element in its outline, colour and icon, solid and lightly filled, and the key counts the two
as one kind. **Open in place** and **Close to one box**, on the box's menu, in the inspector and on `O`, go from
one to the other. What stands round it makes room, and comes back when it closes. Any other box with something
inside opens as a `group`. Drop a box on an open element to put it in the frame, or on the middle of a closed one
to put it a level down. A line to the element and a line to one of its parts are both kept: closed, the second
is drawn to the element.

```ts
import { openInPlace, closeToCard, putInside } from "@mosphere/better-diagrams";

openInPlace(template, "web")?.template;             // round what it holds
closeToCard(template, "web")?.template;             // one box again
putInside(template, ["cache", "log"], "web")?.template;
```

Each gives `null` when there is nothing to do. Agents have them as the steps `open`, `close` and `put_inside`
of `build_better_diagram`.

**Ports.** `uml-port` and `sysml-port` stand on a box's edge, open or closed, by the same `attached` field as
[an event on a step](#processes-flow-charts-process-models-swimlanes-state-machines). A line from inside the box and one from outside both end at the port.
Right-click a component or a block and pick **Port**. ArchiMate's `archimate-junction` and
`archimate-or-junction` are small marks of their own, for lines of one relationship that join or split.

A stand-in for hidden contents keeps its words when it stands for exactly ONE edge, and goes
blank only when it is summarising several — the same rule at every level, and in exports.

The AI knows the convention but is told to keep levels flat unless you ask: refine while
drilled in and the request is scoped to that component ("split the parser" decomposes the
focused card, everything outside is untouched). The **Interactive HTML export** pre-renders
every level into one self-contained page — click boxes to drill, breadcrumbs and `Esc` to come
back, deep-linkable via `#/pay/workers`, with the timeline scrubber acting on every level at
once. A box with nothing inside has a level there too when it has a boundary map: with
`settings.inferBoundary` on, every box that something is joined to, and otherwise those a map was
made for. It wears a `⊞` on its corner; that, a double-click or *Open* on the right-click menu goes
to it, and a click says what it is, as before (`boundaryMapIds(template)` lists them). Flat documents
without one keep the exact single-view page they always had. Mermaid / C4-PlantUML /
sequence derivations project drill detail onto its card, so flat formats stay flat.

```ts
import { scopedView, liftScopedReactFlow, drillableIds, focusPath } from "@mosphere/better-diagrams";

const level = scopedView(template, "payments");   // an ordinary DiagramTemplate — render it anywhere
drillableIds(template);                            // every node with internal detail
focusPath(template, "retry-worker");               // ["payments", "workers"] — the stack that shows it
```

What stands on a box's level and nowhere else is a child of it with a side: `"outside": "left"`,
`"right"`, `"bottom"` or `"top"` (which the editor offers inside an IDEF0 function). No other level draws it or counts it, and it has no position of its own;
`templates/examples/inside-a-box.json` is one opened. The edits are functions too, each returning the changed document:

```ts
import { addAlike, addOutside, connectOnLevel, levelSides, leaveLevel, setLevelSide, showOnLevelAbove } from "@mosphere/better-diagrams";

addOutside(template, "payments", "right", { node: { label: "Refunds API" }, line: {} });  // new, on this level only, with its arrow
addAlike(template, "payments", "refunds-api", { names: ["Payouts API", "Disputes API"] }); // more like it
connectOnLevel(template, "payments", "crm", "left");      // already in the diagram: a line, and its side
setLevelSide(template, "payments", "ghost:crm", "right"); // or a child's own id, and null for inside
showOnLevelAbove(template, "refunds-api");                // out to the level the box is on
leaveLevel(template, "payments", "ghost:crm");            // take away the lines that bring it here
levelSides(template, "payments");                         // what stands beside the frame, and where
```

A host drives the drill the same way the reader does, through the component's `ref`
(`StudioHandle`): `drillTo(["payments", "workers"])` lands on a level and fits to it,
`navigateTo("retry-worker")` goes to whichever level shows a node and selects it, and
`onFocusChange` reports every move — so an explorer can put its own tree or breadcrumbs beside
the canvas and keep the two in step.

## The hierarchy view: a level as what goes through what

The canvas shows where things are and every line between them. **Hierarchy**, on the toolbar,
draws the level you are on the other way people draw a system — as an org chart of what goes
through what:

```
          ┌───────────────────────────────────────────────┐
  User ─▶ │                    Web App                    │
          └───────────────────────┬───────────────────────┘
          ┌───────────────────────▼───────────────────────┐
          │             Backend for Frontend              │
          └───────────────────────┬───────────────────────┘
          ┌───────────────────────▼───────────────────────┐
          │                 Connector API                 │
          └─────┬───────────┬───────────┬───────────┬─────┘
          ┌─────▼────┐ ┌────▼─────┐ ┌───▼──────┐ ┌──▼──────┐
          │   CRM    │ │ Billing  │ │  Ledger  │ │ Search  │
          └──────────┘ └──────────┘ └──────────┘ └─────────┘
```

Each element is a quiet rounded area in its kind's own wash, with a faint arrow down to what is
under it, and it is **as wide as everything that can only be reached through it**. The
connector is the one way in to four APIs, so it is a bar across all four and they fill it; the
layers above it reach them only through it, so they are as wide again.

**Nothing is authored for it.** The view is derived from the document as it is — `nodes`,
`edges`, `parentId`, `kind` — by `hierarchyView` in the contract. There is no key to write, the
system prompt says nothing about it, and switching views is view state like a drill: it never
reaches `onChange` or undo. Any diagram has this view, and the button is always there. What you
*do* edit from it — a box added, a name typed — is an edit to the document like any other, and
the view is derived again from what it makes.

How a level becomes a hierarchy:

- **Who is above whom.** A line runs from what uses to what is used, so its source is above its
  target. A line that closes a loop doesn't put its target under its source — the way *in* to a
  loop is its top, and two lines between a pair are one arrow with two heads. A `secondary`
  line doesn't decide either, unless every line is one.
- **Width.** A cell spans what it *dominates*: everything whose every way in passes through it.
  What two branches share — a database two services write to — is dominated by whatever is
  above both, and sits on a **shelf** under exactly the branches that reach it. Logging that
  everything uses ends up a bar under everything.
- **Arrows are only drawn where they can run.** A line becomes an arrow where it can go
  straight down from its source to its target with nothing in between. The layout makes room
  for that: a service with things of its own *and* a line to a shared shelf is left a lane
  past them, and a cell with nothing under it grows down to meet the shelf it uses. Where no
  clear run exists the line is left out rather than drawn through a cell it has nothing to do
  with — except that a cell which would otherwise look as if it hung from nothing gets its
  nearest line as a dashed curve.
- **A line to a group is always drawn.** It speaks for everything in the group, so a line the
  document draws to a group itself (or from one) is never left out, and it runs from the element
  it starts at rather than from the frame that is in. A member of a frame keeps a lane past what
  is under it, out of the frame and down to the group; where something is still in between, the
  arrow goes round it, through the gaps and never through a cell. A line between a group and
  something inside it is the frame itself, and has no arrow.
- **People stand beside it.** An `actor`, a registry kind drawn as a person, and a `client`
  wearing a person's icon that nothing points at stand at the side, level with what they use
  (or over the top, when they use two things there).
- **Groups are frames, levels are a drill.** A group is a frame round its members' own
  hierarchy, and a line to something inside it lands on that member where it can and on the
  frame where it can't. A card's own children stay a level down, behind the same `⊞ n` badge
  as on the canvas; opening it is the same drill, on the same breadcrumbs.
- **A level shows what it sits between.** Drilled into a card, or stepped into a fold, the
  level is framed and named, and what is outside it that its lines cross to stands round the
  frame in grey: what sends into it in a row above, what it only sends to in a row below, each
  row as wide as the level. They are the same elements the drilled diagram draws as ghosts —
  something inside another card is that card. A line runs straight in to the cell it reaches
  where it has a clear run, and a line to the card itself, or one with no clear run, stops at
  the frame. An element only something outside connects to stays on the level. Past eight on
  a side the strip says how many more; double-click one to go to it.
- Siblings keep the order the canvas has them in, a point is the loose end of a line and never
  a cell, and what the provider selection hides is not there.

**Two readings of a level.** By default the view shows what shapes the hierarchy: notes, what
nothing connects to and the lines with no clear run (never one to a group) are left out, and a
strip at the top says how many. **Show all** — beside the Hierarchy button and on that strip — leaves nothing out:
what stands apart is set in a row under the hierarchy, every remaining line is drawn as a
dashed curve, and every outside element is shown, a line from one bowing in to its cell.

**A level too big to read folds its detail away.** Past `HIERARCHY_MAX_CELLS` (36) cells, groups
are folded shut, the most deeply nested first — each becomes one cell with its `⊞ n` — and if
that is not enough, what sits under a cell is folded into it behind a `▾ n` badge, every branch
alike. Step into one and the view is that cell and what is under it, with **Under …** on the
breadcrumbs and `Esc` to step back. A group the document itself folds stays folded. A long run
of cells with nothing under them wraps into rows instead of stretching everything above it.
Show all folds nothing.

**Finding things.** Search (`⌘K`), a Checks finding and `navigateTo` find an element in the
hierarchy rather than on the diagram behind it: the level it is on (groups being frames there),
into the fold it was folded under, and with Show all turned on if this reading left it out. It
is ringed until the canvas is clicked or `Esc` is pressed. Double-click any other box to go back
to the diagram at that element.

**Building in the hierarchy.** Point at a box, or click it to pick it — the editor's selection,
so `Esc` drops it and the diagram has it selected when you go back — and its handles come up:
**above** adds a box that leads into it, **below** a box it leads to, and the box-and-plus on
each **side** adds a box **beside** it: a sibling, led into by whatever leads into it, so the box
above them both widens to span the two. While a beside handle is pointed at, a dashed outline
(or, where a neighbour stands, a bar in the gap) shows where the box will go and the box it will
hang from is lit. Beside a box nothing leads into, at the top, is another top box, with no lines
yet. With a box picked, `⌥↑`, `⌥↓`, `⌥←` and `⌥→` do the same from the keyboard. Hover a line,
or pick a box it touches, and a **+** in its middle sets a new box into it: A → B becomes
A → new → B. Either way the new
box is the kind of the one beside it (or, beside a gateway, an event or a person, the kind most
of the document's steps are), it is picked and open for its name, `F2` or `Enter` renames the
picked box, and one `⌘Z` takes an add back. The new box also gets its place on the canvas as it
is added, so going back to the diagram finds it where the line says it is — beside the box it is
wired to, on the side the flow already runs (along the lane, in a swimlane chart, and in the
same lane), in the nearest free spot at the document's own spacing; its frame grows to hold it,
and every lane of a pool grows with it so the lanes stay one length. A box set into a line goes
between its two ends, the way **Insert on this line** in the line's right-click menu places one.
A box added beside another goes across the flow from it, level with it, one gap off its side:
into free room where there is some, else the boxes past it move along to make room, its frame
grows and the rows stay lined up, so it is next to the box in the hierarchy rather than past its
other siblings.

**From nothing, and the rest of the editing.** An empty level draws its first box, ready to
press, where the box would go; it is in the document only once pressed. A box made in the
hierarchy that nothing connects yet stays drawn for the session, though the default reading
leaves unconnected boxes out. With a box picked, the inspector opens small — its name, kind
and status, icon, description and colour — with **Start inside** (or **Open inside**: the box's
own level, empty and ready for its first box), **Duplicate** and **Delete**; **More** opens every
setting, plus **Add a user** (someone who uses it, beside the hierarchy) and **Group the row**
(it and its siblings framed in a new group), and the choice holds from box to box until
**Less**. Drag a box onto the middle of another to hang it under that one — its lines in from
the level go, one from the new parent comes, and its branch comes with it — or along its row to
put it in another place among its siblings (they are re-spaced on the canvas in that order). A
box can't hang under its own branch; on the canvas it moves too, beside its new parent's other
children. Drag the above or below handle onto another box to wire the two instead of adding one.
A press on a line picks it — every connection it stands for, where it stands for several.
`⇧` or `⌘` with a press picks several boxes: the inspector then offers **Group them** and
**Delete**, and dragging one of them takes the others along (under a box, or to a place in their
row). `Delete` removes what is picked; `⌘D` duplicates the box beside it; the arrow keys walk
the hierarchy — up to what leads in, down to what it leads to, along the row, scrolling to keep
the box in sight — and `⌥` with an arrow adds. Each edit is one `⌘Z`, and its toast has an
**Undo** button too. Only what the view draws is deleted: a selection carried over from the
diagram that this reading leaves out is not. None of this is offered read-only.

**Typing an outline.** Name a box just added and press `Enter`: the next box waits beside it,
its name field open — a dashed box, not in the document until it is named and `Enter` pressed.
`Tab` takes it a level in (under the box it was beside), `⇧Tab` a level out, and `Esc`, or
`Enter` with no name, stops without making anything. Renaming a box that was already there,
`Enter` only names it. With a box picked, `Tab` hangs it under the box before it on its row
and `⇧Tab` takes it a level out — beside the box it was under, or to the top. (`Esc`, then
`Tab`, moves the keyboard focus on as usual.)

**The clipboard.** `⌘C` in the hierarchy is the editor's own copy, so what is copied there
pastes in the diagram and the other way round. `⌘V` pastes under the picked box — copies of the
boxes, wired from it and placed beside it — or on the level with none picked. Text pastes as an
outline: an indented or bulleted list (Markdown bullets, numbers, checkboxes, `#` headings) is a
box per line, each under the line it is indented under, all under the picked box; one line is
one box, named by it. The same is in code as `parseOutline` and `addOutline`, with the other
building edits — `addSibling`, `moveUnder`, `reorderSiblings`, `connectBoxes`, `groupBoxes` —
from `@mosphere/better-diagrams/contract`; with the editor's ref, `ref.current.update((doc) =>
moveUnder(doc, "orders", "api")?.template ?? doc)` makes one of them one step of history.

Paths, Analyses and the Timeline, which light the diagram's own canvas, stand down while the
view is up, and Compare takes the canvas from it when both are on. Picture exports are still of
the diagram, and the Export menu says so; the interactive HTML page draws both, and opens on the
hierarchy when it is exported from it (see **Interactive HTML** under [Timeline](#timeline-dates-and-the-scrubber)).

For a host, on the component:

- `view` / `defaultView` / `onViewChange` — which view, held by the host or the editor;
  `getView()` / `setView()` on the `ref`.
- `hierarchyShowAll` / `defaultHierarchyShowAll` / `onHierarchyShowAllChange` — the reading;
  `getHierarchyShowAll()` / `setHierarchyShowAll()` on the `ref`.
- `hierarchyMaxCells` — where folding starts, for an editor in a smaller or larger space.
- `controls={{ hierarchy: false }}` — no Hierarchy or Show all button. With `view="hierarchy"`
  that is a hierarchy the reader can't leave: an org chart of the system, still drilled into
  on the breadcrumbs.

```tsx
<ArchitectureStudio value={doc} readOnly view="hierarchy" controls={{ hierarchy: false }} hierarchyMaxCells={24} />
```

And the layout on its own — it has no dependencies, so a server can produce it:

```tsx
import { hierarchyView, HierarchyCanvas } from "@mosphere/better-diagrams";

const view = hierarchyView(template, { focusId: "payments", showAll: false });
view.cells;   // [{ id, role: "cell" | "frame" | "actor" | "loose", x, y, w, h, label, kind, inside?, below? }]
view.links;   // [{ from, to, kind: "spine" | "actor" | "cross", points, heads, edgeIds }]
view.cellOf;  // { [nodeId]: cellId } — where each element is drawn: its own cell, or the card or fold it is in
view.hidden;  // { notes, unconnected, folded, edges } — what this reading left out

<HierarchyCanvas view={view} markedId={view.cellOf["retry-worker"]} />   // nothing to press unless you pass a handler
```

`focusId` is the level (a node whose inside is shown), `below` the folds stepped into under it,
`maxCells` where folding starts, and `containerKinds` / `annotationKinds` / `pointKinds` /
`actorKinds` a registry's own vocabulary. `metrics` overrides the sizes in `HIERARCHY_METRICS`,
and `hasHierarchy(template)` says whether a level has anything to stack. `context: false` leaves
out what is round a level; with it, the `context` cells are the outside elements (`side` says
above or below), the `boundary` cell is the frame they cross (`labelSpan` says where its name
fits between the lines), `context` links are the lines across, and `hidden.outside` lists any
past the eight a side shows. `HierarchyCanvas` takes `onOutside(id)` for a double-click on one,
and for editing `onAdd(id, place)` (`place` is `"above"`, `"below"`, `"left"` or `"right"`), with
`canAdd(id, place)` to leave some out, `onInsert(edgeId)` with `canInsert(edgeId)`, `onSelect`,
`onRename` with `renamingId` / `onRenamingChange`, `onAddFirst()` for an empty level's first box,
`onConnect(sourceId, targetId)`, `onMoveUnder(id, parentId)`, `onReorder(orderedIds)`, and
`selectedEdgeIds` / `onSelectLine(edgeIds)`; each is offered only where it is given.
`hierarchyView` takes `keep` (boxes to draw though nothing connects them) and `openEmpty` (a
focus with nothing inside is its own, empty level, rather than the level it sits on).

## Folder format: a directory tree in, a document out

A diagram can also live as a **folder tree** — one folder per node, nesting to any depth, with
per-folder files carrying the node's content. `contract/folder` converts both ways, with a
pluggable **dialect** deciding what the files mean:

- **`generic`** — `node.json` / `edges.json` per folder plus a `.better-diagrams/manifest.json`.
  What the **Folder (.zip)** export writes, and what any bare directory tree reads as (a folder
  with children is a group, a leaf is a box, named after the folder).
- **`datamodel`** — the tree a data-model exporter writes, from a database, an API's object
  model or any system with entities and fields: bands and groups as folders, an entity per folder
  with `schema.json` (fields, foreign keys), `entity.yaml` (a flat summary, read only as a
  fallback), optional `forensics.json`; views aliasing an entity; record types beneath it; a root
  `relationships.json` naming the business edges. A folder with no manifest that holds entities is
  a group, so a plain directory structure — schemas as folders, tables inside — reads as it is.

```ts
import { importFolder, exportFolder, dataModelRegistry } from "@mosphere/better-diagrams/contract";
import { readFolderToFileMap, writeFileMap } from "@mosphere/better-diagrams/contract/folder/node";

const files = await readFolderToFileMap("./data-model");        // path → text; a browser builds one from a dropped directory
const { template, dialect, warnings, stats, registry } = importFolder(files, {
  fields: "keys",          // "keys" (primary key, name, references, external ids) | "visible" | "all" | predicate
  edges: "business",       // hide audit FKs (owner_id, created_by_id…) | "all"
  polymorphic: "collapse", // one point node per polymorphic FK | "in-model" (fan out, capped) | "none"
  recordTypes: "enum",     // an entity's record types as one enumeration node | "nodes" (a leaf each) | "none"
});
<ArchitectureStudio defaultValue={template} registry={dataModelRegistry} />

// Later — positions, curated labels, notes and drawn paths back beside the source, nothing else:
const out = exportFolder(edited, { tree: buildFolderTree(files) });   // sidecar mode
await writeFileMap("./data-model", out.files, out.deletions);        // writes .better-diagrams/ only
```

A dialect-generated tree past `AUTO_FOLD_NODES` (40) nodes opens with its **top-level containers
collapsed** and laid out again, so a real system's model is a map of chips to drill into rather
than a wall of cards at fit-zoom — 137 entities arrive as eight chips at 107% rather than 180 cards at
15%. `foldGroups` forces it either way; a generic tree never folds on its own, because it
round-trips a document that already said what it wanted, and a **layout sidecar always wins** —
the fold is applied but the reader's own arrangement is never re-laid-out over.
`templates/folders/datamodel/` is a small worked example of the format — nine entities, a view, an
entity with record types, cross-cutting metadata.

**Record types** are values of one field, not tables, and the importer draws them that way: an
entity's record-type folders fold into **one `enum` node beside it** — a row per record type
(`inactive` in the type column when it is), the wrapper group's description as the node's — joined
by a **reference line from the discriminator column** (`record_type_id`, `RecordTypeId`, or any
reference to a record-type object; the line leaves the box itself when the entity has none). The
discriminator's own foreign key is that line, so it never stubs an external "RecordType" table.
`recordTypes: "nodes"` keeps the older picture — one amber `record-type` leaf each under its
wrapper folder, a generalization line to the entity — and `"none"` leaves them out.

Import is dialect-detected (or named with `dialect`), never throws on a recoverable tree, and returns
typed `warnings` — `unknown-shape`, `folder-mismatch`, `edge-target-missing`, `poly-capped`,
`too-many-fields`, `unknown-field`, `sidecar-orphan`, `yaml-fallback-used`, … A dropped directory whose own name
prefixes every path is re-rooted automatically. Node ids are folder paths (`core/account`), edge
ids are `${from}::${field}::${to}`, so both stay stable across regenerations and addressable
from a host. Every node and edge carries the source's metadata in `data` (`data.folder`, and for
the data-model dialect `data.model` — entity name, record count, FK delete rules, business/audit
flag, per-row visibility and external-id marks). The primary key is whatever the schema declares
(`primaryKey: true`), else a field of type `id` or simply called `id`; references land on it, and a
foreign key may name another `targetField`. A column that is both part of the key and a
reference — a join table's — draws as `pfk`; with a composite key, references land on its first
column unless the foreign key says otherwise. Relationship kinds are the editor's own
(`composition`, `reference`, `hierarchy`, `polymorphic` — see *Data models*), written onto each
edge as `relation`. Entities nested under entities become drill-in detail; views draw a single
dashed `alias` link to their entity and no FK lines; references that leave the model get a stub
under an **Outside the model** group so path search never dead-ends.

Export is **partial and additive by contract**. Sidecar mode (the default for an imported
data-model tree) writes only `.better-diagrams/layout.json` — the presentation half of the
[split document](#content-and-layout-the-split-document) — and `.better-diagrams/overrides.json`,
the labels, descriptions, tags, notes and `paths` a curator changed, diffed against a fresh import
when the source tree is at hand. It never rewrites `schema.json`, `relationships.json` or the
metadata folder; the exporter stays the sole writer of source-derived content. `writeEntityYaml`
opts into patching the two curated keys (`diagramName`, `diagramType`) of existing `entity.yaml`
files, byte-identical elsewhere. Full mode (`mode: "full"`, the generic writer) round-trips
`importFolder(exportFolder(t).files) ≡ t` for any document, order included.

In the editor: **Import → Import folder…** picks a directory; the Export menu offers
**Folder (.zip)** built in, and **Folder sidecar (.zip)** once a host registers the opt-in preset
(`registry={{ exporters: FOLDER_EXPORTERS }}`) — it only means something for a document that came
from a folder tree. A node added on the canvas has no source folder, so a sidecar export reports it
(`no-source-folder`) rather than writing it anywhere. The `bd-folder` CLI does the same from a shell —
`bd-folder import <dir> --out t.json`, `bd-folder export t.json <dir>`, and `bd-folder check <dir>`
(exit 1 when the sidecar on disk is out of date). The example app lists any tree dropped into
`templates/folders/` under Settings → Templates.

Every entity node also carries its **full field list** in `data.model.fields` — compact
(name, label, type, primary key, nullable, external-id/unique marks, formula, visibility, the
`createable`/`updateable` access flags, tags, reference targets; no enum values or lengths),
whatever the `fields:` row mode drew on the canvas, capped at `MAX_NODE_FIELDS` (500) with a
`fields-truncated` warning past that. `fieldRecords(node, doc)` merges it with the rows; the field
grid, the search and the row menu read that, never the bag.

**Which fields become rows** is the import-wide `fields` option — `"keys"` (default: primary key,
name, references, external ids, unique keys), `"visible"`, `"all"`, or a predicate over the
source's own field shape — plus, per entity, `curated.diagramFields: ["notes", "created_at"]` in
its `schema.json`: names pinned as rows on top of whatever the mode picks, in the entity's own
field order (an unlisted name is an `unknown-field` warning). **Row tags** come from the source:
`fields[].updateable: false` → `ro`, `fields[].visible: false` → `hidden`, and a field's own
`fields[].tags` (`pii`, `deprecated`…) verbatim. `entity.yaml` carries none of this — the yaml
fallback draws a labelled box with no rows.

## Content and layout: the split document

A diagram is really two documents living in one JSON: the **architecture** (nodes, edges,
containment, statuses, dates — what an AI should edit) and the **presentation** (where things
sit and how lines travel — what a human arranged and wants left alone). The split makes that
boundary literal, and both forms are first-class: the inline template keeps working exactly as
before, and any template can be split into a content doc plus a layout doc and merged back
byte-for-byte.

```ts
import { splitTemplate, mergeTemplate, validatePresentation } from "@mosphere/better-diagrams";

const { content, presentation } = splitTemplate(template);
// content   → nodes without x/y/w/h, edges without labelT/anchors/waypoints
// presentation → { version, format: "better-diagrams/presentation",
//                  nodes: { api: { x, y, w, h, parent: "vpc" } },
//                  edges: { e1: { source, target, labelT, start, end, points } } }
mergeTemplate(content, presentation); // ≡ template, byte-identical
```

The merge is defensive where content edits and stale layouts collide:

- A node record remembers the `parent` and `zone` it was captured under. If a content edit
  reparented or re-zoned the node, its old coordinates are meaningless — the position is
  discarded (the size survives) and the node is **re-placed** instead of materialising somewhere
  that only made sense in its old home.
- Elements with no record (new ones) are placed by `placeUnpositioned`: stacked below the
  occupied area of their own container, which only ever **grows** — nothing that already has a
  position moves. A content doc with no layout at all goes through the full `autoLayout` instead.
- An edge record carries its captured `(source, target)`, so a model that renumbered edge ids
  doesn't silently lose every hand-drawn route — the record is matched back by endpoints.

One deliberate boundary: **zone boxes stay in content.** In this editor zone geometry *is*
meaning — membership (`zoneId`) is derived from who sits inside the box — so a layout file that
moved zones could silently rewrite the architecture. Presentation covers node boxes and edge
routes only. (Sequence diagrams already store no coordinates at all — order is the layout — so
they are the split's precedent, not a new case.)

### Edge routes: anchors and waypoints

Presentation now includes how a line travels, not just where boxes sit. An edge may pin its
`start`/`end` to a side of the node box (`{ "side": "left", "t": 0.25 }` — `t` slides along the
side, centre by default) and carry `points`, absolute-canvas waypoints the line bends through.
All three routings honour them: curved threads a smooth spline through every waypoint — the line enters and leaves each dot at the same angle, so it reads as one continuous stroke that happens to pass through a handle;
orthogonal keeps every segment axis-aligned and always leaves/arrives square to a pinned side;
straight runs direct point-to-point strokes, the classic flow-chart line. The same geometry
function drives the screen and every image export, so a routed edge exports exactly as drawn.

**Straight out of a group.** A box in a group often has others between it and the way out. An end
pinned with `"through": true` (`{ "side": "bottom", "through": true }`) runs straight on from that side,
behind whatever is in the way, to the border of the group, and only there bends, turns or slants
toward its other end by the line's own routing. Either end can, in any of the four directions. The
border is wherever the group's is when the line is drawn, so no waypoints are needed to force the
route and none are left behind when something moves. Lines leaving by the same side get a lane each,
in the order of where they go, clear of the lines between the boxes, so they don't cross. A badge at
such an end stands at the border, where it can be seen. It says nothing for an end with no group to
leave, and Tidy and the layout checks take the line as it is. In the editor: right-click the line and
press an arrow beside *Straight out of the group*, or pick it from the start or end menu in the
inspector. A box's own level and the context map do it by themselves.

**Right-angle connectors are routed as right-angle connectors.** When an arrangement (Tidy, any
Arrange mode, `settleLines`) settles the lines of a document whose routing is `"orthogonal"`, each
connector is routed by `routeOrthogonal` rather than drawn over a route found for a curve: along
tracks beside the boxes and down the middle of the gaps, by the cheapest way from one box to the
other (length, plus a price for each corner, each line crossed, each stretch shared with another
line, and each stretch nearer a box or along a group's border than it would like). It leaves a
box square to a side and runs out a stub's length before it may turn, so an arrowhead or a
crow's foot sits on a straight run. Ends that share a side get places along it in the order that
keeps them from crossing; runs that land on one track are set side by side; small jogs and
staircases are taken out. Foreign keys into one row arrive as one trunk. The result is ordinary
data — sides, `t`, and `points` at the corners — so a person can drag it. A line somebody routed by
hand, or a side somebody pinned, is kept. Switching the line style in the View menu routes the
arranged lines again for the new style, in the same undo step (`restyleLines`). And moving a box
— a drag, an arrow-key nudge, Align, Distribute, a resize — routes them again too
(`rerouteAfterMove`), in the same undo step as the move: a routed connector is corners at fixed
places, and would otherwise still go by way of where its box used to be.

**An unpinned line is as straight as its boxes allow.** It runs between the two faces that look
at each other across the **gap** between the boxes — apart sideways, it leaves a side; apart
vertically, the top or bottom; apart both ways, along the wider gap. Where those two faces
overlap, both ends sit in the middle of the overlap, so two boxes that are merely *roughly*
level, or of different heights, get one straight line instead of a jog or an S. (The ends used
to sit at the middles of their sides, so a line was straight only when both middles matched to
the pixel, and the side came from the angle between the centres — which sent the line between
two wide, slightly offset boxes out of one's side and back across both.) An unpinned end
opposite a pinned one lines up with it the same way. Drawing a connection out of a box's dot,
or dropping it on one, keeps that **side** whenever it isn't the side the line would take
anyway: out of the bottom dot toward a box on the right means the bottom. A dot that agrees
stays floating, so the line still follows the boxes as they move.

**Lines that meet one side of a box enter it side by side.** Two or more line ends on the same
side are bundled, as if zip-tied: arrowhead beside arrowhead a pixel apart (each end as wide as
the glyph it draws — an arrow, a triangle, a crow's foot, or the bare line), the bundle centred
on the side, and ordered by where each line comes from, so none cross on the way in. Lines
leaving a side bundle the same way. The bundle depends only on its box and the order of the
lines, so dragging the boxes at their other ends — one, or a whole group — leaves the
arrowheads where they are until two of those boxes pass each other. An end you dragged into
place, or a foreign key on its row, keeps its own spot; a lone end still lines up as above.

**Labels keep clear of the line.** Where the line runs across, its label sits above it,
wrapped to the room between the line's ends, so a long label on a short arrow between
neighbouring boxes stacks up in the gap instead of running over both boxes. Where the line runs
up and down, the label sits beside it (the step badge stays on the line). The canvas and every
image export wrap at the same words.

In the editor, shaping a line is direct manipulation: **drag anywhere on it** to bend it there —
a waypoint is born under the pointer and follows it until release, snapping softly to the
endpoints' and other waypoints' reference lines (dashed guides show while a snap holds — level
runs read as deliberate). **Its label is a handle on the same line**: drag the text ALONG the
line and it slides (`labelT`, as always); drag it AWAY from the line and the line follows,
which is how you move a line without having to hit the 2px stroke hiding under the words.
Where the line already has a waypoint, the drag MOVES the one governing the label's stretch of
line — travelling by the drag, so a dot further along doesn't teleport under the text — and
only a line with no waypoints at all gets a new one, at a deliberately blunt threshold. Nudging
the same line by its label repeatedly moves one dot instead of leaving a trail of them.
**Double-click the line or its label to edit the label inline.**
Drag a waypoint to move it, double-click the dot to remove it, or *Clear route* in the
inspector (or right-click). *Arrange → Clear routes* does the whole canvas at once — or just
the selected lines, the same scope rule Tidy uses — and says how many it changed. However many
lines any of them touches, it is **one undo**: `⌘Z` puts every route back in a single step. On a selected edge, **drag an endpoint handle** to pin exactly where
the line attaches — anywhere along any side of its box — or drop it on another node to
re-attach the edge there. The inspector's anchor pickers do the same by side (`start: auto`
follows wherever the line is going, exactly the old behaviour).
Waypoints are deliberately canvas-absolute: dragging a node re-aims the endpoints but leaves the
route in place, a **Tidy** discards all waypoints as stale (pinned anchors survive — sides are
intent), pasting a fragment translates them with it, and zone scaling carries the routes whose
endpoints both scaled.

### Badges: a word in a shape at a line's end

Either end of a line can carry a small shape with a short word in it: a role, a relationship
pattern, a port. It stands against the box, where the arrowhead would be.

```json
{ "id": "e1", "source": "crm", "target": "orders", "label": "Customer records",
  "startBadge": { "text": "S", "shape": "circle", "fill": "solid" },
  "endBadge": { "text": "ACL" },
  "labelAlign": "end" }
```

| Field | |
|---|---|
| `text` | Up to 24 characters; one to four read best. Without one, the shape stands alone: a small ring on a [dangling arrow](#dangling-arrows) is an interface nobody is drawn using yet |
| `shape` | `squircle` (default), `circle`, `oval`, `square`, `rectangle` or `triangle`. It grows to fit its word |
| `fill` | `outline` (default) or `solid`, in the line's own colour |

A badged end has no default arrowhead, because the badge says what the end is; an arrowhead picked
for that end (`startHead`, `endHead`) stands behind the badge. Turning a line round takes its badges
with it. What a badge means here goes in `settings.legend.badges` (`{ "ACL": "Anti-corruption
layer" }`), and [the key](#the-key-to-the-notation) lists each with its shape.

**Words at an end of the line.** `labelAlign: "start"` or `"end"` keeps the label at that end, next
to the badge, instead of at the middle, so the words of several lines into one box line up.
Dragging the label sets its place by hand again (`labelT`).

**Lines are spaced by what they carry.** Lines that share a side are bundled an arrowhead apart, as
above, unless one has a badge, or words at that end. Then the gap beside it is as tall as they are,
with the words nearer their own line than the next. A side too short for all of it closes up evenly.

In the editor, select a line: **Badges** has the text, shape and fill of each end, and **Label
position** (`words: at start` / `at end`) is beside the label. Badges are drawn the same on the
canvas and in every picture, page and PowerPoint export, where they are shapes of their own. Mermaid
and C4-PlantUML have nothing like them and leave them out.

### Dangling arrows

Drag a connection out of a node and release it over empty canvas: instead of the drop being
discarded, a bare **point** — a 12px dot, node kind `"point"` — is born under the pointer and
the arrow attaches to it. That gives you abstract arrows: pointing in a direction, at a
component that doesn't exist yet, or into the space between things. Because the dot is an
ordinary (tiny) node, everything already works on it — drag it to re-aim the arrow, bend the
line through waypoints, label it, undo it, copy it, export it. Chaining another arrow off the
head goes through a small trigger dot beside it: the four connect handles stay hidden and
inert until the pointer rests exactly on that trigger, so they never bury the head you came
to drag. Drag the arrow's endpoint onto
a real node when the thing it pointed at arrives, and the stranded dot cleans itself up
(deleting a dangling edge sweeps its dot the same way). Releasing a connection drag on a
node's **body** connects to that node — the tiny handle dots no longer have to be hit
exactly.

Exports know the difference: image exports draw the same small dot the canvas shows, Mermaid
renders the closest thing it has (a tiny circle), and C4-PlantUML — a strict semantic model
with no dangling concept — omits points and their arrows entirely.

### The split at the toolbar and the API boundary

Two exporters join the menu: **Content (.json)** ("hand this to an AI") and **Layout (.json)**.
Importing them is asymmetric on purpose — a content file is a whole document, so it loads and
lays itself out; a layout file carries no architecture, so it **re-dresses the current
document** and reports what it touched ("Applied layout to 12 elements · 3 unmatched" — the
counts are what stop a wrong-diagram layout from reading as success).

AI **refine** now speaks the content form end to end: the request's `current` and the inline
JSON are the content doc, the system prompt omits geometry and demands stable ids, and the reply
is merged with the live document's own presentation. A refine can rename, rewire, add, and
remove — and every surviving element keeps its exact place; only genuinely new elements get
positions. The trade-off is explicit: spatial instructions to the model ("make this node wider")
are no-ops, zones excepted, since their boxes are content. Generate mode is unchanged — a fresh
document has no layout to protect.

## Hotspots: what to work on first

You can fix, test or harden one thing next. Which? A list of incidents per service says **Search**,
with 12. The diagram says nothing goes through Search but two front ends, and that checkout, orders
and refunds all go through the **Token service**, which has 9. The list has the numbers and not the
connections; the diagram has the connections and not the numbers. **Hotspots**, on the toolbar, puts
the level you are on into one table with both:

```
                      Rely on it │ Incidents
  1  Token service  ▇▇▇▇▇▇▇▇▇  6 │ ▇▇▇▇▇▇▇       9
  2  Search              ▇▇▇▇  3 │ ▇▇▇▇▇▇▇▇▇▇   12
  3  Orders            ▇▇▇▇▇▇  4 │ ▇▇▇▇          5
```

The one to start with is long both ways, and a sentence above the table says so: *“Start with Token
service: incidents 9, and 6 of the 11 others rely on it. Search has the most (12), but only 3 rely on
it.”* Point at a row and what relies on it lights up, named, with what does so only through something
else. **Show** goes to it in the diagram; **⊞** ranks what is inside it. Open
`templates/examples/where-to-start.json` to try it, or `numbers-inside.json`, where only the innermost boxes
have numbers and the diagram is shaded by them.

It is the same question for anything with parts that lean on each other, so nothing in it is about
incidents:

| To decide | Compare by | What relies on it is |
|---|---|---|
| What to fix or harden | incidents, errors, risk | what goes down with it |
| What to refactor or test | complexity, churn, or test coverage with **Worse when** low | what a change could break |
| Which task to do first | story points | the work waiting on it (finished tasks are left out, and one that can't be started yet comes after those that can) |
| Which step holds a process up | minutes, attempts | the steps after it |

- **The number** is any the document has: a number in a node's `data`, `storyPoints`, or a `metric`
  node inside the element, by its name. **New number** makes one (a `settings.dataFields` entry) and
  each value is typed into its row, an ordinary edit with undo; the rows stand still while you type.
  With none, the level is compared by its lines, and the sentence claims no more than that. An element
  nobody has given a number has a dash, which isn't a zero, and no rank.
- **A box with no number of its own** shows its parts', however deep they are, marked *total of 3*: give the
  numbers to the innermost boxes and every level above has them. Shares, ages, scores and coverage are averaged
  over all the parts instead of added up; **Its parts are** says which when the name misleads. Type one over it
  and it is the box's own; clear it and the parts' is back.
- **From a CSV…** brings a table of numbers in: a row for each element, by its id or its name, under headings
  such as *Service, Incidents, Coverage*. It shows what each column would change and which rows match nothing
  before a word of the document does, and it is one Undo. A copied table can be pasted into the view, and a
  `.csv` dropped on the canvas or opened from Import. `$1,250`, `82%`, `1.200,50` and `;`-separated files are read
  as what they say. From a terminal: `better-diagrams import numbers.csv --into docs/Context.json`, which changes
  nothing while a row matches nothing, unless `--partial` says to.
- **Shade the diagram** colours each box by the number, the worse the darker, with the number on it and a key:
  on the canvas and in every picture, deck and page. It is **View → Shade by …** too, and off until asked for.
  `settings.shade` is what it sets: `{ "by": "data.incidents" }`, with `"worse": "low" | "high"` and
  `"parts": "total" | "average"` where the number's name would be read the wrong way. A box drawn open round its
  parts isn't shaded: they are.
- **What relies on it** is everything that would feel it, near or far, once each: through a group's
  own lines, through parts inside each box, and outside the level when you have opened a box. People
  count here and aren't ranked.
- **Which way a line runs** depends on the drawing: *Orders → Database* says Orders uses the database,
  *Design → Build* says Build comes after Design. Each line is read by its relationship and the kinds
  it joins; **An arrow points to** says it for all of them when that reading is wrong.
- **The order** is the number × (1 + how many rely on it): an incident is felt by the element and by
  each of those. It only orders the rows, and the other two headings order by one bar alone. It is a
  place to start looking, not a measurement: it knows how much relies on something, not how badly.

It is a view like the hierarchy: choosing it edits nothing, and picture exports are still of the
diagram (**Download CSV** takes the table, and so does `better-diagrams export --as hotspots-csv`, of any
level). `better-diagrams check` says where to start for a diagram that has numbers. `controls={{ hotspots: false }}` takes the button away. In
code, from `@mosphere/better-diagrams/contract`, for a report or an agent:

```ts
import { hotspotHeadline, hotspotView } from "@mosphere/better-diagrams/contract";

const view = hotspotView(doc, { number: "data.incidents" });
hotspotHeadline(view);            // "Start with Token service: …"
view.rows[0].reach;               // ids of everything that relies on it, nearest first
```

`documentNumbers(doc)` gives any box's number, its own or its parts'; `readNumbers(csv, doc)`,
`numbersNotes(read)` and `applyNumbers(doc, read)` are the import; `shadeMarks(doc, drawnIds)` says how a
picture of those boxes is shaded.

## Data models: rows, keys, and cardinality

A node can carry **rows**. `kind: "table"` renders its `fields` as a column list — name, type,
a `pk`/`fk`/`pfk` key badge, and a required marker — which is all an ER diagram is: entities
whose substance is their columns, joined by relationships that name the columns they join.

```ts
{ "id": "orders", "label": "orders", "kind": "table",
  "fields": [{ "id": "id",      "name": "id",      "type": "uuid", "key": "pk", "required": true },
             { "id": "user_id", "name": "user_id", "type": "uuid", "key": "fk" }] }

{ "id": "fk1", "source": "orders", "target": "users",
  "startField": "user_id", "endField": "id",     // the columns, not just the tables
  "startLabel": "0..*",    "endLabel": "1" }     // cardinality, at the end it describes
```

An end label that reads as a cardinality draws its **crow's-foot symbol** at the box — one bar
for exactly-one, a ring for optional, three prongs for many — and that end drops its arrowhead,
since a relationship reads by its notation. The parser is deliberately strict: `endLabel: "owns"`
is role text and keeps the plain arrow it always had, so no existing diagram sprouts symbols.
The text still renders alongside the symbol, pushed clear of it, for readers who don't speak
crow's foot. *View ▸ notation* chooses between the two — **symbols and numbers** (the default),
**crow's-foot symbols** alone, or **UML numbers** alone — stored as `settings.notation` and
honoured by the canvas and every picture export alike. Under UML the end glyphs get their point
back: a composition's filled diamond and an aggregation's hollow one draw at the whole, where a
symbol would otherwise stand in for them.

`startField`/`endField` are **semantic, not geometric**: the line re-aims itself when rows are
reordered, and degrades to the box when the row isn't on screen — inside a collapsed group, or
one drill-in level away. Both the canvas and the image exporters resolve them through the same
`fieldAnchors`, so a PNG's foreign keys land on the same columns the screen shows. A node is
grown to fit every row it carries rather than clipping any, and a dangling field reference is
dropped on validation like any other bad reference.

Two foreign keys on neighbouring rows whose targets lie the other way round would cross the
moment they leave the table, so lines leaving one side of a box **trade rows** to fan out in
destination order — the same rows, handed out so nothing crosses (`uncrossFieldAnchors`, run by
the canvas and the exporters alike). A traded line leaves from its neighbour's row rather than
its own. Only row-placed ends take part: drag an endpoint to pin it and it is yours, and the
line it was trading with returns to its own row.

A relationship can also say what **kind** it is — `"relation"` on the edge, in a vocabulary the
editor owns rather than any one source's: **`composition`** (owned — the child can't exist
without its parent and goes with it: solid rose, a filled diamond at the parent, `*` → `1`),
**`aggregation`** (shared — the part belongs to a whole for now but outlives it: solid sky, a
hollow diamond at the whole, `*` → `0..1`), **`reference`** (an ordinary foreign key; either side
can exist alone: dashed slate, `*` → `0..1`, or `*` → `1` when the key is required),
**`hierarchy`** (a table pointing at itself: dashed violet), **`polymorphic`** (a target that
varies per row: dotted amber) and **`generalization`** (is-a — a subtype or record type extending
the table it points at: solid emerald, a hollow triangle at the parent, no cardinality; with
`recordTypes: "nodes"` the folder importer draws one from every record type to its parent entity). Crow's-foot's identifying-solid / non-identifying-
dashed rule is where the line styles come from; the colours keep the four apart at a glance. A
kind **dresses** a line rather than being read at draw time — the importer or the inspector's
*relation* picker writes `style`, `color`, the end glyph and the cardinality onto the edge
alongside `relation`, so a document stays self-contained and a hand-recoloured line keeps its
edit. What the kind itself does is explain: a **Relationships** key joins the corner legend (and
the PNG/SVG/PDF legend) whenever the visible lines carry one, each kind drawn as its own line
sample with a count, and the Mermaid ER export draws a composition identifying (`--`) and every
other kind non-identifying (`..`). The vocabulary lives in `RELATION_KINDS`
(`@mosphere/better-diagrams/contract`), and a registry relabels or extends it in a source's own
words — `relationKinds: { composition: { label: "Master-detail" } }` — exactly as it does node
kinds; the data-model folder dialect writes these kinds onto its edges directly.

Rows and cardinality are **content**, so they ride the split with the architecture: an
elements-only prompt owns them, a layout file never mentions a column, and an AI refine can add
a column without touching your layout. Everything else composes as usual — drill into a bounded
context to get a subject-area view of one domain with ghost stand-ins for cross-domain
references, put tables in a `group` to draw a subject-area boundary, date a table to watch a
migration land on the timeline.

`table` is a registry kind, and `record: true` is what marks a kind as row-bearing — declare it
on your own kinds (a class, a message schema, an API resource) and they get the same list and
the same inspector. **Insert ▸ Table** starts one with its `id` primary key already in place.

The Mermaid export follows the document: when every visible box carries rows it emits an
`erDiagram` with the columns, their `PK`/`FK` markers, and crow's-foot cardinality — read
through the *same parser* the canvas draws its symbols from, so the two can't disagree. UML
classes, interfaces and objects become a `classDiagram`, with their members and lines. A mixed
document stays a `flowchart`, because half the entities having no columns would make an ER
diagram claim something false about them.

### Fields beyond the rows

A record node draws its `fields[]` rows; everything else a field *is* — its label, the tables a
reference points at, visibility, external-id and unique marks, a formula, and the fields an
import left off the canvas — lives in the node's `data` bag (`data.model.fields` after a
data-model import; a host may put the same shape under `data.fields`). `fieldRecords(node, doc)` merges the
two into one `FieldRecord` per field, `searchFields(doc, query)` finds them, and the editor builds
on that:

- **Rows are clickable.** A click (or right-click) opens the field menu: *Pin for search*, *View
  all fields*, *Follow reference* (one per table the field points at — it goes to that table with
  both halves of the join marked, the foreign key and the key it lands on), *Show references* (on a
  key — the other direction: marks the key, every foreign-key row pointing at it, and the tables
  those rows sit in, so a reference from across the canvas still shows, while every other card
  steps back; it also opens the references panel — the keys it carries and the keys pointing at
  it, each row a jump, and the subject chip under the title the way back to the subject with
  these same marks restored, since following a row replaces them with that one join;
  the node's menu offers it for the whole table, counting every key the panel lists; `Esc` or a click on empty canvas
  lifts the marks, as does selecting anything they did not touch), *Edit…* (hand-authored documents only — a folder-imported document's fields
  belong to the source), *Copy name*. Rows stay 19px; the states are inset-only.
- **The field grid** — *View all fields* on a row, the node's menu, or the inspector — lists every
  field record of a node: sort by any column, filter, drag columns, walk with the keyboard (Enter
  follows a reference, `p` pins, `/` filters), copy as TSV, download as CSV. Read-only. Also
  exported as `FieldGridModal` for a host's own chrome.
- **Search matches fields.** The toolbar search lists `Table · field` hits after node hits; Enter
  marks the row, or opens the grid on a field the node doesn't draw.
- **Pins.** A pinned field wears a mark and sits in the strip above the canvas; pins survive
  drilling and navigating (view state, never in the document; pruned when the node goes away).
  `getPins`/`setPins`/`navigateToField` on the ref, `onPinsChange` on the props.
- **Show paths** (two pins — a field each, or a whole table via *Pin table for search* on the
  node's menu): first, **Keys joining the pins** names every key running directly between them,
  either way round (`Orders.user_id → Users.id`), including references the document draws no line
  for (marked *not drawn*), or says that no key joins them directly; hover one to light its line,
  even against the arrows or past the routes shown. Then the routes between them, shortest first,
  each with its **hop strip** — the key carrying every hop (`order_id ▸ user_id`). All routes light
  in palette colours; hover or click one and it is singled out in the theme's **route colour**
  (`routeColor`, `--as-route`, a highlighter outside the edge palette) with a **key badge** on every
  lit hop. Below the routes, **Keys most routes use** ranks the keys the routes share
  (`Contact.AccountId — 7 of 9`), shown once some key is on more than one route; hover one to
  light every route through it, click to keep them lit — as with a route, and keeping one lets go
  of the other. Then the tables between and
  the wider corridor, every table a click away — as are the pin chips under the panel's title,
  which go to the row (or table) each names. Three or more pins: what lies between every pair and
  everything the pins reach, with the canvas dimmed to one or the other, and the keys joining any
  two of them. Select several tables and the node menu offers *Pin N tables for search* (or
  *Unpin*, once all are pinned) and *Show paths between N tables*, which makes them the pins and
  opens the panel, saying how many earlier pins it replaced. On a drilled-in level, pinning a ghost pins the table it stands for. "Ignore arrow direction"
  is on by default. The panel says when a search stopped at its limits or a pin's field anchors
  nothing. See **Between fields** under *Finding paths* for the contract calls.
- **Key coverage** (View → *Key coverage*, or `openCoverage()` on the ref): a right-hand panel that
  scores a chosen set of keys — **`73%` · 100 of 137 tables** — with a bar per key: the chosen ones
  stacked with the running percentage, then every candidate ranked by what it would add. Click a
  bar to add or drop a key; hover one and the canvas dims to what it reaches. **Find smallest set**
  fills the chosen set with the fewest keys that reach everything any key can (greedy, then an
  exact pass over up to 12 candidates within 300 ms — the panel says "proven" only when that pass
  finished). Scope is *All tables* (a table counts when a chosen key's edge touches it) or *From
  ‹the selected table›* (a breadth-first search over the chosen keys' edges).

  A **table** is a node that stores field data — rows it draws, or fields in its `data` bag. That
  is the whole of the test, and it leaves out by construction everything a key can never stand
  for: bands and groups, views and record types, external stubs and polymorphic collapse points —
  and, by the one rule that has to be stated, `enum` nodes, whose rows are values rather than fields.
  An object with no foreign key at all still counts, because "this table is an island" is exactly
  what the score should tell you. Pass `isTable` to `keyCoverage` / `marginalGains` /
  `minimalKeyCover` (or `storesFields`, the default, directly) when your documents say it
  differently.
- **Key usage** (View → *Key usage*, or `openKeyUsage()` on the ref): the left sidebar's answer to "which tables carry
  `tenant_id`?". Search the model's field names (or, with *Keys only*, just its primary and
  foreign keys); with nothing typed it lists the names two or more tables share. A name is
  one entry across every table that has it, matched without regard to case, whether the
  table draws it as a row or only its data knows it. Pick one or several (Enter picks the
  top match) and the panel scores them — **`44%` · 4 of 9 tables use them** — then lists the
  tables using them, with the picked fields each carries, and the tables without them. *Any*
  counts a table carrying one of the picks, *All* only one carrying every pick; *Count the
  tables they point at* also counts a foreign key's target. Hovering a name previews on the
  canvas what picking it would cover; a table in the list is a jump, with its picked fields
  marked. Where Key coverage follows one table's key along its lines, this reads names across
  the whole schema. The picks are view state like the coverage keys: `getUsageKeys()` /
  `setUsageKeys(names)` on the ref, `onKeyUsageChange` on the props. The contract calls are
  `fieldUsage(doc)`, `searchFieldUsage(index, query, { keysOnly })` and
  `usageCoverage(index, names, { match, includeTargets })`. The interactive HTML export has the
  same panel.

### Loading a schema

A real model comes straight from the database or the dbt project that defines it, as an ordinary
editable document — a `table` card per table with every column as a row (key badge, type,
required, unique, description, tags), a group per schema when there is more than one, and a line
per foreign key anchored at its columns and dressed as the relationship it is: *hierarchy* for a
self-reference, *composition* when the key is part of the table's own primary key, *reference*
otherwise, with the cardinality its nullability and uniqueness say. It is laid out on arrival.

- **A SQL script** — toolbar **Import → Open file…** takes a `.sql` file (or text that creates or alters
  tables), and the welcome modal takes the same pasted. It reads what `pg_dump --schema-only`,
  `mysqldump -d`, SQL Server's *Script table as*, Snowflake's `GET_DDL`, BigQuery and SQLite
  write: `CREATE TABLE` with column types, `NOT NULL`, defaults, generated columns, inline and
  table keys and comments; keys added later with `ALTER TABLE … ADD`; a one-column
  `CREATE UNIQUE INDEX`; `COMMENT ON TABLE/COLUMN`; SQL Server's `MS_Description` (by name or by
  position). Partitions — `PARTITION OF`, `ATTACH PARTITION`, a column-less `INHERITS` child —
  fold into their table, which takes the keys declared only on them; a subtype by `INHERITS`
  starts with its parent's columns. Temporary tables and MySQL's `DELIMITER` blocks (triggers,
  routines) are left out, and a SQL Server script that omits `GO` between tables still splits.
  Views and `CREATE TABLE … AS SELECT` are reported (they have no column list to read); everything
  else — settings, grants, sequences, functions — is counted and skipped. Notes land in the
  import bar. Checked against public sample schemas: Sakila in its Postgres, MySQL, SQL Server and
  SQLite scripts (the same 15 tables and 22 keys from each), Pagila's `pg_dump`, and Microsoft's
  AdventureWorks script (71 tables, 90 keys, descriptions on 69 tables).
  `importSqlDdl(sql)`, `parseSqlDdl(sql)`, `looksLikeSqlDdl(text)`.
- **A dbt project** — **Import → Import folder…** on the project's `target/` (or the project) reads
  `manifest.json` and, when it is there, `catalog.json`; **Import → Open file…** takes a `manifest.json` on its
  own. Models (not ephemeral ones), seeds, snapshots and sources become tables; the catalog gives
  column types, order and row counts. Keys come from `primary_key` / `foreign_key` constraints
  (dbt 1.9's `to`/`to_columns` or the older `expression`), then from tests: `relationships` is a
  foreign key, `unique` with `not_null` on one column is the key, `not_null` is required, and
  `dbt_utils.unique_combination_of_columns` is a composite key. Owners come from `meta.owner` or
  the model's group, and a column whose `meta` says `pii`, `contains_pii` or `sensitive` is
  tagged `pii`. `importDbt({ manifest, catalog })`, `isDbtManifest(raw)`.

Both go through `buildTableModel(tables)`, which a host can feed from anything else that lists
tables, columns and keys (`TableSpec`).

### Data-model analysis

The questions a data analyst brings to a big model, each answered in the left sidebar (one panel
at a time, `Esc` closes it) by a pure contract function a host can call on its own. Every one
also works in the interactive HTML export — see **Interactive HTML**.

- **Field consistency** (Key usage). A name stored more than one way — `uuid` in one table,
  `varchar(36)` in another, nullable in 3 of 42 — wears a *mixed* badge; *Inconsistent only*
  lists just those. Pick one and the panel lists **how it is stored**, each way with its tables;
  pick a way and the canvas narrows to its tables. Types are compared by family
  (`normalizeType`, `sameType`, `DEFAULT_TYPE_ALIASES` — `int4` is `integer`, `varchar(36)` is
  `string(36)`); `fieldUsage(doc, { typeAliases, strictTypes })` reports `variants` and
  `consistent` per name.
- **Data-model checks** join the architecture rules in **Checks**: tables without a primary key,
  undeclared references (`customer_id` with no line to a customer table — with a one-click
  **Fix** that draws it), key type mismatches, references to nothing in the model, compositions
  with an optional key, near-duplicate column names, columns stored inconsistently, polymorphic
  references, field lists an import cut short, columns that look personal but carry no
  sensitive tag (with a **Fix** that tags the row — see *Governance*), the declared-against-observed
  checks under *Data statistics*, and (opt-in) naming conventions. The architecture rules leave
  a data model alone where they would misread it: a loop of foreign keys is not a "synchronous
  cycle", however its lines are drawn. Tune them with
  `dataModelLintRules({ referencePatterns, typeAliases, naming, severity })` in `registry.lintRules`.
  The menu lists the first 30 findings; its first item, **Show all N in a panel**, opens them all
  in the sidebar: filter by severity or text, grouped by rule, each a jump, *Ignore* (tags the
  field or table `lint-ignore:<rule>`, undoable), *Fix*, and *Download CSV*.
- **Impact** (a table's or a field's menu → *Show impact*): what depends on it — every table a
  change or a delete reaches, nearest first, with the key that reached it; what a delete would
  **cascade** to and which keys would **block** it; *Dependencies* flips the question. Hover a
  table to light the chain. `impactOf(doc, { nodeId, fieldId? }, { direction, maxDepth, via })`,
  `impactChain`, `impactHeadline`.
- **Neighbourhood** (node menu → *Focus neighbourhood*): the table and everything within 1–3
  joins, out, in or both, over keys only or any line; the canvas dims to it and any table in the
  list can become the focus. `neighbourhood(doc, ids, depth, { direction, edgeFilter })`.
- **SQL from a route.** Every route in the paths panel has *SQL*: the `SELECT … JOIN …` that walks
  it, in ANSI, PostgreSQL, Snowflake, BigQuery, MySQL or SQL Server, with inner or left joins
  chosen from the keys' nullability (or forced), and warnings where a hop has no key, a join fans
  out (twice over is called out), or a reference is polymorphic. The HTML page remembers the reader's dialect.
  `routeSql(doc, walk, { dialect, join, select })`.
- **Model structure** (View → *Model structure*): **Hubs** ranks tables by betweenness — how many
  shortest routes between other tables run through them (sampled, and saying so, past 1,500
  tables); point at one and the canvas dims to it and its neighbours. **Bridges** lists the tables
  and keys whose loss splits the model ("without it: 3 pieces") and the tables no key joins.
  **Domains** suggests clusters, by Louvain (deterministic: document order breaks every tie). A
  table pointed at from all over the model — `users`, `accounts`, audit tables — belongs to no one
  domain and would pull them together, so it is recognised by where its keys go (joined to five
  or more tables spread over three or more domains, none holding half), listed as **shared**, and
  the rest clustered again; a table at the centre of its own domain (AdventureWorks' `Product`)
  has most of its keys at home and stays in it. A split no better than "all one domain" is not
  offered. Each domain is named after its most
  central table, with its keys inside and out and the partition's modularity; tables joined only
  through shared ones are listed apart. *Colour tables by domain* outlines every card in its
  domain's colour (a view, never the document; shared tables stay uncoloured), a domain in the
  list dims the canvas to it, and *Select* selects its tables so `⌘G` can group them. Tables whose
  keys lead mostly into another group than their own are listed as misplaced.
  `modelStructure(doc, { sharedThreshold })` (the fewest tables a shared one must be joined to,
  default 5), `summarizeStructure(doc, structure)`.
- **Governance** (View → *Governance*): how documented the model is (tables and fields described,
  fields labelled, tables owned), owners and their tables, sensitive columns by tag (`pii`,
  `pii:<category>`, `sensitive`, `confidential`, `secret`), the tables within two key hops of one,
  and — with lineage — sensitive values flowing into columns that are not tagged. Because an
  untagged model would otherwise count nothing, it also lists columns that **look sensitive but
  are not tagged** — names saying an email, a phone number, a date of birth, a national or
  government id, a person's name, an address, an IP address, a card, a bank account or a
  credential (`password_hash` → `secret`) — each with the tag to give it (`pii:email`…). A name
  has to end with the personal word (`contact_email` is an email, `email_promotion` a preference
  about one), and a key can be personal (`PhoneNumber` in a composite key). The same suggestions are an *info* check whose **Fix** tags
  the row; `lint-ignore:dm-untagged-sensitive` on a column or table says "looked, not personal".
  Keys, references and flags about the data (`email_verified`, `has_phone`) are left alone.
  `sensitivityHints(doc, { rules })`, `DEFAULT_SENSITIVITY_RULES`. Tables an
  import cut short are flagged, since their numbers are lower bounds. The **data dictionary**
  downloads from the panel or from Export (*Data dictionary (.md)*, *(.csv)*): every table and
  field with its type, key, references, tags and `description` (a new optional field on rows),
  plus *Nulls* and *Distinct* when the model was profiled.
  `governanceReport(doc)`, `dataDictionary(doc)`, `dictionaryMarkdown`, `dictionaryCsv`.
- **Data statistics** — what profiling found, not what the schema declares. A table's
  `data.model.profile` is `{ rowCount, profiledAt, lastModified, columns: { <name>: { nullRate,
  distinct, min, max, orphanRate } } }` (rates are shares, 0..1); a folder import reads it from an
  entity's `forensics.json` → `dataProfile`, and a host can set it directly. Each field record
  then carries its `profile`; the field grid adds *Nulls* and *Distinct* columns for a profiled
  table (in the editor and the HTML export), the dictionary adds them too, and three checks compare
  declared against observed: a required or key column with nulls, a unique (or one-column key)
  column with fewer distinct values than rows, and foreign-key values that match no row of the
  table they reference. `tableProfile(node)`, `FieldRecord.profile`.
- **Schema changes** (Compare → *Schema changes*): the column-level diff against the baseline —
  tables and columns added, removed or renamed (a guess, with confidence), and a column's type,
  nullability, key, uniqueness, references, label, formula or description changed; references
  added or dropped — each rated **breaking**, **caution** or **safe**,
  filterable, with a Markdown download; Export offers a self-contained *Schema change report
  (HTML)* while comparing. `schemaDiff(base, current)`, `schemaDiffMarkdown`.
- **Saved analyses.** Routes, key usage, key coverage, impact and neighbourhood panels have
  **Save…**: a title, a note, and what it said when saved. They live in the document's validated
  `analyses` list (saving is an undoable edit; Compare ignores them; a folder import keeps them in
  `.better-diagrams/overrides.json`). The toolbar's **Analyses** menu lists them with what each
  says now and how far that **drifted** ("was 44%, now 51%"), opens one (restoring the panel's
  state — view state only), renames and deletes. `getAnalyses()` / `openAnalysis(id)` on the ref;
  `validateAnalyses`, `analysisDrift` in the contract.
- **Column lineage.** Where a column's values come from is not a relationship, so it is its own
  validated collection, `lineage: [{ id, from: FieldRef, to: FieldRef, transform?, job? }]` — never
  an edge, invisible to route search, coverage and impact. Analyses → *Import lineage…* reads
  [OpenLineage](https://openlineage.io) run events with the `columnLineage` facet (a JSON array,
  one event, `{ events }`, or NDJSON), matching datasets to tables by entity name, label or id
  (`public.orders` → `orders`) and columns by name; *Remove lineage* takes it out again. A column
  a link names gets *Trace lineage* on its menu: upstream to what it is computed from, downstream
  to what it feeds, 1–3 links or all, with each transform and job. **View → Show lineage**
  (`settings.lineage: "show"`) draws all of it instead, and so do pictures, decks and pages; an
  export made during a trace draws that one, and a page opens on it. While one is traced the rows
  are marked, other tables dim, and the links are drawn row to row over the canvas — to the card
  standing for a table folded into a chip or a level down — and pointing at a column brightens its
  chain. A
  column a link names but its table no longer lists is marked *not in the model* (the link is
  kept: a table an import cut short may simply not list it). `traceLineage(lineage, ref, { direction, maxDepth })`, `lineageChain`,
  `sensitiveLineage(doc)`, `importOpenLineage(doc, events, { resolveDataset })`, `mergeLineage`.

## Infrastructure zones

A **zone** is a shaped background region tagged to an infra provider. Zones are deliberately *not*
containers — nodes reference one by `zoneId` rather than being parented to it, so a node can sit in
the "Azure West US" zone **and** the "Payments" group at once.

Each zone lists the providers it can be switched between. Switching changes its colour **and which
nodes inside it render**:

```jsonc
{
  "zones": [
    { "id": "region", "label": "Cloud Region", "shape": "rounded",
      "x": 40, "y": 40, "w": 940, "h": 520,
      "providers": ["azure", "aws", "gcp"], "provider": "azure", "z": 0 },

    // A SaaS island drawn on top — higher z, so it claims the nodes inside it
    { "id": "vendor", "label": "Stripe", "shape": "hexagon",
      "x": 660, "y": 340, "w": 280, "h": 190,
      "providers": ["saas"], "provider": "saas", "z": 1 }
  ],
  "nodes": [
    { "id": "sql-az",  "zoneId": "region", "providers": ["azure"] },        // only on Azure
    { "id": "sql-aws", "zoneId": "region", "providers": ["aws"] },          // only on AWS
    { "id": "cache",   "zoneId": "region", "providers": ["azure", "aws"] }, // not on GCP
    { "id": "api",     "zoneId": "region" }                                 // always visible
  ]
}
```

Flip the region to AWS and Azure SQL becomes RDS in place. Flip it to GCP and Redis disappears
too. **Hidden nodes are never deleted** — they stay in the document and come back when the
provider does. `EXAMPLE_ZONED_TEMPLATE` is exactly this diagram; the example app loads it.

| Concept | What it does |
|---|---|
| Per-zone toggle | Segmented control in the zone header (a `<select>` past 4 providers). |
| Global scenario | Toolbar control drives every zone that *offers* that provider; zones that don't keep theirs. |
| Legend | Corner panel listing providers on show, with a count and how many nodes are hidden. |
| Shapes | `rect`, `rounded`, `ellipse`, `hexagon`, `polygon` — the last with draggable vertices (press an edge midpoint to add a point and keep holding to place it; double-click a vertex to remove; drag a vertex past the box edge and the zone grows to hold it). |
| Membership | Assigned on drop using **shape-aware** containment, so an L-shaped zone's notch isn't "inside" it. Overlaps resolve by highest `z`, then smallest area. |
| Moving one | Press anywhere on it and go, the way a node moves — the header chip and the whole interior are both drag surfaces from the first mouse-down, with no click to select first. Nodes sit above it and keep their own presses, and the Select tool (`M`) takes the pointer first, so a rubber band still starts inside a region. **Its members travel with it**, the way resizing one already scaled them — a node nested in a container moves with the container rather than twice, and a member living on a drilled-in level is left where it is. Anything the region is dragged *over* is enrolled on drop, as before. A **locked** zone has no drag surface at all. |
| Where a new one lands | *Insert ▾ → Zone* puts it in the first corner of the visible canvas that is clear of every node and zone, sized to fit the viewport. If no corner is free it goes below the diagram and the canvas pans to it. It arrives selected, so it can be dragged immediately. |

Providers are registry-extensible like everything else:

```jsx
registry={{ providers: { fly: { label: "Fly.io", color: "#8b5cf6" }, aws: { color: "#ff9d2e" } } }}
```

A provider that is **not** registered still works — the zone inspector's *Supports* row takes any
name as free text, which is how you add one without touching the registry. It is named from its id
(`render` reads as "Render", `my-cloud` as "My Cloud") and given a colour derived from that id, so
two hand-added providers never look alike. Register it when you want the real brand colour, a
label the id can't spell, or an icon.

Programmatic control, if you'd rather drive it from your own UI:

```ts
import { setZoneProvider, setAllZoneProviders, visibleElements, activeScenario } from "@mosphere/better-diagrams";

setAllZoneProviders(template, "aws");   // the "show me the all-AWS build" switch
visibleElements(template).nodes;        // Set<string> of what renders right now
activeScenario(template);               // "aws" when uniform, null when mixed
```

> **If you consume `fromReactFlow` directly, pass `base`.** `toReactFlow` omits hidden nodes, so
> without the original document as `base` those nodes are absent from the round-trip and get
> deleted — toggling a zone and back would permanently destroy every provider-specific node. The
> component does this for you.

### Zone styling

A zone stores (or inherits) one colour: its **ink** — the vivid outline colour a human actually
reads. The background fill is **derived** from it as a duller tint (the ink at `opacity`,
composited over the canvas), which automatically reads darker-dull in dark mode and
lighter-dull in light mode. `color` is optional canonical `#rrggbb`; validation also accepts
`#rgb`, CSS 8-digit `#rrggbbaa`, and `#rrggbb/NN` (percent), folding any alpha into the zone's
`opacity` field (an explicit `opacity` wins). `outline` is `solid` (default, never stored) /
`dashed` / `dotted` / `none`; `fill: false` turns the background off entirely.

The zone inspector's colour row shows every provider default plus every custom colour already
used by another zone — matching an existing colour is one click — alongside a native picker for
anything else, and an **Auto** chip returning to the provider's colour. Selection reads as
outline *weight*, not dash, so a deliberately dashed zone stays distinguishable from a selected
one. Exports (PNG/SVG/PDF/interactive HTML) resolve the same `zoneInk`/`zoneFill` formulas the
canvas uses, so they cannot disagree; the legend deliberately stays grouped by provider — a
recoloured zone is still hosted where it is hosted.

### Colour tokens

Beyond the base tokens, the `theme` prop reaches the warning and comparison colours
(`diffAdded/diffRemoved/diffChanged`, `warn`/`warnStrong` for deprecated's salmon→red,
`overdue`, `hazardInk`/`hazardTape`), the shadow ink, the strength of a lit path's glow
(`glowAlpha`, `glowBlur` — `LIGHT_THEME` tightens both), `colorScheme` (which native date pickers,
select popups and scrollbars follow), and three record tokens — `edgeColors`, `seqAccents` and
`nodeAccents` — that fan out to per-entry CSS variables (`--as-edge-sky`, `--as-seq-database`,
`--as-node-service`).

**`LIGHT_THEME` retunes all of them**, and clears WCAG AA throughout: the fixed palettes were
picked for the dark canvas (sky `#38bdf8` sits at ~2.2:1 on a light page, and the node-kind
accents that colour every eyebrow, icon and PK/FK badge sat between 1.6 and 2.5:1) and darken to
legible counterparts in light mode, on canvas and in every export. A node's own `color` still
wins over both, and the registry's accent remains the fallback for a kind the theme doesn't
name — including one a host registers.

Five more are the controls' own: `buttonBg`, `buttonText` and `buttonBorder` (a button at rest;
absent, a ghost), `controlRadius` and `controlHeight`. `THEME_TOKENS` lists every token;
`mergeThemes` lays themes over each other, merging the three record tokens per entry.

Two things the theme is deliberately not responsible for. **Dimmed states fade the box, not the
words**: `deprecated`, `retired`, ghosted and tag-filtered nodes recede by dulling their frame,
icon and description while the title and the status word stay legible (the word "deprecated"
reads at 4.95:1 in light mode, where it used to be 1.88:1) — because hover-to-restore does
nothing for a keyboard, a touch screen, or a PNG. And **provider segments derive their ink from
the provider's own colour** rather than the theme's, so a host that registers a pale brand still
gets readable text on it.

## Extending it

Plain records, shallow-merged over the built-ins — node kinds, icons, exporters, providers,
lint rules, relationship kinds. Omit a key to keep the built-in, pass a partial to override it,
pass `null` to remove it:

```jsx
<ArchitectureStudio
  registry={{
    nodeKinds: {
      lambda: { label: "Lambda", accent: "#fb923c", icon: "lambda" },
      region: { label: "AWS Region", container: true },   // nodes can nest inside it
      queue: null,                                         // remove a built-in
    },
    icons: { lambda: ["M4 4h6l7 16h3", "M20 4h-5L8 20H4"] },  // 24x24 viewBox paths, stroke only
    exporters: { terraform: myExporter, pdf: null },
    relationKinds: {
      composition: { label: "Master-detail" },                 // a source's own name for a built-in kind
      ownership: { label: "Ownership", color: "emerald" },     // a new kind, over the plain reference line
    },
    promptExtraRules: "- This org runs on AWS; prefer lambda for compute.",
  }}
/>
```

**Icons.** Ninety-five built-in glyphs, listed by `ICON_NAMES` and offered in the node
inspector's picker, in four sets. The C4 primitives (`user`, `server`, `database`, `cloud`,
`globe`, `box`, `shield`, `lock`, `layers`, `code`, `doc`, `mail`, `gear`, `bolt`, `window`,
`mobile`, `users`, `sparkle`). The roles a real diagram keeps needing — `balance` for a load
balancer, `share` for a topic or a mesh, `grid` for a replica set, `branch` for a pipeline, `key`,
`chart`, `search`, `filter`, `folder`, `sync`, `cpu`, `terminal`, `clock`, `calendar`, `bell`,
`card`, `cart`, `activity`, `eye`, `warning`, `check`, `link`, `image`, `video`, `pin`, `robot` and
`flask`. Six more for software: `brain` (what an agent reasons or remembers with, beside
`sparkle` for a model and `robot` for an agent), `braces` for an API or a schema, `function`
for a serverless one, `webhook`, `puzzle` for a plugin or an integration, and `workflow` for a
pipeline. And what stands on a diagram without being a box of software:

| | |
|---|---|
| People | `actor`, `admin`, `headset`, `developer`, `guest`, `badge` |
| Places | `building`, `bank`, `factory`, `store`, `hospital`, `school`, `home`, `warehouse` |
| Devices | `laptop`, `desktop`, `tablet`, `watch`, `printer`, `camera`, `microphone`, `router`, `sensor`, `disk` |
| Things that move | `truck`, `car`, `plane`, `ship` |
| The network | `wifi`, `antenna`, `satellite`, `firewall`, `plug` |
| Everyday things | `chat`, `phone`, `coin`, `wrench`, `bug`, `lightbulb`, `tag`, `flag`, `star`, `receipt`, `briefcase` |

All one stroke-only 24×24 idiom, so the same path data drives the canvas, the SVG export and
the Canvas2D raster export. `"none"` opts a node out.

The picker shows each glyph beside its name and searches by what an icon stands for —
"postgres" finds `database`, "stripe" finds `card`, "helpdesk" finds `headset` — and under it the
inspector **suggests** up to four icons from the box's own name and description (*Orders DB*
offers `database` and `cart`), one click each. A registry's own icon is suggested when its name
is one of the words.

**Your own icons.** `registry.icons` takes an icon either way. Path data on the 24×24 grid is
stroked in the node's colour like the built-ins, and follows the theme. A whole SVG, as a
string, is for a logo or a mark with colours of its own:

```jsx
registry={{
  icons: {
    lambda: ["M4 4h6l7 16h3", "M20 4h-5L8 20H4"],
    payroll: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#0f766e"/>…</svg>',
  },
}}
```

An SVG is a document, so it is checked before it is used, in two layers. It is only ever shown
as a picture (an `<img>` on the canvas, an `<image>` in an exported SVG, `drawImage` on a
canvas), where a browser runs nothing in it and loads nothing for it: that is the guarantee,
and the reason never to put the markup itself into a page. And it is parsed, strictly, and
rebuilt from what a picture is made of — shapes, text, gradients, filters, references to
itself — so scripts, event handlers, foreign content, animation, links and anything naming
another file are left out. Markup that isn't well-formed, or is over 64 kB, is refused rather
than repaired. `svgIconDataUrl(svg)` is that check, the same in a browser and on a server: the
`data:` URL the editor will show, or `null` for one it won't take, in which case a new name stays
unknown and a built-in's name keeps the built-in. A node asking for an unknown name draws as
an unknown icon does: an actor or an icon its kind's own, a card none — and validation reads the
name as `"none"`, so a document saved while a host's SVG is refused loses the name. A `<style>`
that reaches outside the picture (an `@import`, a `url()` to another file, an `@font-face`) is
left out whole, so the picture draws without it. So is a picture whose `<use>` references, each
drawn as what it points at, come to more than 5,000 elements, or lead round in a loop: a few
hundred bytes of nested `<use>` can otherwise freeze every reader. Stroke paths are refused when
they hold anything but path commands and numbers. A picture keeps its own
colours rather than the node's. The PNG and PDF exporters load them first; a host drawing to a
canvas itself (`renderTemplateToCanvas`) awaits `loadIconImages(registry)` before it does.

### Actors and icons: what is not a box

Some things on a diagram are not boxes of software: the people who use the system, a laptop
in the field, a clinic, a delivery truck. Two kinds draw as **the icon alone** — no card, no
outline — with the name beside it:

```json
{ "id": "staff", "kind": "actor", "label": "Clinic staff", "icon": "headset", "w": 64, "h": 64 }
{ "id": "site",  "kind": "icon",  "label": "Riverside clinic", "icon": "hospital", "captionSide": "right" }
```

- **`actor`** is someone who uses the system — UML's actor, C4's Person. Its icon is `user`
  unless the node names another (`admin`, `developer`, `headset`, `users`).
- **`icon`** is anything else, wearing whichever icon the node names — a built-in, or the host's
  own, a whole SVG included.
- **The size is the box.** `w` and `h` are the icon's size: 48 by default, twice an icon inside
  a card. Drag a corner to scale it (it keeps its proportions), or pick S, M, L or XL (32, 48,
  72, 96) in the inspector.
- **The name stands beside it**: under the icon, or on the first side no line uses — above,
  then right, then left. `captionSide` (`"bottom"`, `"top"`, `"right"`, `"left"`; **name:** in
  the inspector) puts it on a side and keeps it there. The same field places the name of an
  event or a gateway.

Both are on the **Insert** menu, in the legend's key and in every export; lines attach to the
icon's box as to any node. Auto-layout leaves room for the name on both sides, a picture export
grows to hold a name on an outer side, and icons resized together or inside a resized zone
stay square. An actor exports to C4-PlantUML as `Person` and to a sequence diagram as an actor;
an `icon` is not a C4 element and exports as a plain `rectangle`. A `client` is an application
(`Container`) in a document that has actors or states its level, and the `Person` it always was
in one that has neither. The bare look is these two kinds': a registry kind of its own with
`shape: "icon"` is drawn bare, but is sized and captioned as a card is. (The `person` *shape*
— a head on a card, as C4 draws one — is still there for a registry that prefers it, and a
document's own `"person"` kind is left the card it always was.)

A registered kind shows up in the inspector dropdown **and** in the generated system prompt, so
the model can emit it too. `example/src/extensions.js` demonstrates all of it.

Validating the same documents anywhere else — a server, a pipeline, a test — needs the same
vocabulary, or a custom kind is "repaired" into a `service` and a custom container loses its frame
styling. `registryValidateOptions(createRegistry(extensions))` is the options object with all of it;
pass it to `validateTemplate`, `validateTemplateReport` or `diagramJsonSchema`. A kind it doesn't have
is reported and becomes a `service`.

**A kind nobody registered is kept.** The editor draws it as a plain card under its own name (a
frame, where the document uses it as one) and saves it as it was written; Checks lists it, with a
fix when it is a known kind misspelt. `validateTemplate(doc, { ...options, keepUnknown: true })` reads
the same way, for a program that opens and saves such documents, and `ownVocabulary(doc)` says which words those are. Without `keepUnknown`, as for a model's
reply, an unknown kind still becomes a `service`.

### Host hooks: rules, menus, marks and fields

The registry adds vocabulary. These props add behaviour, and none of them changes anything
until it is passed.

**Rules.** `onBeforeChange(next, previous)` is asked before an edit lands, whether it came from
the canvas, the inspector, a paste, an AI reply or the `ref`. Return `false` to refuse it: the
canvas goes back to `previous`, nothing is added to undo, and `onChange` never fires. Return a
string to refuse with your own wording, or return a document to commit that instead. It is not
asked for undo and redo, nor for a new `value`.

```jsx
import { taskStateChanges } from "@mosphere/better-diagrams/contract";

<ArchitectureStudio
  onBeforeChange={(next, previous) => {
    // Nobody but a reviewer finishes a task.
    if (taskStateChanges(previous, next).some((c) => c.done) && !user.isReviewer) {
      return "Only a reviewer can mark a task done";
    }
    // Nothing tagged "core" is deleted.
    const kept = new Set(next.nodes.map((n) => n.id));
    if (previous.nodes.some((n) => n.tags?.includes("core") && !kept.has(n.id))) return false;
  }}
  isValidConnection={({ source, target }, template) => source !== target}
/>
```

`isValidConnection` covers one gesture: it is asked when a connection drag is let go on a node,
and `false` leaves no line behind. A connection that arrives another way (a paste, swapped
ends, an AI reply, the `ref`) is not put to it, so a rule that must always hold belongs in
`onBeforeChange`. A refused `ref.setTaskState` returns `false`, and a refused `ref.update`
returns the document that was there before.

**Menus.** `contextMenuItems(target)` returns rows for the right-click menu, shown above the
editor's own. `target.kind` is `"node"`, `"edge"`, `"zone"` or `"pane"`, and `target.selection`
is what the menu acts on.

```jsx
contextMenuItems={({ kind, selection }) =>
  kind === "node" && selection.nodes.length === 1
    ? [{ label: "Open in tracker", onSelect: () => openTicket(selection.nodes[0]) }]
    : []
}
```

**Marks.** `nodeDecorations` puts live state on nodes without putting it in the document: a
`badge` (text or any React node) on the card's top edge, a `ring` round it in any CSS colour,
a `title` for the badge's tooltip and a `className` for styling of your own. They are drawn on
the canvas only. Keep the object's identity stable while nothing changed, so cards don't
re-render.

```jsx
nodeDecorations={{ api: { badge: "Failing", ring: "#dc2626", title: "2 alerts firing" } }}
```

**Fields.** Every node and edge has a `data` bag the editor carries and never reads.
`dataFields` gives the node inspector inputs for it, under a Data caption. A field is
`{ key, label, type, options, kinds, placeholder }`; `type` is `"text"` (the default),
`"number"`, `"checkbox"` or `"select"`, and `kinds` limits it to those node kinds. An emptied
field removes its key.

```jsx
dataFields={[
  { key: "ticket", label: "Ticket", placeholder: "ABC-1" },
  { key: "tier", label: "Tier", type: "select", options: ["gold", "standard"] },
  { key: "sprint", label: "Sprint", kinds: ["task"] },
]}
```

## Style rules: a document's own look

A document can say how its elements look by what they hold. `settings.styleRules` is an ordered
list of rules, each a condition and a style; `settings.dataFields` names the custom fields its
nodes carry in `data`, and the node inspector offers an input for each. Together they let a model
invent a field ("has a person validated this agent's work?"), decide what each value looks like,
and hand a person a checkbox to change it, with no host code at all.

They are for **state that changes** — an agent's run moving from queued to running to passed,
work waiting on a person to validate it, a confidence score that moves, what a proposed change
adds or removes — not for a diagram whose look never changes, which a node's own `color`,
`status`, `tags` and kind already dress, and not for task progress the built-in fields (`done`,
`stage`, `settings.taskStates`) already carry. The rules are set up once; from then on an agent
reporting progress writes only the values in `data`, and the look follows. The system prompt
tells a model exactly that, and to leave all three out otherwise:

```jsonc
{
  "nodes": [
    { "id": "api", "label": "Payments API", "kind": "task", "data": { "agent": "coder", "status": "passed" } },
    { "id": "spec", "label": "Write the spec", "kind": "task", "data": { "status": "passed", "agentValidated": true } }
  ],
  "settings": {
    "dataFields": [
      { "key": "agentValidated", "label": "Checked by agent", "type": "checkbox", "kinds": ["task"] },
      { "key": "status", "type": "select", "options": ["queued", "running", "passed", "failed"] }
    ],
    "styleRules": [
      {
        "id": "awaiting-review", "label": "Awaiting review", "kinds": ["task"],
        "when": { "all": [{ "field": "data.status", "equals": "passed" }, { "field": "data.agentValidated", "notEquals": true }] },
        "style": { "border": "amber", "borderStyle": "dashed", "borderWidth": 2, "badge": "Awaiting review" }
      },
      {
        "id": "validated", "label": "Validated", "kinds": ["task"],
        "when": { "field": "data.agentValidated", "equals": true },
        "style": { "fill": "green", "border": "green", "badge": "✓ Validated" }
      },
      {
        "id": "unverified-handoff", "label": "Unverified handoff", "target": "edge",
        "when": { "not": { "field": "source.data.agentValidated", "equals": true } },
        "style": { "color": "amber", "style": "dashed" }
      }
    ]
  }
}
```

Tick **Checked by agent** on *Payments API* and its card turns green, its outgoing lines go back
to plain, and the legend's counts change. A flag nobody has set is simply absent from `data`, and
absent reads as "not true". The examples in `templates/examples/software-factory/`,
`architecture/`, `delivery/` and `operations/` all dress themselves this way.

**What a rule says.** `target` is `"node"` (the default) or `"edge"`; `kinds` limits a node rule to
those kinds; `label` puts it in the legend, and `description` is that row's tooltip. A rule
without `when` styles everything its target and kinds allow. Rules apply in order and later ones
win property by property, the way stylesheet rules do. Badges add up, three to a card.

| Node style | | Edge style | |
|---|---|---|---|
| `accent` | the node's colour: icon, eyebrow, wash | `color` | the line and its heads |
| `fill`, `fillOpacity` | a tint of the card, 0.05–1 (default 0.18) | `style` | `solid`, `dashed`, `dotted` |
| `border`, `borderStyle`, `borderWidth` | the outline; style `solid`, `dashed`, `dotted` or `none`; width 1–6 | `width` | 1–6 px |
| `ring` | a halo just outside the card | `opacity` | 0.15–1 |
| `text`, `strike` | the title's colour; struck through | `animated` | dashes flow along it (canvas only) |
| `opacity` | 0.15–1; hover and selection bring it back | | |
| `icon` | an icon in place of the node's own | | |
| `badge`, `badgeColor` | a short chip on the top edge | | |
| `pulse` | the ring breathes (canvas only) | | |

A colour is a hex (`#rgb`, `#rrggbb`, `#rrggbbaa`) or a name from `STYLE_COLOR_NAMES` (`green`,
`amber`, `rose`, `sky`, …). Frames take the same node style: the ink, the wash, the outline and the
badges, which sit on the right.

**What a condition asks.** A test reads one `field` and checks it with any of `equals`,
`notEquals`, `in`, `notIn`, `exists`, `gt`, `gte`, `lt`, `lte`, `contains` and `startsWith`; every
operator given must hold, so `{ "field": "data.score", "gte": 0.4, "lt": 0.7 }` is a range.
`{ "all": [...] }`, `{ "any": [...] }` and `{ "not": ... }` combine tests.

- **Fields.** `data.<key>` (dots go deeper), any of the element's own fields but its geometry
  (`kind`, `status`, `tags`, `priority`, `done`, `team`, `assignees`, `date`, `relation`…),
  `parent.<field>` on a node, and `source.<field>` / `target.<field>` on an edge.
- **Computed fields**, which the editor works out: `$state` (a task's state, in the document's own
  words), `$blocked`, `$ready`, `$overdue`, `$reached` (a milestone), `$children`, `$in`, `$out`,
  `$degree`, `$gated` (waits on an open gate), `$critical` (decides when the plan ends), `$slack`
  (weekdays it can slip), `$slip` (days its due date is past the baseline), `$stale` (running, and silent past
  `settings.heartbeat`), `$sinceUpdate` (minutes since `data.updatedAt`) and `$quietFor` (the same,
  in words: `45m`, `3h`, `2d`).
- **Comparisons.** A field holding a list passes when any one item does. Equality is loose between
  kinds: `3` equals `"3"`, `true` equals `"true"`, and `null` equals a missing value. `contains`
  and `startsWith` ignore case. `gt`/`lt` compare numbers as numbers, date-times by time, and other
  text as text, so `YYYY-MM-DD` dates order by date. `"$today"` is today, and `"$now-30m"` (or
  `+2h`, `-7d`) a moment from now.
- **Badges that read a value.** A badge may name fields in braces, `"Attempt {data.attempts}"`
  or `"Stalled · {$quietFor}"`, filled in per card and cut to 24 characters; the legend shows
  `…` in their place.

Two shorthands a model reaches for are written out on load: `{ "data.agentValidated": true }` means
`{ "field": "data.agentValidated", "equals": true }`, and a list of conditions means `all` of them.

**Style is data, never CSS.** A document is something people open from anywhere, and something a
model writes from whatever it read. So a rule cannot carry a selector, a `url()`, a stylesheet or
a script: a colour is a hex or a name from a fixed list, a number is clamped, a word comes from a
short list, and a badge or label is capped and drawn as text. A rule styles the elements it
matches and nothing else, so a hostile file can't restyle the editor around the diagram or cover a
warning. Conditions have no regular expressions and are bounded in depth (`MAX_CONDITION_DEPTH`)
and size (`MAX_CONDITION_TESTS`). A condition is read in full or not at all: a rule with any part
it can't read (a misspelt operator, a path through `__proto__`, one test too many) is dropped,
because leaving that part out would mark more than its author meant. `validateTemplateReport` says
what it dropped and why, with a JSON Pointer:

```
/settings/styleRules/0/style/background  "background" isn't a node style property, so it was dropped. A node rule takes accent, fill, …
/settings/styleRules/1/style/fill        "url(https://…)" isn't a colour a rule can use (a hex, or a name such as green or amber), so it was dropped.
```

**On the canvas and in every export.** The legend has a **Styles** section: each labelled rule, a
swatch of its look, and how many elements it marks now. A row is a toggle that keeps what the
rule marks bright (cleared from the highlight strip). The inspector names the rules that style the
selected node. The PNG, PDF and SVG exports and the interactive HTML page draw the same look and
the same key; `pulse` and `animated` move on the canvas only, never under reduced motion. A
picture of a drilled level, a timeline slice or a selection judges the rules on the whole
document, as the canvas does, so a node's parent, children and lines are its real ones; its key
counts what the picture draws. The interactive page draws each element as the rules styled it at
export, and doesn't restyle when a check is ticked there.

**A host's own rules.** `styleRules` on `ArchitectureStudio` takes rules in the same vocabulary,
applied after the document's so they win, and reaching the exports too (one that shares a
document rule's id gets a suffix, so each keeps its own legend row). They are never saved:
a host can dress every document its own way while the model only writes `data`.

```jsx
<ArchitectureStudio styleRules={[{ kinds: ["task"], when: { field: "data.agentValidated", equals: true }, style: { ring: "#16a34a" } }]} />
```

The same machinery is pure and dependency-free in the `contract` entry, for a server, a CI check
or a file watcher:

| Function | What it does |
|---|---|
| `styleRuleMatches(doc, { extraRules, today })` | Every matched node's and line's resolved look, the counts, and who each rule matched |
| `styleLegend(matches)` | The legend rows: label, swatch, count |
| `nodeMatches(doc, id, condition)` | Whether one condition holds for one node |
| `validateStyleRules(raw)` / `validateDataFields(raw)` | What validation keeps |
| `styleRuleIssues(raw)` | What it dropped, and why |
| `dataFieldsFor(kind, host, document)` | The inspector's fields for a kind: the host's, then the document's |

The model learns all of it from the system prompt, which is built from the same lists the
validator checks, and the JSON Schema describes it for editors and other languages. The schema is not one
to hand a model API as its structured output: those take a part of JSON Schema only, and Claude's refuses
this one for its number limits and its maps with free keys. Give the model the prompt, and read its reply
with `parseLlmTemplateReport`.

## Software factories: agents' work, gates, links and history

A diagram can be the live board of work that agents do. Four more primitives cover what a
software factory needs beyond style rules, each optional, each validated as data, and each taught
to a model by the system prompt only for diagrams that track agents' work.

**Gates: what a task waits on that isn't a task.** An approval, access, a decision, an environment.
A gate is not a node; it is a speech bubble rising from the task's blocked check ("Needs:
Security sign-off", "+1" when more are open), or over a milestone's top point. Pressing it (or
the blocked check) grows it into a panel of what the task waits on: the unfinished tasks first,
each a way to go to it, then each gate with the verb that fits it, never a checkbox:

- a person's sign-off (`"setBy": "person"`) has **Approve**, which only a person in the editor can
  do;
- any other gate has **Confirm**: yes, it holds now;
- a gate with an `until` condition opens by itself when that holds on the node's own data. It
  says what it is watching and its value now ("Opens by itself · Error rate now 3.4"), with a
  quiet **Override** for a person who decides to go ahead anyway.

What was just done stays a moment ("✓ Confirmed by Ana · just now") with **Undo**; a change undone
within the minute leaves nothing in the run history. A met gate is `"met": true`; the inspector's
**Waits on** section is where gates are added, removed or opened again. A task with an open gate
is blocked (`$blocked`, `$gated`), and a gated milestone isn't reached. Up to eight per node;
`gateWatch(gate, node)` says what one that opens by itself is watching.

```json
{ "id": "ship", "label": "Ship", "kind": "milestone",
  "gates": [{ "id": "window", "label": "Release window open", "setBy": "person" },
            { "id": "ci", "label": "CI green on main", "until": { "field": "data.ciGreen", "equals": true } }] }
```

**More than one link.** `links` holds a node's artifacts beyond its `url`: pull requests, CI runs,
logs, documents, each `{ "url", "label", "kind": "pr" | "ci" | "log" | "doc" | "other" }`, up to
twenty. A card with several shows up to three link icons stacked with a slight offset; pressing
them opens a chooser listing every one. `file:` links open the other diagram, as `url` does.

**Metrics live one level down.** Cost, tokens, duration, coverage are `metric` nodes inside the
step they measure (`parentId` the step, `data: { "value": 12.4, "unit": "$", "target": 20 }`), so
the level above stays quiet and a click on the step shows its numbers. A metric's card reads
"$12.4  target $20" in large type, and grows to fit it.

**Stalled runs.** Every report an agent makes stamps `data.updatedAt`. `settings.heartbeat`
(`{ "after": "15m" }`, the default, and `"when"`, a condition saying which elements are running,
default `data.status = "running"`) says when silence means stalled; `$stale` and `$quietFor` style
it, so a card whose agent died reads "Stalled · 2h" without anyone polling.

**Checked by an agent, approved by a person.** `data.agentValidated` is the default check mark: an
agent sets it when its own checks pass. When a person's sign-off is wanted too, and only then
(the system prompt says so), `settings.dataFields` declares a field of type `approval`, such as
`humanValidated`. The inspector shows it as an **Approve** button that records who and when
(`{ "by": "Ana", "at": "…" }`); the web app asks for your name in Settings, and VS Code takes
`git config user.name`. Nothing but a person in the editor sets it: an update that tries is
refused, and an edit to the file from outside the editor is put back on load, with a note saying
so and the corrected file written back. That is a guard, not a signature: anyone who can write
the file can write anything, but no agent sets it by accident.

**Run history.** `events` (the newest 500) records each change to a node's state: when, which
node, who (`agent:coder`, `person:Ana`), what was set and what it was before. Agents' updates and
the editor append it; nobody writes it by hand. **History** on the toolbar steps the canvas back
through it, moment by moment, showing each card as it stood and saying what changed and who
changed it; the inspector lists one node's history, each line a step back to that moment.

**Updating state without rewriting the file.** An agent reports progress as a patch, addressed
by node id, instead of writing the whole document:

```json
{ "by": "agent:coder",
  "nodes": {
    "api":    { "expect": { "data.status": "running" }, "data": { "status": "passed", "agentValidated": true } },
    "schema": { "increment": { "attempts": 1 } },
    "ship":   { "gates": { "ci": true }, "links": [{ "url": "https://github.com/acme/shop/pull/412", "kind": "pr" }] }
  },
  "heartbeat": ["build"] }
```

`applyStatePatchToText(text, patch)` rewrites only the touched nodes' text and the history, so a
reviewer's diff shows what moved and nothing else. `expect` refuses a node someone else moved on
since; a person's approval or a person-only gate is refused; each refusal names the node and why,
and the other nodes still apply. `applyStatePatch(doc, patch)` does the same on a parsed
document. From a shell:

```sh
npx bd-state set plan.json patch.json --by agent:coder   # or - to read the patch from stdin
npx bd-state heartbeat plan.json build
npx bd-state fix plan.json        # heal damaged JSON (fences, trailing commas, a cut-off end), and list what was lost
npx bd-state history plan.json api
```

`fix` keeps a kind or an icon it doesn't know, and names it: it may be your registry's. A tool of your
own that writes diagrams back does the same with `validateTemplate(raw, ownVocabulary(raw).options)`.

In VS Code and over MCP, agents get the same through the `update_better_diagram_state` tool,
and `validate_better_diagram` takes `fix: true` to repair a file as the editor would read it.

| Function | What it does |
|---|---|
| `applyStatePatch(doc, patch, { now, actor })` / `applyStatePatchToText(text, patch, opts)` | Apply an agent's update; what applied, what was refused and why, the events it added |
| `stateAt(doc, at)` / `stateEvents(prev, next, { at, by })` | The document as it stood at a moment; the events between two documents |
| `guardPersonFields(next, prev)` | Put back what only a person sets, changed outside the editor |
| `openGates(node, byId)` / `gatedWork(doc)` / `gateWatch(gate, node)` | A node's open gates; every gated node; what one that opens by itself is watching, now |
| `metricText(data)` | A metric's value line |
| `hangAbove(node)` / `GATE_BUBBLE_ROOM` | The room an open gate's bubble takes over its box; Arrange and Polish keep it clear |

Six examples use all of it, in `templates/examples/` by use: `software-factory/agent-pipeline`
(nested: each stage opens onto its agents' steps and their metrics), `software-factory/human-sign-off`,
`delivery/release-train` (nested: epics open onto team work), `delivery/incident-response`,
`architecture/platform-migration` (nested: services open onto their internals and latency) and
`operations/nightly-data-pipeline`.

## Importing: Mermaid, BPMN, DBML and the rest

A diagram that is already in another format opens as one of ours, laid out and editable:

| Format | Files | What is read |
|---|---|---|
| **Mermaid** | `.mmd`, `.mermaid` | flow chart, sequence, class, entity–relationship, state, Gantt, mind map, quadrant, user journey, architecture, C4 and Wardley |
| **PlantUML** | `.puml`, `.plantuml`, `.iuml`, `.pu` | Sequence, class, entity, state, use case, component and deployment diagrams, mind maps, work breakdowns, and C4-PlantUML. Activity diagrams and Gantt charts aren't read |
| **BPMN 2.0** | `.bpmn`, `.bpmn2` | pools, lanes, every element of the [method pack](#method-packs), and where they stand |
| **ArchiMate** | `.xml` | a model in The Open Group's exchange file: a diagram for each of its views, as it stands there. See [below](#archimate-models) |
| **DBML** | `.dbml` | tables, keys, enums, groups, notes and references |
| **Prisma** | `.prisma` | models, enums and relations |
| **SQL** | `.sql`, `.ddl` | see [Loading a schema](#loading-a-schema) |
| **dbt** | `manifest.json` | see [Loading a schema](#loading-a-schema) |
| **A task list** | `.csv`, `.tsv` | tasks, dates, owners and what each waits for: see [Task graphs](#task-graphs) |
| **A staff list** | `.csv`, `.tsv` | names, jobs, teams and who each person reports to: see [Organisation charts](#organisation-charts) |
| **Markdown** | `.md`, `.mdx` | every block in it that is in one of these formats. With none, its headings and bullets as a mind map |

- **In the editors**: **Import → Open file…**, drop the file on the canvas, or paste its text on the canvas or in the box a
  new file starts with. Pasted into a diagram that has something in it, boxes land beside what is there; a file
  opens as a new one where the app keeps several, and asks before it replaces anything. A page with several diagrams, or a model with several views, asks which to take.
- **From a terminal**: `better-diagrams import docs/flow.mmd` writes `docs/flow.json`. Of a Markdown page it takes every
  diagram, each into a file named after its heading, or one with `--pick 2`; of a model, every view.
- **For an agent**: `import_better_diagram`, which `better-diagrams mcp` serves.
- **In VS Code**: **Better Diagrams: Import Diagram…**, in the palette, and on such a file in the Explorer but for an
  `.xml` or a `.json`, which are mostly something else.
- **From code**: `readDiagrams(text, { name })` in `@mosphere/better-diagrams/formats` returns `{ format, diagrams, unread }`.
  Each diagram has its `doc`, a line that says what it is, and `notes`. `placeImported(doc)` lays it out.
  `diagramFormatOf(text, name)` says which format a text is in, or `null`.

**Nothing is dropped without a word.** What a format says and a diagram here has no place for, and a line that can't be
read, are listed with their line numbers: in a bar over the canvas, in the command's output, and in the tool's answer.
What these exports write comes back as the same boxes, lines and rows. Mermaid and PlantUML text carries what the format
has no words for in comments (`%% data of orders: owner=Sales`), and BPMN and ArchiMate files in attributes and properties
of our own; other tools pass over both. Zones, colours and column lineage aren't in Mermaid or PlantUML text. SQL and DBML
say what a schema does, and no more: tables, columns, keys, lists of values and descriptions.

### ArchiMate models

Archi, and most tools that keep an enterprise's models, write The Open Group's exchange file (*ArchiMate Model Exchange
File Format*, version 3.1). In Archi: **Export → Model To Open Exchange File…**, and **Import → Model From Open
Exchange File…** to read one. Archi's own `.archimate` file isn't read; opening one says this.

- **In**, each view is a diagram: every element by its own kind, open round what is drawn inside it, with its
  documentation and properties, each relationship with its arrows, notes, visual groups, and everything where it
  stands. The drawing is stretched until each name fits. A colour comes along where it sets a box apart from others of its layer.
  A picture of another view links to that diagram. A model without views is one diagram, its folders as groups.
- **Out**, the diagram is a view, and the inside of each closed box another, opened from it. A box drawn inside another
  becomes a relationship in the model as well: composition, aggregation or assignment, whichever suits the two. A process,
  a service and the like get the layer of what does them, as ArchiMate 3 wants. A box that isn't ArchiMate's is written
  as the nearest element, and the command says which.
- What the file has no word for is kept in one property, `better-diagrams`, so a file written here comes back as it was.
  Other tools show the property and keep it.
- A relationship drawn to another relationship, a view's viewpoint, and elements in none of the views are named in the notes, and don't come in.

## Exports

PNG, PDF, SVG, PowerPoint, Excel, template JSON, Content/Layout JSON (the split — see above), React
Flow JSON, Mermaid, PlantUML, BPMN 2.0, ArchiMate's exchange file, SQL and DBML ship built in. The
image formats render from one emitter: `emitTemplate(template, registry, palette, { mode })`
produces a backend-neutral command list that `renderTemplateToCanvas` and `renderTemplateToSvg`
both replay — through the **same** edge geometry the screen uses — so PNG, PDF, and SVG can never
disagree with each other or the editor. The `palette` (see `ExportPalette`, `DARK_EXPORT_PALETTE`,
`LIGHT_EXPORT_PALETTE`) recolours an export without touching its layout; the editor passes one
derived from the active `theme`, so a light-mode app exports light images automatically.

**Text formats.** Each is in the Export menu when the document has something to say in it, and
`better-diagrams export <file.json> --as <format>` writes the same from a terminal:

| `--as` | File | For |
|---|---|---|
| `mermaid` | `.mmd` | the Mermaid type that fits: `flowchart`, `sequenceDiagram`, `classDiagram`, `erDiagram`, `stateDiagram-v2`, `gantt`, `mindmap`, `quadrantChart`, `journey`, `wardley-beta` or `ishikawa-beta` |
| `markdown` | `.md` | a page with a diagram for each level, and what each box is |
| `plantuml` | `.puml` | The diagram that suits it: classes, entities, states, use cases, components, `@startmindmap`, `@startwbs` for an organisation chart, a sequence. A system, and anything else, is C4-PlantUML |
| `bpmn` | `.bpmn` | BPMN 2.0 with its layout, for a modeller or an engine's editor |
| `archimate` | `.xml` | the model and its views, in [ArchiMate's exchange file](#archimate-models) |
| `sql`, `dbml` | `.sql`, `.dbml` | a data model's tables and keys; SQL as PostgreSQL takes it |
| `dictionary-md`, `dictionary-csv` | `.md`, `.csv` | every table and field |
| `tasks-csv`, `tasks-md` | `.csv`, `.md` | a plan's tasks, or a report on it |
| `people-csv` | `.csv` | everybody in an organisation chart, with their job, team and manager |
| `threats-csv` | `.csv` | every [threat](#threats): what it is on, how bad, what was decided and why |
| `hotspots-csv` | `.csv` | the [ranking](#hotspots-what-to-work-on-first): each box's number, how many rely on it, and what they are |
| `boundary-xlsx` | `.xlsx` | an Excel sheet of the [boundary maps](#exports) below |
| `pptx`, `html` | `.pptx`, `.html` | the deck and the page below |

Mermaid draws one level; the boxes inside others are named in the message that follows, and `markdown` has every level.
See [Importing](#importing-mermaid-bpmn-dbml-and-the-rest) for the way back.

A spreadsheet works out a cell that begins with `=`, `+`, `-` or `@`, so a `.csv` has an apostrophe before any text that
does: a box called `=1+1` is `'=1+1` there. Plain numbers have none, and importing the file takes it off again.

**PowerPoint (.pptx)** is a deck of native, editable shapes rather than a picture: one slide per
level — the top canvas, then the inside of every card that has one, and the boundary map of every box
or group that has one, inferred or made — with each linking to its slide and back. Every box is one PowerPoint shape holding its own name (a cylinder
for a database, a diamond for a decision, the flowchart shapes for a process), every line a
connector glued to the two boxes it joins, so PowerPoint re-routes it when a box is moved;
groups are real groups, and icons are vector shapes. It is dressed in the same palette and look
as the PNG and SVG. The slide is 16:9 and grows rather than set text under 8pt. The writer is
hand-written OOXML with no dependency, loaded only when a deck is exported. The deck opens on a
title slide — the title, `meta.description`, and a contents list linking to every level (past
42 of them, to those with something inside) — and each slide carries speaker notes: the level's own description, and every box on it that has
one. A document with [threats](#threats) ends with a table of them, editable as one. **PowerPoint, as a hierarchy (.pptx)** exports the levels as the hierarchy view reads them:
cells as rounded rectangles holding their names, elbow connectors glued between them, and a
slide for each level and fold the view drills into, linked as the view drills. Sequence diagrams
export to PowerPoint too: participants, dashed lifelines, messages styled sync, async or reply,
activations, fragments and notes, on one slide. Headless:

```ts
import { renderSequenceToPptx, renderTemplateToPptx } from "@mosphere/better-diagrams/pptx";
renderTemplateToPptx(doc, registry, palette, { view: "hierarchy", hierarchy: { showAll: true }, titleSlide: false });
renderSequenceToPptx(sequence, palette, { mode: "marketing" });
```

Each returns the file's bytes. With the title slide, a deck's first level is slide 2. Hollow
arrowheads and crow's feet are shapes of their own beside the line, which PowerPoint has none of: move a
box there and they stay where they were. A name or a description with no room for all of it is cut short,
and is whole in the shape's alternative text and the notes. Registered picture icons are left out. A host that hides the hierarchy view can leave
its deck out of the menu with `exporters: { "pptx-hierarchy": null }`.

**Boundary maps (.xlsx)** is a spreadsheet of what stands round each box, for a review or an
interface specification: a titled section for every box and group with a boundary map, and in it a row
for each source, API and technology (and control) with its kind, its description, what its lines say
(the kind of relationship, for a line without words), their protocol, the part of the box they go to,
and its status, team and links. It lists every map in the document, as opening
each box would show it, so it follows **Infer from the level above**, the side something was put on
and what a level hides. Round an IDEF0 function the rows are inputs, outputs, mechanisms and controls.
Columns nothing fills are left out. It is in the menu's **Data & specification** section with the data
dictionary and the schema change report. A document with no boundary map gets a notice that says so in place of a
file. An exporter of your own does the same by throwing `NothingToExport` with what to say.

`mode` is the other half of that: it is the same `"technical" | "marketing"` the editor takes, and
it dresses the drawing rather than recolouring it — 12px corners, per-kind gradient cards under an
accent-tinted shadow, the larger icon chip (inverted to a pale tile on a light palette, the way the
screen inverts it), the bigger sans type, and the labels marketing tucks away. The editor threads
its own mode into every picture export, so a slide exported out of marketing mode comes back
looking like the slide. Whether a palette is light or dark is read off `palette.bg`, not passed in,
so a headless `renderTemplateToSvg(doc, registry, LIGHT_EXPORT_PALETTE, { mode: "marketing" })`
gets the light treatment with no theme in sight. Anything unrecognised in `mode` falls back to
technical rather than half-applying a look. `gradients` rides beside it — `{ mode: "marketing",
gradients: false }` is the flat marketing picture, with no gradient anywhere in the file; the
editor threads its own `gradients` prop through exactly as it threads `mode`.

Image exports draw zones behind everything, honour the active provider selection (hidden nodes
and their edges are omitted, and the crop tightens to what's visible), and stamp the legend into
the corner so the file explains its own colours — in a gutter of its own, so it never lands on
the diagram. Dates in an export always carry the year: a picture outlives the calendar. With
something selected, Export offers **Selection only**, which narrows the PICTURE formats to the
selected subgraph (descendants and internal wiring included, the same rule Copy uses). Document
formats never narrow — "export → save to your database" must not quietly become "save only what
I had highlighted". Mermaid can't express overlapping regions, so it
records the active selection as `%% zone:` comments and reserves subgraphs for groups.

The interactive HTML page carries its own runtime, so its builder loads when that export runs
rather than with the editor; its `run` resolves asynchronously (as any exporter's may).

In that page the legend leaves the picture for the window's top-right corner, so it stays in view
however far the picture scrolls; a drill-down page shows the legend of the level on show. Every line
is drawn, as on the canvas. Unticking the ⋯ menu's **Show all lines** hides them except the hovered
box's. While **Keep group lines** is ticked the structure stays too: a line that touches a group, or
joins two boxes outside every group. **Legend** hides the legend, and a click (or Enter) on one of
its section titles folds that section down to the title in every level's legend, as on the canvas;
the page opens with the sections the editor had folded (`legendFolded`). A lit path or route keeps its
lines either way. A document whose lines should show on hover from the start says
`settings.htmlLines: "hover"` (every line hides) or `"structure"` (the structure stays), and every
export of it then opens with **Show all lines** off. The canvas has the same three as
`edgesOnHover`: `false`, `true` and `"structure"`. Where a viewer strips the page's scripts, the picture keeps its
legend in place and draws every line. The page builders take these as `dockLegend`, `hoverLines`,
`allLines` and `strictLines`, over an SVG drawn with `viewerHooks`, which names each line's two boxes (`data-from`,
`data-to`), marks the structure (`data-keep`), and groups the legend under `legend:` (its box) and
`legend:<section>` (each section's title, `data-title` with the rows' height in `data-fold`, and its rows).

How the page opens is the document's to say, so every export of it — from any host, or an agent's —
opens the same way, and the reader can still change each from the page's ⋯ menu:

| Setting | Values (default first) | The page opens |
| --- | --- | --- |
| `htmlLines` | `all`, `hover`, `structure` | with every line shown; with **Show all lines** off, a box's lines on hover; or the same with **Keep group lines** on |
| `htmlLegend` | `show`, `hide` | with the legend, or with its **Legend** check off |
| `htmlTimeline` | `show`, `hide` | with the timeline bar, or without it and everything shown, as at the last date |
| `htmlTimelineDate` | `today`, `first`, `last` | on today (held to the document's dates), or on its first or last date |
| `htmlLater` | `ghost`, `hide` | with what is dated later ghosted, or with **Hide later** picked |

A default is never stored. Export → Interactive HTML → **Page settings…** sets them all in one
dialog, one undo step; a document without dates has no timeline, and the dialog says so. The page
builders take the last four as `hideLegend`, `hideTimeline`, `timelineDate` and `hideLater`.

A node's ↗ is a link in the page as on the canvas. A web link opens in a new tab. A `file:` link
names another diagram, which a page can't open, so it opens that diagram's own page where exporting
the two side by side puts it — `file:payments.json` → `payments.html`, a workspace's
`file:Order flow` → `Order flow.html` — in the same tab.

A custom exporter receives the mode and its gradient setting alongside the palette
(`{ template, registry, filename, palette, mode, gradients }`), and returns — or resolves to — a
blob to download, or nothing if it delivered the result itself:

```js
const summary = {
  label: "Copy summary",
  async run({ template, registry, filename }) {
    await navigator.clipboard.writeText(`${template.nodes.length} nodes`);
    // returning nothing = handled, no download
  },
};
```

An exporter that names a `section` is listed under that title, after everything without one;
`section: "Data & specification"` puts it with the built-in ones there.

## AI generation

The editor **never calls a model provider directly** — that would ship an API key to every
visitor and be CORS-blocked anyway. You supply `generate`:

```jsx
import { createProxyGenerator } from "@mosphere/better-diagrams";
const generate = createProxyGenerator({ endpoint: "/api/diagram" });
```

Your route receives `{ mode, input, systemPrompt, current, history, model }` and returns `{ text }`
or `{ template }`. `mode` is `create`, `refine` or `arrange`. The answer to the last is a few lines of
[rows](#rows-an-arrangement-in-words) and no JSON, so a route that parses replies should send that one back
as `{ text }`. Where one doesn't, Arrange → *Ask the AI…* says it got no arrangement, and the diagram stays as it is.

To let people choose the model, pass `aiModels`, `aiModel` and `onAiModelChange`: two or more models
show a **Model** picker in the panel, and the chosen `id` arrives as `model`. It comes from the
browser, so check it against what you offer before calling anyone, as
`@mosphere/better-diagrams/server` does. Its `GET /api/ai` lists the models to pass as `models`,
its default first: with no `aiModel` yet the panel starts on the first, so on that default.

**Adjust with AI** is the panel's chat. Each message goes to the model with the live diagram (the
content form, so the layout you arranged stays put) and lands as one undo step; the panel stays
open for the next one. The reply opens with a sentence for you — the chat shows it, with what
actually changed counted underneath — and the conversation so far travels as `history`, oldest
first: what you typed and what the model said, never the diagram, which `input` carries fresh each
turn. A route that ignores `history` still works; the model just forgets the earlier turns. A reply
cut off by its token limit is refused rather than merged, since the parts that never arrived would
land as deletions. On an empty canvas the first message draws the diagram; **New diagram from a
description** below the chat replaces a diagram outright.

**Arrange → Ask the AI…** (in the Layout panel too) asks the same model where everything on the level goes. It is
sent the names, descriptions, groups and lines, with what you want if you say it ("customers at the top"), and answers
in rows. You see its arrangement beside Best fit, both drawn, and pick one, ask for a change, or keep what you have;
nothing moves before that, and one undo puts it back. What the model says should stand over what is kept. Which of the
boxes side by side goes first is worked out by the editor, so that fewer lines cross, unless you asked for an order.
Rows that don't fit the diagram go back to the model once, with what is wrong with them. `askForArrangement` does it from code.

The route ships with the package, as `@mosphere/better-diagrams/server`. It picks the provider
from the server's environment (Anthropic first, OpenAI as the fallback), streams the reply, checks
and trims the history, and cancels the model call when the browser goes away. Mount it on
node:http (or Express, Connect, Vite):

```js
import { createDiagramRoute, serveAiRequest } from "@mosphere/better-diagrams/server";

const route = createDiagramRoute(); // reads process.env
const authorize = async (req) => !!(await getSession(req)); // your own sign-in
http.createServer(async (req, res) => {
  if (!(await serveAiRequest(route, req, res, { authorize }))) res.writeHead(404).end(); // not one of its two paths
});
// Express / Connect: app.use((req, res, next) => serveAiRequest(route, req, res, { authorize }).then((ok) => ok || next(), next));
```

or as a Fetch API handler — a Next.js route handler, Hono, Bun, Deno:

```ts
// app/api/diagram/route.ts
import { createDiagramRoute, createFetchHandler } from "@mosphere/better-diagrams/server";
const handler = createFetchHandler(createDiagramRoute(), {
  authorize: async (request) => !!(await getSession(request)), // your own sign-in
});
export { handler as GET, handler as POST }; // GET answers which model is configured
```

**Say who may use it, with `authorize`, before anyone else can reach it.** Without one the route
answers whoever asks. The system prompt arrives in the request (the editor builds it in the browser,
from your registry), so they can run any prompt on your key, not only diagrams. What the route does
check — a JSON body, so a page on another site can't post to it; a model it offers; at most 2 MB —
limits neither who calls nor how often.

`authorize` takes the request, as `serveAiRequest(route, req, res, { authorize })` does on node:http,
and lets it through only on `true`; anything else is a 401, and a check that fails refuses. Read the
headers and cookies, not the body. Throw a `RouteError` to answer something else, such as a limit on
how often:

```ts
import { RouteError } from "@mosphere/better-diagrams/server";

async function authorize(request: Request) {
  const user = await getSession(request);
  if (user && !(await withinLimit(user.id))) throw new RouteError(429, "That's a lot of diagrams. Try again in a minute.");
  return !!user;
}
```

In production a route with no `authorize` says so in the log, once. If something in front of it
already checks (a gateway, a middleware), pass `authorize: false`.

The provider SDKs are optional peer dependencies, loaded only when their provider answers:
install `@anthropic-ai/sdk`, `openai`, or both. To answer with something else — a gateway's own
SDK, a self-hosted model — pass `createDiagramRoute({ complete: async ({ system, messages, signal }) => text })`
and install neither. The example's dev server mounts the route (`vite-plugin-ai.js`), and
`npm run server -w example` serves it alone on :8787 from the built package.

## C4 & professional editing

The schema and editor cover C4's notational essentials:

| Feature | Where |
|---|---|
| **Silhouettes** — `cylinder` (database), `pipe` (queue), `person` (opt-in), `icon` (an actor, a device: the icon alone) | Registry-level `shape` on a kind; identical geometry in exports |
| **Actors and systems** — `actor` (C4's Person), `system` (a whole software system as one box), `icon` (anything else that isn't a box) | Insert, or the kind picker; see [Actors and icons](#actors-and-icons-what-is-not-a-box) |
| **Levels** — which of C1–C4 each canvas is | `meta.level` for the top canvas, else its contents; View → Top level. See [Drill-down](#drill-down-c1c4-levels-in-one-document) |
| **Boundary map** — the inside of a box with its sources, APIs and technology round it, as a map, in focus or summed up, taken from the level above or chosen | `settings.boundaryView`, `settings.inferBoundary`; View → Boundary map. See [Drill-down](#drill-down-c1c4-levels-in-one-document) |
| **Key to the notation** — every kind's shape and colour, and what the lines mean | `settings.legend`; View → Symbol key. See [The key to the notation](#the-key-to-the-notation) |
| **Legend** — hidden and shown, and folded a section at a time | View → Legend, and a click on a section's title; `legendShown` and `legendFolded` for a host. On screen only |
| **Edge tech label** — C4's `[JSON/HTTPS]` | `edge.tech`, second line under the label |
| **Numbered dynamic flows** | `edge.seq` renders a circled step badge; C4-PlantUML export prefixes `1.` |
| **Direction** — `forward` / `both` / `none` arrowheads | `edge.direction` |
| **End glyphs** — solid arrow, open chevron, hollow diamond (aggregation), filled diamond (composition), hollow triangle (generalization), circle, bar | `edge.startHead` / `edge.endHead`; an explicit `startHead` renders even on a `forward` edge. Drawn back from the attachment so nodes can't cover them |
| **Badges** — a word in a squircle, circle, oval, square, rectangle or triangle at a line's end | `edge.startBadge` / `edge.endBadge`; select a line → Badges. Named in the key by `settings.legend.badges`. See [Badges](#badges-a-word-in-a-shape-at-a-lines-end) |
| **Label position** — middle, start or end of the line | `edge.labelAlign`; select a line → Label position |
| **Self-loops** | `source === target` draws a loop out of the right side and back into the top, round the corner a flow rarely uses, with its words outside the loop. Pin both ends to one side for a lobe on that side, or to opposite sides to go round the box; drag an edge's endpoint onto its own source to make one |
| **Routing** — curved / right-angle / straight | `meta.routing` sets the diagram default (Arrange → connector picker); `edge.routing` overrides per edge. Right-angle elbows are rounded |
| **Flow-chart kinds** — `decision` (diamond), `terminator` (stadium), `io` (parallelogram) | Insert or the kind picker; Mermaid exports each by its shape. The rest of a process (steps, events, gateways, states, swimlanes) is under [Processes](#processes-flow-charts-process-models-swimlanes-state-machines) |
| **Language models** — `lm-small`, `lm-medium`, `llm` | One hue at three strengths, so the weight class is legible at a glance: a 1B router never looks like a frontier model. Provider-neutral — name the model in `description` ("Phi-3 mini", "Claude Opus 5"); use a cloud's own kind (`azure-openai`, `aws-bedrock`, `gcp-vertex-ai`) when the box is the hosting *service* |
| **Collapsible groups** | ▾ on a group collapses it to a chip; contents hide, their edges re-route to the chip, and the stored size survives expand. Never destructive — collapse is view state that rides the undo stack. `settings.groupContents: "hide"` folds every group with contents at once, with a **Fold groups** toolbar toggle to flip it (see **Settings** above) |
| **Tags + filter** | `node.tags` and `field.tags`; the View tag filter dims non-matching nodes — a table whose row carries the tag is kept, and its other rows dim — dim only, never hide, so the filter can't touch what persists |
| **Doc links** | `node.url` renders an ↗ affix (a real link in read-only); View → Show link buttons hides the affixes without touching the document, and a multi-selection's inspector offers **Clear links** to drop them from every selected node at once |
| **Team ownership** | `node.team` renders a tag riding the node's edge, coloured stably per team name (same hue on screen and in image exports); View → Show team badges toggles them while editing |
| **Lifecycle status** | `node.status`: `proposed` (dotted) / `planned` (dashed) / `stubbed` (heavy construction dashes + faint hatch — scaffolding with no implementation) / `dark` (black/white hazard-tape outline — built and shipped but not yet enabled) / `active` (the default; kept when a file says it, never drawn) / `deprecated` (dimmed, salmon status text sharpening to red on hover/selection) / `retired` (dimmed + struck through). Every dulled stage brightens to full strength under the cursor so its label stays readable. Same conventions in image exports; C4-PlantUML gets `$tags` |
| **Version tag** | `meta.versionTag` ("v2.1", "2026-Q3 draft") renders as a corner notice — `meta.versionTagPosition` picks the corner; click it to edit, View → Set version tag… to create one. Stamped into image exports |
| **Lock** | `node.locked` / zone lock pins an element against drags and resizes |
| **Search** | ⌘K, matches id/label/description/kind/tags, Enter cycles and centres |
| **Snap & align** | Arrange: snap-to-grid, align left/centre/right/top/middle/bottom (2+ selected), distribute (3+), clear routes |
| **Arrange modes** | Arrange: *Best fit* (default: the layout that measures best, in whatever shape that is), *Left to right* (proximity-based), *Untangle lines* (fewest crossings, lanes for long lines), *Directed flow* (a flow's lines kept from crossing first and running one way second, with a Priority slider for what to give up for what and a Method to look with; `settings.directed`), *Context map* (one box in the middle, sources left, interfaces right, technology below; `settings.contextMap`) or, for a dated plan, *By date* (a roadmap); stored as `settings.arrange`, applied on pick, one `⌘Z` undoes both |
| **Layout panel** | Arrange → *Layout panel…*: a score out of 100 and what's behind it, *Polish* (keep the arrangement, fix what's wrong), *Selection* (arrange only what's selected), *Straighten* (the selected lines), Style, Direction, Inside groups, Shape, Spacing, Line ends and the two gaps, and thumbnails of the other arrangements to compare. *Ask the AI…*, with a model connected: it reads the names and says what stands where, shown beside Best fit to pick from. Each one undo step. See [Auto-placement and layout lint](#auto-placement-and-layout-lint) |
| **Notation** — symbols and numbers / crow's foot / UML | View: how a line's ends draw cardinality; `settings.notation`. UML shows the end glyphs a crow's-foot symbol would replace |
| **HTML page** — how it opens | Export ▸ Interactive HTML ▸ Page settings…: every line shown or a box's lines on hover (with or without the lines to groups), the legend, and for a dated diagram the timeline bar, the date it opens on, and later elements ghosted or hidden; `settings.htmlLines`, `htmlLegend`, `htmlTimeline`, `htmlTimelineDate`, `htmlLater` |
| **Enumerations** | Kind `enum`: a record whose rows are the allowed values, «enumeration» style; Insert ▸ Enumeration |
| **Tasks** | Kind `task`: a ticket with `storyPoints`, `assignees` and a `done` check; prerequisite and dependency lines; a People legend. See [Task graphs](#task-graphs) |
| **Field flags** — unique, derived | `field.unique` wears a UQ badge and exports as Mermaid `UK`; `field.derived` takes UML's leading slash. The folder importer sets both from `unique` and `formula`/`calculated` |
| **Row tags** | `field.tags`: free labels on a row, each an uppercase badge after the name (`ro` → RO, `pii` → PII) in the canvas and image exports, in the Mermaid ER comment, and a Tags column in the field grid. Two are known everywhere: `ro` (not writeable) and `hidden` (not readable by the reading principal — the row dims instead of badging). Edited per row in the inspector, comma-separated; the folder importer sets `ro` from `updateable: false`, `hidden` from `visible: false`, and copies a field's own `tags` |
| **Junction tables** | Arrange ▸ Collapse junction tables: a table keyed by two foreign keys becomes one `*`–`*` line named after it, its other rows noted on the line; `junctionTables` / `collapseJunctions` in the contract |
| **Title block** | `meta.title` stamps exported images |
| **PlantUML export** | Classes, entities, states, use cases, components, mind maps and organisation charts as PlantUML's own; a system as C4: `Person`/`ContainerDb`/`ContainerQueue`/`System_Ext`/`Container`, `Container_Boundary` for groups, `Deployment_Node` for zones, `Rel`/`BiRel` with tech |

Zone **Supports** is editable in place: chips toggle registered providers, the free-text input
adds any provider by name (neutral colour until the host registers it), and custom entries can
be removed the same way.

## Processes: flow charts, process models, swimlanes, state machines

A process is drawn with kinds of its own, and arranged as one. Nothing about it is a mode: the
kinds sit beside every other kind, in one document, and a line that goes back is an ordinary edge.

| Kind | Drawn as | For |
|---|---|---|
| `process` | A card with its words centred | One step |
| `subprocess` | A card with a bar down each side | A step that is a process of its own |
| `document` | A card with a wave for a foot | A paper, a report, a file |
| `state` | A rounded box | A state of a state machine |
| `start` · `end` · `event` | A ring · a heavy ring round a dot · a double ring, with the kind's icon inside (a clock unless you pick another) | Where a process begins and ends, and what it waits for on the way |
| `exclusive` · `parallel` · `inclusive` | A diamond holding ×, + or ○ | A gateway: one way out, all of them, or some |
| `lane` | A frame with its name in a band along one edge | A swimlane: everything one role does |
| `decision` · `terminator` · `io` | Diamond · stadium · parallelogram | The classic flow chart |

Insert has the common ones (Process step, State, Start event, End event, Gateway, Swimlane); the
kind picker in the inspector has them all. Retyping a card into an event or a gateway makes it the
small mark it is, about its own middle, so its lines stay where they were.

**Events and gateways are glyphs**: a mark the size of the mark, with the name outside it. The name
stands under the mark and moves to the first side no line uses (above, then right, then left) when
a branch leaves by the foot. That side is worked out from the lines as they are drawn and is never
stored, so moving a line moves the name. `captionSides(doc)` returns it for a host drawing its own
nodes, and `hangBelow(node)` is the room a name takes under its box, which every arrangement
already allows for. Lines meet a diamond or a ring only at its four points.

**An event on a step's edge** is what can come up while the step runs: it takes too long, it fails, a message
arrives. Right-click a step and pick **Timer**, **Error** or **Message** under **Add on its edge**, or drag an
event onto the edge until it holds. Pull it clear to take it off again.

```json
{ "id": "late", "kind": "bpmn-catch", "icon": "clock", "label": "2 days", "attached": { "to": "check", "side": "bottom", "at": 0.8 } }
```

- `to` is enough. `side` is `"top"`, `"right"`, `"bottom"` (the default) or `"left"`, and `at` how far along
  it, from 0 to 1. Events that give no `at` share their side out between them.
- Its place follows from the step, so the document's own `x`, `y` and `parentId` for it are worked out again.
  It moves, is copied, is hidden and is deleted with its step.
- `event` and `bpmn-catch` go on a `process`, a `subprocess` and BPMN's own tasks.
- Arrangements set the main flow on one line and what happens on the event beside it.
- It breaks the step off, unless its `markers` hold `"non-interrupting"`, which draws its rings dashed.

**Marks along a step's foot** say how it is done: `markers` on a step takes `loop`, `parallel`, `sequential`,
`ad-hoc` and `compensation`, in any order, and a `bpmn-subprocess` always has its plus. In the inspector they
are the **Marks** buttons.

**BPMN proper** is a [method pack](#method-packs): the ten kinds of event, tasks that say who does them, the
event-based and complex gateways, data, annotations, and message, conditional, default and data flows. Notes
and data stand over the step they are joined to, and are never taken for steps. The kinds in the table above
stay as they are, for a process drawn in plain shapes.

**Loops are ordinary edges.** A line from a box to itself is a loop on that box (see Self-loops
above). A line back to an earlier step, with or without words, and a way round through another step
and back, are edges like any other: never draw a step twice to avoid one. An arrangement keeps the
order the process is followed in and draws only the line that closes a loop against it. Where a way
back arrives at a decision by a side an answer leaves from, it comes round and joins the flow where
the flow arrives instead, so no point of the diamond carries a line in and a line out.

**Swimlanes.** A `lane` holds the steps of one role; sibling lanes are a pool, at the root or inside
a `group` that names it. Tidy sets a document with lanes out by the process, whichever arrangement
is chosen (Roadmap aside): every lane as long as the whole process, the lanes against each other in the order
given, each step placed along its lane by where it comes in the process and across it by its own
lane, with one role's work on one line and a second line only where two of its steps happen at
once. A gateway's branches leave by the point that faces where each is going. Lanes are rows when
`settings.layout.direction` is `right` and columns when it is `down`; with no direction asked for
they stay the way they already lie, and a new lane is a row. A lane says which it is by its own
box, wider than tall or taller than wide (`laneRuns`), and draws its name up the left band or along
the top one. A group beside the pools that has no lanes (a customer, a bank) is set out as a pool of one,
in the stack with the others. `laneLayout(doc, options)` is the same thing as a function; `order` says
which lane stands first.

A diagram that has just arrived is set out the same way. `arrangeBest` (what a generated diagram
goes through, and `bd-layout best`) does not weigh the placement a swimlane came with: polishing it
would fit each lane to its own steps, and placing it from the graph would stand the lanes apart, so
neither keeps the chart. The system prompt tells a model to leave a swimlane's placement out and to
ask for columns with `settings.layout.direction: "down"`. The linter's `uneven-lanes` reports lanes
of one pool that are not one length or do not lie against each other, and Polish leaves a swimlane
as it is rather than break it.

**Best fit knows a process.** A document where at least half the boxes are of these kinds (frames
and notes aside) is arranged as a directed flow in the order it is followed: down the page for a flow chart, across for
a process model with events or gateways, and whichever is the better picture for bare states.
`processReads(doc)` says which. Directed flow has the method on its own too: **As read**
(`settings.directed.method: "reading"`) ranks every box by the order a reader meets it and leaves
the search for fewer crossings out, which is what stops a chart being turned inside out to shorten
its way back.

**Out of the app.** The picture exports draw all of it as the canvas does, lanes and names included.
Mermaid gets rings for events (`((…))`, `(((…)))` for an end), a diamond for a gateway (holding
`X`, `+` or `O` where it has no name), `[[…]]` for a subprocess, a rounded box for a state, a
`subgraph` for a lane, and `flowchart TD` for a flow chart or a document that asks to read down.
C4-PlantUML draws a lane as a boundary, like a group.

Six worked examples ship in `templates/examples/`: `methods/bpmn-refund`, `flowchart-euclid`, `bpmn-shipment`,
`swimlane-approvals`, `state-machine-turnstile` and `automation-job-poller` (see
`templates/README.md`).

## Charts: boxes that stand where their values say

A quadrant, a Wardley map, a customer journey and a service blueprint are the same thing underneath: a frame
with two axes, where a box's place *is* what it says. That frame is kind `chart`. Its `axes` name what runs
across (`x`) and up (`y`), and a box in it says what it is worth with `at`:

```json
{ "version": 1, "edges": [], "nodes": [
  { "id": "map", "kind": "chart", "label": "What to build next",
    "axes": { "use": "quadrant", "x": { "label": "Effort", "from": "Low", "to": "High" },
              "y": { "label": "Value", "from": "Low", "to": "High" },
              "quadrants": ["Do first", "Plan", "Fill in", "Leave"] } },
  { "id": "offline", "kind": "chart-point", "label": "Work offline", "parentId": "map", "at": { "x": 0.86, "y": 0.88 } }
] }
```

There is no `x`, `y`, `w` or `h` to write: places and sizes follow from the values when the document is read.

**An axis** is a scale or a list. A **scale** has words at its ends (`from`, `to`), runs from 0 to 1 unless it
says `min` and `max`, and can be cut into named stages (`"bands": [{ "name": "Genesis", "until": 0.175 }, …]`); a
value is a number, or a stage's name for the middle of it. Up is more. **Bands** without an `until` are named columns or rows, top
row first, and a value is a band's name. A band can have a `color`, a named `line` under it ("Line of
visibility"), and `curve: true`, which joins its boxes, each as high as its `level` from 0 to 1.

**Four are ready made**, in the Insert menu and by name in `axes` or `axes.use`:

| `use` | Across | Up | What stands on it |
|---|---|---|---|
| `quadrant` | a scale | a scale, and four names for the corners | `chart-point` |
| `wardley` | Evolution, in its four stages | Value chain: how visible it is to the user | `wardley-anchor`, `wardley-component` |
| `journey` | the stages, yours to name | Doing, Thinking, Feeling (a curve), Pains, Ideas | `chart-note`, and a `chart-point` for each feeling |
| `blueprint` | the steps, yours to name | Evidence, Customer, Front of stage, Back of stage, Support, with the lines between them | `chart-note`, joined by lines |

Any kind of node can stand on a chart, and what `axes` says beside `use` replaces that part of it.

**In the editor**, dragging a box changes its value, which is read out as it moves, and typing the value in the
inspector moves the box. Double-click an empty place to add something there; double-click a column or a row to
rename it, and press the **+** at the end of them to add one. The inspector has the rest: words, numbers, colours, order. Columns and
rows grow to hold what is in them, and boxes whose names would run into each other on a scale are moved apart, with a mark at
their true place. Resizing a chart keeps every value, and Tidy never moves a box off one: to every arrangement
a chart is a single box.

A Wardley map drawn in four `lane` columns, as they were before, stays as it is. Right-click one of its lanes
and pick **Turn into a chart** to change it over in one step.

```ts
import { changeBands, chartFromLanes, putOnChart } from "@mosphere/better-diagrams";

putOnChart(template, "offline", "map", { x: 0.4 });                     // a new value; the rest stays
changeBands(template, "journey", "x", { type: "add", name: "Renew" });  // a column at the end
chartFromLanes(template);                                               // a lane-drawn Wardley map, as a chart
```

Each gives `null` when there is nothing to do. Agents have `add_chart`, `put_on_chart` and `change_bands` in
`build_better_diagram`. Checks list a value the chart doesn't have. **Out of the app**, every picture export and
PowerPoint draw the chart as the canvas does, and a document that is one chart exports to Mermaid as its own
`quadrantChart`, `journey` or `wardley-beta`; what that form has no word for (what somebody thinks at a stage) goes
in as a comment.

Four examples ship in `templates/examples/methods/`: `quadrant`, `wardley-map`, `journey-map` and `service-blueprint`.

## Mind maps and fishbones

Both are an outline, drawn: a **mind map** with its subject in the middle and branches on both sides, a
**fishbone** with a problem at its head and what may be behind it along the ribs. The topics are ordinary nodes,
`mind-topic` or `fish-cause`, and what is under what is said by the edges, `mind-branch` or `fish-bone`:

```json
{ "version": 1, "nodes": [
  { "id": "trip", "kind": "mind-topic", "label": "School trip" },
  { "id": "travel", "kind": "mind-topic", "label": "Travel" },
  { "id": "food", "kind": "mind-topic", "label": "Food" }
], "edges": [
  { "id": "a", "source": "trip", "target": "travel", "relation": "mind-branch" },
  { "id": "b", "source": "trip", "target": "food", "relation": "mind-branch" }
] }
```

There is no `x`, `y`, `w` or `h` to write: the map lays itself out when it is read, and again at every change. The topic
that nothing leads to is the middle. Topics stand in the order their edges are written, until somebody drags one.
`"collapsed": true` on a topic folds away what is under it, and a `color` on one colours its whole branch. A
`mind-link` or `fish-link` edge joins two topics on different branches.

**In the editor**, pick one from the Insert menu, or paste an indented list on an empty canvas, and type:

| Key | On a topic |
|---|---|
| Tab | a new topic under it |
| Enter, ⇧Enter | one after it, one before it |
| ⌘Enter | one between it and what it is under |
| ⇧Tab | out a level |
| arrows, ⌥ and an arrow | to the next topic; move this one among its neighbours |
| / | fold or unfold |
| Delete | removes it and its branch |

Drag a topic onto another to put its branch there, or between two; drag the middle to move the map. A list pasted
on a topic becomes topics under it, and **Copy as a list** on the menu gives a branch back as Markdown. The menu
also shares the branches out between the sides again, folds to the main branches, makes a branch a map of its own, and
turns one kind of map into another. Boxes beside a map make room as it grows.

```ts
import { addTopic, EMPTY_TEMPLATE, newTree, outlineOf, parseOutline, restyleTree } from "@mosphere/better-diagrams";

const { template, rootId } = newTree(EMPTY_TEMPLATE, "mind", parseOutline("- Trip\n  - Travel\n  - Food"));
addTopic(template, rootId, "under", { label: "Tickets" }); // { template, nodeId }
outlineOf(template, rootId);                               // the indented list again
restyleTree(template, rootId, "fish");                     // the same, as a fishbone
```

From a terminal, `better-diagrams import notes.md --as mind-map` (or `fishbone`, `org-chart`, or `boxes` for a hierarchy) makes
the file. Agents have `add_map` and `change_map` in `build_better_diagram`, and `add_below`, `add_beside`, `move_under`,
`reorder` and `add_outline` work on topics too. To every arrangement a map is one box, and Tidy leaves it as it is.
**Out of the app**, every picture export and PowerPoint draw it as the canvas does, lines and all, and a document that is
one map exports to Mermaid as `mindmap` or `ishikawa-beta`.

Two examples ship in `templates/examples/methods/`: `mind-map` and `fishbone`.

## Organisation charts

Who reports to whom, drawn the way they are always drawn: each manager over the middle of their team, right-angled
lines, everybody in a card of one size. A person is an `org-person` node, their name in `label`, their job in
`description` and their department in `team`, and `org-line` runs from a manager to each person who reports to them.

```json
{ "version": 1, "nodes": [
  { "id": "ada", "kind": "org-person", "label": "Ada Quist", "description": "Managing director" },
  { "id": "omar", "kind": "org-person", "label": "Omar Haddad", "description": "Head baker", "team": "Bakery" },
  { "id": "post", "kind": "org-person", "label": "Vacant", "description": "Night baker", "team": "Bakery", "status": "planned" }
], "edges": [
  { "id": "a", "source": "ada", "target": "omar", "relation": "org-line" },
  { "id": "b", "source": "omar", "target": "post", "relation": "org-line" }
] }
```

Like a mind map it needs no `x` or `y`. It stands in rows while they fit on a screen; a large team hangs in columns
under its manager, and a large organisation runs down as a list under each senior manager, whichever shows it largest.
Everybody in a team has its colour, with a key to them. `"status": "planned"` is a post nobody is in, drawn dashed.
Somebody who also answers to a second person has an `org-dotted` line from them, which finds its way round everybody
else. `"collapsed": true` folds away who reports to somebody.

**From a spreadsheet**: a CSV with a column of names and one of who each person reports to is a chart. Drop it on the
canvas, or run `better-diagrams import people.csv`. The columns are told by what they are called (Name or First and Last
name, Manager or Reports to, Job title, Department, Email, Employee ID, Dotted line manager), and a manager is found by
name, number or email. What doesn't hold together is said by line: a manager who isn't in the list, two people who
report to each other. Hundreds of people open at the levels that can be read, the rest folded. **People (.csv)** on the
Export menu writes the same table back.

**In the editor**, the keys are a mind map's: Tab adds somebody who reports to the picked person, Enter somebody beside
them, ⌘Enter a manager over them. Type `Ana Ruiz, Head of Operations` and both are filled in; `Vacant, Line cook` makes
a post to fill. Drag somebody onto another to move them, with their team, or between two people. A pasted list goes in
the same way, and the menu turns a chart into a mind map or a fishbone and back.

An example ships as `templates/examples/methods/org-chart`.

## Task graphs

A work plan is an ordinary architecture document whose nodes are **tasks**. Kind `task` adds
three optional fields, all stored only when set:

```jsonc
{
  "id": "login", "label": "Build login page", "kind": "task",
  "description": "OAuth + magic link",   // may span lines; the card shows two
  "storyPoints": 3,                       // the estimate — "Task · 3 pts" in the card's header
  "assignees": ["Ana", "Ravi"],           // names, compared exactly
  "done": true,                           // only when finished
  "stage": "in-progress",                 // or "in-review": where open work stands
  "priority": "p1",                       // p0 (most urgent) … p3
  "startDate": "2026-06-01",              // when work starts — a bar on a roadmap
  "date": "2026-06-15",                   // the due date
  "progress": 40,                         // how far along it is, 0 to 100
  "baseline": { "startDate": "2026-06-01", "date": "2026-06-12" }   // the dates it was agreed at
}
```

On the canvas a task gets:

- **A done check.** A check rides the card's top edge near its right corner, and it is the one
  place a card says whether the task can move:
  - **Open white circle:** the task can be done now. Clicking it marks the task done: the
    circle becomes a green disc with a white tick, the card fades and the summary is struck
    through.
  - **Circle struck through** (warn ink, a not-allowed cursor): the task is **blocked**. It
    waits on a task that isn't done, and the check refuses the click until that task is done.
    Its tooltip names what it waits on. The inspector's Status can still close it by hand.

  Clicking a check doesn't select the card, and each toggle is one undo step. A reader
  (`readOnly`) and Compare see the state but can't change it.
- **Assignee tabs.** One tab per person hangs from the card's bottom edge, coloured stably per
  name. When they don't all fit, the rest fold into a "+N" tab. **View → Show assignees** takes
  them off every card, on screen and in every picture export (`settings.assignees: "hide"`, see
  [Settings](#settings-how-the-whole-document-is-shown)); the People legend still lists who has
  work.

Two kinds of line join tasks, and both mean "finish this first":

| Line | How | Drawn |
|---|---|---|
| **Prerequisite** | An ordinary edge, A → B: A comes before B, and the arrow points at the next task | Always |
| **Dependency** | `"relation": "dependency"` (dashed sky), for work elsewhere in the plan | Only while either end is hovered or selected, or the line itself is selected. This doesn't need `edgesOnHover` and leaves other lines alone |

New lines start as prerequisites. The inspector of a line between two tasks has a
**Prerequisite / Dependency** switch. Blocking reads one-way lines only: a `both` or `none`
direction states no order, and a self-loop is ignored. Two open tasks waiting on each other
are both blocked. `blockedTasks(doc)` and `taskAssignees(doc)` are the pure versions, in
`contract/tasks.ts`.

### Task states and events

A task is in one of an ordered list of **states**. With nothing said the list is `"notDone"`,
then `"done"`. A document names its own in `settings.taskStates`, and one task names its own in
`states`, which wins over the document's:

```jsonc
{
  "settings": { "taskStates": ["todo", "doing", "review", "shipped"] },
  "nodes": [
    { "id": "login", "kind": "task", "label": "Build login", "stage": "review" },
    { "id": "sign", "kind": "task", "label": "Legal sign-off", "states": ["waiting", "signed"], "done": true }
  ]
}
```

The **first** state is where a task starts and the **last** counts as done: only a task in its
last state unblocks what waits on it, reaches a milestone or counts in a roll-up. That is also
how a state is stored, in the two fields a task always had: nothing for the first state,
`"stage": "<state>"` for one in between, `"done": true` for the last. A document written before
states existed means what it always meant. A list needs at least two states and holds at most
twelve.

In the editor, a task with states of its own always wears its state as a pill in the card's
header, led by a dot: grey where it starts, a colour per state in between, green when done. The
task inspector's **state** picker lists the task's own states, and its last row, **Edit states…**,
opens a small panel that names them for the selected tasks (comma-separated; **Use diagram
states** goes back to the inherited list). Tick **Use for every task in this diagram** there to
name them once for the whole diagram instead (`settings.taskStates`). The corner check moves a
task to its last state, and back to its first. Picture exports draw the same pills; the
interactive HTML export shows the state a task is in and switches to its last state when the
task is ticked in the page. The task report and the tasks CSV use the same names.

To build logic on a plan, listen for the change:

```tsx
<ArchitectureStudio
  defaultValue={plan}
  onTaskDoneChange={(nodeId, state, { previous, done, states, node }) => {
    // "login", "review", { previous: "doing", done: false, states: [...], node }
    if (done) notifyTeam(node.label);
  }}
/>
```

It fires once per task whose state changed, whatever changed it: the corner check, the inspector,
undo and redo, an AI reply, the `ref`, or a new `value`. A task that is added or removed has not
changed state, so it is not reported (`onDocumentChange` lists those). From outside,
`studio.current.setTaskState("login", "shipped")` moves a task as one undo step and returns
`false` when there is no such task or state, and `getTaskState("login")` reads it.

The same in the dependency-free `contract` entry, for a server or a file watcher:

| Function | What it does |
|---|---|
| `taskState(doc, id)` | The state a task is in; `undefined` for anything that isn't a task |
| `taskStatesOf(doc, idOrNode)` | The states it can be in, in order |
| `setTaskState(doc, id, state)` | A new document with the task moved; throws on an unknown task or state |
| `setTaskStates(doc, states, id?)` | Name the document's states, or one task's; `null` takes the list away. Tasks keep their state where the new list still names it |
| `taskStateChanges(before, after)` | `{ nodeId, state, previous, done }` for every task in another state: what `onTaskDoneChange` reports, between any two versions |
| `isDoneState(doc, idOrNode, state)` / `taskStateLabel(state)` | Whether a state is the last one / its name in words (`"notDone"` → "Not done") |

**People.** The legend lists everyone on a task, with a count. Each name works two ways, and
both are views: they work for readers too and are never saved.

- **Hover** previews the person: every task card that isn't theirs is muted, and lines and
  other nodes stay as they are.
- **Click** focuses on the person: their task cards stay as they are, and every other node is
  muted. So is every line that doesn't touch one of their tasks; a line that does stays,
  whoever is at its other end. Click again to clear it.

Hovering someone else while one person is in focus previews them, and moving the pointer away
brings the focus back. In a task's inspector, the **Assignees** picker
offers everyone already in the document, and you can type a new name.

**Planning, delegation and tracking.**

- **Status and priority.** An open task's `stage` (to do, in progress, in review) and its
  `priority` show as pills in its header. In the inspector, Status runs To do → In progress →
  In review → Done; Done is the same as the corner check, and checking a task done clears its
  stage.
- **Ready.** An open task that hasn't started and waits on nothing is **ready**: what someone
  could pick up now. It has an open check and no status pill. The Plan legend counts them, and
  View → Tasks → Ready shows only them.
- **Due dates.** A task's `date` is its due date, labelled "Due". It turns amber once it passes
  with the task still open. Unlike an architecture element's date, it doesn't put the task on
  the timeline: work due in November is on the plan today.
- **Start dates.** A task's `startDate` is when work on it begins (the inspector's **Start**).
  Its date chip then reads as the range, "Jun 1 – Jun 15", and laid out
  [by date](#roadmap-a-plan-laid-out-by-date) the task is a bar from one to the other. Only tasks
  have one; validation drops it anywhere else.
- **Milestones.** `kind: "milestone"` is a rose diamond for a checkpoint such as a release or
  a sign-off. It shows **Reached** once everything feeding it is done. Until then, any task
  waiting on it is blocked, and a milestone whose date passes unreached is overdue.
- **Capacity.**
  - *Per person:* View → **Team capacity…** sets each person's limit in story points
    (`settings.capacity`). The People legend shows each person's open points against it, in
    warn colour past it.
  - *Per sprint or phase:* `capacity` on a group (the inspector's Capacity field) caps its
    points.
- **Roll-ups.** A group holding tasks shows "8/21 pts" with a bar (tasks are counted instead
  when nothing is estimated). It turns warn-coloured past its capacity.
- **The Plan legend.** Progress for the whole plan, then counts of what's ready, blocked and
  overdue. Each count is a toggle that keeps only those tasks bright.
- **Task filter.** View → Tasks keeps one kind of task bright: Open, Ready, In progress,
  Blocked or Overdue.
- **Progress.** A task's `progress` (the inspector's **% done**) shows as a green line along the
  card's foot and a pill in its header. Part-done work counts for its part in the roll-ups' and the
  Plan legend's bars.
- **Are we late?** Where at least half the open tasks have dates, the Plan legend opens with when the
  plan ends and what decides that: "4 days late. Ends Mar 30, 4 days after the baseline. Build the
  set is 9 days late, and Opening night waits on it." See
  [when a plan ends](#when-a-plan-ends-dates-slack-and-the-baseline).
- **Critical path.** View → **Show critical path**, or a click on that line, lights the chain that
  decides when the plan can finish: the tasks with no room to slip where the plan has dates, else
  the chain of prerequisites with the most points left (1 per unestimated task).
- **Plan checks.** These sit in the Checks panel alongside the architecture checks; unassigned
  and unestimated only start once the plan assigns or estimates anything:
  - deadlocked tasks (a prerequisite loop)
  - overdue work
  - a task due before something it waits on
  - a task that starts after it's due
  - unassigned tasks
  - unestimated tasks
  - a person over capacity
  - a phase over capacity
- **Compare.** A task line reads, for example, "+3 tasks · 2 done · scope +8 pts".
- **Reports.** Export → **Task report (.md)** is a status report: progress, how late the plan is and
  why, what needs attention (overdue, slipped, can't keep its date, blocked), in progress and ready
  with how long each can wait, milestones, a table by person, and done. **Tasks (.csv)** has one row
  per task and milestone, with percent complete, the baseline, the slip, the expected finish, the
  slack and the predecessors ("design SS+2 days"), and imports back as the same plan. **Mermaid**
  writes a roadmap as a `gantt` chart.
- **Import from a tracker.** Import a `.csv` or `.tsv` from Jira, Linear, GitHub or a scheduling
  tool, or paste one into the Welcome box. Columns are recognised by name:
  - summary, title or task name, key, description;
  - assignees, story points or estimate, status, priority, start date, due date, labels;
  - a sprint, cycle, epic or parent becomes a group;
  - "blocked by", "depends on" and "blocks", including Jira's issue-link columns, become
    prerequisite arrows; "predecessors" may say how they hold a task back ("3SS+2 days");
  - percent complete, and baseline start and finish. A row that lasts 0 days is a milestone.
- **Library functions.** All of it is pure in `contract/tasks.ts`, `schedule.ts`, `task-lint.ts`,
  `task-report.ts` and `import/task-csv.ts`:
  - `readyTasks`, `overdueWork`, `workDone`, `taskWorkload`, `taskRollups`, `planProgress`
  - `criticalPath`, `taskDeadlocks`, `taskChanges`
  - `planSchedule`, `planStatus`, `planStatusWords`, `setBaseline`, `clearBaseline`, `moveLaterWork`
  - `taskLintRules`, `taskReportMarkdown`, `tasksCsv`

The interactive HTML export keeps all of this live as checks change. A check struck through
opens once what it waits on is done (and refuses a click until then), and Reached recounts.
Roll-ups, the Plan row and each person's open work recount too. Due dates go amber against
today's date, and a page or editor left open past midnight re-counts on its own.

**Tidy** ranks by prerequisites only. A dependency is a long-range link, so it doesn't pull its
ends into neighbouring columns. Each task is spaced as its card plus its tabs.

### When a plan ends: dates, slack and the baseline

The dates in a plan are what someone wrote down. The editor works out what follows from them:

- **Expected dates.** A task can't start before what it waits on lets it, nothing open can finish
  before today, and work that is part done takes as long again as what is left of it. So every task
  has an expected finish, which is its due date for as long as the plan holds. The inspector says it,
  with how many weekdays the task can slip before the plan ends later.
- **How one task waits on another.** A line between two tasks is finish to start. Its `dependency`
  makes it `start-start`, `finish-finish` or `start-finish`, and `lag` puts days between the two
  (negative: they overlap). Both are in the line's inspector under **Waits**, and are written on it.

  ```jsonc
  { "id": "e1", "source": "rehearse", "target": "programme", "dependency": "start-start", "lag": 28 }
  ```

- **Weekdays.** Work planned on weekdays stays on them: moved along, a task that ran Monday to
  Wednesday still takes three weekdays. A task whose dates include a weekend runs through them all.
- **Move later work along.** When a task slips past the ones that wait on it, the Plan legend and
  View → Tasks offer to give each of those the first dates that work, as one undo step. Nothing
  moves until you ask, and work already started stays where it is.
- **The baseline.** View → Tasks → **Set baseline** keeps the dates as they are now
  (`settings.baseline`, and `baseline` on each task and milestone). From then on a card says how far
  its due date is from it ("+9 d"), a roadmap draws the old dates as a thin bar over the new, and the
  plan is late or early against it. **Clear baseline** takes it off.

Agents do the same through the build tool (`move_along`, `set_baseline`, and `connect` with
`dependency` and `lag`), report `progress` with the state tool, and read the plan's status line from
the check. `templates/examples/delivery/opening-night.json` is a plan that has slipped.

### Roadmap: a plan laid out by date

**Arrange → By date** (offered once the plan has a date) turns the canvas into a roadmap: left
to right is time. It is the third arrange mode, `settings.arrange: "roadmap"`, so the file
reopens as a roadmap and its exports draw one.

```jsonc
{
  "settings": {
    "arrange": "roadmap",
    "roadmap": { "from": "2026-09-01", "dayWidth": 16 }   // x = (day − from) × dayWidth
  }
}
```

- **Bars.** A task with a `startDate` runs from the start of that day to the end of its due
  day, never narrower than 120px (it then keeps its due edge; a name too long for its bar is cut). A task with only a due
  date is a standard card ending on its due day; a milestone sits centred on its day.
- **Stretching a bar** by either side changes that date by whole days.
- **Unscheduled.** Work with no date waits in a column of its own, left of the first date.
  Drag a card out of it onto the calendar and it takes the date it lands on.
- **Bands.** Each group fits round its work. Groups that follow one another — sprints — share a
  row; groups that overlap — workstreams — stack, in the order the document lists them. Inside
  a group, work packs into as few rows as it can, earliest first.
- **The dates are the record.** Positions are derived, so every edit re-lays the plan in the
  same undo step: a date typed in the inspector moves the card, a card dragged sideways changes
  its dates by whole days (a group dragged moves every dated card inside it), and a quick-add
  arrow to the right starts the next task the day after this one is due, as long as this one.
  Dropping a card in another group moves it there; a card dragged along its own group's row
  stays in it. Grid snapping is off, so every day can be reached.
- **The calendar.** A ruler along the top names the weeks, months or quarters as you zoom,
  with a line where each begins and an amber line at today. Pictures (PNG, SVG, PDF, HTML) carry
  the ruler, the lines and today's.
- **What it leaves alone.** Zones, boxes outside the plan, and a card's own drill-in canvas
  keep their places; a Tidy moves the boxes outside the plan below it if it would cover them.
- **The axis** is fitted to the plan's dates when you pick By date and on every Tidy, and kept
  through every other edit, so the canvas never jumps. Picking another mode forgets it and gives
  every task back its standard width.

Outside the editor, `settleRoadmap(doc)` re-lays a roadmap after an edit to its dates (a no-op on
any other document), `roadmapLayout` lays one out on demand, and `roadmapTicks` names the units a
ruler would show; `autoLayout` dispatches to it as it does to the other modes.
`templates/examples/roadmap.json` is a worked example.

**Task flow preset.** The Welcome screen's type picker has a third option, *Task flow*. It's an
architecture document set up as a plan: the copy button gives a prompt that steers the model
toward tasks, and *Insert Task Manually* starts the canvas with one. Once a document holds a
task, **Insert ▸ Task** heads the menu. Wherever the editor offers the choice again — the
welcome modal reopened over a file (`initialPreset="tasks"`; under `lockKind` the
Architecture / Task flow pair stays switchable, since it changes only what is copied) or
`SchemaCopyModal` (`initialFocus`) — it starts on Task flow when `readsAsPlan(doc)` holds: tasks and
milestones are at least half of what the document draws, frames, text and bare points aside.

**Exports.** PNG, PDF, SVG and HTML draw the check, estimate, Blocked mark, tabs and
strike-through, plus a People section in the legend. A picture has no hover, so dependency lines
are drawn like any other line and no person is picked.

**The interactive HTML export is live.**

- **Done checks:** click a task's corner check, or Tab to it and press Space. The check, the
  strike-through, the card's fade and every Blocked mark follow.
- **People legend:** hover a person to preview them; click to focus on them. This works on
  every drill-down level.
- **Remembered:** checks are kept in the browser that made them, keyed by the file's path, and
  the header says "Unsaved changes" until they're saved.
- **Saving in Chrome and Edge:** **Save to file…** asks you to pick the exported `.html` once.
  The page then re-reads that file, checks it's the same export, rewrites only its small state
  block, and saves it back. After that every check saves on its own. The browser remembers the
  file, and on a later visit your first check asks for permission again.
- **Saving in other browsers:** these can't write files, so Save asks you to pick the export
  and downloads a copy with your checks in, to put in its place.
- **Snapshot:** the export never writes back to the diagram it came from.

The SVG carries each task's states as parts (`data-part`), stamped with the export-time
state, so the page looks right even where a preview strips its scripts.

## Sequence mode

A second, **feature-complete schema** — `SequenceTemplate` — with its own editor,
`SequenceStudio`, sharing the same chrome (toolbar dropdowns, bottom-centre inspector, undo,
save, theming, version tag) but sequence-style:

| Element | Schema | On canvas |
|---|---|---|
| Participants | `participants[]` — `kind` (actor/service/database/queue/external), `team`, `status`; `from` and `to` name the messages that make and end one that isn't there throughout | Header row; drag a header past the halfway point to reorder columns, or `⌥←`/`⌥→`; double-click to rename. Right-click a message to **make** or **end** its participant there, or choose the messages in the inspector: the box stands level with the first, and the lifeline stops at a cross at the last |
| Messages | `messages[]` — `style` (sync/async/reply), `tech`, self-messages (`from === to`), lost/found (`null` endpoint, pick "(the environment)" as an end) | Horizontal arrows. **Drag across from one lifeline (or a bar on it) to another to draw one**, put in at the moment pressed; click the label to select, **drag it up/down to reorder time** (or `⌥↑`/`⌥↓`), double-click to rename. A picked arrow has a grip at each end: **drag one onto another lifeline to re-point it** (onto its own other end's lifeline, it calls itself) |
| References | a message with `style: "ref"` — `label` names another sequence, `url` opens it (`file:Name`) | A box across the lifelines from `from` to `to`, not an arrow. `R`, Insert, or the right-click menu; its ends drag to other lifelines, and its ↗ goes to the diagram it names |
| Activation bars | `activations[]` — anchored to message ids | **Press-drag down a lifeline to add one** (a click selects the column instead), drag it up or down to other rows, resize its ends, Delete to remove; drawn across, it starts a message |
| Fragments | `fragments[]` — loop/alt/opt/par/break/critical, with else branches on those that have them | Frames with operator tabs; wrap the selected messages via Insert or the right-click menu. Double-click the head to edit the guard. Branch guards are editable and removable one at a time, and `+ branch` is offered only on the kinds that can hold one. A frame takes presses only on its border, tab, guard and dividers: inside it, the lifelines and the canvas are as reachable as anywhere |
| Notes | `notes[]` — side, anchor message, `across` for a second participant | Dog-eared cards that never cover a message: the rows make room; double-click to edit the text; drag onto another lifeline to re-anchor, above the first row to float free; *Stretch the note to* in the inspector spans two |

Everything new opens for its name or text — a participant, a message, a note, a frame's guard —
so what is typed next names it; `Enter` keeps it and `Esc` leaves it as it was. `Enter` (or `F2`)
does the same for whatever single thing is picked, and `↑`/`↓` step from message to message. The
canvas pans to what is new, moved or stepped to when that is out of view. A
**right-click** offers what fits where it lands: on the bare canvas, a participant in that column
gap or a message or note at that moment in time; on a message, its style, its direction, a frame
around it, a note beside it; on a participant, a note, a message to itself and moving the column.
Several messages or participants picked at once share an inspector: a style, a technology, a team, a
status or a date set there is set for all of them, and what they differ in reads *Mixed*.
`controls={{ contextMenu: false }}` leaves the right-click to the browser.

The document stores **no coordinates**: participant column = array order, message time = array
order, and spans anchor to message *ids* — so inserting a message inside a `loop` grows the
loop, diffs stay structural, and the whole document maps 1:1 onto Mermaid/PlantUML.

Two ids are all a span has, which is what makes inserting a step inside a loop free — and what
makes removing or moving a BOUNDARY message need help. `removeMessages` and `moveMessage` resolve
each span to the ROWS IT COVERS before the list changes and re-hang its ends on the survivors, so
deleting a loop's first message leaves the loop over what is left rather than deleting the loop,
and dragging that message to the bottom takes it OUT of the loop rather than stretching the frame
to follow it. A bar is the one exception: it follows the message its participant starts or ends its
work with. Deleting a participant that carries messages asks first, and says what went with it.
A fragment that would CROSS an existing one is refused: properly nested or disjoint frames are the
only shapes Mermaid and PlantUML can express. Exports:
PNG/PDF/SVG through the same draw-command backends (light/dark palettes included), Mermaid
`sequenceDiagram`, PlantUML, and the JSON itself. Both languages carry who is made and ended on the
way, references, and lost and found messages, with what they have no words for in comments, so either
one reads back as the same diagram. The example
app's **Architecture | Sequence** tabs switch editors.

```jsx
import { SequenceStudio, EXAMPLE_SEQUENCE } from "@mosphere/better-diagrams";
<SequenceStudio value={doc} onChange={setDoc} onSave={persist} theme={LIGHT_THEME} />
```

**Architecture → sequence, deterministically.** `sequenceFromTemplate(archTemplate)` derives a
base sequence with no model involved: edges carrying `seq` (the numbered dynamic flow) become
the messages in order — or every edge in document order when nothing is numbered — with
kind/team/status/tech carried over and `direction: "both"` expanding to a call plus a dashed
reply. The example app's **→ Sequence** button on the Architecture tab is exactly this.

**Files & linking.** Both editors accept a `files` list + callbacks; the toolbar brand then
becomes a file selector (switch, create, rename, delete — with a confirmation before losing
a document that still has content, and a **Recently removed** modal to undo a mistake) while
the HOST owns the workspace —
the example app keeps a unified file list in localStorage where each file's kind (arch/seq)
decides which editor mounts. Cross-file links reuse `node.url` with the `file:` prefix
(`file:Order flow` by name or `file:<id>`): the node's ↗ then jumps to that file via
`onNavigateFile` instead of opening a browser tab. **→ Sequence** derives a NEW sequence file
from the active architecture — it never overwrites an existing document.

The example app also carries a **⇄ mode switch** (flips a blank file between architecture and
sequence in place; on a file with content it opens a new blank file of the other type) and a
**Copy schema** button. On an architecture file that button opens the `SchemaCopyModal`
described above — which clouds and which of their resources the copied contract should teach,
seeded with the open document's own — rather than copying blind; sequence files have no
provider vocabulary to scope, so they copy straight to the clipboard. Every architecture file is
offered the **Task flow** schema too (the welcome modal's) — the copy is for the next diagram, which
may be a plan — and the dialog starts on it when the file `readsAsPlan`, so one milestone on an
architecture doesn't turn its copy into a work plan. **Edit template JSON** offers the same choice,
starting in the same place.

**Live files on disk, while developing.** `npm run dev` mounts the library's disk store
(`@mosphere/better-diagrams/disk`, plugged into Vite by `example/vite-plugin-templates.js`), which
keeps every open file in sync with a plain `.json` on disk, one per document — under `templates/`
at the repo root, or beside the code of another repo:

- **Opening** a file from **Settings → Templates** (`templates/examples/` or
  `templates/scratch/`) opens it as its own workspace file, **bound** to that file. If it's
  already open, the app switches to it.
- **Editing in the app** saves back to the bound file, debounced to about a second, with a
  last write as the tab closes. A file made in the app has no file yet, so it's written to
  `templates/scratch/` under its name. Renaming that file renames the JSON; deleting it
  deletes the JSON. A bound file stays put when renamed, and an example is never deleted.
- **Editing on disk** — in an editor, a script, or an AI agent — reloads the open file live:
  the dev server watches both folders and tells the app over Vite's HMR socket. **The file on
  disk wins.** An outside edit replaces the app's copy, including an app edit still waiting
  to be saved. A save also names the text of the file it was made from (`ETag` and `If-Match`), so
  it is refused, and the file read again, when the edit is there before the news of it. The app's own saves aren't announced back, so they never bounce.
- **At startup** each open file's disk copy is read before anything is written, and a copy
  edited while the app was closed wins there too.
- **Linked folders** bring in a diagram that lives with another project, outside this repo.
  **Settings → Templates → Link a folder…** takes a typed path, or **Browse…** has the dev
  server show the system's folder dialog. The browser can't do this itself, because its folder
  pickers never reveal where a folder is. Links are kept in `templates/linked.json`
  (git-ignored) across restarts. `BD_LINKED_DIRS=~/work/tracker npm run dev` adds more
  (several are separated like `PATH`). Each folder gets its own **Linked /** section, and its
  files behave like examples: bound on open, saved back, reloaded on outside edits, never
  deleted. A linked folder is usually a whole repo, so its diagrams are listed **at any depth**
  (`docs/architecture/BetterDiagram.json` shows by that path): in a git work tree git says which
  files belong to the project, so whatever its `.gitignore` leaves out stays out; elsewhere the
  folder is walked, skipping hidden folders, `node_modules` and build output. JSON there that
  isn't a diagram (`package.json`, `tsconfig.json`) isn't listed — the section's note counts it —
  and the server refuses to write over it, or anywhere outside the folder.
- **A lost link is re-linked, not lost.** When a linked folder is moved, renamed or deleted
  (noticed live, through the watcher), or isn't linked by this run, files bound to it are
  *stranded*: a warning names them, their edits stay in the browser, and the folder is never
  recreated. **Re-link…** on the warning, or in the menu, picks where the folder is now. Each
  file binds to the file with the same name there, quietly if the two copies match. If they
  differ, it asks whether to keep your edits or use the file, because either side may hold
  work. Saves to the link wait while a re-link settles, so an edit made as the link is
  re-pointed can't reach the new place before that question. **Stop syncing** keeps them as
  ordinary files instead, and **Unlink** drops a folder
  linked from the menu. A save that fails for any other reason says so once, until one goes
  through.
- **Linked files** bring in one diagram rather than its whole folder. **Link a file on disk…**
  (on the welcome modal, in the Import menu, or **Settings → Templates → Link a file…**) has the
  dev server show the system's file dialog and symlink the pick into `templates/symlinks/`
  (git-ignored). The file opens bound to its link, in place of the blank file the welcome modal
  greeted: edits save through the link to the file, and changes made to the file where it lives
  reload. A file already listed (an example, a linked folder's, linked before) just opens.
  **Unlink** beside it in the menu removes the link and never the file. A link whose file has
  moved is listed as missing, and its saves fail rather than recreate the file; **Re-link…** (on
  the save warning, or beside the link in the menu) points the link at where the file is now.
  The link keeps its name, so the open file stays bound and syncs again, asking whether to keep
  your edits or use the file when the two differ — saves wait for that, as for a folder.
- **Or paste the file's path.** In the welcome modal of a new file, a path pasted into the JSON
  box (`/Users/you/repo/docs/BetterDiagram.json`, `~/…`, quoted or not) turns Insert diagram
  into **Open file**, which links that file exactly as Link a file on disk… does, without the
  dialog. It is the quick way in for a diagram an agent or a script just wrote and named, and
  the only one where the system has no file dialog. The file stays where it is: what lands in
  `templates/symlinks/` is a link, never a copy. A path with nothing at it, or a file that
  isn't a diagram, says so under the box and the dialog stays.
- **Open file…** links too. With the dev server's dialogs on hand, Open file… asks through the
  system's own dialog, which says where the pick lives: a diagram `.json` is linked and opens
  bound to it, exactly as through Link a file on disk…; a `.sql` script, a dbt manifest, a
  tracker CSV or a React Flow export is read in as a copy, as before. (A React Flow export is
  converted, never edited in place, so it is never linked.) Without that dialog, Open file… uses
  the browser's picker and reads everything in as a copy.
- **New file on disk…** (beside Link a file on disk…, or **Settings → Templates**) is the same
  for a file that isn't there yet: the system's save dialog names it, the dev server makes it —
  a blank diagram of the open file's kind, titled after its name, formatted the way that repo
  formats JSON — and it opens linked, in place of a blank file, exactly as a linked file does
  (in a folder the menu lists, it binds there). A name that is there already is linked as it
  is, never written over — even though the dialog asks whether to replace it — and a file that
  isn't a diagram is refused. It is the start of a repo's `BetterDiagram.json`, made from here.
- **A link answers to its file, not its name.** A file opened through a link remembers the file
  the link pointed at. If the link is removed outside the app (by hand, or a `git clean -X` —
  `templates/symlinks/` is git-ignored) and another file of the same name is linked later, it
  takes the free name; the old copy is never read or written as that file. The server refuses
  it (`409`, `moved`), and the app says the copy isn't synced any more, keeps its edits in
  scratch, and offers **Sync it again**. Linking the *same* file again, after its link went,
  asks whether to keep the edits made meanwhile or use the file, as a re-link does.
- **Save as…** — in the editor's file menu, on `⇧⌘S`, or **Settings → Templates → Save … as…** —
  has the dev server show the system's save dialog (which asks before replacing a file, and
  never writes over one that isn't a diagram), writes the open file there, and binds it as if
  it had been opened from there: a folder the menu lists binds there, at any depth; anywhere
  else is symlinked into `templates/symlinks/`. From then on edits save there and edits made
  there reload. A new diagram's scratch copy goes, since it has a real home now. This is the
  way to put a diagram made here into another repo. Where the server has no save dialog to show
  (Windows, a Linux without `zenity`), Save as… is still offered: Settings asks for the
  file's path, typed or pasted, writes and binds it the same way, and asks before replacing a
  diagram that is there (the button turns to **Replace**).
- **Nothing is dropped without asking.** Validation repairs rather than rejects, so a key this
  editor doesn't know (an agent's typo, a field of your own), a value outside its vocabulary or
  an edge to nowhere loads fine and would simply be gone from the next save. When a file read
  from disk has any of that, the app says so as it opens (the full list goes to the console),
  and the first save that would drop it **asks first** — **Save anyway** writes it; **Keep the
  file** stops syncing this copy, which keeps its edits in scratch, and leaves the file exactly
  as it was. Nothing is written to it while the question stands.
- **Written the way the repo writes JSON.** Every save is formatted for where it lands: a file
  covered by a Prettier config is formatted by Prettier with that config — its overrides,
  `.editorconfig` and `.prettierignore` count, as for Prettier's own CLI — using the repo's own
  Prettier from its `node_modules` (one installed beside the library is the fallback; it's an
  optional peer). Without a config it's `JSON.stringify(doc, null, 2)` and a newline. A repo's
  pre-commit hook and the editor stop fighting over the same file, and a diff is one line per
  change. (Formatting runs that repo's Prettier config, which can be code — it's the same trust
  you give its editor setup.)
- **Every write is atomic**: to a temporary file beside the target, flushed, then renamed over
  it, keeping its permissions — so a crash mid-save leaves the old file whole, and a watcher in
  that repo never reads half a diagram. A symlink is written through, so the link stays a link.

A conflict needs both sides to change the same file within about a second. When it happens,
whichever write reaches the disk last is kept. A change event for a file that still says what
the open copy last synced (a watcher catching up on a write made before it looked) is news of
nothing, and never replaces edits made since. `scratch/` is git-ignored; `templates/examples/`
is tracked, so editing an opened example in the app shows up in `git diff`. The files are
ordinary templates — the same shape Import and the paste box accept. The route and the
watcher exist only in the dev server: a built app finds nothing there and carries on with
localStorage, which is still its source of truth.

**Diagrams in another repo, without this one: `better-diagrams`.** The package ships the example
app, built, and a command that serves it with the same disk store — so a repo that keeps its
architecture as code opens it with no checkout of Better Diagrams:

```bash
npx @mosphere/better-diagrams docs/BetterDiagram.json        # open that file, live
npx @mosphere/better-diagrams                                # link this folder: its diagrams, at any depth
npx @mosphere/better-diagrams docs/arch/Context.json --new   # start one that isn't there yet
```

Installed once (`npm install -g @mosphere/better-diagrams`), it's `better-diagrams
docs/BetterDiagram.json` from any folder.

#### For an agent, or a CI job

`prompt`, `check` and `render` don't open the editor or change a diagram; `compare` changes one only with `--pick`, and
`build` is for changing one. `import` makes a new one, and `export` writes beside it.

```bash
npx @mosphere/better-diagrams prompt                               # the format: the prompt the editor gives its own AI
npx @mosphere/better-diagrams prompt tasks                         # or for a task flow; sequence for a sequence diagram
npx @mosphere/better-diagrams prompt --clouds aws --methods idef0  # with a cloud's components, or a method's
npx @mosphere/better-diagrams prompt --out /tmp/format.md          # into a file, for an agent to read
npx @mosphere/better-diagrams check docs/*.json                    # what the editor would drop or change, and what its Checks find
npx @mosphere/better-diagrams check docs/*.json --fix              # and make each change its Checks offer
npx @mosphere/better-diagrams render docs/Context.json             # a picture of it: docs/Context.png
npx @mosphere/better-diagrams build docs/Context.json steps.json   # add to it or reshape it, a list of steps by box id
npx @mosphere/better-diagrams import docs/flow.mmd                 # Mermaid, BPMN, DBML, Prisma, SQL… as a diagram: docs/flow.json
npx @mosphere/better-diagrams import notes.md --as mind-map        # an indented list as a diagram: notes.json
npx @mosphere/better-diagrams import numbers.csv --into docs/Context.json  # a table's numbers onto its boxes
npx @mosphere/better-diagrams export docs/Context.json --as mermaid  # and out again: docs/Context.mmd
npx @mosphere/better-diagrams compare docs/Context.json            # it arranged up to four ways, side by side
npx @mosphere/better-diagrams docs/Context.json --vscode           # open it in VS Code, not the browser
npx @mosphere/better-diagrams mcp docs                             # the same and more as an MCP server, for one folder
```

`check` exits 1 when a file has a line to a box that isn't there, a misspelt key, a kind that isn't
built in (`--kinds` names your own), or anything else that wouldn't survive a save, and 2 for a file
that isn't a diagram; `--json` answers as JSON. It also prints what the editor's **Checks** would find,
which doesn't change the exit code. `--fix` makes the change each of those offers where it has one, and writes the
file, unless the editor would drop something from it. It says nothing about how the picture looks: that is `bd-layout lint`. A folder that is really called `check` or `prompt` opens as `./check`.

`render` draws a file as the editor does and prints where it put the picture. `--out` names it, a `.png`
or an `.svg`; `--level <id>` draws the inside of a box; `--theme dark`, `--look technical` and `--scale`
dress it. A file with no positions is drawn as Best fit would lay it out. A PNG is made by a Chromium
browser on the machine (Chrome, Edge, Chromium or Brave, or the one `BD_BROWSER` names), started without
a window and with nothing to load, or by `@resvg/resvg-js` when that is installed. With neither, it
says so and exits 1; an SVG needs neither.

`compare` draws one diagram arranged several ways on one sheet, each with a letter: your
[rows](#rows-an-arrangement-in-words) if you give some (`--rows <rows.txt>`), the diagram as it is now, and
the best of the editor's own arrangements, four at most. Look at the sheet, then run it again with
`--pick B` to write the file as the one you want.

`build` makes the edits a person makes in the editor, by box id, and places what is new or moved beside what it is wired
to, with the rest left as it is arranged:

```json
[{ "op": "insert_on_line", "from": "web", "to": "api", "label": "Cache" },
 { "op": "add_below", "id": "api", "label": "Ledger", "kind": "database" }]
```

`build --help` lists the steps, which are those of the agents' build tool: boxes, lines, groups and outlines, boxes drawn
open, charts, maps, a plan's dates, and `fix_checks`. They go in all together, or none do and it exits 1, saying which
couldn't and why. `-` reads them from stdin.

`import` reads a file in [another format](#importing-mermaid-bpmn-dbml-and-the-rest) and says what it brought and what it
couldn't. `export` writes one in any of the [text formats](#exports), as a deck or as a page: `--out -` prints it, and
`--level <id>` takes the inside of a box. Neither writes over a file; `export --force` does.

`--vscode` opens the file in the extension's editor, in VS Code, VS Code Insiders or Cursor. Where the
extension isn't installed, or is too old to answer, it says so and exits 1.

`mcp` speaks the Model Context Protocol on stdin and stdout. Its tools read, write, check, draw, arrange
and build on the diagrams in the folder it is given, and refuse anything outside it. It sends nothing anywhere, and
opens no port, unless someone presses **Edit** on a diagram [shown in the chat](#with-claude-or-another-agent): then
it serves the editor, on 127.0.0.1 only, until the chat ends. An app that doesn't show pages hears nothing of
that. A diagram is written over only as the agent last read it, so a change you make in
the editor meanwhile isn't lost, and one that you have arranged or committed isn't laid out again until
the agent says you agreed. For that, the editor notes under `~/.better-diagrams` when you last changed a
file.

It links the folders it's given (this one by default) and opens the browser at the first file;
everything above works the same — live files, Save as…, the question before a lossy save,
Prettier formatting — with outside edits reaching the page as Server-Sent Events rather than
over Vite's HMR socket. Links and scratch live in `~/.better-diagrams` (`BD_HOME` moves them).
`--port` picks the first port to try (5199), `--no-open` skips the browser. It listens on
127.0.0.1 only and answers only requests addressed to `127.0.0.1` or `localhost`, so a page
elsewhere that points its own name at this machine (DNS rebinding) gets nothing; anything that
links, picks or saves takes `application/json` only, so another site's form can't send it. There
is no AI route in it: the AI panel stays off. Under the hood it's `startStandalone` from
`@mosphere/better-diagrams/disk`; `createDiskStore` mounts the store on any Node server.

**AI is optional, per editor.** Pass the same `generate` function the architecture editor takes
(`createProxyGenerator` works unchanged — the sequence system prompt travels with each request)
and the Sequence tab gains the AI panel: a context box for describing who participates, how
the flow goes, and the steps in order, plus a refine input against the current document. Omit
`generate` and no network code runs; the example app's "AI panel" checkbox toggles it for both
tabs.

## Governance: Checks and Compare

**Checks** is an architecture lint. `lintTemplate(template, rules)` is a pure contract function
run on every committed edit; findings appear in the toolbar's **Checks** menu (error-first) and
clicking one selects and centres the offenders — drilling to the level that shows them when they
are folded into a chip or a level down, and ghosting them in when the provider selection is hiding
them (a read-only viewer, who has no ghost toggle to undo that with, is told why instead: the
canvas never travels to a box that will not be there). A rule naming only edges is aimed at the
line's ends, a line having no position of its own; one naming nothing at all (a finding about the
whole document, like the example below) leaves the view where it is. Built-in rules: unconnected components,
synchronous cycles, external systems reaching datastores directly (error), partially-missing
team ownership, unlabeled cross-team edges, and active components depending on
deprecated/retired ones, shading by a number nothing has (`shade-number`, with a fix), and a level with too much on it
(`crowded-level`). Hosts add or remove rules through the registry:

```js
registry={{ lintRules: {
  "keep-it-small": {
    label: "Diagram too large",
    severity: "warning",
    check: (t) => (t.nodes.length > 30 ? [{ message: `${t.nodes.length} nodes` }] : []),
  },
  "missing-owner": null,   // remove a built-in
} }}
```

One element can opt out with a **tag**: `lint-ignore` silences every rule on it,
`lint-ignore:no-orphans` silences one. A tag rather than a schema field because that is where
"this is deliberate, stop telling me" already lives in the document — it survives every
round-trip and shows in the tag filter, so a reader can see what has been excused and why the
Checks count is what it is.

Where a finding has one right answer it carries a `fix`, which the panel's **Fix** button makes in one undoable
edit. `applyLintFix(template, finding.fix)` makes it in code, and `applyLintFixes(template, check)` makes them all.
A rule of your own offers one the same way: `fix: { kind: "edit", label: "Make it async", edges: { [id]: { style:
"dashed" } } }`, with `null` to take a field away. Add `choice: true` when it only changes what is seen, as folding a group
does: it is offered to people, and `applyLintFixes` leaves it alone without `{ choices: true }`.

**Too much for one view.** When a level is opened whose names would be too small to read with all of it in sight (under half
size on a laptop) and whose lines go round and round (a dozen more lines than boxes), the canvas says so once and offers to
fold its busiest group: the one whose folding takes the most lines away. **Fold** is one undo step, and then the next group
is offered, until there is little enough, and then arranging what is left, whose names get larger as the gaps close. Closing
the notice is remembered. A group opened again where others have moved up offers to make room for itself. A long chain, a tree and a wall of notes are left
in peace. `crowdedLevel(template, null)` measures the top level from code, and gives what folding would leave.

A sequence diagram has checks of its own, in the same menu and panel:

| Rule | Finds |
|---|---|
| `seq-unanswered` | a synchronous call nothing answers, where the others are answered |
| `seq-reply` | a reply to somebody who asked nothing |
| `seq-bar` | an activation bar that runs on after its participant's part is over *(fix)* |
| `seq-frames` | two frames that cut through each other |
| `seq-one-branch` | an `alt` with one branch *(fix: make it an `opt`)* |
| `seq-silent` | a participant no message comes to or goes from |
| `seq-not-there` | a message to or from somebody who isn't made yet, or has ended *(fix)* |
| `seq-unnamed-ref` | a reference that doesn't say which sequence it stands for |

`lintSequence(sequence)` runs them, and `<SequenceStudio lintRules={{ … }}>` adds yours or, with `null`, takes one
away. A sequence has no tags, so what is meant is listed in `meta.lintIgnore`: a rule's name, or `rule:id` for one
message, bar, frame or participant.

The built-in rules also know what is *not* a component: a retry
self-loop is not a cycle, a `direction: "none"` association is not a call, and nobody owns a
decision diamond or the dot at the end of a dangling arrow.

**Compare** diffs the live document against a baseline — `diffTemplates(base, current)` matches
by id and ignores pure moves/resizes *and* pure view state (a folded group is not an
architecture change), so the diff is about structure, not tidying. It reports `meta` too, so a
retitled diagram or a changed version tag is visible. `diffSequences` is the same function for a
sequence document, where there are no coordinates to ignore at all. On screen,
added elements outline green-dashed, removed ones render **ghosted in place** in red, changed
ones amber, with a `+a −r ~c` banner. Pass `diffBase` (e.g. the last approved revision from
your DB) or use the toolbar's Compare button with a `.json` file. The view is strictly
read-only and rendered by a separate canvas, so entering and leaving it can never touch the
document.

## Timeline: dates and the scrubber

Every element in both documents — nodes, edges, zones, sequence participants and messages —
may carry a `date` (`"YYYY-MM-DD"`). It renders on the element as a small grey outlined chip
(`Mar 14`, gaining a two-digit year once the year stops being the current one) and it appears in
image exports, so a roadmap survives into the shared artefact.

```json
{ "id": "wrk", "label": "Worker", "kind": "service", "date": "2026-06-15" }
```

The dates **are** the timeline — there is no separate phases structure to keep in sync with the
diagram. `templateTimeline(doc)` collects the distinct dates into ascending *stops*, and the
toolbar's **Timeline** button appears as soon as one element is dated. The cursor is a
**date, not a stop index**: scrubbing is continuous over days, so "what did this look like on
the 20th of April" is answerable even though nothing is dated then. The stops still matter —
each gets a tick, and the handle **snaps** to one whenever it comes within a few pixels (the
threshold is converted from pixels to days against the measured track, so the pull feels the
same whether the plan spans a month or a decade). Hovering near a tick previews the landing: a
ghost outline appears at the tick and the real handle fades, so the two read as one move.
Clicking the date readout on the right swaps it for a date field — type any date, on the plan
or off it. The scrubber opens on **today**, held inside the plan's own span.

- an element dated **on or before** the cursor is present;
- an element with **no date** is present at every point — undated means "always been there",
  not "due at the epoch";
- so the earliest stop shows that date's elements plus the undated backdrop, and any cursor at
  or past the last date shows everything.

Dates **cascade down containment**: a node's effective date is the latest in its ancestor chain,
because a box cannot exist before the boundary drawn around it. An edge is never earlier than
the two nodes it joins, and a sequence message never earlier than its two participants. A zone's
date is its own — `zoneId` is membership, not containment, so a region arriving later says
nothing about when its members do.

**Ghost later / Hide later** decides what happens to everything ahead of the cursor: greyed out,
or left out of the render entirely. Rows and columns keep their positions in a sequence diagram,
so a hidden step leaves a gap where it will land rather than renumbering the flow under the
cursor.

Exports split by intent while you are scrubbed with **Hide later** on. Picture and
communication formats (PNG, PDF, SVG, Mermaid, PlantUML) export the slice you are looking at —
a PNG of the June view should look like June. **Document formats never slice**: Template
(.json), React Flow (.json), Sequence JSON, and Interactive HTML all declare
`fullDocument: true` and receive everything, because "export → save to your database" while
scrubbed must not silently delete the elements the cursor was hiding. **Ghost later** exports
the whole document from every format, because that is what it is showing. Dates travel into the
Mermaid exports as well as the image ones; C4-PlantUML has no honest slot for them (`$tags` is a
styling hook), so they are omitted there.

**Interactive HTML** (Export → Interactive HTML, both editors) writes one self-contained
`.html` file — no network requests, no dependencies — with the diagram as inline SVG and the
timeline scrubber working *inside the file*: continuous over days with snap-to-stop, hover
landing preview, a click-to-type date readout, ◀ ▶ / arrow-key stop stepping, and an "N ahead"
count. A ⋯ menu holds the presentation options (Ghost later / Hide later, Fit to window, show or
hide the timeline bar) and a ⛶ button toggles full screen. It works because the SVG backend
groups every element's drawing under a `<g data-day>` carrying its **effective** landing day —
cascade and edge inheritance already resolved by the emitter — so a few lines of inline vanilla
JS scrub by comparing numbers and toggling classes, never re-rendering. This exporter declares
`fullDocument: true`, so it receives every element and every date even while you are scrubbed
with later elements hidden — a slice would leave the file nothing to scrub. An undated document
exports as a plain viewer (fit + fullscreen, no bar). `buildTimelineHtml` is exported for
servers and custom exporters.

The architecture editor's page also carries the editor's **search and relationship analysis**.
The header's search box (`⌘K`) matches every node on every level — id, label, description,
kind, tags — then every field, drawn as a row or not. Enter walks the matches, drilling to the
level that shows each one, and a field hit marks its row or opens the field grid on a field
the card doesn't draw. Click a row for the field menu (*Pin for search*, *View all fields*,
*Follow reference*, *Show references*, *Copy name*); right-click a node for *Pin table for
search*, *View all fields* and *Show references*, and ⇧/⌘-click several to *Show paths
between N tables*. A plain click on a card with a level still drills. The pin strip, the
**paths panel** (routes with their hop keys, keys most routes use, keys joining the pins,
tables between, the corridor, Between/Reachable dimming for three or more pins), the
**references panel**, **Key usage** (the header's *Key usage* button, shown when the model
has tables) and the read-only **field grid** (filter, sort, download CSV) behave as they do in
the editor, and `Esc` settles them before it steps out a level. The panels take turns in a
left sidebar, as in the editor; the page can't pan out from under it, so while it is open the
picture lays out beside it rather than under it. The data-model analyses come too: the field menu's *Show impact* and *Trace lineage* (with its
row-to-row lines), the node menu's *Focus neighbourhood* and *Show impact*, *SQL* on every
route, field consistency in Key usage, a header **Checks** button (findings computed when the
file was made — a host's rules are functions and cannot run in the page), and in the ⋯ menu
**Governance**, **Model structure** (computed at export) and *Download data dictionary (CSV)*.
A document with saved analyses gets an **Analyses** button that re-runs each over the page's
own copy of the model, drift included; *Copy link to this analysis* writes the routes, key
usage, impact or neighbourhood on show into the address (`#/<level>?a=…`), so a hosted copy
can be linked straight to it. None of this is a copy: the page inlines the
editor's own `computeRouteView`, `keyReferences`, `searchFields`, `fieldUsage` /
`usageCoverage`, `impactOf`, `routeSql`, `traceLineage` and stand-in rule, bundled into
`src/react/html-explorer-runtime.generated.ts` — run `npm run build:explorer -w
@mosphere/better-diagrams` after editing them; a unit test fails while the bundle is stale.
The page carries a slice of the document (ids, labels, rows, and the field data a data-model
import keeps — never the rest of a `data` bag). A server building its own page passes
`explorer: htmlExplorerData(template, registry, palette)` to `buildTimelineHtml` or
`buildMultiViewHtml`, and draws its SVGs with `fieldHits: true` so rows can be clicked.

**The hierarchy, in the page.** Every level the [hierarchy view](#the-hierarchy-view-a-level-as-what-goes-through-what)
has something to say about is drawn that way too, beside its diagram, and a **Hierarchy** button
in the header switches every level between the two, as the editor's does; **Show all** stands
beside it on a level whose plain reading leaves something out, and its tooltip says what. The
page opens on the view the editor was showing when it was exported. Nothing is folded away —
a page can't open a fold, and it scrolls. Each element carries the diagram's own tag, so what
the page does to an element it does in either picture: a click opens the level a card holds,
a grey element outside the level and the level's frame lead back out, search and pins ring it,
a path or route lights it, and the timeline ghosts it. The docked legend is the diagram's and
steps aside while the hierarchy is on. A level with nothing to draw that way keeps its
diagram, and the button says so. The pictures are drawn by the same backend as the diagram's
(`data-face="diagram"` / `"hierarchy"` / `"hierarchy-all"` on each `<svg>`); with
`controls={{ hierarchy: false }}` the page leaves the hierarchy out, as the editor does.

Timeline mode is **fully editable** — drag, connect, insert, and inspect as normal while
scrubbed. The cursor is applied as a display pass over the canvas the editor already holds
(later elements are flagged or hidden on the way into React Flow, never removed from state), so
a commit while scrubbing can never delete what the cursor is hiding. Anything **inserted** while
scrubbing inherits the cursor as its `date` — a tab hanging under the bar says so — because a
box added to the June view belongs to June, and in Hide-later it would otherwise vanish the
moment it was created. Scrubbing itself never commits, and exiting shows the whole diagram
again. `←` / `→` step between stops while nothing is selected; `Esc` leaves.

A **past date on a still-pre-active element** (proposed/planned/stubbed/dark) renders its chip
in amber — the plan says landed, the status says not. Active elements with past dates stay
quiet: that just means "landed". The predicate is `isOverdue` in the contract, and exports
carry the amber.

Set a date from the **Date** section of any inspector, or have the model author one — both
generated prompts describe the field and tell the model to use it only when the request is
actually about a rollout. The scrubbing logic is pure and lives in `contract/timeline.ts`
(`timelineView`, `sequenceTimelineView`, `normalizeDate`, `formatDiagramDate`), so a backend can
render "the architecture as of 2026-06-15" without React.

## Layout, clipboard, ghosts

### In the background

Finding the best arrangement of a large diagram takes a few seconds. Past about 40 boxes and lines the editor does it in
a Web Worker, so the page keeps moving: a small diagram sorts itself out over the canvas until the real one is done.
**Stop**, or Esc, leaves everything where it was. The Layout panel's other arrangements, a pasted or imported diagram,
an AI reply and the Best fit beside the AI's arrangement are worked out the same way. A smaller diagram is arranged in
the click, as before, and a document your app hands the editor with no positions in it is placed as it opens.

There is nothing to set up, and nothing for your bundler to do: the worker's code is inside the package, and is loaded
the first time a large diagram is arranged. A page with a `Content-Security-Policy` needs `worker-src blob:` for it.
Without that the arranging is done on the page, which stands still for as long as it takes.

### Arranging

**Tidy** places the document the way that measures best, whatever shape that comes out: see
[Auto-placement and layout lint](#auto-placement-and-layout-lint). That's *Best fit* (`"auto"`), the
default. See [In the background](#in-the-background) for what a large diagram does meanwhile. A system of groups it sets out in rows: what comes in at the top, what it goes to under that, what is kept
at the bottom, each group with rows of its own, and the boxes in one standing on the side their lines leave by. The **arrange modes** live in the Arrange menu and are stored in the document as
`settings.arrange`, so every later Tidy keeps arranging the same way. The others arrange nodes within
each zone and group using a layered (Sugiyama-style) layout, growing containers to fit but never
moving them. (*By date* lays a plan out on a calendar instead — see
[Roadmap](#roadmap-a-plan-laid-out-by-date).) *Left to right* (`"flow"`) is proximity-based: each node sits one rank
past what feeds it and rank-mates are ordered once by where their predecessors sit — compact and
quick. *Untangle lines* (`"untangle"`) spends its effort on the lines instead: ranks are re-ordered
by repeated sweeps in both directions until as few lines as possible cross, a line that skips a
rank is threaded through a lane of its own so it never runs through a box in between, and nodes
slide level with what they connect to so lines run straight. Nodes no line touches are parked in
a grid after the flow rather than padding the first rank. Picking a mode re-arranges the canvas
on the spot, in the same edit that stores the choice — one `⌘Z` puts every box back *and* forgets
the mode. It's written in-package rather than delegating
to dagre because the layout has to be *container-constrained* — a global layout that ignored
zones would drag nodes out of the region deciding whether they're visible, silently changing the
document's meaning. On a generated diagram, `arrangeBest` decides: the model's arrangement is kept,
polished, unless the auto-placer's is clearly better. A document that chose one of these modes keeps
to it, and is only tidied when `hasOverlaps` says the output is actually a mess.

### Context map: one box and what is round it

*Context map* (`"context-map"`) is for a picture of one thing's relationships, such as the context
maps of domain-driven design. Where a box stands says what it is:

- **Left**: the sources, whose lines run into the box in the middle.
- **Right**: the interfaces, APIs and consumers it serves, whose lines run out of it.
- **Below**: the technology it stands on: databases, queues, and a cloud's storage, caches and events.

```json
{ "settings": { "arrange": "context-map", "contextMap": { "hub": "orders" } } }
```

The box in the middle is `contextMap.hub`, a box, a group or a zone, or the best-connected one when
it isn't given. In the editor, select it and pick **Arrange → Context map**, or choose it under
**Around**. Every line runs level, a row each, with its words at the middle box's end, and a row is as
tall as its badges and words need. Five or more boxes on a side stand in two staggered columns, each
outer line passing between two inner boxes. In a group, the boxes inside are stacked with its
technology at the foot. A short text note no line touches heads a column ("Sources", "Interfaces"), and
other unlinked boxes stand above.

To put a box on another side, drag its line's end to that side of the middle box: a side you chose
is kept by every later Tidy. `templates/examples/context-map.json` is a worked example, and
`contextMapLayout(doc)` and `contextMapHub(doc)` are the same for a host.

### What Tidy leaves alone

Two things Tidy leaves alone, because moving them would contradict what they mean. A **locked**
node keeps its position and its size — a lock says the editor refuses to drag or resize it, and
a Tidy is the editor doing exactly that. And **provider alternates** stay stacked: "Azure SQL /
Amazon RDS / Cloud SQL" is one box drawn three ways, authored at the same spot with disjoint
`providers` so that switching scenario swaps it in place. Ranking them as three members would
deal them three slots — a permanent gap wherever the hidden two sit, and a database that jumps
across the diagram when the scenario changes. A set counts as alternates when its members share
a container and the same neighbours, and their provider lists cannot both be showing at once.

**Copy / paste** (`⌘C` / `⌘V`) travel as template JSON through the system clipboard, so a
fragment pastes into another diagram or another tab. Text on the clipboard that is not a
fragment pastes nothing and says so — re-applying the last in-app copy instead would look like
the editor inventing a node out of nowhere. Descendants come along with a copied
container, ids are remapped, and an existing zone is reused rather than cloned. A fragment
keeps only the lines wholly **inside** the selection — copy two connected nodes and the line
between them pastes too; copy one node and no lines come along (the other endpoint may not
exist wherever the fragment lands).

The copy lands **clear of its original and cascades** on repeat pastes. That matters more than it
sounds: a single-node fragment carries no lines by design, and a copy sitting nearly on top of
its source — selected, so drawn a z-band above it — reads convincingly as "pasting deleted my
node's edges" when they are simply underneath. A fragment also carries **absolute** coordinates
for its roots, so copying a node out of a group puts the copy beside it rather than wherever its
parent-relative numbers happened to point.

**Duplicate** (`⌘D`, or the duplicate button in the inspector) is different by design: it happens in
the same document, so it carries the selection's **direct connections** — internal lines clone
between the copies, and boundary lines re-attach their cloned end to the copy while keeping the
original neighbour (`duplicateWithConnections` in the contract).

**Zones** copy too, with subject/ride-along asymmetry: a zone that rides along because a copied
node references it is *reused* by id when pasting into the same diagram (pasting a node from
"Cloud Region" must not spawn a second region), but a zone you select and copy is a **subject**
— it brings its member nodes and their internal edges, and paste always clones it under a fresh
id, re-zoning the copied members into the clone. `⌘D` (or the duplicate button) on a zone duplicates the whole region
with its members and mirrors their boundary connections.

**Show hidden nodes** (View) ghosts the nodes the active provider hides, so they stay
selectable and editable instead of being unreachable. Ghosts never appear in exports — an export
shows the active scenario.

The toolbar opens with the **tool tray** (below), then groups its actions into four dropdowns —
**Insert** (node/group/text/zone),
**Arrange** (tidy, polish, arrange selection, Layout panel, arrange mode, clear routes, align, distribute, routing, snap), **View** (ghosts, tag filter), and
**Export** — all sharing one open-menu slot, so opening one closes the rest and a click
anywhere else closes them all — and the click that dismisses a menu is spent on dismissing it,
rather than also selecting whatever was under the pointer. The inspector reads as captioned
sections (Node · Style · On · Tags · Link) instead of an unbroken run of inputs. A selected
connection opens with **Between** — the two boxes it joins, each end a click away, so the
answer to "what does this line join?" is also the way there — and a way to reverse it.

Selecting **more than one** element keeps the same inspector, handed the whole selection: the
count, then every node setting the selected nodes **share** — kind, icon, lifecycle status, text
alignment, vertical alignment, label size and wrap, the frame styling when every one is a group,
a note's outline when every one is a note, provider scoping when they all sit in one zone, tags,
team, date, lock — and every connection setting the selected lines share: direction, the tail
and head glyphs, routing, the side each end leaves from and arrives at, cardinality, technology,
date, style, colour, providers, plus Reverse and Clear routes for the lot. Only what names *one*
thing is withheld: a node's label, description, rows and link; a line's label, step number and
row attachments — though a selection that carries links gets **Clear links (n)**, since an
imported model arrives with a ↗ on every table and nobody clears a hundred by hand. Each control shows the shared value — or **Mixed** (a disabled option, an
indeterminate checkbox, a placeholder) when the selection disagrees — and setting it writes to
everything selected in one undo entry. A tag chip is on when *every* node carries it; toggling
an on chip strips it everywhere, an off one gives it to everyone. The bar adds align, distribute,
group, a lock that covers zones too, duplicate and delete. A selection of nodes **and**
connections edits one side at a time: the count becomes a tab strip (`3 nodes` · `2 connections`),
so the bar stays a few rows and never buries the canvas it is editing.

**Resizing one node of a multi-selection resizes its peers.** React Flow already drags every
selected node together; the resize handle now does the same, live, so five cards can be matched
in one gesture. Peers are boxes of the same class — cards follow cards, frames follow frames,
notes follow notes — and each keeps its own floor (a table its rows, a wrapped card its lines, a
group its children), so a size the handle can reach on the dragged box never squashes a
neighbour's contents. Locked nodes, zones, and dangling-arrow dots stay as they are, and so do
the resized node's own container and contents: a band across a group selects the frame and what
is in it, and resizing the frame must not stamp its size onto the cards inside.

## Auto-placement and layout lint

A good picture shouldn't depend on an author placing every box perfectly, and it shouldn't be
forced into one shape either. Two tools work together, in `@mosphere/better-diagrams/contract`:

```ts
import { arrangeBest, autoPlace, lintLayout, placeAdded, polishLayout } from "@mosphere/better-diagrams/contract";

autoPlace(doc);          // Place everything from the graph.
polishLayout(doc);       // Keep the arrangement; fix what lint finds.
arrangeBest(doc);        // Keep the author's arrangement unless the algorithm's is clearly better.
placeAdded(doc, ids);    // Place just these boxes, beside what they're wired to; nothing else moves.
lintLayout(doc);         // { score, cost, findings, counts, metrics }. Changes nothing.
```

`placeAdded` is for boxes added to an arrangement somebody made, by an agent or a script: each
goes where the editor's quick-add would put a box added beside the one it's wired to, a chain of
new boxes running out one after another, and a box wired to nothing in place is stacked below
what its frame holds. What a new group holds is placed inside it first. It answers which boxes
went `beside` something and which were `stacked`.

**No shape is forced, and no size.** Nothing aims at an aspect ratio unless someone asks for one
(`shape`). A chain comes out long, a tree as wide as it branches, a hub round. The system prompt no
longer asks a model for a direction or a node count either.

**`autoPlace` is a portfolio.** Each connected piece is laid out by every family that suits what it
is, and the cheapest result, measured the way a reader would, is kept:

| Family | For | |
|---|---|---|
| `layered` | flows and pipelines | ranks along a direction; the main path runs straight, and lines that skip a rank get a lane |
| `tree` | hierarchies | a tidy tree, each parent centred on its children |
| `radial` | a hub, or a pure cycle | rings around the best-connected box; lines arc rather than wiggle |
| `organic` | a mesh with no direction | stress majorization, then overlaps pushed apart and near-misses lined up |
| `grid` | boxes with little joining them | rows and columns |

Disconnected pieces are packed across the flow, never end to end where they'd read as one chain
with an arrow missing. It's deterministic, and it works through everything a document asks of it:
groups, zones and islands; a card's own canvas; locked things stay put and the rest arranges around
them; provider alternates stay one box; a line between two containers pulls them together, and each
container's members face what they connect to outside it. A box whose words don't fit grows to fit,
and lines leave a box the way the flow runs, each with its own place on the side.

**`settings.layout`** says how, and every later Tidy keeps to it: `algorithm`, `direction`, `inner`
(the direction inside groups and zones), `shape`, `spacing`, `rankGap`, `nodeGap`, and `ends`
(`spread` gives each line its own place on a box, `bundled` keeps them tight). All optional; the
default is to let the structure decide. An edge with `"secondary": true` is drawn as ever but doesn't
get to decide what comes after what: for a return path or a monitoring tap.

**`lintLayout` measures what's drawn**, using the same routes, row anchors and bundling as the
canvas and the exporters, so a finding is a defect on the screen. No rule has an opinion about
shape. It looks for boxes on boxes, lines through boxes, lines over lines, words on top of things,
containers that don't hold what they should, swimlanes whose lanes have come apart, text cut off,
and the near-misses a reader sees as mistakes. It also looks for what readers complained about when the first rules missed it: lines
crossing at a shallow angle, lines running a few pixels apart, a line that doubles back into its
box, a curve that swings far out of its way, words as near another line as their own, line ends
pushed on top of each other, and a picture too dense to read on one screen (reported, and counted
in the cost, but taking nothing off the score, since it depends on how big the picture is). Its cost (what an
arrangement is chosen by) counts how small the words come out when the picture is fitted to a
window, since readers named size more than anything else when choosing between two pictures; the
score doesn't, so a long or tall picture is never marked down for its shape. The Layout panel says instead
when the names would be too small to read in a window that shows the whole diagram, and Best fit takes the
more compact of two pictures that measure alike when the first would be. See `LAYOUT_RULES`
for each rule. A box can opt out with the tag `lint-ignore:<rule>`. `LAYOUT_LINT_RULES` puts them
in the Checks menu, if a host wants that.

The score is 100 less what's found, down to 40; below that it keeps falling ever more slowly, so a
picture with 30 problems and one with 300 read differently instead of both saying 0. No one rule can
take it below about 20 on its own. The Layout panel shows the counts beside it.

A diagram that opens with a low score and its names covered gets one line over the canvas offering to
arrange it: mostly one an AI wrote with positions of its own. Nothing moves unless it is taken, one Undo puts
it back, and closed, it isn't made again for that arrangement in that browser. It isn't made to a viewer, on
a roadmap, or by a host that hides the Arrange menu (`controls`).

**Directed flow** (`settings.arrange: "directed"`, `directedLayout`) is the arrangement for a
flow. Every other one decides which lines run backward before it counts a crossing; this one prices
the two together, at a rate the document sets (`settings.directed.priority`, from `crossings`, where
a crossing counts as nine backward lines, through `balanced` to `direction`, the reverse; the default
`mostly-crossings` is three for one). It searches for ranks one box at a time, where moving a box
past a neighbour turns the line between them round, and keeps a move when crossings, backward lines
and skipped ranks together cost less (`settings.directed.method`: `layered`, `anneal` for the same
search allowed to get worse on the way to better, `best` for both, `stress` for no ranks at all, or
`reading` for the reader's ranks with no search, which is how Best fit draws a
[process](#processes-flow-charts-process-models-swimlanes-state-machines)).
`stress` places boxes so that near in the graph is near on the page, and holds every line that runs
with the flow to it by constraint: the picture is more compact and its boxes sit nearer what they
talk to, at the price of the rows and columns a ranked layout gives. It is there to be asked for and
`best` never picks it: readers shown both pictures of a document preferred the ranked one on sixteen
of seventeen. For the ranked methods, the rankings it finds are each laid out in full and compared
as drawn, along with the ones found for
crossings above all and for direction above all, so no setting misses a picture another found. A main
line turned round costs more than a return line running back, so a loop still starts where the
document starts it. A rank more than the flow needs costs too, about six crossings by default: a rank
is a stage to a reader, so a box isn't moved into a column of its own to save a crossing or two
(at `crossings` it is, when that clears enough of them). A line that skips ranks, with something in its way, runs level through the
channel the layout kept for it and turns only in the gaps. Where frames flow the way the page does,
a frame's boxes stand on the ranks the frame's own lines need and no more, so each frame is a tier
of the page; a box nothing leads to goes before the frame it points at, and a frame is as wide as
what it holds however long its name. Tables joined row to row stand in rows by their heads: levelled
by the rows their lines join, each table in a chain stands a step lower than the last. Groups, zones,
locks, text that fits and routed lines work as in every other arrangement, and direction, spacing
and gaps still come from `settings.layout` (Direction is under Directed flow in the Arrange menu
too). Left to choose its own direction, it reads the way the document's kind does, left to right
(down the page for a flowchart), and turns only when the other way is plainly the better picture,
about a third cheaper as drawn: a picture a few percent cheaper on its side isn't worth the reading.
On a large graph (more than 160 boxes and lines together) Best of all compares the reader's ranks
with the searched ones only, so an 80-box tangle arranges in about a second and a 200-box one in
three, on the editor's own thread. On the gallery's twelve flows it draws 16 crossings
where Best fit draws 17 (it would draw 11, and readers preferred the columns), and no line on top of
another where Best fit has 3; over all 35 documents it crosses a little less than Best fit (372
against 381), never runs a line through a box (Best fit: 6), and reads left to right on 31 of them
(Best fit: 20). Readers shown the fourteen documents its lean to left to right changed, both ways
and blind, chose the left-to-right picture 24 times to 12. It only ranks, so a ring or a mesh with no direction to it is still Best fit's to draw.

**How any ranked layout draws the lines that can't run straight** (Best fit's, a named family's,
Directed flow's): lines that skip ahead down a column, or run back against the flow, are given their
sides and depths together, so they nest like brackets on both sides of the column instead of piling
up on one, each leaving its box level from a place of its own; traffic both ways between neighbours
runs as two lanes, face to face; and a box that collects a fan sits in the middle of it.

**`measureFlow` says how a picture reads as a flow**, where `lintLayout` says what's wrong with it:
which way it reads (`axis`), `crossings` and how square they are, lines that run `backward` and how
many have to (`backwardNeeded`, one for each loop; `turned`, the main lines among them), the share of line travel that goes with the flow
(`flowConsistency`), whether lines leave by the downstream face and arrive at the upstream one
(`portDiscipline`), whether boxes that only send or only receive sit at the ends
(`sourceSinkPlacement`), `bends`, how straight the longest path runs (`spineStraightness`),
`stress`, how many `ranks` the boxes stand in and how even the gaps between them are
(`rankEvenness`), `symmetry`, `angularResolution`, `groupCompactness` and `lengthSpread`.
Each is a number on its own scale, taken from the picture as drawn, so they compare a hand-placed
diagram with any arrangement of it. `layoutStability(before, after)` says how far boxes moved and
how many are still the same way round. `npm run gallery -- metrics` prints them for every gallery
document in every arrangement.

**The rules are checked against readers.** `npm run gallery` draws the same documents with two
versions of the code (`compare --base main`), or in every arrangement the engine offers
(`variants`), in the real studio, and writes a contact sheet. `pairs` turns a run into blind A/B
pictures; reviewers say which they'd ship, and `pick` records it in `gallery/picks.jsonl` with the
two documents, once per reviewer and pair (`--by` names the reviewer). `fit` then reports how often the linter's cost agrees with them, and fits each rule's
cost to the picks to see how much better it could do on diagrams it wasn't fitted to (the best of
four strengths of fit, so if anything a little high). The fitted
costs are not the ones in use: on the picks so far they change too much from one fit to the next. The gallery's real
documents (`gallery/real/`) are anonymised (`scripts/gallery/anonymise.mjs`): only what the layout
needs is copied (geometry, kinds, icons, line styles and anchors, and how the document is arranged);
every word, in any script, becomes a pseudo-word of the same shape; ids, fields and providers are
renumbered; and everything else (tags, links, teams, people, dates, host data) is left behind.

#### Rows: an arrangement in words

Someone who knows what a diagram means knows what belongs beside what, and so does a model that has read
the code; neither wants to work out coordinates. Rows say it in text, and the sizes, gaps and lines are
worked out from them:

```text
web  api  mail
core core core

[core]
orders billing .
.      ledger  audit
```

Each line is a row and each word a box's id. Boxes on a line stand side by side, a name repeated covers
those cells, and a dot is an empty one. The first rows are the top level, where a group or zone is one name;
`[core]` starts the rows of what is inside `core`. `#` starts a comment. A frame with no rows of its own
keeps what it holds as it was, and a box the rows leave out is placed beside what it's wired to. A name that
isn't in the diagram, or that covers cells which don't make a rectangle, is an error that says which.

Swimlanes are set out by their process, so a lane takes no rows. Rows say where a pool stands, and the rows
of the pool say the order of its lanes.

`sketchLayout(doc, rows)` does it from code (`parseSketch` reads the text, `SketchError.problems` lists what
doesn't fit), `bd-layout place --rows` and `better-diagrams compare --rows` from a terminal, and an agent's
arrange tool takes them as `rows`. The next Tidy arranges over them, as it does over any placement by hand.

**Untangled**, rows keep what they put over what, and where the groups stand, and the boxes side by side are put in
the order that crosses fewest lines. That order is a sum, and one a person or a model gets wrong: a small model's rows
for an invented shop crossed 39 times as written and 4 times untangled. Start a row with `>` to keep its order.
`arrangeAsSaid(doc, parseArrangement(text))` does it from code, `--untangle` from a terminal, `untangle` in an agent's
arrange tool; `compare` shows it as a picture of its own where it makes a difference. Rows with little wrong with them
are left as they are.

**A model that places well keeps what it placed.** After a generation, `arrangeBest` measures both:
the model's arrangement is polished and kept unless the auto-placer's scores clearly better, so a
model that gets better at this keeps more of its choices, with no setting to flip, and one that
can't place boxes at all is no worse off. A swimlane is the exception: it is always set out by its
lanes (see [Processes](#processes-flow-charts-process-models-swimlanes-state-machines)).

The same thing from the command line, for a script, a CI job or a model checking its own work:

```sh
bd-layout lint diagram.json --min-score 90   # A score and findings; exit 1 under the floor. --json for tools.
bd-layout fix diagram.json --write           # Keep the arrangement, fix what lint finds.
bd-layout add diagram.json --write           # Place only the boxes with no position; move nothing else.
bd-layout place diagram.json --direction down --algorithm tree --out placed.json
bd-layout place diagram.json --mode directed --priority balanced --write
bd-layout place diagram.json --mode context-map --hub orders --write
bd-layout place diagram.json --rows rows.txt --write   # In the rows you wrote. --untangle: fewer lines cross.
bd-layout best diagram.json --write          # What to run after a model writes a diagram.
```

`lint` and `fix` look at the top canvas unless `--all-canvases` is given. `fix` first places any box
the file gives no position, beside what it is wired to; `add` does only that, for a diagram someone has
arranged and a script has added to. `place` arranges the way
the Arrange menu does: `--mode auto` (Best fit), `flow`, `untangle`, `directed` (with `--priority`
and `--method`), `context-map` (with `--hub`, the id of the box in the middle) or `roadmap`, and without `--mode` the way the document already says
(`settings.arrange`), as Tidy does. It also takes `--shape` and `--spacing`, and what was chosen is
written into the document's settings, so the next Tidy in the editor arranges it the same way. A
diagram with kinds of your own wants them named, `--kinds a,b` (and
`--container-kinds a,b` for those that hold other boxes): without that, a kind this package doesn't
know reads as a service, so `fix`, `add`, `place` and `best` refuse to write the file. They also refuse to
write over a file that reading changed (an unknown key, a line to a box that isn't there), and list
what, unless `--force` is given; a file is written beside itself and moved into place, so a run cut
short leaves it as it was. A flag it doesn't
know, or a file that isn't a diagram, exits 2, so a misspelt `--min-score` can't pass a gate.

## Canvas tools

What a press and a drag on the canvas MEAN is a mode, and the toolbar's leftmost control is the
tray that picks it. It **opens on hover**, unlike every other menu on the bar: a tool is reached
for mid-gesture — you want the rubber band because of what is in front of you right now — and a
click-to-open, click-to-pick tray puts two presses in the way of a switch that should cost one.
Hovering opens it; the click that picks a tool is the only one you spend. (Hover is a mouse
affordance: a tap synthesises `pointerenter` on the very control it is about to press, so touch,
pen and the keyboard get an ordinary click/`↓` open instead.)

| | | |
|---|---|---|
| **Cursor** | `V` | The canvas you already had. Click to select, `⇧`/`⌘`-click to add, drag a card to move it, drag the bare pane to rubber-band |
| **Select** | `M` | Drag **anywhere** — over the cards too — to rubber-band. Nothing is draggable, so a band never begins by shoving whatever it started on |
| **Pan** | `H` | Drag anywhere to move the canvas. On touch, where there is no modifier to hold and no middle button, this is how you pan while Select is live |

Two rules hold across both bands:

- **A press that never moves is an ordinary click.** Under Select, click-to-select,
  double-click-to-drill and right-click all still work; only a real drag (4px) is intercepted.
- **`⇧` or `⌘` MERGES.** A modified band adds its catch to what was already selected instead of
  replacing it, and it stays selected *throughout* the drag rather than blinking out and
  returning at the end. React Flow's own band cannot do this — it calls `resetSelectedElements()`
  the moment a drag passes the click threshold — so the pre-drag set is snapshotted on the
  pointerdown that starts the gesture and put back after each of its select changes. The Select
  tool's band is ours outright (`react/marquee.ts`), for the same reason plus one more: React
  Flow only starts a band on a press that lands on the bare pane, so its band cannot begin on top
  of a card.

Resize handles and zone vertices are Cursor-tool affordances and disappear under the other two —
left live, a band that began on a selected card's corner resized the card instead of drawing.

## Keyboard

Press **`?`** for the full sheet (also in View). Bindings follow Excalidraw's conventions
wherever this editor has the same concept, so muscle memory carries over.

| | |
|---|---|
| **Essentials** | `⌘Z` undo · `⇧⌘Z` / `⌘Y` redo · `⌘S` save · `⇧⌘S` save as… (when the host passes `onSaveFileAs`) · `⌘A` select all · `F2` (or `Enter`) rename in place · `Delete` remove selection (cascades into groups) · `Esc` one thing at a time — see below |
| **Clipboard** | `⌘C` · `⌘V` · `⌘X` cut · `⌘D` duplicate with connections · `⌥`-drag to drag a copy and leave the original |
| **Tools** | `V` cursor · `M` select (rubber-band) · `H` pan · `⇧`/`⌘`-click adds to the selection · `⇧`/`⌘`-drag bands *into* it |
| **Insert** | `N` node · `G` group · `T` text note · `Z` zone — all land at the canvas centre, exactly as the Insert menu does |
| **Arrange** | `←↑→↓` nudge 1px · `⇧`+arrows nudge 10px · `⌘⇧`+arrows align · `⌘G` wrap the selection in a container · `⌘⇧G` ungroup · `O` open a box round what is inside it, or close it · `⌘⇧L` lock |
| **View** | `⌘=`/`⌘-`/`⌘0` zoom · `⇧1` fit · `⇧2` fit selection · `⌘'` snap to grid · `⌘K` search (`⇧Enter` for the previous match) · `⌘⇧K` the selected node's link · `⌘⇧E` export PNG · `Space`-drag pan |
| **Timeline** | `←`/`→` step between stops, while scrubbing with nothing selected |

`⌘S`, `⇧⌘S`, `⌘K` and `⌘⇧K` are **global**: they work from inside a text field, because "rename the
node, hit `⌘S`" is the most natural sequence here and yielding to the field would hand the key
to the browser. Every other binding stands down while you are typing, and all of them stand
down while a dialog is open — a shortcut that edits a canvas nobody can see is not a shortcut.

**`Esc` does ONE thing per press**, outermost first: close the shortcut sheet, then the tool tray,
then a menu, then a panel, then put the arrow back if another tool is live, then drop the
selection, then clear what is still highlighted (lit paths, a person's focus, the task and tag
filters — whatever the Highlighting strip lists), then leave the timeline, then step out one
drilled level. It
used to clear everything at once, so dismissing the `?` sheet also threw away the timeline
cursor you had scrubbed to. `Esc` also abandons a drag in progress — a connection being pulled,
a line being bent — rather than leaving undo as the only way back.

Four places the conventions could not be copied verbatim, and why:

- **`⌘K` is search, not link.** It predates this, is advertised in the search field, and works
  from inside any input. Links take `⌘⇧K`.
- **Double-click opens a box, and doesn't rename it.** That is the way into a level, empty or
  not, so an empty box opens on an empty level to build in. `F2` (or `Enter` on a single
  selection) renames any box, which a line at the foot of the canvas says the first time a
  double-click opens an empty one. A text note, an edge label and a small icon's name edit on
  double-click.
- **Arrow keys move the selection, not the focused node.** React Flow's built-in nudge only
  moves the one node with DOM focus and can't move a multi-selection, so `disableKeyboardA11y`
  turns it off and the editor owns all four arrows. With nothing selected they fall through to
  the timeline.
- **`⌘]`/`⌘[` restack zones only.** A node's z-index is *derived* from nesting depth and overlap
  into fixed painting bands (zones < containers < edges < leaves); only zones carry a stored `z`.
  One press swaps with the neighbour rather than incrementing, since equal `z` resolves by array
  order and would look like nothing happened.
- **Edge text is the topmost layer, always.** A line passes *under* the cards it crosses by
  design; its label, cardinality, tech and date do not — they render through React Flow's
  viewport portal (and paint in a final pass in exports), above every node and every other line.
  A connection whose name is hidden by whatever it happens to cross is a connection you can't read.
- **A node sitting ON another node paints above it — and so do its edges.** "On" means inside
  its box, or overlapping most of it (≥60% of the smaller card), so a card dropped on another
  and left hanging over the edge still counts. The whole band lifts together
  (`… edges(0) < leaves(0) < edges(1) < leaves(1) …`), because a stacked card whose wiring
  stayed buried under the card it sits on would read as unconnected. Group frames are exempt:
  they are the band edges already cross, so nesting in a group lifts nothing. Cards that merely
  graze a corner, or match exactly in size, tie and resolve by document order as before. Image
  exports paint in the same bands.

Excalidraw's freedraw, eraser, laser, image and flip tools have no counterpart in a node graph,
and copy-/paste-styles is near-empty here because colour is registry-level by kind rather than
stored per node — so none of those are bound.

Sequence mode binds the subset that means something there (`N` participant, `A` actor,
`M` message, `T` note, `⌘D` duplicate, plus the essentials and zoom); its `?` sheet lists only
those, and its View menu points at the sheet. `Insert ▸ Message` uses the participants you have
selected and lands after the selected message rather than always appending Customer → Web App at
the bottom of the flow.

Mouse: drag from a node edge to connect. Drop a node onto a group to nest it, drag it out to
un-nest — the frame you are about to land in lights up while you drag, and dropping onto a
COLLAPSED frame opens it so you can see the node arrive. Dragging a node also shows **alignment
guides** against its neighbours' edges and centres, and snaps softly to them (off while
snap-to-grid is on, and only for a single dragged node). Drag an edge label along its curve to
slide it, or away from the curve to bend the line itself. ⌘-click adds to a selection or takes
out. **Shift-click takes in a run:** on an element of the kind last clicked — a line, box,
frame, note or region — it adds every one of that kind that the straight line from that click
to this one crosses, so a click on one line and a Shift-click on another selects every line
between them. Each Shift-click carries the run on from where it landed. On an element of
another kind it adds that element alone and starts a run of its kind, as a ⌘-click does of
whatever it hits. A Shift-click never takes anything out, and with Shift or ⌘ held a click on
bare canvas changes nothing. A rubber band takes everything it touches,
plus the lines those elements are wired to, and holding Shift or ⌘ adds that catch to the selection instead of replacing it (see **Canvas tools**). A group
is dragged by its label bar — its name, where the pointer turns to a grab hand — so the space
between its children is free for a rubber band.
**Right-click** anything for the actions that apply to it. Drop a `.json` template file on the
canvas to load it — as a new file beside a diagram with more than one top-level node, when the host
manages files; otherwise in place, asking first when that replaces something.

## VS Code

`packages/vscode` is a VS Code extension that opens a diagram's `.json` in the same editor:
**Open With… → Better Diagrams** on any `.json`, or the **Open Diagram to the Side** button a
diagram's JSON gets in its title bar. Its webview renders the library's `ArchitectureStudio` and
`SequenceStudio` with the web app's own document handling — `example/src/documents.js`, which
`App.jsx` imports too: the registry, the registry-aware validation, the report of what an edit
would drop, and the default view (marketing cards, no minimap) — so a file looks the same in
VS Code, in the browser the `better-diagrams` command opens, and in `npm run dev`. Light or dark
follows VS Code's colour theme (`betterDiagrams.theme` pins one).

The file's text in VS Code is the only copy: an edit in the diagram is one edit of the text,
formatted as the `better-diagrams` command formats a save (the repo's own Prettier and config,
by `formatDiagram`), so ⌘Z, the dirty dot, ⌘S and source control are VS Code's own, and typing
in the JSON beside it moves the picture. The first edit that would drop something asks first;
JSON that isn't a diagram (by the disk store's `isDiagram`) is never written over; opening a file
never changes it. Exports ask where to save, and a `file:Name` link opens the diagram it names
beside it.

**Agents.** The extension hands an agent the format and a check of what it wrote. For agents in
VS Code's chat there are language model tools: `#betterDiagramsSchema` (the prompt the
copy-schema button copies, with the app's registry, tailored to a kind, clouds or an existing
file), `#betterDiagramsPrompt` (the same prompt handed to the person instead, in a read-only tab
and on the clipboard, since the chat never shows an extension tool's answer) and
`#betterDiagramsValidate` (what the editor would repair or drop in a file, its Checks, how its
layout measures and how new it is) and `#betterDiagramsArrange` (the editor's arrangements,
applied to the file, or the agent's own [rows](#rows-an-arrangement-in-words): all of a diagram the agent has
just made, only the boxes it added to one a person has edited or committed, with `placeAdded`).
`#betterDiagramsRender` and `#betterDiagramsCompare` show it a picture of a file, and the file arranged
several ways, where VS Code and the model can take pictures; `#betterDiagramsImport` and `#betterDiagramsExport` read a
file in another format and write one. They are the tools `better-diagrams mcp` serves, from one source
(`packages/better-diagrams/src/agent`). For agents that read files instead, **Better Diagrams: Add Agent Instructions…** writes
the same format into the repo and points `AGENTS.md`, `CLAUDE.md` or
`.github/copilot-instructions.md` at it, and the extension offers to refresh that file when a later
version's format differs.

To have the diagram in the chat itself, add the server to the workspace, in `.vscode/mcp.json`:

```json
{
  "servers": {
    "better-diagrams": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@mosphere/better-diagrams", "mcp", "${workspaceFolder}"]
    }
  }
}
```

Its **Edit** opens the file in a tab of the extension, and the chat follows what you save. The server's tools are the
extension's own under other names: switch one of the two sets off in the chat's tool picker.

```bash
npm run build:vscode     # packages/vscode/dist
npm run package:vscode   # packages/vscode/better-diagrams.vsix
code --install-extension packages/vscode/better-diagrams.vsix
```

Its tests: `npm test -w better-diagrams-vscode` (the sync rules and the agent text), `npm run test:webview -w
better-diagrams-vscode` (the built webview in Chromium, under its own content security policy),
and `npm run test:vscode -w better-diagrams-vscode` (the extension in a real VS Code window).
See `packages/vscode/README.md`.

## Packaging

| Entry | What | Runs on |
|---|---|---|
| `@mosphere/better-diagrams` | The editors, exporters and registry, plus everything in `contract` | the browser (a `"use client"` module for Next.js) |
| `@mosphere/better-diagrams/contract` | The document: types, validation and its report, edit helpers, JSON Schema, prompts, layout, lint, diff | anywhere — no dependencies |
| `@mosphere/better-diagrams/formats` | What reads the other formats: `readDiagrams`, `placeImported`, `diagramFormatOf` | anywhere — no dependencies |
| `@mosphere/better-diagrams/contract/folder/node` | The folder format's file-system adapter | Node |
| `@mosphere/better-diagrams/server` | The AI route | Node, or any Fetch API runtime |
| `@mosphere/better-diagrams/disk` | The disk store behind live files (`createDiskStore`), the standalone editor server (`startStandalone`), and the formatting and atomic write it saves with | Node — a local tool, never a public server |
| `@mosphere/better-diagrams/styles.css` | The editor's styles, React Flow's included | — |
| `@mosphere/better-diagrams/schema.json` | The document's JSON Schema | — |

Three commands come with it: `better-diagrams` (the editor for a repo's diagrams, and `prompt`, `check`,
`render`, `import`, `export` and `mcp` for agents, above),
`bd-layout` (arrange and check a diagram from a shell, above) and `bd-folder` (the folder format
from a shell). Each entry is ESM and CommonJS with its own types (in Node, `require` of the editors takes 22.12
or later: React Flow is an ES module). The build keeps one file per source module, so a
host's bundler drops what it never imports — a host using only the architecture editor doesn't
ship the sequence editor — and three heavy, occasional pieces load on first use: the interactive
HTML page builder, the JSON code editor (CodeMirror, which the welcome modal uses) and the worker
that arranges a large diagram. React,
React Flow and CodeMirror are dependencies the host's bundler dedupes, never bundled copies.

## Versioning

**The API.** Every export of every entry is pinned twice: by name in `api-surface.test.ts`, and by
shape — every signature, prop and type — in the API reports under `packages/better-diagrams/etc/`
(`npm run api:update` after a build rewrites them; CI fails while they differ from the build). A
change to the public API therefore arrives as a diff someone reviews. Releases are listed in
`CHANGELOG.md`. CI (`.github/workflows/ci.yml`) typechecks and tests the library on React 18 and
19, checks the API reports, lints the packed tarball with publint and arethetypeswrong, runs the
`better-diagrams` command from it, `render` and `mcp` included (`scripts/smoke-cli.mjs`), builds the Claude Desktop
bundle, which starts what it packed before it is written, and runs the end-to-end suite.

**Documents.** Documents carry a `version`, and `migrateTemplate` runs them up to `CURRENT_VERSION` through a
registered migration chain. A document from a **newer** build throws rather than being coerced —
silently dropping fields a future release added would turn "open an old client" into irreversible
data loss on the next save. `MIGRATIONS` is empty today; the hook exists so v2 has somewhere to
go.

## Releasing

Releases publish from CI, never from a working tree: bump a version, push it to `main`, and the
release workflow runs the CI that guards `main` on that commit, publishes, then tags the commit
with a GitHub Release. The tag is what marks a version released; a push whose version is already
tagged publishes nothing, so every other push to `main` leaves the stores alone.

- **The library**: the version in `packages/better-diagrams/package.json`.
  `.github/workflows/release-npm.yml` publishes it to npm by trusted publishing (OIDC — there is
  no npm token anywhere), with provenance, and tags it `v<version>`. That release carries
  `better-diagrams.mcpb`, the bundle for Claude Desktop, which `npm run build:mcpb` makes locally. A prerelease
  (`0.2.0-beta.1`) goes out under `beta`, never `latest`.
- **The VS Code extension**: the version in `packages/vscode/package.json`.
  `.github/workflows/release-vscode.yml` packages the `.vsix` once and publishes that file to the
  VS Code Marketplace (trusted publishing, no token) and Open VSX, then tags it `vscode-v<version>`
  with a GitHub Release that carries the `.vsix`.

```bash
# bump the version, turn its CHANGELOG's "Unreleased" into "<version> — <date>", then:
git commit -am "0.2.0" && git push origin main
```

The Claude Code plugin has no version of its own: whoever installed it follows `main`, and it runs the
published package. So a change to `plugins/` that needs a new command goes out with, or after, the release
that has it.

Either workflow run by hand (Actions → Run workflow, on `main`) rehearses — the same checks and
build, then `npm publish --dry-run` or Open VSX's sign-in check — and never publishes.
`npm run release:dry` rehearses the npm side locally.

Once, before the first release:

1. **npm.** On npmjs.com, `@mosphere/better-diagrams` → Settings → Trusted Publisher → GitHub
   Actions: `Erik-Koning` / `BetterDiagrams`, workflow `release-npm.yml`, environment `npm`. A
   trusted publisher that hasn't published within two days lapses, so add it just before the
   first release. After that publish, Publishing access → *Require two-factor authentication and
   disallow tokens*.
2. **GitHub.** An environment `npm`, deployments allowed from `main` only.
3. **The extension's stores**: `packages/vscode/README.md` → Publishing.

## Known issue

`npm audit` reports 4 moderate advisories from `@microsoft/api-extractor` → `argparse@1` →
`sprintf-js`, which has no patched release. They are DoS-only and build-time-only — the
`.d.ts` generator and the API reports use api-extractor — and never reach the published bundle.
