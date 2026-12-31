# Next features: plan

Written 2026-12-25, after going through the sessions since 0.8.0, and brought up to date 2026-12-31, when the
features it listed were built. [diagram-types-plan.md](diagram-types-plan.md) says what each one had to do and how
it came out. This says what is left, with the choice made for each open question. Change any default.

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

## What was built

Each feature is in the web app, the npm package, the VS Code extension, the command line and the agents' tools.
The numbers are the sections of [diagram-types-plan.md](diagram-types-plan.md).

| What this plan asked for | Where |
|---|---|
| The editor keeps kinds it doesn't know | 1 |
| Checks that know each notation | 7 |
| Mermaid in, and the right Mermaid out; DBML, Prisma, SQL | 8 |
| BPMN, the parts people reach for, and its XML | 2, 8 |
| Boxes inside boxes, in every notation | 3 |
| Lanes that keep their shape; Best fit for large grouped systems; Ask the AI | 9 |
| Journey map, service blueprint, quadrant, Wardley; mind map, fishbone, organisation chart | 4, 5, 11 |
| Plans: dates, progress, baseline, slack | 6 |
| Hotspots, second round | 14 |
| The diagram inside a chat, and the server as one file to install; insert on a line for agents | 17 |
| ArchiMate's exchange file | 15 |
| Classes, requirements and cloud boxes shown whole; use cases; sequence diagrams; threats and lineage in pictures | 10 to 13 |
| Focus view with many neighbours; VS Code's own colours; a crowded level that offers to fold | 16 |

The types called weak on 2026-12-29 (BPMN, UML deployment, data models in UML notation, lineage, SysML requirements,
Wardley maps) each had their gaps closed here. Nobody outside has judged them since: see the first item below.

## What is left

In order. **S** touches one or two files, **M** one area with its tests, **L** several areas or a new layout.

| # | What | Why | Size |
|---|---|---|---|
| 1 | **People who use each notation look at it** | Every comparison so far was judged by models. A BPMN analyst and an enterprise architect would see in ten minutes what those can't | S |
| 2 | **Other tools open what we write** | ArchiMate files haven't been opened in Archi or checked against The Open Group's schemas, nor BPMN files opened in a BPMN tool. Newer decks have been seen in macOS's preview and not in PowerPoint | S |
| 3 | **The bundle in Claude Desktop, and on Windows and Linux** | It has been started from its folder on a Mac, with a client written to the specification | S |
| 4 | **Lines past a box set into a line** | A box set into one line of a fan lies over its neighbours, which now pass behind its corners. They should bend, or the box should stand clear of them | M |
| 5 | **A smaller schema** that fits a model's structured output, one diagram type at a time | The full one is too large for that, and the README says so | M |
| 6 | **The examples that score low** | `context-map`, `opening-night` and `project-process` are the first things a newcomer opens. In `multi-cloud-deployment`, on Azure, a line and its label lie over the Worker | S |
| 7 | **The inside of a folded group** is laid out by the older placer | It looks unlike the same boxes on a level of their own | S |

Later, if asked: value stream maps, entity timelines. Not worth it here: Sankey, Venn, Petri nets, rack plans.

## Questions for whoever decides

| Question | Until it is answered |
|---|---|
| An asynchronous message in a sequence diagram is drawn dashed. UML draws it solid with an open head, and keeps dashes for replies. Change it? It changes how existing diagrams look | Stays dashed |
| The built-in start and end marks serve flow charts, swimlanes and UML alike. In BPMN that end reads as "terminate", and UML's start is a filled dot. BPMN has marks of its own now (`bpmn-start`, `bpmn-end`, `bpmn-terminate`). Should the built-in pair follow the diagram's notation too? | One pair |
| Should a picture made for an agent use the technical look, which shows types and stereotypes? | The marketing look, as the editor opens |

## Not planned

- **A 3D view.** Hotspots answers the question it was meant for, with names that can be read.
- **By-distance layouts in Best fit.** Readers chose the ranked picture 16 times out of 17.
- **An outside line router.** Three were tried on the gallery; none makes up for boxes in the wrong places.

## Every pull request

Typecheck, unit tests and end-to-end tests, the build and the API report, `build:explorer` after an edit
to the geometry or the schema, the VS Code tests, and before-and-after gallery pictures for layout work.
Add a changelog entry, and a README change where behaviour changes.
