# templates

Diagrams as plain `.json` files — the same `DiagramTemplate` / `SequenceTemplate`
shape that `Import`, the paste box, and the LLM all speak. Both folders are
listed under the example app's **Settings ▾ → Templates** while `npm run dev`
is running (the route lives in `example/vite-plugin-templates.js`, dev-only).

**Files here are live.** Open one from the menu and it becomes its own
workspace file, bound to the file:

- Edits in the app save back to it within about a second.
- Edits made to it on disk, by any program, reload in the app straight away.
  The file on disk wins.
- An edit made while the app was closed is picked up at startup.

## `examples/` — curated, tracked

Templates worth keeping. Opening one and editing it in the app saves those
edits back here, so they show in `git diff` like any other change. Add one by
dropping a file in (or copying it up from `scratch/`); it appears the next time
the menu opens. The app never deletes a file here.

A folder per use is welcome (`software-factory/`, `delivery/`, `architecture/`,
`operations/`, `methods/`): the menu lists the examples at any depth, under a caption for
each folder, and VS Code's **Settings → Examples** offers the ones in folders.

Fourteen sit at the top:

- `multi-cloud-deployment`: zones and provider toggles.
- `where-to-start`: incidents per service, for the Hotspots view: what to fix first.
- `numbers-inside`: numbers on the innermost boxes only. Each box round them shows their total, and the whole is
  shaded by it.
- `order-flow`: a sequence. `methods/uml-sequence` has a participant made and ended on the way, and a reference.
- `bakery-data-model`: entities, fields, and key paths.
- `context-map`: one domain and what is round it. Six sources stand on its
  left, its interfaces on its right and its store at its foot, with a badge at
  each end of a line for the part each side plays (supplier, conformist,
  anti-corruption layer) and a legend saying so. It has no coordinates: its
  `settings.arrange` is `context-map`, and **Tidy** places it.
- `task-flow`: a work plan, with tasks carrying points, assignees and done
  checks, prerequisite arrows, and hover-only dependencies.
- `project-process`: a project run as phases. Four phase frames (Discover →
  Design → Build → Launch) hold the tasks that flow down them, with arrows
  crossing between phases.
- `roadmap`: a dated plan, arranged by date on a calendar under a ruler.
- `charity-phases`: phases and gates, not dates. Three phase frames stacked
  top to bottom, joined by milestone gates; each card's team badge is the
  track that owns it, and a plain text note under each header stands in for
  a subtitle.

Five are processes, each a well-known diagram redrawn, and each arranged by
**Tidy** as it stands:

- `flowchart-euclid`: a flow chart with two ways back to one test (Euclid's
  algorithm by subtraction, after the chart on Wikimedia Commons). Terminators,
  input and output, decisions and steps; both loops come round and join the
  flow above the test instead of arriving at a point an answer leaves from.
- `bpmn-shipment`: a process model in a pool of three lanes (the "Shipment
  process of a hardware retailer" from OMG's *BPMN 2.0 by Example*). Start and
  end events, tasks, and the three gateways: exclusive, inclusive, parallel.
- `swimlane-approvals`: a cross-functional flow chart in five columns, one per
  department (after the example on Wikipedia's *Swimlane* page). Its
  `settings.layout.direction` is `down`, which is what lays lanes as columns.
- `state-machine-turnstile`: two states and an initial dot (the coin-operated
  turnstile from Wikipedia's *Finite-state machine* page). A pair of opposite
  transitions, and a labelled loop on each state.
- `automation-job-poller`: an automation that goes round until its job is done
  (the job poller from the AWS Step Functions documentation). A timer event,
  a choice, and a labelled line back over two steps to the wait.

Nine sit in folders by use. All dress themselves by what their elements hold,
through `settings.styleRules`, and declare the fields they style by in
`settings.dataFields`, so each field is a control in the inspector. Three are
nested: a card with ⊞ opens onto the level inside it.

`software-factory/`

- `agent-factory`: work done by agents. Each task's `data` says which agent
  ran it, how it went and how sure it was; ticking **Checked by agent** in the
  inspector turns the card green, and the lines leaving an unchecked task stay
  amber and dashed until it is.
- `agent-pipeline` (nested): a feature built by agents. Each stage opens onto
  its agents' steps and the metrics that measure them (cost, duration,
  coverage); a failed step reads "Attempt 3", a silent one "Stalled · 2h";
  gates wait on staging, credentials and a release window; the build carries
  its PR, CI run and logs. Its run history replays in **History**.
- `human-sign-off`: agents' changes that a person approves before they merge.
  `humanValidated` is an `approval` field — only a person in the editor sets
  it — and the merge waits on a release manager's person-only gate.

`delivery/`

- `delivery-plan-states`: a plan dressed by what the editor works out rather
  than what is stored — blocked, ready, in review, building, overdue — and by
  priority and a custom risk score.
- `opening-night`: a plan laid out by date that has slipped. A baseline over
  the bars, percent complete, a lag and a finish-to-finish line, and one line
  in the legend that says how late the end is and which task did it.
- `release-train` (nested): epics that open onto their team's tasks and
  velocity, a code freeze, and a release gated on legal and an app-store
  review that opens by itself.
- `incident-response`: a runbook in flight, with a five-minute heartbeat, a
  retried rollback, a gate that opens when the error rate drops under 1%, and
  the history of the night.

`architecture/`

- `architecture-change`: a change review. What the change adds, changes and
  removes, what holds PII, what is risky and what is a hub, and the flows
  added, removed and carrying PII.
- `platform-migration` (nested): a monolith moving to services. Services open
  onto their internals and their latency; calls into the monolith are red and
  dashed; the cutover waits on seven days of clean shadow traffic and a DBA.

- `aws-network`: a booking service on AWS. The network, its public and private
  subnets and the container cluster are frames round what runs in them.

`operations/`

- `nightly-data-pipeline`: jobs that run overnight, with a 30-minute
  heartbeat, a quality check failed three times, and a load waiting on
  warehouse maintenance.

`methods/`: one for each diagramming method that has its own kinds. The README's
*Diagramming methods* section says what each method is for.

- `bpmn-refund`: a refund, in two pools. A reminder that goes out after two days
  while the task carries on, a payment the bank refuses, the policy the task
  reads, and a note on it.
- `idef0-order-fulfilment` (nested): the context diagram (A-0), opening onto
  four functions on the diagonal with feedback over and under them.
- `dfd-threat-model`: a data flow diagram with two trust boundaries, and the
  threats on its boxes and lines, some settled and some still open.
- `data-lineage`: three source tables, two staging tables and the report they
  feed, with a line from each column to the one made from it.
- `uml-class`, `uml-use-cases`, `sysml-requirements`, `archimate-layers`
- `uml-deployment`, `archimate-nested`, `sysml-internal-block`: elements drawn
  open, with their parts inside. Servers with the files that run on them, a
  process with its steps and an "or" junction, a block with ports on its edge.
- `ddd-context-map`: seven bounded contexts, with each integration pattern as
  badges. `event-storming`: commands, events, a policy and a hotspot.
- `ai-agents`: an orchestrator, two agents, their tools and memory, a guardrail,
  an evaluator and the person it escalates to.
- `gsn-assurance-case`, `attack-tree`, `causal-loop`
- `quadrant`, `wardley-map`, `journey-map`, `service-blueprint`: charts, where a box's
  place is its value. Written with values alone (`at`), the places follow.
- `mind-map`, `fishbone`, `org-chart`: outlines, drawn. Written with topics and lines alone, they lay themselves out.
- `team-topologies`, `opportunity-tree`

Every architecture here is also a round-trip case in
`folder/generic.test.ts` — it must survive export → import unchanged, so a file
dropped in has to be a document the folder format can carry.

`bakery-data-model.json` is `folders/datamodel/` as the importer reads it
today, not a hand-edited file. Regenerate it rather than patching it when the
tree or the dialect changes.

## `scratch/` — auto-save, git-ignored

Where a file made in the app is written as you work, one `.json` per workspace
file, debounced. Renaming such a file renames the JSON and removes the old one;
deleting a file deletes it. Scratch files are live like any other here: edit
one on disk and the open app reloads it. The folder is git-ignored because it
changes on every edit, so promote anything you want to keep into `examples/`.

## Linked folders — outside the repo

A diagram that belongs to another project can stay there. Link its folder from
**Settings → Templates → Link a folder…**: type the path, or press **Browse…**
for the system's folder dialog (the dev server shows it, so it learns the real
path). Links are remembered in `linked.json` here, which is git-ignored. Or
name folders when starting the dev server:

```sh
BD_LINKED_DIRS=~/work/tracker npm run dev        # several: ~/work/tracker:~/notes
```

Its `.json` diagrams appear under **Linked / tracker** in the menu — at any
depth, by their path in it (`docs/architecture/BetterDiagram.json`) — and are
live like `examples/`: edits in the app save back to the original file, and
edits made there (by an editor, a script, an agent working in that project)
reload in the app. In a git work tree the listing is what git calls the
project, so whatever its `.gitignore` leaves out stays out. The app never
deletes a file in a linked folder, never recreates a linked folder that has
gone, never writes outside it, and never writes over a JSON file that isn't a
diagram: a `package.json` beside the diagram isn't listed at all (the menu
counts it under the folder).

Saves are written the way that repo writes JSON: by its own Prettier, with its
config, when it has one (see the main README).

If the folder moves, the files bound to it stop syncing and a warning says so;
**Re-link…** points them at the folder's new place, and asks before choosing
between your edits and the file when the two differ.

## `symlinks/` — single files from other folders, git-ignored

Linking a whole folder lists everything in it. To bring in one diagram that
lives elsewhere — one an agent wrote in another project, say — use **Link a
file on disk…**: on the welcome modal of a new file, in the editor's **Import**
menu, or under **Settings → Templates → Link a file…**. The dev server shows
the system's file dialog and makes a symlink to the pick here, named after the
file (a name another link holds gets a number).

Or skip the dialog: paste the file's path into the JSON box of a new file's
welcome modal, and **Open file** links it the same way. Either way the file
stays where it is. What is made here is a link, never a copy.

The file opens bound to its link and is live like `examples/`: edits in the
app save through the link to the file itself, and edits made to the file where
it lives reload in the app. Picking a file the menu already lists (an example,
a linked folder's, or one linked before) just opens it.

**Unlink** beside a link in the menu removes the link, never the file. If the
file moves, its link is listed as missing and saves to it fail rather than
recreate the file. **Re-link…** — on the save warning, or beside the link in
the menu — points the link at where the file is now; the link keeps its name,
so what was open from it syncs again (asking first if your copy and the file
differ). A link made by hand
(`ln -s ~/work/tracker/plan.json templates/symlinks/`) works the same.

A file opened through a link answers to the file the link pointed at, not to
the link's name: if a link goes (a `git clean -X` takes this folder) and
another file of the same name is linked later, the copy that was open from the
first one stops syncing rather than writing into the second.

**Save as…** (the editor's file menu, `⇧⌘S`) makes links here too: it writes
the open file wherever the system's save dialog says — another repo, say — and
links it as if it had been opened from there. Saved into a linked folder, it is
bound there instead. Where there is no save dialog (Windows, a Linux without
`zenity`), the Settings menu takes the file's path typed. **New file on disk…** (beside Link a file on disk…) does
the same with a blank diagram, for a file that isn't there yet; a name picked
that is there already is linked as it is, never written over.
