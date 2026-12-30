# Complete diagram types: plan

Written 2026-12-29. [next-features-plan.md](next-features-plan.md) says which features come next and why. This
says what each one needs to be **complete in itself**, how it fits what is already here, and what has to be
true on every surface before it counts as done. They are built one at a time, in the order below.

## What "done" means, for every feature

One document format, read the same way everywhere. A feature is done when all of these hold:

| Surface | What it must offer |
|---|---|
| **The document and npm** | The format says it (`contract/`), `schema.json` completes it, validation keeps it and repairs what is wrong with a reason, `<ArchitectureStudio>` draws and edits it, and it is exported from the package with types |
| **Web app** (`npx @mosphere/better-diagrams`) | Made, edited and undone with the mouse and with the keyboard; in the menus where someone would look for it |
| **VS Code** | The same editor in the extension, one undo step an edit, saved to the file; any command it needs in the palette; the chat tools take it |
| **Claude Code, and any agent** | A command line that does it with no browser; the same tool on the MCP server and in VS Code's chat; the prompt teaches it, and the skill says when to use it |
| **Pictures and exports** | PNG, SVG, PDF, PowerPoint, the interactive page, Mermaid and PlantUML draw it, or say in words what they leave out |
| **Safety** | A document without it is unchanged to the byte. One with it opens in an older release without losing its boxes |

**How each is tested.** Unit tests for the rules. Then as a person would, by hand: made from nothing in the web
app with a real mouse and keyboard, the same in a real VS Code window, and by command line from an empty
folder. Each exported deck is opened in PowerPoint. A picture is looked at whole, in both looks, light and dark.

**Defaults where something is still undecided.** Nothing that exists changes how it looks. Where a notation wants
something other than what is drawn today (BPMN's plain end, UML's filled start), it is a new kind beside the old one.

## Ways in that several features need

Built with the first feature that needs them, then shared.

- **`better-diagrams import <file>`** and **`better-diagrams export <file.json> --as <format>`**, and the tools
  `import_better_diagram` and `export_better_diagram`. Today the web app can open a SQL script and write
  Mermaid or a deck, and an agent can do neither.
- **Import Diagram…** and **Export Diagram…** in VS Code's palette, and on the files they read in the Explorer.
- **Kinds that open in place.** A pack says which of its kinds hold others; each gets a frame of its own
  (`uml-node` and `uml-node-frame`). A frame is a kind, as `group` and `lane` are, so every layout, check
  and export already knows what to do with it.
- **A box that sits on another's edge** (`attachedTo`). It moves with it, is spaced with it, and its lines
  are laid out as the box's own.
- **A chart**: a frame with two named axes, whose boxes stand where their values say (`axes` on the frame, `at`
  on the box). One mechanism for quadrants, Wardley maps, journey maps and service blueprints.

## Order

| # | Feature | Needs |
|---|---|---|
| 0 | Decks that PowerPoint opens | |
| 1 | The editor keeps kinds it doesn't know | |
| 2 | BPMN, complete | A box on an edge |
| 3 | Boxes drawn inside boxes | Kinds that open in place |
| 4 | Charts: quadrant, Wardley, journey map, service blueprint | A chart |
| 5 | Mind map and fishbone | |
| 6 | Plans: dates, progress, baseline, slack | |
| 7 | Checks that know each notation | 2 to 6, so that it can check them |
| 8 | Import and export: Mermaid, DBML, Prisma, SQL, BPMN XML | 2 to 6, so that nothing is lost |
| 9 | Lanes keep their shape, and Best fit for large grouped systems | |

## 0. Decks that PowerPoint opens

**Found 2026-12-29** by opening an exported deck in PowerPoint for the first time: any diagram with a line no
PowerPoint connector draws exactly was reported as damaged, and its slide was blank. Every check of the file
format had passed.

1. A connector is only ever one of PowerPoint's own shapes. A route a hair off level still counts as an elbow,
   so it stays a connector that follows its boxes.
2. A route no connector draws is a plain line shape with the same outline.
3. A test holds every example to rule 1.

**Done when:** a deck of every example, as a diagram and as a hierarchy, opens in PowerPoint with no repair prompt.

## 1. The editor keeps kinds it doesn't know

**Requirements.**

1. `ValidateOptions.keepUnknown`: a kind or an icon this release has no word for stays as written. The editor, the
   web app and VS Code read with it. `validateTemplate` alone still reads an unknown kind as a service, as it says it does.
2. Such a box is a plain card in a neutral colour, with its kind's own name on the kind line. One that says
   something only a frame can (`collapsed`, `capacity`) is a frame.
3. The inspector names it as written, says this editor has no such kind, and offers the picker to change it. It is never
   offered for new boxes.
4. Checks lists each unknown word once, with the closest known one as a one-click fix (`databse` → Database).
5. What a model writes is the exception: there an unknown kind is a mistake, and is repaired and reported.
6. Every export draws it, and `check`, the chat tools and the editor agree on what would be lost.

**Done when:** a document with made-up kinds and icons is opened, edited and saved in all four places with those words unchanged.

## 2. BPMN, complete

Built-in kinds stay as they are. A **BPMN pack** adds what they don't have.

**Elements.**

- Tasks (`bpmn-task`), with the type as an icon: user, service, script, send, receive, manual, business rule.
- A subprocess, closed with its mark or opened in place; a call activity with a heavy border.
- Events: start, catching, throwing, end and terminate, each plain or with a mark (message, timer, error,
  signal, escalation, compensation, conditional, link); non-interrupting ones are dashed.
- The event-based and the complex gateway.
- A data object, a data store, an annotation.
- Marks on a task: loop, several at once, several in turn, ad hoc, compensation (`markers`).

**An event on a task's edge** (`attachedTo`). It is dropped onto a box's edge or added from the box's menu; slides along the
edge when dragged and comes off when dragged clear; moves, is copied and is deleted with its box; Tidy keeps it, and
leaves room for what flows out of it.

**Lines.** Sequence flow, conditional (a diamond at its start), default (a stroke across it), message (dashed, a circle at
the start and a hollow arrow at the end), association (dotted).

**Files.** BPMN 2.0 XML in and out, with the drawing's own positions; what has no counterpart is named, not dropped in silence.

**Done when:** the first process in three published guides is drawn without a stand-in, and one of our files opens in
a BPMN tool and comes back the same.

## 3. Boxes drawn inside boxes

**Requirements.**

1. `uml-node`, `uml-package`, `uml-component`, `uml-class` (for nested classifiers no: see below), `sysml-block`, the ArchiMate
   elements that hold others, `bpmn-subprocess` and `system` each have a frame of their own, drawn in the notation's shape: a box
   with depth, a folder with its tab, a component's mark in the corner, a colour and an icon.
2. **Open in place** and **Close to a card**, on the box's menu, in the inspector and on a key. What is inside is the same
   boxes either way: one level down when it is closed, drawn within when it is open.
3. Dropping a box onto an open one puts it inside, as a group does. A box dropped on a closed one keeps going one level down.
4. Lines to a part still end at the part, and at the box when it closes.
5. ArchiMate's junctions (and, or).
6. Agents: `open` and `close` are steps of the build tool, and the prompt says which kinds open.

**Not included:** a class inside a class. UML allows it, nobody asked, and a class already has rows.

**Done when:** a UML deployment diagram and an ArchiMate layered view read as their specifications draw them.

## 4. Charts

**The mechanism.** A `chart` is a frame. `axes` names what runs across and up it, each either a scale (`from`, `to`, and
numbers) or bands (named columns or rows). A box inside says `at: {x, y}`: a number on a scale, a band's name on bands.

1. Position and value are one thing. Drag a box and its value changes; type a value and the box moves. The inspector has both.
2. Bands grow to hold what is in them. Two boxes in one cell stack. Several at one point on a scale are moved apart enough
   to read, and their values stay.
3. Resizing the chart keeps every value. Adding, renaming, reordering and removing a band moves its boxes with it.
4. Tidy never moves a box off its value.
5. Four ready-made ones, in the picker and from an agent: **quadrant** (four names, two axes), **Wardley map** (evolution
   across, visibility up), **journey map** (stages across; doing, thinking, feeling, pains and ideas down, the feeling
   drawn as a curve), and **service blueprint** (evidence, customer, front of stage, back of stage, support, with the lines of
   interaction and visibility between them).
6. Existing Wardley maps drawn with lanes stay as they are, and can be turned into a chart in one step.

**Done when:** each is made from nothing in the web app in under a minute, and an agent makes the same one from a
sentence without writing a position.

## 5. Mind map and fishbone

**Mind map.** One root, branches on both sides, each main branch a colour of its own. Tab adds a child, Enter a sibling, and the
map re-arranges itself. A branch folds. Dragging a topic onto another moves its whole branch. An outline (Markdown or
indented text) pastes in as a map and copies out as an outline.

**Fishbone.** An effect at the head, categories as ribs, causes along each rib, causes of causes on those. Presets for the
usual sets (6M, 4P, 4S). The spine and the ribs are real lines, so every export has them.

**Done when:** both are drawn from an indented list, in the web app and by an agent, with nothing overlapping at sixty topics.

## 6. Plans

1. **Dates.** The critical path comes from dates and durations where tasks have them, from points where they don't, and the
   panel says which. Each task has its slack.
2. **Lag**, in days, on a dependency, and the four ways two tasks can depend (finish to start, start to start, finish to
   finish, start to finish).
3. **Progress**, 0 to 100, on the card, on the bar, in the report. A group's is worked out from what is in it.
4. **Baseline.** "Set baseline" keeps the dates as agreed; the bars that hold now are drawn over them, and each slip is said in days.
5. **Are we late?** One line at the top of the plan: when it ends, against the baseline, and which task decides it.
6. In and out: CSV has the new columns; the task report has progress, slip and slack; Mermaid's `gantt` carries the dates.

**Done when:** a plan with a slipped task says how late the end is and why, on every surface.

## 7. Checks that know each notation

Warnings, never errors, each named, each switched off as the others are (`lint-ignore:<rule>`), each with the boxes and
lines it means, and a one-click fix where there is one right answer.

| Notation | Checks |
|---|---|
| Flow chart, state machine | A decision with one way out, or with an unlabelled one; a step nothing leads to; a step that ends nowhere; a state with no way out that isn't an end; two transitions from one state on the same event |
| BPMN, swimlanes | A sequence flow between pools, into a start, or out of an end; a message flow inside one pool; a step in no lane; a gateway that neither splits nor joins; an event on an edge that catches nothing |
| Sequence | A call never answered where others are; an activation that never ends; frames that cross |
| UML | Inheritance in a circle; a multiplicity such as `5..2`; an interface that extends a class |
| ArchiMate | A relationship its two elements can't have, with those they can |
| SysML, GSN | A requirement nothing satisfies or verifies; two with one id |
| Data flow | A process whose flows don't match the level inside it |
| Charts | A box with no value; two bands of one name |
| Mind map, fishbone | Two roots; a cause of nothing |
| Plans | A task that starts before what it waits for ends; progress on work that hasn't started; dates in the wrong order |

**Done when:** each deliberately broken document written for this is caught, and every example that ships is clean.

## 8. Import and export

**In.** Mermaid: flow chart, sequence, class, ER, state, gantt, mind map, quadrant, journey. DBML, Prisma, SQL, dbt, BPMN XML, task
CSV. From a file, a pasted block, or a Markdown file with several (asks which, or takes them all). What wasn't understood is listed
by line. Colours, classes and links are kept where there is a place for them.

**Out.** The right Mermaid type for each diagram (`stateDiagram-v2`, `gantt`, `mindmap`, `quadrantChart`, `journey`), names inside
boxes no longer left out without a word, one file a level when asked; SQL and DBML from a data model; BPMN XML.

**Done when:** each of our exports opens again as the same diagram, and Mermaid's own documentation examples of these nine types open.

## 9. Lanes and large systems

1. Every arrangement, on the whole diagram and on a selection, keeps lanes even and steps in their lane.
2. Two decisions that send lines to one step don't cross; a loop on a step takes its free side.
3. **Tiers**: outer groups in rows that wrap, ordered by what feeds what. Best fit tries it on documents with groups.
4. **Arrange → Ask the AI**: the panel's model says the arrangement as rows, shown beside Best fit to choose from, one undo step.
5. A cost for a line that passes through a group neither end is in.
6. A line meets a wide side where it is heading, not at the middle with all the others. A line to something inside a card is
   drawn to the card, so nothing about that end is stored, and the checks measure the line as it is drawn.

**Done when:** in blind pairs against Best fit as it was, the new one wins at least 70% on the grouped documents and loses
none of the others; and Ask the AI does the same thing in the web app and in VS Code, from the question to one undo.

**How it came out.** Swimlanes: 27 drawings of twelve processes went from 39 crossings to 12. (`swimlane-approvals` keeps
one: the order of its lanes forces it.) Groups: two reviewers who didn't know which was which preferred the new picture 29
times out of 30, and the 48 documents without groups are drawn as they were. `real-platform`, the worst of the gallery,
went from 12 crossings to none. A picture with next to nothing wrong with it is left alone, since readers preferred it.

Ask the AI: a model is good at what belongs above what and bad at which of six boxes goes first, so it says the rows and the
engine orders them. On eight documents a small model's rows went from 31–79 out of 100 to 55–99, a strong one's from 58–96 to
85–96, and a reader who didn't know which was which chose the strong model's picture over Best fit four times in eight. That is
why both are shown. Agents have the same as `untangle`.

## Afterwards

Hotspots' second round, the diagram inside a chat, ArchiMate's exchange file, and the small work on single types, as in
[next-features-plan.md](next-features-plan.md), items 10 to 13.
