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
| 10 | Classes, requirements and cloud boxes that show all they hold | |
| 11 | Organisation charts, and use cases with their actors at the sides | The trees of 5 |
| 12 | Sequence diagrams: made and ended part way, `ref`, several at once | |
| 13 | Threats and column lineage in every picture | |
| 14 | Hotspots: totals from the parts, numbers from a CSV, shading | |
| 15 | ArchiMate's exchange file, in and out | The import and export of 8 |
| 16 | The editor: focus view with many neighbours, VS Code's own colours | |
| 17 | The diagram inside a chat | |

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

## 10. Classes, requirements and cloud boxes that show all they hold

Drawn small on 2026-12-30 and looked at: an operation is cut to `renew(borrower: …`, a line's `1` and `0..*` sit on its words,
a requirement shows one line of its text, and a cloud box says what it is only in the technical look.

1. **A class shows its operations whole.** A box whose kind has operations widens to its longest row, to 460 pixels; past that the
   row is cut and says the rest under the pointer. A thin rule parts attributes from operations when it has both, in every picture.
2. **Numbers at the ends stay off the words.** The room a line is given counts them, and the layout check sees them.
3. **A line that is UML's or SysML's** draws its ends as text when the document doesn't say which notation it uses. Crow's feet stay
   on a data model's.
4. **A requirement shows its whole text**, wrapped, whether or not it has an id or a risk under it.
5. **Cloud and ArchiMate boxes** take their kind's own icon when the file gives none. One saved with `"icon": "none"` stays bare.
6. **More cloud kinds**: load balancers, containers, private networks (a frame), event routers, workflows, streams, sign-in, secrets, DNS and
   monitoring, for all three clouds, each beside its counterparts in the other two.

**Done when:** none of the five drawings above has a word cut or covered, on any surface.

**How it came out.** As planned, with 32 more cloud kinds, and frames for the networks, subnets and clusters of all three clouds
(`aws-vpc-frame` and so on), which **Open in place** makes from the box. Trying it by hand found an older fault: a longer name typed
in the inspector widened its box in the file and not on the canvas. The canvas now follows. Requirements print what their
rows hold (`id R1`) in both looks. PowerPoint itself is still to be looked at.

## 11. Organisation charts and use cases

**Organisation chart.** A third kind of tree beside the mind map and the fishbone: `org-person`, joined by `org-line`, lays itself out.

1. A person is a card: name, job under it, a colour for the team. `org-dotted` is a second manager. A vacancy is drawn dashed.
2. Reports stand in a row under their manager. Where they are many and have nobody under them they stand in columns, so that a team of
   twelve is not twelve cards wide. Lines are right-angled and share a rail.
3. Made as a mind map is: Insert, or paste a list; Tab for a report, Enter for a colleague, `/` to fold; drag a person and their
   team goes with them. Agents have `add_map` and `change_map`.
4. **From a CSV** with a name and a manager (and a job, a team, an email if it has them): `bd import people.csv`, the web app and VS Code.
   Someone who reports to nobody in the file, or to themselves in a ring, is said so and stands alone.

**Use cases.** Best fit puts who starts something on the left and who is called on (a use case's line runs to them) on the right, the
system between them with its use cases in a column, or two, in the order that crosses fewest lines; an included one stands right of the
one that includes it.

**Done when:** sixty people read on one screen with no line through a name, and a use case diagram is recognisable as one across a room.

**How it came out.** As planned. A chart of 62 people fits one screen, a list of 411 opens at the two levels that can be read, and 600
are set out in about 70 ms. Found on the way: several trees in one file, written without places, were laid on top of each other (mind
maps too); the right-angle router moved a chart's own lines; and the check for a line between two teams with no words asked for them on
who reports to whom. More than eight use cases in a column are set as two, each in the other's gaps, so that a line past one runs level
through the gap: fourteen in one column was too tall to read. An actor dropped into the system's frame stands at its left edge.

## 12. Sequence diagrams

1. **Made and ended part way**: `from` and `to` on a participant name the messages that make and end it. Its box stands level with the
   first, its line stops at a cross after the last. In the editor, right-click the message.
2. **`ref`**: a frame over some participants that names another sequence, and opens it where the host has it.
3. Two frames one after the other don't touch.
4. **Several messages at once** in the inspector: style, status, team, date, as the menu already does.
5. Mermaid (`create participant`, `destroy`) and PlantUML (`create`, `destroy`, `ref over`), out and back in. Checks: a message to
   something not made yet, or already ended.
6. **PlantUML writes the diagram it is given**: classes as classes, use cases as use cases, a sequence as a sequence. Today every
   one of them but a sequence goes out as C4 containers. C4 stays what a system diagram goes out as.

**Done when:** a request handled by a short-lived worker is drawn from a sentence, edited by hand, and comes back from Mermaid the same.

**How it came out.** As planned, with frames for `critical` too. All fifty example diagrams, and a sequence with one of everything, come
back from PlantUML saying the same; what neither language has a word for (a team, a date, the columns' order) goes in its comments. Agents
edit a sequence's JSON itself, since order is its layout, and `fix_checks` puts right who is there when. Found on the way: a note over the
first message never reached PlantUML; a participant called "file" made our own export read back as a component diagram; a space typed at
the end of a word in the inspector was lost; a bar let go of the message that starts it when that one was moved up and back; and a history
state was told it had no way out. PlantUML activity diagrams and Gantt charts aren't read: the message says so. Side-by-side regions stay
plain groups in an open state.

## 13. Threats and lineage in every picture

1. **Threats**: a mark on each box and line that has some, with how many are open, in the editor and in every picture, and a list of
   them in the exported deck and page. A check names what has one open. A threat becomes an item in a `threats` list, with what could
   happen, how bad, what was decided and why; the STRIDE tags of older documents still read as open threats.
2. **Column lineage**: an exported picture and the interactive page draw it when the editor shows it, in its own dashes, and the
   legend says so. The prompt tells a model how to write it.
3. **C4**: a line left out because more exact ones stand for it is counted in the check and the picture's note.
4. The legend never opens over a box: it takes the emptiest corner. A short dashed line shows at least two dashes.

**Done when:** a threat model handed over as a PNG still says what is open.

**How it came out.** As planned, and the threats are edited where they are: pick a box or a line and add, settle and answer them in the
inspector; View → Threats lists them all; `threats-csv` takes them to a spreadsheet; the deck ends with an editable table. A closed box
speaks for what is inside it, and a line that stands for others for theirs, which used to be lost. Lineage is switched by
`settings.lineage` (View → Show lineage), and an export made during a trace shows that trace. The legend keeps its corner while nothing is
under it; where every corner has a box, the diagram is fitted beside it. Found on the way: a folder export dropped a document's lineage
and saved analyses; on the canvas, in the marketing look, a table's rows stood half a row above the lines that meet them; an exported
page drew a traced column's lines beside its tables; a read-only viewer's picture ignored what they had hidden.

## 14. Hotspots, second round

1. A box with no number of its own shows its parts' total, marked as one, or their average for a percentage or an age.
2. Numbers from a CSV: matched by id, then name, with what didn't match said before anything is written; one undo step.
   `bd import numbers.csv --into file.json` does the same.
3. The canvas shaded by the number in use, with a key, off until asked for, and in the exported picture when it is on.

**Done when:** an example with numbers only on its innermost boxes says at the top where to start.

**How it came out.** As planned: `numbers-inside.json` says "Start with Catalogue: incidents 12 across its parts". A box's own number
wins at every depth, and an average is of all the parts and not of averages. The table is read by looking for the diagram's own ids and
names in it, so its columns may be called anything; a row that matches nothing stops an agent's or the terminal's import until it is told
to go ahead, and a person sees the same in a dialog. The ranking's own CSV can be edited in a spreadsheet and brought back. A box drawn
open isn't shaded, since its parts are. Also new: `hotspots-csv`, where to start in `check`, and a check for a number nothing has. Found on
the way: on a full card in the marketing look a badge covered the mark that says how many parts are inside.

## 15. ArchiMate's exchange file

The Open Group's exchange format, version 3.1 of the file for ArchiMate 3.x, in and out: elements, relationships, properties, folders
as groups, and a view's places. What it has no word for (our layout choices, notes) is listed. Checked against the published schema.

**Done when:** our two examples go out, pass the schema, and come back the same but for position.

**How it came out.** Better than planned in one way: the examples come back whole, places too, since what the file has no word for
travels in one property (`better-diagrams`), which other tools show and keep. Each view of a model is a diagram, and the inside of a
closed box is a view opened from it. Another tool's file is stretched until every name fits, and its colours stay only where they set a
box apart. **Not done:** the files were checked against a transcription of the schema's rules (`archimate-check.fixture.ts`) and are
well-formed XML, but they haven't been run through The Open Group's own schema files, nor opened in Archi. In VS Code a `.xml` file has no
entry in the Explorer's menu, since most such files are something else: open it and use the palette, or pick it in Import.

## 16. The editor

1. **Focus view**: past a dozen neighbours on a side they stand in two columns, and past two dozen the rest fold into "and 12 more".
2. **VS Code**: "Follow the window's theme" takes the panel, text, border and accent colours of the theme, not only light or dark.
3. **A level with too much on it** says so once and offers to fold its busiest group.

**How it came out.** A side with more than a dozen neighbours stands two abreast, and one with more than two dozen folds the
least connected into *and 13 more*; pages, slides and pictures name the ones folded. VS Code's look takes the window's
colours and moves only their lightness until they can be read, and what is exported stays in the usual colours
(`exportTheme` gives a host the same). "Too much for one view" is a check (`crowded-level`), an offer in the editors and a
note to agents, which fold nothing unasked; after the last fold it offers to close the gaps, and a group opened again over
its neighbours offers to make room.

Doing it by hand found two faults that were already out in 0.10.0, both fixed: a group folded with its ▾ came back the size
of its chip and was saved so, and an edit made in the moment a linked file was being saved was taken back by the news of
that save.

## 17. The diagram inside a chat

A tool's own page (MCP Apps, the 2026-01-26 specification) for the clients that show one: the read-only explorer, with a button that opens
the editor. A terminal keeps the picture and the link. The server as a `.mcpb` file, which Claude Desktop installs when it is opened.

**Who gets it.** A client says that it shows pages (`extensions["io.modelcontextprotocol/ui"]`, in `initialize` or in each request). Only
then does the server list what follows; any other client sees the tools, the capabilities and the answers it saw before.

1. **`show_better_diagram`** (`file`, `level`): the agent shows a finished diagram to the person. Its answer to the model is a sentence;
   the diagram itself goes to the page, in `_meta`, which no model reads. `render_better_diagram` stays the agent's own look at its work.
2. **The page** (`ui://better-diagrams/diagram.html`, built into `app/chat.html`) carries the drawing code and is handed the document:
   the answers stay small, and it draws in the chat's light or dark, and again when that changes. It is the interactive page: search,
   levels, hierarchy, timeline, legend, checks, threats. It asks for the height its picture needs, and goes full screen where the chat can.
3. **Edit** opens the editor on that file in the browser, served by the same program; an edit made there shows in the page.
4. **What changed since**: the page looks at the file again when the pointer comes back to it, and says so if it is another by now.
5. **What the person is looking at** (the level that is open, the boxes that are picked) is told to the agent, where the client takes it:
   "what does this one do?" then has an answer.
6. What a chat's frame can't do is left out or done its way: links and files go through the chat, there is no link to copy.

**`better-diagrams.mcpb`**: a ZIP of the server with everything it needs, its editor and an icon, and a `manifest.json` (0.3) that asks for
one folder. `npm run build:mcpb` makes it, the release attaches it, and nothing has to be installed beside it.

**Parity.** npm: `npx @mosphere/better-diagrams mcp` in any client. Claude Code and other terminals: as before. VS Code: the extension's own
tools open the editor beside the chat, which is more than a page in it; the server, added to VS Code by hand, shows the page, and Edit in
it opens the extension's tab. Web app: Export → Interactive HTML is the same page.

**Tests.** The protocol by unit tests, for both eras; the page in a real browser inside a host written to the specification, with its
sandbox and content security policy; a VS Code window; the `.mcpb` unpacked and started with nothing but Node.

**How it came out.** As planned, in VS Code 1.148's own chat as well: shown, opened as a tab, renamed there, and right in the chat again.
What only trying it showed: VS Code opens web links for a page and no other, so the server opens the extension's tab itself; a chat beside
the editor is 230 pixels wide, so the bar keeps search, Edit, full screen and the menu there, and full screen has the rest; a frame that was
covered never hears the pointer leave, so "came back" is a movement after a pause; and in a small frame the legend folds its sections until it
covers nothing. A plan's ticks are shown and can't be pressed: there is nowhere for a page in a chat to keep them, and the agent has a tool for
it. Two faults of every exported page came out on the way (the plan's line of states ran out of the legend; a level opened after a search
came up close at its corner). Not tried: Claude Desktop itself, which would change the person's own set-up.

**Done when:** asking for a diagram in a client that shows pages shows it there, and nothing changes in one that doesn't.
