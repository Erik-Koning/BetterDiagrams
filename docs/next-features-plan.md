# Next features: plan

Written 2026-12-25, after going through the sessions since 0.8.0, and brought up to date 2026-12-29, after
every diagram type was drawn, checked and exported. It lists what to build next, in order, with the choice
made for each open question. Change any default.

## Decided 2026-12-28

| Question | Decision | Why |
|---|---|---|
| The AI panel fails when an API key and a token are both set | Pass one, the key first; support both major versions of the SDK. A pull request, so the Linux checks run before a version changes | The newer SDK refuses two credentials; a host may have either version |
| Newer Claude models | Offer them; Opus 5.5 stays the default | Opus 5.6 can refuse an account that keeps no data |
| Should the layout score count size? | No. The Layout panel says when names would be too small to read, and Best fit takes the more compact of two pictures that measure alike | It would agree with readers more often, but works against "don't force a shape or size" |
| Dependency updates | The routine ones together, then React Flow 13 on its own before the next canvas feature | Everything on the canvas rests on React Flow |
| The Boundary map's "Focus" | Called **Compact**; the stored value stays | "Focus" already means opening a box |
| Double-click on a box | Still opens it. The first time, a tip says `F2` renames | Opening is used more, and the tip costs one line, once |
| A trust boundary of its own | A switch on a group. With none marked, every group counts, as before | Old threat models read the same |
| Exported decks | Open one in PowerPoint and one in Keynote before calling them done | No deck had been opened in either |
| People drawing with Claude | The agent says the arrangement in **rows**, compares it with the editor's own on one sheet, and picks by eye. The same tools in VS Code, the MCP server and the command line | See below |
| A diagram that opens with names covered | Offer once, in one line, to arrange it. Never automatic | An arrangement belongs to whoever made it |
| `"status": "active"` | Kept when a file says it, drawn as nothing | A host that wrote it couldn't find it again |

**What the rows showed.** Two agents that had read only the skill wrote rows for eight unplaced diagrams,
among them the four large grouped systems every arrangement here scores worst on. Two reviewers then saw
each beside Best fit, unlabelled and with the sides swapped between them: **all 16 choices went to the
rows**, 11 of them strongly. The reviewers were models, not people. Knowing what a diagram means beats
searching for a better placement of boxes nobody has explained, and that changes the plan below: item 6
now starts with asking whoever does know.

Sizes are relative: **S** touches one or two files, **M** one area with its tests, **L** several areas
or a new layout.

## How each diagram type stands

Checked 2026-12-29: every example that ships, and realistic documents written for each type, were arranged,
drawn in both looks, put through the checks, and exported to Mermaid (read back by Mermaid itself), PlantUML
and PowerPoint. What was small and certain is fixed in 0.10.0. The rest is in the list below.

| State | Types |
|---|---|
| Ready | Swimlanes, IDEF0, data flow, C4 context, landscape and deployment, UML object, crow's-foot data models, event storming, Team Topologies, opportunity trees |
| Good, with gaps | Flow charts, state machines, sequence, STRIDE, C4 container, component and dynamic, cloud, UML class, use case, component and package, AI agents, ArchiMate, context maps, GSN, fault trees, causal loops, capability maps, organisation charts, task graphs, roadmaps, SysML blocks |
| Weak | BPMN, UML deployment, data models in UML notation, lineage, SysML requirements, Wardley maps |

## Order

| # | What | Why now | Size |
|---|---|---|---|
| 0 | Release what is built | 0.10.0: rows, the comparison, and the faults the check of every type found | S |
| 1 | The editor keeps kinds it doesn't know | The last place a document can lose something by being opened | M |
| 2 | Checks that know each notation | A wrong diagram passes today, and agents now read what the checks say | M |
| 3 | Mermaid in, and the right Mermaid out | Most diagrams in repositories are Mermaid, and none can be opened here | L |
| 4 | BPMN, the parts people reach for | The weakest of the common types | L |
| 5 | Boxes inside boxes, in every notation | UML deployment and ArchiMate can't be drawn as their readers know them | M |
| 6 | Best fit for large grouped systems | The lowest-scoring pictures, and the most common kind of real document | L |
| 7 | Lanes and process charts keep their shape under every arrangement | Known crossings and collapses in swimlanes | M |
| 8 | Four new types: journey map, mind map, quadrant chart, fishbone | What other tools offer and this one can't draw | L |
| 9 | Plans: dates, progress and slack | A roadmap can't answer "are we late?" | M |
| 10 | Hotspots, second round | New view, with one gap people will meet at once | M |
| 11 | Agents: the diagram inside the chat, a smaller schema, and insert on a line | The rest of the agent work is out | M |
| 12 | Methods: exchange files | ArchiMate and BPMN beside other tools | L |
| 13 | Small work on single types, and in the editor | Each stands alone; pick up between the others | S each |

## 0. Release what is built

- 0.10.0 has #51 (the AI panel's credentials), #52 (routine updates), #53 (React Flow 13), and rows, the
  comparison and the fixes from the check of every type (#54). The Claude Code skill is read from `main`, so
  it lands together with the release that has the commands it names, never before.
- Still to do: open one exported deck in PowerPoint and one in Keynote. Every part passes the file format's own
  checks, but no deck has been opened in either.
- Then Anything Factory moves to that release, and drops its own way of marking active boxes. Its own tests
  were run against a build of all of this on 2026-12-29.

**Done when:** the release is out, and the decks open without a repair prompt.

## 1. The editor keeps kinds it doesn't know

**Problem.** The command-line and VS Code repair tools now keep a kind or an icon they don't recognise
and name it. The editor still asks, and then turns it into a plain service in the file. The same document
fares differently depending on what opened it.

**Build.**

1. Validation in the editor takes the document's own vocabulary (`ownVocabulary`), as the tools do.
2. An unknown kind is drawn as a plain card with its own name as the kind label. It has a neutral colour
   and never borrows another kind's shape.
3. The inspector shows the kind as it is written, with "not a kind this editor knows" and the picker to
   change it. It is not offered for new boxes.
4. A model's reply is the exception: there an unknown kind is a mistake, and stays a repair the AI panel
   reports.
5. The "this would drop something" question stays for what still can't be kept.

**Default:** on for everyone, with no setting.

**Done when:** a document with made-up kinds and icons opens, is edited and saves with them unchanged, in
the web app, VS Code and an embedding host. Every export draws it, and `better-diagrams check` agrees
with the editor about what would be lost.

## 2. Checks that know each notation

**Problem.** Checks knows software and data models. Deliberately broken documents in most other notations came
back clean. An agent that draws a flow out of an end event is told the file is fine.

**Build**, one rule set a notation, each with the box or line it means and what to do about it:

1. **Flow charts and state machines:** a decision with one way out or an unlabelled one; a step nothing leads
   to; a step that leads nowhere and isn't an end; a state with no way out.
2. **BPMN and swimlanes:** a flow across two pools, into a start or out of an end; a step in no lane.
3. **Sequence:** a call that is never answered, where others are; frames that cross.
4. **SysML and GSN:** a requirement nothing satisfies or verifies, and two with one id.
5. **UML:** inheritance that goes in a circle; a multiplicity such as `5..2`.
6. **ArchiMate:** which relationship may join which elements, with the ones that may.
7. **Data flow:** a process whose flows don't match the level inside it.

**Default:** warnings, never errors: a sketch is allowed to be unfinished. Each can be turned off, as now.

**Done when:** the broken documents written for this check are each caught, and every example that ships is clean.

## 3. Mermaid in, and the right Mermaid out

**Problem.** Mermaid can be exported and not opened. On the way out a state machine and a roadmap become flow
charts, and what is inside a box is left out without a word: 10 of the 38 examples with boxes lose names.

**Build.**

1. **Open a `.mmd` file or a pasted block:** flow chart, sequence, class, ER and state first. Say what was left
   out. The same for an agent, as one command.
2. A state machine exports as `stateDiagram-v2`, a roadmap as `gantt`.
3. The export says when it left out what is inside boxes, and offers one file a level.
4. Then DBML and Prisma in, and SQL out, for data models.

**Done when:** each of our Mermaid exports opens again as the same diagram, and so do Mermaid's own examples of
those five types.

## 4. BPMN, the parts people reach for

**Build.**

1. An event **on a task's edge** (a timer, an error), which moves with the task and has a flow of its own.
2. A **message flow** as a kind of line: dashed, an open circle at one end and a hollow arrow at the other.
3. The event-based gateway; events that throw as well as catch; a plain end and a terminating one, which are
   drawn alike today.
4. Data objects and stores, and the marks for a loop, several at once, and a subprocess that opens.

Only then BPMN XML (item 12): without these, most real files would lose something on the way in.

**Done when:** the first process in three published BPMN guides can be drawn without a stand-in.

## 5. Boxes inside boxes, in every notation

**Problem.** Only a group, a lane and a zone draw what they hold. A UML node, package or component, and an
ArchiMate element, show it one level down, where their notations draw it inside.

**Build.** Any kind whose notation nests can be **opened in place**: it draws as a frame in its own shape, and
closes again to a card. The document says which. Then ArchiMate's junctions, and SysML blocks with their parts.

**Done when:** a UML deployment diagram and an ArchiMate layered view read as their specifications draw them.

## 6. Best fit for large grouped systems

**Problem.** Reviewers score most arrangements 6 to 7 out of 10, and the grouped systems 2 to 4:
`stress-groups`, `real-platform`, `largeSystem`, `real-services`. The author's own drawing of
`real-platform` crosses 53 times; every arrangement of ours crosses about 150 times in twice the width.
Earlier rounds showed that routing can't rescue it. The groups are in the wrong places.

**Build.**

0. **Rows from the editor's own AI.** The AI panel's model writes rows with the diagram, and **Arrange → Ask
   the AI** has it write them for one that is there. The same rows, the same comparison, one undo step. Where
   there is no AI, the rest of this list is what helps.
1. A **Tiers** arrangement: outer groups become rows that wrap, ordered by what feeds what, and a group of
   groups flows like the page. Each group's inside is laid out as it is now. `sketchLayout` already draws
   rows: this only has to choose them.
2. Best fit tries it on documents with groups, and takes it only where its cost is clearly lower, as it
   does with Directed and Untangle.
3. A cost for a line that passes through a group neither end is in. The linter has none, so the search
   can't see the fault readers mention first.
4. Then line ends: several ends on one side spread by where they are going, not in the order drawn.

**Default:** no new entry in the Arrange menu until it wins on its own; it is one more thing Best fit tries.

**Done when:** in blind pairs against today's Best fit it wins at least 70% on the grouped documents and
loses none of the others. `real-platform` crosses fewer than 90 times.

**Decided:** the score doesn't count size (see above).

## 7. Lanes and process charts

**Problem.** A few rules hold in one arrangement and not in the next.

**Build.**

1. The polish, arranging a selection, and placing new boxes all keep lanes: grow a box, then even the
   pool again.
2. Two decisions that send lines to one step stop crossing (`swimlane-approvals` still has two).
3. A self-loop takes the free side, not always the top right.
4. The check for clipped text covers diamonds and ellipses.

**Done when:** `swimlane-approvals` has no crossings, and lanes come out even after every command in the
Arrange menu and every `bd-layout` command.

## 8. Four new types

In the order people seem to want them, going by what Mermaid, draw.io and Miro offer: that is evidence of
supply, not of demand from anyone using this.

1. **User journey map and service blueprint:** stages across, rows for what someone does, thinks and feels, and
   what happens behind it. Close to lanes with a second axis.
2. **Mind map:** one root, branches on both sides. The tree layout is most of it.
3. **Quadrant chart** and other places-by-value: two named axes, and a box stands where its two numbers say. The
   same axes give a Wardley map its stage and its visibility, which today are set by hand.
4. **Fishbone:** an effect, and its causes by category.

Later, if asked: value stream maps, entity timelines. Not worth it here: Sankey, Venn, Petri nets, rack plans.

## 9. Plans: dates, progress and slack

1. The critical path is worked out from dates where there are any, and from points where there aren't.
2. Percent complete, on the bar and on the card.
3. A baseline: the dates as they were agreed, drawn faintly behind the ones that hold now.
4. Slack, and a lag on a dependency ("two weeks after").

## 10. Hotspots, second round

**Problem.** A level whose boxes have no number of their own shows nothing, though their parts have them.

**Build.**

1. **Add up the parts.** A box with no number of its own shows its parts' total, marked as a total, and
   opens on them. Averages for percentages and ages, chosen beside the number's name.
2. **Bring numbers in** from a CSV: match by id, then by name. Say what didn't match before anything is
   written.
3. **Shade the boxes on the canvas** by the number in use, with a key. It is off until asked for.

**Default:** a box's own number always wins over its parts' total.

**Done when:** the example has numbers only on its innermost boxes and still says where to start at the
top, and a 200-row CSV comes in as one undo step.

## 11. Agents

**Built, in 0.9.0:** the MCP server (`better-diagrams mcp`), `better-diagrams render`, `bd-layout add`, the
Claude Code plugin in `plugins/`, and the tools' code in one place (`packages/better-diagrams/src/agent`)
for VS Code and the server both.

**Built since:** rows (`sketchLayout`, `bd-layout place --rows`, `rows` on the arrange tool), `better-diagrams
compare`, pictures and comparisons for agents in VS Code, and `--vscode`, which opens a file in the extension.

**Still to build.**

0. **The diagram inside the chat**, for Claude Desktop, VS Code's chat and Cursor, which show a tool's own page
   (MCP Apps, specification 2026-01-26): the read-only explorer in one HTML file, with a button that opens the
   editor. Then the server as a `.mcpb` file, installed by opening it, with a folder picker. A terminal shows
   neither, so the picture and the link stay the way in there.
1. **Insert on a line** as one of the build tool's steps.
2. **A smaller schema** that fits a model's structured output limits, for one diagram type at a time. The
   full one is too large for that and says so.

**Default:** no network access and no telemetry. It uses the same arrange rule as VS Code: ask before
laying out a diagram a person has arranged.

**Done when:** an agent with only the MCP server draws, checks, arranges and edits a diagram, and the
result passes `check` with nothing dropped.

## 12. Methods: exchange files

**Build, in this order.**

1. **ArchiMate Open Exchange**, in and out, for version 3.2, and for version 4 if the exchange format
   covers it by then.
2. **BPMN XML**, in and out, after item 4. Say what was left out on the way in.

**Done when:** a model exported to Archi and one exported to a BPMN tool open there, and come back with
nothing changed but position.

## 13. Small work on single types, and in the editor

**On single types.**

- **Threats** in pictures: a mark on each threatened box or flow, and which are dealt with.
- **Lineage** in an exported picture, and in what a model is told of the format.
- **UML classes:** a long operation is cut short, and on a short line the numbers at its ends cover its words.
  The layout check doesn't see that. Attributes and operations need the line between them.
- **Use cases and organisation charts** get an arrangement of their own: actors at the sides, managers over reports.
- **SysML:** a requirement's text is cut to one line. **C4:** a line hidden because more detailed ones exist says so.
- **Kinds that look alike.** AWS and ArchiMate boxes with no icon in the file look the same. Draw the kind's own.
- **More cloud kinds:** AWS load balancer, ECS, VPC, EventBridge, and what the other two clouds call them.
- **Sequence:** a participant made or ended part way, `ref` and `critical` frames; two frames one after the other
  still touch.
- A legend covers boxes when some diagrams open. A short dashed line looks solid.
- `render` and the MCP server draw the marketing look, which leaves out types and stereotypes. See the questions.

**In the editor.**

- **Focus view with many neighbours.** Past about two dozen on a side it becomes one long column. Wrap
  it into two, or fold the rest into "and 12 more".
- **Sequence editor:** one inspector for several messages, as the right-click menu already has.
- **VS Code:** the editor takes the window's theme colours, not only light or dark.
- **A folded or summarised group** that says "too much for one view" and offers to fold the busiest one
  (phase 6 of [visual-quality-plan.md](visual-quality-plan.md)).

## Questions for whoever decides

| Question | Until it is answered |
|---|---|
| An asynchronous message in a sequence diagram is drawn dashed. UML draws it solid with an open head, and keeps dashes for replies. Change it? It changes how existing diagrams look | Stays dashed |
| One pair of start and end marks serves BPMN and UML. In BPMN our end reads as "terminate", and UML's start is a filled dot. Follow the diagram's notation? | One pair |
| Should a picture made for an agent use the technical look, which shows types and stereotypes? | The marketing look, as the editor opens |

## Not planned

- **A 3D view.** Hotspots answers the question it was meant for, with names that can be read.
- **By-distance layouts in Best fit.** Readers chose the ranked picture 16 times out of 17.
- **An outside line router.** Three were tried on the gallery; none makes up for boxes in the wrong places.

## Every pull request

Typecheck, unit tests and end-to-end tests, the build and the API report, `build:explorer` after an edit
to the geometry or the schema, the VS Code tests, and before-and-after gallery pictures for layout work.
Add a changelog entry, and a README change where behaviour changes.
