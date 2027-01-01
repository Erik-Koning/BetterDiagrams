# Changelog

All notable changes to `@mosphere/better-diagrams`. The public API is pinned in
`packages/better-diagrams/etc/*.api.md`; a change there is listed here.

## 0.11.0 — 2026-12-31

### Added

- **Export → Boundary maps (.xlsx)**: an Excel sheet with a titled section for each box or group that has a
  boundary map, and its sources, APIs and technology as rows, each with its kind, description, relationship,
  protocol and what it connects to. `better-diagrams export <file.json> --as boundary-xlsx` and the agents' export tools
  write it too. A diagram with no boundary map gets a notice that says so, and no file.
- **Sections in the Export menu.** The new export, the data dictionary and the schema change report are together
  under **Data & specification**, at the end. An exporter of your own joins a section by naming it (`section`), and
  its `available` is given the registry too.
- **The diagram in the chat.** `better-diagrams mcp` shows a diagram as a page inside the chat, in the apps that show
  a tool's page (MCP Apps, 2026-01-26): search, levels, hierarchy, timeline, legend and Checks, in the chat's light or
  dark. **Edit** opens the editor on the file, or a tab beside the chat in VS Code with the extension, and the page
  follows what is changed there. The agent hears which level is open and what is picked. Clients that show no pages
  are answered as before.
- **An agent sets a box into a line**, as a right-click on the line does: `insert_on_line` in the build tool. The line
  runs through the new box, and what is past it moves along where there was no room.
- **`better-diagrams build <file.json> <steps.json>`**: every step of the agents' build tool from a shell, for Claude Code
  and scripts, which had no way to one. All the steps go in or none do; `build --help` lists them. The Claude Code skill
  uses it, and reports progress and puts a table's numbers on the boxes as the other agents do.
- **`better-diagrams.mcpb`**, on each release: the server, the editor and that page in one file, which Claude Desktop
  installs when it is opened.
- **Sequence diagrams: made and ended on the way, and told elsewhere.** `from` and `to` on a participant name the
  messages that make and end it: its box stands level with the first, and its lifeline stops at a cross at the last.
  A message with `style: "ref"` is a box across lifelines that names another sequence, and opens it with
  `url: "file:Name"`. `critical` frames. Several messages or participants are edited at once. Two new checks: a message
  to somebody who isn't there yet, or any more, and a reference with no name. All of it goes to Mermaid, PlantUML,
  PowerPoint and pictures, and comes back from the first two.
- **PlantUML by type.** `renderTemplateToPlantUml`, and every PlantUML export, writes the diagram it is given: classes,
  entities, states, use cases, components, deployments, a mind map, a WBS for an organisation chart. A system is still
  C4 (`renderTemplateToC4Puml` is unchanged). All of these are read back, and so is PlantUML written by hand.
- **A document keeps kinds and icons the editor doesn't have.** One drawn with another app's own kinds opens, is
  edited and is saved with all of them. Such a box is a plain card with its kind's name, or a frame when the
  document uses it as one, in the editor and in every export. Checks list the words, and offer the right spelling
  for one a letter away from a known kind. `validateTemplate` takes `keepUnknown` for the same; without it, and
  for a model's reply, an unknown kind still becomes a service.
- **BPMN 2.0, as a method pack.** Thirteen kinds (tasks by who does them, subprocesses, call activities, start,
  catching, throwing, end and terminate events, event-based and complex gateways, data, stores, annotations)
  and five lines (message, conditional, default, data and association). Notes and data stand by the step they
  are about and are left out of the order of work. The plain process kinds are unchanged.
- **Events on a step's edge.** `attached: { to, side, at }` on an event; it moves, is copied and is deleted with
  its step, and what happens on it is arranged beside the main flow. In the editor, drag an event onto an edge,
  or right-click a step.
- **Marks on a step**: `markers` takes `loop`, `parallel`, `sequential`, `ad-hoc`, `compensation` and, on an
  event, `non-interrupting`.
- Eleven icons for events and tasks, a `slash` line head, and the shapes `heavy`, `bracket`, `circle-heavy`,
  `diamond-event` and `diamond-star`.

- **Elements drawn open.** A UML node, package or component, a SysML block, a BPMN subprocess and every ArchiMate
  element but a junction can be drawn round their parts, in their own outline, colour and icon:
  `"kind": "uml-node-frame"`, the kind with `-frame` after it. In the editor, **Open in place** and **Close to one
  box** on the box's menu, or O; what is round it makes room and closes up again. Any other box with something in
  it opens as a group. Drop a box on a closed element to put it inside.
- `openInPlace`, `closeToCard` and `putInside` do the same from code, with `OPENING_KINDS`, `frameKindOf` and
  `cardKindOf`; `open`, `close` and `put_inside` are steps of the agents' build tool.
- **Ports and junctions.** `uml-port` and `sysml-port` stand on a box's edge and join what is outside to what is
  inside; `archimate-junction` and `archimate-or-junction` join lines of one relationship. Shapes `dot`, `square`.
- Three examples: `uml-deployment`, `archimate-nested`, `sysml-internal-block`.

- **Charts: boxes that stand where their values say.** A `chart` frame has two `axes`, each a scale or named columns
  or rows, and a box in it says `at: { x, y }`. Drag a box and its value changes; type the value and the box moves.
  Four are ready made, in the Insert menu and for an agent: **quadrant**, **Wardley map**, **customer journey** and
  **service blueprint**. Tidy leaves every box on its value. Kinds `chart-point` and `chart-note`.
- `putOnChart`, `changeBands` and `chartFromLanes` from code; `add_chart`, `put_on_chart` and `change_bands` are steps
  of the agents' build tool. A Wardley map drawn in lanes stays as it is, and turns into a chart from the menu of a lane.
- **Mermaid** gets `quadrantChart`, `journey` or `wardley-beta` for a document that is one of those charts.
- Three examples: `quadrant`, `journey-map`, `service-blueprint`; `wardley-map` is a chart now.

- **Mind maps and fishbones.** Kinds `mind-topic` and `fish-cause`, joined by `mind-branch` and `fish-bone` edges, lay
  themselves out: branches on both sides of a middle, or causes along ribs on a spine. In the editor, start one from the
  Insert menu or by pasting an indented list, then type: Tab for a topic under, Enter for the next, `/` to fold. Drag a
  topic to move its whole branch. One turns into the other from the menu, and **Copy as a list** gives the outline back.
- `newTree`, `addTopic`, `addTopics`, `moveTopics`, `foldTopics`, `balanceTree`, `restyleTree`, `outlineOf` and `treesOf`
  from code; `add_map` and `change_map` are steps of the agents' build tool, whose other steps know topics too.
- **Organisation charts.** `org-person` boxes joined by `org-line` lay themselves out: each manager over their team, in
  rows while they fit on a screen and in columns where they don't, with a colour and a key for each team, vacancies
  dashed, and `org-dotted` for a second manager, routed round everybody else. Made and edited as a mind map is: Insert,
  Tab and Enter, `Ana Ruiz, Head of Operations` typed as one, drag to another manager, fold, paste a list. A **CSV of
  people** with who each reports to is one too, in every place that imports, and **People (.csv)** writes it back.
- **Use case diagrams are arranged as they are always drawn**: whoever starts something at the left, the system with its
  use cases in a column in the middle, whoever it calls on at the right, and what is included or extends beside what it
  belongs to, in the order that crosses the fewest lines.
- **`better-diagrams import <list.md>`** makes a diagram from an indented list: `--as mind-map`, `fishbone`, `org-chart` or `boxes`.
- Mermaid gets `mindmap` or `ishikawa-beta` for a document that is one of these. Two examples: `mind-map`, `fishbone`.

- **Plans that say when they end, and why they are late.** Where a plan has dates, the critical path goes by them,
  with how many weekdays each task can slip, and the Plan legend, the exports, the task report and an agent's check
  open with one line: "6 days late. Ends Apr 1, 6 days after the baseline. Build the set is 9 days late, and Opening
  night waits on it."
- **Percent complete, a baseline, lag and four kinds of dependency**: `progress` and `baseline` on a task,
  `dependency` and `lag` on a line, `settings.baseline`. A roadmap draws the baseline over the bars, stretching a bar
  by a side changes its dates, and "Move later work along" gives what is in the way the first dates that work.
- `planSchedule`, `planStatus`, `planStatusWords`, `workStatusText`, `setBaseline`, `clearBaseline`, `moveLaterWork`,
  `dependencyOf`, `dependencyText`, `progressOf` and `isStarted`; style rules can ask `$critical`, `$slack` and
  `$slip`; `move_along` and `set_baseline` are steps of the agents' build tool, and a state patch takes `progress`.
- The tasks CSV gains progress, baseline, slip, expected finish, slack, predecessors and milestones, after the columns
  it had, and reads back in; importing a scheduling tool's CSV reads predecessors, percent complete and the baseline.
  A roadmap exports to Mermaid as a `gantt` chart. Example: `opening-night`.

- **Checks that know each notation.** Seventeen new ones for flow charts, state machines, BPMN, UML, ArchiMate, SysML,
  data flow diagrams and mind maps, and two for plans, from a question with an answer missing to an order of work that
  crosses between two pools. README lists them under *Diagramming methods*. All are warnings or notes.
- **Sequence diagrams have checks**: a call nobody answers, a reply to nothing, a bar that never ends, frames that cut
  through each other, a choice with one branch, a participant with no part. The same menu and panel as the other editor;
  `meta.lintIgnore` holds what is meant, and `lintRules` on `SequenceStudio` adds a host's own.
- **Fixes for agents and scripts**: `fix_checks` in the build tool, which works on sequences too, `better-diagrams
  check --fix`, and `applyLintFix`, `applyLintFixes`, `applySequenceFix`, `applySequenceFixes`, `lintSequence` and
  `ignoreSequenceFinding` in the contract. A host's own rule can offer a fix with `kind: "edit"`.

- **Import from Mermaid, PlantUML, BPMN 2.0, DBML and Prisma**, beside SQL, dbt and task lists: open the file, drop it,
  or paste its text on the canvas or into a new file. Twelve of Mermaid's types are read, and a Markdown page with
  several diagrams asks which to take. What couldn't be brought is listed with its line.
- **Threats.** `threats` on a box or a line: what could happen, how bad, what was decided and why. Each has a mark
  that says how many are open, on the canvas and in every picture, and the deck, the page and the Markdown export
  list them. Added and settled in the inspector; **View → Threats** lists them all. `threats-csv` exports them,
  `settings.threats: "hide"` keeps them out of pictures, and two checks name what is still open. STRIDE types in
  `tags` still read, as open threats.
- **Fixed: a group folded with its ▾ came back small.** Opened again, it was the size of its chip, with its boxes hanging out
  of it, and was saved so. It opens at the size it had.
- **Fixed: an edit made in the moment a linked file was being saved could be lost.** In the web app and `npx better-diagrams`,
  an undo or a change made while a save was on its way was taken back by the news of that same save. The app now knows its
  own saves for what they are, however soon the next edit comes.
- **Too much for one view.** A level whose names are too small to read when it is seen whole, and whose lines go round and
  round, says so once when it is opened, and offers to fold its busiest group, one undo step each, then to close the gaps; a
  group opened again over what has moved up offers to make room. It
  is a check too (`crowded-level`), `crowdedLevel(t, null)` measures one from code, and an agent is told but folds nothing
  unasked. A fix that only changes what is seen is marked `choice`, and `applyLintFixes` leaves it alone unless told.
- **Pictures can be plain while the editor isn't.** `exportTheme` is what PNG, SVG, pages and slides are drawn in when a host's
  editor wears colours of its own.
- **A crowded level can be read.** Inside a box seen **Compact**, more than a dozen neighbours on a side stand two abreast,
  with the outer ones' lines running between the inner names, and past two dozen the ones with the fewest lines fold into
  *and 13 more*, which opens when it is pressed. `scopedView(t, id, { opened: ["left"] })` opens a side from code.
- **ArchiMate models, in and out.** The Open Group's exchange file (3.1), which Archi and other modelling tools write:
  each view opens as a diagram, with its elements, relationships, properties, notes and places, and a diagram goes out as
  a model with a view for each level. `better-diagrams import model.xml`, `export --as archimate`, the editors' menus and
  the agents' tools. What the file has no word for travels in one property, so a file written here comes back as it was.
- **Hotspots reads the parts, a spreadsheet, and shades the diagram.** A box with no number of its own shows its parts'
  total, marked as one, or their average for a share or an age. **From a CSV…** (or `better-diagrams import numbers.csv
  --into file.json`, or an agent's `into`) puts a table's numbers on the boxes by id or name, and says what matched
  nothing before anything changes. `settings.shade`, **View → Shade by …**, colours the boxes by the number with a key,
  on the canvas and in every export. `hotspots-csv` exports the ranking, `check` says where to start, and the new check
  `shade-number` finds a number nothing has. In code: `documentNumbers`, `readNumbers`, `applyNumbers`, `shadeMarks`.
- **Column lineage in pictures.** `settings.lineage: "show"`, or **View → Show lineage**, draws a dashed line from
  each source column to the one made from it, in the editor, pictures, decks and pages. An export made while a
  column is traced draws that trace. Agents are told how to write it.
- **A picture says what a level leaves out.** Where one line stands for others between the same two boxes, the
  count under the title has "2 more inside", and the check and the render tool name them. `linesLeftOut` and
  `leftOutByLevel` for scripts.
- **Export to BPMN 2.0, SQL and DBML**, and to more of Mermaid's types: `stateDiagram-v2` for a state machine, an
  `erDiagram` that keeps its keys, notes and groups. What Mermaid text has no words for goes in its
  comments, so it reads back as the same boxes, lines and rows; SQL and DBML say what a schema does, and no more.
- **`better-diagrams import` and `better-diagrams export`**, and the tools `import_better_diagram` and
  `export_better_diagram`. New entry `@mosphere/better-diagrams/formats`, with `readDiagrams`, `placeImported` and
  `diagramFormatOf`; `onInsertText` on `WelcomeModal`.

- **Classes show their operations whole.** A UML or SysML box widens to its longest row, up to 460 pixels, and a thin
  rule parts attributes from operations. The box beside it makes room.
- **A SysML requirement shows all of its text**, under its id and risk.
- **Thirty-two more cloud kinds**: load balancers, container services, networks and subnets, event routers, streams,
  workflows, warehouses, sign-in, secrets, DNS and monitoring, for AWS, Azure and Google Cloud alike.
- **Networks and clusters drawn round what runs in them**: `aws-vpc-frame`, `aws-subnet-frame`, `aws-ecs-frame`,
  `aws-eks-frame` and their counterparts. **Open in place** turns the box into the frame and back. Example: `aws-network`.

- **Arrange → Ask the AI…** The panel's model reads the names and says what should stand where; its arrangement is
  shown beside Best fit to pick from. Say what you want of it, or ask for a change. `askForArrangement`,
  `arrangementBrief`, `readArrangement` and `ARRANGE_PROMPT` in the contract. A request for it has the new
  `mode: "arrange"`, and its answer is text: a host whose route parses replies as JSON should pass that one through.
- **Rows, untangled.** `untangle` in the agents' arrange tool and `bd-layout place --rows --untangle` keep what rows put
  over what, and put the boxes side by side in the order that crosses fewest lines; a row that starts with `>` keeps its
  own. `better-diagrams compare` shows it too. `arrangeAsSaid` and `parseArrangement` from code.
- The layout check tells of a line that passes through a group neither of its ends is in (`line-through-group`).

### Changed

- **A large diagram is arranged in the background.** Past about 40 boxes and lines, Arrange, the Layout panel, a paste,
  an import and an AI reply no longer hold the page up while the best arrangement is looked for. A small diagram sorts
  itself out over the canvas meanwhile, and Stop or Esc leaves everything as it was. The work is done in a Web Worker
  that comes with the package; a page with a `Content-Security-Policy` needs `worker-src blob:`, and without it arranges
  as before.
- **Best fit sets out a system of groups in rows.** What comes in stands at the top, what it relies on below, and the
  boxes of each group on the side their lines leave by. Readers who weren't told which was which preferred it 29 times
  in 30. A diagram without groups is arranged as before, and so is one with next to nothing wrong with it.
- **Swimlanes stay even, and their steps in their lane, under every arranging command**, Arrange selection and Polish
  among them, and far fewer of their lines cross: 12 where there were 39, over 27 drawings.
- UML and SysML lines print their multiplicities and keep their diamonds, with no crow's foot over them. Set
  `settings.notation` to `crowsfoot` for crow's feet.
- A box grown for a longer name or a longer row is as wide on the canvas as in the file, as it is typed. The canvas showed it at
  its old size until the file was opened again.
- A box of a cloud's or a method's kind takes its kind's icon when the file names none. `"icon": "none"` keeps it bare.
- The numbers at a line's ends stand 24 pixels in from the box on a curved line too; they stood up to twice as far in. The
  arranger leaves room for them beside the line's own words, and the layout check says when they touch.
- Several lines meeting one wide side stand where each is heading, not bunched at its middle, and clear of the name
  tags under a task. `settings.layout.ends` set to `bundled` keeps them together.
- A Markdown or text file opened or dropped on the editor is read as the diagrams in it, or as a mind map of its
  headings and bullets. It was refused before.
- Clicking a finding shows everything it names, clear of the panel, where it went to the first box alone.
- A chart that names two columns alike, a box on it that leaves a value out, and a topic with two branches are told of
  when a file is read. They were put right without a word.
- `criticalPath` goes by a plan's dates where it has them, and says which (`by`); its `weight` is then days. Give it
  `{ today }` for a fixed day. A plan without dates goes by points as before.
- **`chart`, `chart-point`, `chart-note`, `state-frame`, `mind-topic`, `fish-cause` and `org-person` are built-in kinds
  now.** A kind of your own by one of these names takes on what the built-in one is (a `chart` is a frame with axes):
  give yours another name.
- **Layout scores moved.** Lines are judged as they are drawn, and words that touch are found in more places, so
  `bd-layout lint` can score a drawing that hasn't changed lower, or higher, than 0.10.0 did. Look again at a
  `--min-score` that a build goes by.
- An agent's tools make no new file with a hidden name or in a hidden folder, where programs keep their settings. A
  diagram that is in one already is read and edited as before.
- Frames of a sequence that end on the same row stand a little apart, so such a picture is 8 pixels taller.
- Right-angled lines of a method pack keep a long straight run only at an end that has a marker to show, so they
  turn nearer a box where they end in a plain arrow or in nothing.
- The layout check no longer calls a name cut off for want of room for an icon the box doesn't have.

### Fixed

- **In a PowerPoint deck**, a name or a description with something under it takes the lines there is room for, and is cut
  short there, as it is in a picture; it wrapped over the dates, the rows or the rule above them. All of it is in the shape's alternative text.
  And a line's hollow triangle or diamond stays hollow: it was filled, so inheritance read as a plain arrow, and
  aggregation as composition.
- **A name over rows is one line.** A SysML requirement, or a table, that was set to wrap drew the second line of its name
  across its first row, on the canvas and in every picture.
- **An answer from the AI goes to the file it was asked for in.** One that was still on its way when another file was opened
  went into that one. It is given up, and says so.
- A pasted outline or a SQL script with a long run of blanks in it is read at once; it held the page up.
- A task list's "Not started" and "Selected for Development" are work to do, not work under way, and a status nobody here
  knows is named, as is what was cancelled.
- `numeric(10,2)` no longer goes to Mermaid as `numeric(102)`.
- `better-diagrams` says its `--version`, and stops at a flag it doesn't know; it opened the editor for both. `bd-folder check`
  passes what `bd-folder export` has just written, and `bd-state` stops at a flag it doesn't know.
- A name with a control character in it no longer makes a picture, a BPMN file or an ArchiMate model that opens nowhere,
  and one with a carriage return in it no longer starts a new line of PlantUML or Mermaid text. A column's tag with a
  quote in it is written into Mermaid as its description is.
- **A name that begins with `=` is no formula in a spreadsheet.** Text that begins with `=`, `+`, `-` or `@` has an
  apostrophe before it in every `.csv` (`csvText` included) and in what a table of fields copies, and importing the file
  takes it off again. Plain numbers are as they were.
- A plan's legend in a picture, a deck or a page is as wide as its line of what is ready, blocked and overdue, which
  used to run out of it.
- In an interactive page, going to another level after a search found something shows that level whole again, not
  close up at its corner.
- **Arranging a file writes what the editor would.** The command line and the agents' tools wrote where a line meets the
  middle of a side, which is where it meets it unsaid, and the editor took that out again at the next save.
- A `.json` that can't be read says so when it is dropped or opened, instead of asking first whether to replace the diagram.
- A picture's subtitle counts one line as "1 connection".
- A short curved line to a very wide box no longer runs past its arrowhead and back.
- ⌘S while a box is being named on the canvas saves the name with the rest. The key was swallowed.
- A key pressed the instant after something is added is for what was added. For a moment the editor still held what was picked
  before, so F2 did nothing, and Delete took the other box.
- A double-click on a box near the foot of the canvas no longer lands its second click in the inspector that opens there.
- A line's words are kept off the name beside an event or a gateway, and the layout check finds them there.
- **The legend no longer opens over a box.** It takes a corner with none under it, and where there isn't one the
  diagram is fitted beside it.
- **A line that stands for others says what threatens them too.** A model's open threat could be on a line the
  picture didn't draw.
- **A short dashed line looks dashed.** One between two boxes nearly touching came out solid.
- **In the marketing look, a table's rows were half a row above the lines that meet them**, and a whole row where
  the table opens on a level of its own.
- **Tracing a column in an exported page** drew its lines beside the tables instead of on them.
- **A folder export keeps a document's column lineage and saved analyses.** It dropped both without a word.
- **PowerPoint opens every deck.** One with a line PowerPoint has no connector for, such as a line around a
  corner more than it can bend, was reported as damaged and lost the slide. That line is now a plain shape.
- **Moving a box pushes nothing away from a chart that is drawn closed**, by its own fold or the document's.
- **Keys do nothing on the canvas behind a dialog.** Delete and N still acted behind Ask the AI, the shortcuts and a
  box's list of links.
- What is typed into a threat is taken back by one undo, not one for each letter.
- Grouping one topic of a mind map, a fishbone or an organisation chart frames all of it, where it used to take the
  topic out.
- An event on a step's edge stays on it when a chart beside the step makes room for itself.
- **A paste into a JSON box that has only just opened is kept.** The editor that takes the place of the plain box there took
  the caret away, so the paste went nowhere. And **Insert diagram**, pressed the instant after a paste, takes that paste.
- **SQL and DBML with a line break in a name.** In SQL the words after it ran on past the remark they were in.
- **A Windows path keeps its backslashes in Mermaid and PlantUML**, where `C:\new` was drawn on two lines.
- A file made to hold a reader up (an unclosed document type, thousands of empty lines) is read or refused at once.
- An organisation chart of more than a thousand people is drawn, and one with dotted lines no longer takes seconds.

## 0.10.0 — 2026-12-29

### Added

- **Rows: say how a diagram is arranged in words.** A few lines of box ids, one line to a row, with a section for
  the inside of each group. Sizes, gaps and lines are worked out from them: `sketchLayout`, `parseSketch` and
  `SketchError` in the contract, `bd-layout place --rows`, and `rows` on the agents' arrange tool.
- **`better-diagrams compare <file>`** draws a diagram arranged up to four ways on one sheet, your rows among
  them, and `--pick B` writes the one you want. For agents without a terminal it is the tool
  `compare_better_diagram_layouts`. The Claude Code skill uses it for anything with groups or more than a dozen boxes.
- **`better-diagrams <file> --vscode`** opens the file in the VS Code extension rather than the browser.
- **An offer to arrange**, in one line, when a diagram opens with its names covered by lines or boxes. Nothing
  moves unless you take it, and one Undo takes it back. Close it and it isn't made again for that arrangement.
- **Trust boundary**, a switch on a group in a data flow diagram (`trustBoundary` in the document). Once one
  group is marked, the check for unprotected flows counts only the marked ones.
- The Layout panel says when the names would be too small to read in a window that shows the whole diagram. The
  score is not affected.
- The AI panel's **Model** picker offers Claude Fable 5.2, Opus 5.6 and Sonnet 5.6 too. The default is still
  Opus 5.5: Opus 5.6 can refuse accounts with zero data retention. `ANTHROPIC_MODEL=claude-opus-5-6` makes it yours.

- **UML classes export to Mermaid as a `classDiagram`**, with members, multiplicities and each kind of line.
- **`better-diagrams check` also prints what the editor's Checks find**, and lists it in `--json`. The exit code
  still says only whether the file would survive a save.

### Changed

- **React Flow 13.** The editors now draw with `@xyflow/react` 13, which comes with this package; their props,
  the documents and the exports are as they were, and a large diagram drags, pans and zooms more smoothly.
  Three things to know if you embed them. React Flow's own styles are now in a cascade layer (`xyflow`), so any
  rule of yours on a `.react-flow__*` class that is outside a layer now beats them, where a more specific one
  of theirs used to win; the editor's own rules are outside it, as they were. React Flow 13 is an ES module
  only, so `require("@mosphere/better-diagrams")` in Node takes 22.12 or later, and a test runner that loads
  CommonJS has to transform `@xyflow/react`. And if your app uses React Flow 12 itself, your package manager
  installs both.
- **Best fit picks the more compact of two arrangements that measure alike**, when the first would be too small to
  read. `arrangeBest`, which agents and `bd-layout best` use, now considers everything the editor's Best fit does.
- **A composition's and an aggregation's diamond is drawn at the whole**, as UML has it, and no longer at the part.
  It shows on a data model set to UML numbers. A document saved with it at the part is put right as it opens. If
  you read `RELATION_KINDS`, the glyph is now `endHead`.
- Tables and classes widen to show their whole name, up to 320px, as other boxes do. The boxes beside one move
  over when a document with a cut-off name is next opened.
- Checks no longer calls these faults: a way back in a process, a state machine or numbered lines; a box with no
  lines in a picture that has none, when it is inside another; a table joined only by lineage; an external system
  with no owning team; a metric.
- The Boundary map's **Focus** is called **Compact**. Documents that chose it are unchanged.
- The first double-click that opens an empty box says how to rename one instead (`F2`).
- `"status": "active"` is kept when a file says it. It still draws as no status, and compares as equal to none.

### Fixed

- **Every AI request failed with version 1 of `@anthropic-ai/sdk` when `ANTHROPIC_API_KEY` and
  `ANTHROPIC_AUTH_TOKEN` were both set.** The route passed both, and that version takes one. It passes the key
  now, and the token when there is no key. A key still goes to a gateway on `ANTHROPIC_BASE_URL` as `X-Api-Key`
  with either version.
- **Exported pictures cut off a line that swung out past the outermost box.** The page now holds every line and
  its words.
- A wrapped box is exported as the canvas draws it in the plain look: the icon beside the name instead of over the
  first words of the description. A single word too long for its box breaks, there and when the box is measured,
  so a box that holds one grows taller when it is next opened.
- An exported name that just fits is no longer shortened to make room for a "…" it doesn't need.
- **A file edited by another program in the moment after it was linked or made** ("New file on disk…") now reloads
  in the editor. The file watcher took that edit for how the file had always been, and said nothing.
- A box added while the canvas has no size (an editor in a tab that is put away) and a fit is being animated no
  longer lands at 0, 0, on top of the one before it.
- **A pool with no lanes, beside one that has them,** was left where it was, under the other or far off. Every way
  of arranging now sets it out in the stack, with its steps in order, and an empty one is drawn as long as the rest.
- **Rows on a diagram with swimlanes** pulled the lanes apart. A pool now moves whole, and its rows say the order
  of its lanes.
- **Sequence frames that start at the same message** (a loop round an alternative) wrote their words over each
  other. Each has a line of its own now, and so has a branch that opens with a frame. The picture no longer cuts
  off the outermost frame.
- **A line from a method pack that was given a colour or a style lost its arrowheads and marks.** It keeps what
  it was given and takes the rest from its kind. «extend» and «include» stay when the line has words of its own.
- An end event with an icon shows the icon, not the dot over it. A wrapped input or output is centred like the
  steps round it.
- **Mermaid:** an entity whose name has a space or a symbol exports; a line with no arrow, or one at both ends,
  exports so; a numbered line keeps its number.
- The user a Wardley map is drawn from is no longer nearly invisible on a light background.
- The README said you could import DBML and Prisma. It is SQL scripts and dbt projects.

## 0.9.0 — 2026-12-27

### Added

- **A Claude Code skill.** `/plugin marketplace add Erik-Koning/BetterDiagrams`, then
  `/plugin install better-diagrams@better-diagrams`. Claude reads the format, writes the diagram as a file in
  your repo, checks it, looks at it, and opens it in your browser for you to change. The README's new section,
  *With Claude, or another agent*, says which way in fits which app.
- **`better-diagrams render <file>`** draws a diagram to a PNG or an SVG as the editor does, one level of it
  (`--level`), light or dark (`--theme`), in either look (`--look`). A PNG takes a Chromium browser on the
  machine, or `@resvg/resvg-js`, now an optional peer dependency.
- **`better-diagrams mcp <folder>`**, a Model Context Protocol server for apps where an agent has no terminal:
  the tools the VS Code extension gives its chat, and three to read, write and look at a diagram. It reaches
  only that folder, opens no port, never writes over a change it hasn't read, and has the agent ask before it
  rearranges a diagram a person has arranged. It speaks the 2026-07-28 protocol and the ones back to 2024-11-05.
- `better-diagrams prompt --out <format.md>` writes the format to a file, for an agent whose shell cuts long
  output short.
- **`bd-layout add <file>`** places the boxes with no position, each beside what it's wired to, and leaves the
  rest where it is.
- `onEdit` in `DiskStoreOptions`: told the path of a file once a person's change in the editor is saved to it.
- **Diagramming methods.** Fourteen packs of kinds, line kinds and prompt sections: IDEF0, data flow
  (with STRIDE threat models), ArchiMate 3.2 and 4, UML structure, SysML, strategic domain-driven design,
  event storming, Wardley maps, Team Topologies, AI agent architecture, assurance cases (GSN), fault and
  attack trees, causal loops, and opportunity solution trees. The node picker, the relationship picker, the
  copy dialogs and the AI panel offer them where they fit; nothing changes in a document that uses none.
  The README lists every method the package supports. `METHODS`, `METHOD_PACKS`, `referencedMethods`,
  `methodsNamedIn`, `buildMethodPromptSections`, and `methods` in `PromptScopeOptions`.
- **Hotspots: what to work on first.** A third view of a level, on the toolbar: every element ranked by a
  number (incidents, complexity, cost, story points, anything in `data`) and by how much relies on it, the
  two side by side, with the answer in a sentence. Numbers are typed straight into it, and it works with none.
  `view="hotspots"`, `controls.hotspots`; `hotspotView`, `hotspotHeadline`, `hotspotCsv`, `hotspotValue`,
  `setHotspotValue`, `addHotspotNumber` in the contract. The system prompt says where such numbers go.
- **IDEF0 drawn by its own rules.** Functions on the diagonal, numbered from their order (`methodNumbers`),
  with inputs, controls, outputs and mechanisms each on their own side, in Tidy and inside an opened box.
  Moving an arrow's end to another side makes it what that side means (`sidesMeant`), and reversing a line
  of any method turns its meaning round with it (`relationTurned`).
- **A side above an opened box**: `outside: "top"`, and `"top"` in a level's `sides`. The editor offers it
  inside an IDEF0 function, and where something already stands there.
- Eight silhouettes (`ellipse`, `store`, `folder`, `cube`, `octagon`, `note`, `gate-and`, `gate-or`) and a
  `circle-filled` line end, on the canvas and in every export, PowerPoint included.
- Checks for what a method is firm on: `idef0-arrows`, `idef0-box-count`, `dfd-flow`,
  `dfd-process-balance`, `dfd-boundary`, `gsn-unsupported`, `ft-gate-causes` (`methodLintRules`).
- A relationship kind can also give a line its direction, badges, sides and `«keyword»`.
- Fifteen examples in `templates/examples/methods`.
- **Fixed: an event, a gateway or an actor couldn't be named in place** (its field was never shown), and
  inside a box the names round it could stand on their own lines.
- **Fixed: changing a line's relationship kind left the last kind's heads and labels on it**
  (`relationChange`), and a long relationship name in an exported legend ran over its count.
- **Editing a sequence on the canvas.** Drag across from one lifeline to another to draw a
  message, put in at the moment pressed; down the lifeline still makes an activation bar, and an
  activation bar takes the same two gestures (across draws a message from it, along moves it). A
  picked message has a grip at each end: dragged onto another lifeline, that end is re-pointed
  there. Double-click a participant, a message's label, a frame's head or a note to type in place,
  or press `Enter`/`F2` on the picked one; a new participant, message, note or frame opens that way,
  so what is typed next names it. `⌥↑`/`⌥↓` move the picked messages a row, `⌥←`/`⌥→` a column, and
  `↑`/`↓` step from message to message.
- **A right-click menu in the sequence editor**, as the architecture editor has: on the canvas, a
  participant, message or note *here*; on a message, its style, reverse, insert below, a note beside
  it and a frame (loop, alt, opt, par, break) around it; on a participant, a self-message, a note and
  moving the column; on a note, its side; on a frame, its kind. With several messages picked, it acts on all of them
  and says how many. `controls.contextMenu` switches it off.

- **The inside of a box is a context map you can fill in.** A **+** on the left, right and foot of the
  frame adds a source, an API or a technology: something new, on that level alone (`outside` on the
  node) with its arrow drawn or without one, or something already in the diagram, chosen by clicking
  it on the level above, or several with `⇧` held. `⇧Enter` in a name adds the next one, a pasted
  list adds one for each line, and a copy keeps its side and its arrow. The frame is the box: select it by its name or edge, rename it, edit
  it in the inspector and draw lines to and from it. It resizes while you drag what is inside, and what
  stands round it makes way. A line crossing it that stands for one line is edited as that line.
- **`authorize` on the AI route**: `createFetchHandler(route, { authorize })` and
  `serveAiRequest(route, req, res, { authorize })` ask it before reading a request, and answer 401 unless
  it says `true`. Without one the route answers anyone who can reach it, on the server's key, and now says
  so in the log, once, in production; `authorize: false` says something in front already checks.
- **`bd-state fix` keeps kinds and icons it doesn't know**, and lists them (`kept` in its `--json`). It turned
  a box of your own kind into a plain service, in the file. `bd-layout` keeps the icons too. `ownVocabulary`
  finds a document's own kinds and icons, and gives the options that keep them, for a tool that writes one back.
- **Fixed: the app the `better-diagrams` command opens dropped the icons of its own kinds**, and the folded
  state and outline of a `region`, from a file as it read it, and warned that saving would lose them.
- **`validateSequenceReport`** lists what validation dropped or changed in a sequence, as
  `validateTemplateReport` does for an architecture diagram, and `parseLlmSequenceReport` returns the same
  as `issues`. A message to a participant that isn't there, or a kind outside the vocabulary, was
  repaired with nothing said.
- **`better-diagrams prompt` and `better-diagrams check`**, for agents and CI jobs that have no editor: the
  format to write, for an architecture diagram, a task flow or a sequence, with `--clouds` and `--methods`;
  and what the editor would drop or change in a file, exiting 1 when there is anything. A folder called
  `prompt` or `check` opens as `./check` now. `buildDiagramPrompt` is the same prompt from code, without React.
- **The AI panel says what a reply asked for that isn't drawn**: "1 line left out: there's no box
  "paymnts" for it to join", and a box whose kind became a service. The model is told with the next
  message, so "fix that" works, and the panel stays open on a generated diagram that lost something. In the
  sequence editor too.
- **Three ways to see the inside of a box**, now called its **boundary map**: **View → Boundary map**.
  *Map* is what it was. *Focus* draws what is round the frame as icons and names close to it, with what
  each line says under the name, and gives the room to what is inside. *Summary* lists each side on one
  card with one arrow, and shows a neighbour's own lines, or a box's, when you point at it. Stored as
  `settings.boundaryView` (`"focus"`, `"summary"`), so every level and every export has it;
  `BOUNDARY_VIEWS`, `BoundaryView`, and `boundaryView` on `scopedView`'s options.
- **A boundary map can be inferred from the level above.** **View → Boundary map → Infer from the level
  above**, `settings.inferBoundary: true`, puts round a box everything it is joined to on the level
  above. It is off unless a document says so (see *Changed*). With it off, a chip beside the level's name
  says how many are not shown and brings them in one at a time or all at once, and an empty box offers
  the same. `showOnLevel` and `levelAbsentees` do it from code; `meta.views[id].shown` keeps it.
- **The web page and PowerPoint have a box's boundary map too**, though nothing is inside it: every box
  that something is joined to where the document infers, and otherwise those a map was made for. On the
  page it wears a `⊞`, which opens it, as a double-click and *Open* on the right-click menu do; a click
  still says what the box is. In PowerPoint a click on the box goes to its slide, and the title slide
  counts the maps apart. A document with neither exports as it did. `boundaryMapIds`.
- **Hide on this level**, in the inspector and on the right-click menu: a neighbour is taken off one
  box's level and stays on every other, lines and all.
- **An arrow can go on to a part of the box it is drawn to.** `edge.sourcePart` and `edge.targetPart`: on
  the level above it is the arrow between the two boxes, with its words and its route, and inside the box
  it goes to the part. Pointing one of the level above's arrows at a part, on the box's own level, sets
  it, so refining a diagram further in doesn't change it further out. Its inspector says where it goes on
  to. Paths, impact, neighbourhoods and the hierarchy view follow it all the way.
- **Lines that run straight out of a group.** `through: true` on `edge.start` or `edge.end` runs the
  line on from that side, behind the boxes in its way, to the border of the group, and turns it there:
  down, left, right or up, in every routing and every export, with no waypoints. Right-click a line, or
  use its start and end menus. The inside of a box and the context map draw their lines this way. A host
  that draws its own lines passes `drawnFrames` to `lineEndSlots`.
- `addOutside`, `addAlike`, `connectOnLevel`, `setLevelSide`, `showOnLevelAbove`, `leaveLevel`, `canJoinLevel` and
  `levelSides`, the same edits as functions; `LEVEL_SIDES`, `LEVEL_SIDE_KIND`; `meta.views[id].sides`. The
  system prompt tells a model about `outside`.
- `into` on `pasteFragment` and `duplicateWithConnections`: the box whose own level the copies land on.

- **Badges: a word in a shape at a line's end.** `edge.startBadge` and `edge.endBadge` put a squircle,
  circle, oval, square, rectangle or triangle, outlined or solid, where the line meets its box, with
  a short word in it or none. The line's inspector has them for each end, every picture, page and
  PowerPoint export draws them, and `settings.legend.badges` says in the key what each means.
- **A line's words can stay at one of its ends**: `edge.labelAlign`, `"start"` or `"end"`, and *Label
  position* in the inspector.
- **Context map, an arrange mode**: one box in the middle, its sources on the left, the interfaces it
  serves on the right, the technology it stands on below. `settings.arrange: "context-map"`, with
  `settings.contextMap.hub` for the box in the middle; **Arrange → Context map**;
  `bd-layout place --mode context-map --hub <id>`; `contextMapLayout` and `contextMapHub`. The system
  prompt tells a model when to use it. `templates/examples/context-map.json` is one.
- **Several things on a box's level change sides together**, in the inspector, as one undo step; and
  several neighbours picked together have an inspector, to move them, hide them here or disconnect them.
- **A sequence note can stretch over two participants**: *Stretch the note to* in its inspector, or drag
  one that already does. The format always had `across`; it was never drawn.
- The prompt tells a model about `settings.inferBoundary`, and a sequence's about a note's `across`.
- `endBadgeSize`, `validateEndBadge`, `END_BADGE_SHAPES`, `END_BADGE_FILLS`, `MAX_END_BADGE_TEXT` and
  `LABEL_ALIGNS`, for a host that draws or checks badges itself.

- **`parseLlmTemplateReport` says what a reply lost.** `issues` lists what validation dropped or
  changed in it — a line to a box that isn't there, a key or a kind it doesn't know — as
  `validateTemplateReport` does. Before, a registry's own kind parsed without `knownKinds` became a
  `service` with nothing said.
- `keepUnplaced(template, raw)`, for writing a repaired document back to its file: a box the file
  gave no position is left without one. `parseLlmJsonReport`, the JSON half of the reply parsers.

### Changed

- **Double-clicking a box opens it, empty or not.** An empty one was renamed before; that is `F2`,
  `Enter` or the right-click menu. Events, gateways and notes are still named by it, and a viewer
  opens only what has something in it or round it.
- **A box's level shows what is joined only to the box when it is told to.** It always did before. What
  has a line to something inside is still there, and so is whatever was placed by hand. For the rest,
  turn on **Infer from the level above** in the document (`settings.inferBoundary: true`), or bring in
  the ones you want. The examples that show it have it on.
- **The level above draws one arrow where it has one.** Detail drawn to the parts of a box is no longer
  drawn beside the box's own arrow for the same pair, the same way round. Several that stand for none
  of its own are one arrow, which keeps their words when they all say the same.
- A box added inside another opens ready to be named, in the nearest free place. Several added in a row
  no longer land on top of each other, there or on the top level.
- An arrow on the level above that stands for one line further in is edited, reversed and deleted there
  as that line. One that stands for several says which boxes they go to.
- **A level is laid out by what things are to its box**: sources left, interfaces right, and databases,
  queues and other technology below, where they stood on the right before. Exports follow. What was
  placed by hand stays where it was put, unless the frame has grown over it.
- On a box's own level, two lines between things that are both on it are drawn as two, not merged.
- **What stands round a box looks as it does where it lives**: its own colours, and what the style rules
  say of it, in the editor and in every export, whose key counts it. It was drawn plain before.
- **The web app's Settings is a sheet down the side of the window**, as tall as the window and scrolling
  inside itself. As a dropdown it was as long as its list of templates, and ran off the bottom of the
  screen. A view setting shows on the diagram beside it as it is ticked; `Esc`, ✕ or a press outside it
  closes it.
- **Select all, on a box's own level, takes what is the level's own** and leaves its neighbours, so `⌘A` and
  `Delete` clears out a box and leaves it joined on the level above.
- Deleting a ghost takes away the lines that bring it onto the level; it was refused before. The host's
  `onSelectionChange` gets the box's id when its frame is selected.
- **Lines sharing a side are spaced by what they carry.** Where one has a badge, or words kept at
  that end, the gap beside it is as tall as they are. Lines with neither are bundled as before.
- A new note goes beside the picked message (by its receiver) or on the last row, not over the head
  of the flow; the note inspector edits several lines and which participant the note is beside.
- The activation inspector names the participant by its label, not its id.
- **The hierarchy view always draws a line to a group.** A line whose end is a group itself was
  treated like any other: left out when it had no clear run, and otherwise often drawn from the
  frame its source is in, merged with that frame's other lines. It now starts at the element it
  belongs to, in a lane kept for it out of the frame, or goes round what is in between with
  right-angled turns — in both readings, on drilled levels, and in the HTML and PowerPoint
  exports. A group something points at no longer wraps into a run's lower rows, which have no
  arrows of their own. `HierarchyLink.points` of a `spine` can now have more than two points.

### Fixed

- **Sequence notes no longer cover the messages.** A note stays beside its message where nothing is written
  there, and otherwise hangs below it, and the rows after it move down to make room; notes on one
  message stack, and a frame closes under the notes of its last row. On the canvas and in every export.
  Moving a note sideways keeps it on its row.
- **A save can't land on an outside edit the app hasn't heard of.** Live files on disk: the store's reads
  answer with an `ETag`, and a save that sends it back as `If-Match` is refused (412) when another
  program has changed the file since. The app then reads the file again, as it does when the news comes
  in time. On a busy machine the news could come after the save, and the outside edit was lost.
- **Fit shows the whole of a sequence**, and one opens that way. It counted boxes, not messages, so a
  sequence without activation bars opened on its headers.
- **Open file… takes either kind of diagram.** A sequence opened from the architecture editor, or the
  other way round, goes to the host as a new file, where it said that `nodes` was missing.
- A `⇧`- or `⌘`-click that misses, on the sequence editor's bare canvas, keeps what is picked.
- **A box's level leaves out what the provider selection hides**, as the level above does: a neighbour, a
  part or a line that belongs to another provider was drawn there all the same. `includeHidden`, on
  `scopedView`'s options, asks for it. Something so hidden, and deleted on a level that did show it, came
  back.
- In the web page, a double-click on a box that one click opens went in two levels.
- A tag filter finds what stands round a box by its tags, and a table by its rows'. It dimmed them all.
- An arrow drawn between two neighbours says where it shows, which is not on that level.
- The chat, asked for a change inside a box, no longer counts the lines in there as changes "outside
  this level". A diagram it draws from nothing keeps `boundaryView` and `inferBoundary` when it was
  switched on beforehand.
- `no-orphans` counts a part that a line goes on to (`sourcePart`, `targetPart`) as connected, and
  `validateTemplateReport` reports an `inferBoundary` that is neither `true` nor `false`.
- The lines of a level are read out by the names of what they join, not by ids.
- **Ungrouping on a box's level no longer deletes what was in the group.** What it held is freed in its
  place, with its lines and its insides.
- **Adding a zone while inside a box no longer deletes the document's zones.** Zones belong to the top
  level, and it says so.
- `⌥`-dragging a copy on a box's level leaves the copy there. A copied box opens as the one it was
  copied from does, and a pasted line keeps its route in step with its boxes.
- Deleting something inside a box says when that unjoins the box from a neighbour, there or above.
- *Edges on hover*: the words of a line that isn't showing took clicks meant for what was under them.
- The right-click menu's longer hints ran off its edge.
- **The checks understand a box's own level.** They took its frame for a group lying over its own
  contents, so every opened box had findings that weren't so, and they missed the lines to what stands
  beside it.
- **PowerPoint gets a straight line as a straight connector** when the line was made of two pieces, a
  straight run and a curve that doesn't bend. It was a shape of no width.
- **Moving something beside a box no longer freezes the line it had.** The corners the layout had
  worked out were written to the document as though drawn by hand, and dragging it far to one side
  could turn a database into a source.
- **A copy made inside a box stays inside it.** `⌘D` there put the copy on the top level, out of sight,
  and a paste landed as far off as the box itself was from the corner.
- **A box without a position no longer moves the ones that have one.** Validation stood it at `0,0`
  and made room there for its whole name or its rows, pushing the placed boxes along, and took it for
  another drawing of a box that really was at `0,0`. It still grows; nothing moves for it.
- **`bd-state fix` leaves a box without a position without one.** It wrote `0,0`, so the next
  arrangement took the box for part of the picture and moved others round it. It also lists what it
  dropped from a file whose JSON it healed, says when that file had been cut off, and answers a
  sequence diagram with a message, not a stack trace.
- **`bd-layout fix` places a box without a position before it polishes**, beside what it is wired to,
  as the VS Code tool does. It took the box for one at `0,0` and moved others out of its way. The
  polish may still even out the gaps in a row.
- **A frame no longer swallows every press inside it.** React Flow made the whole box a target, so
  a lifeline inside a loop or alt could not start a bar and the canvas there had no right-click.
  Only the frame's border, tab, guard and dividers take the pointer now.
- **Several messages can be picked in the sequence editor.** `⇧`+click adds one and `⌘`/Ctrl+click adds
  one or takes it out; either left a single message picked.
- An activation bar dragged across its lifeline moved instead of starting a message, and the click
  that ends a drag on a lifeline picked the column in place of what the drag had made.
- **The arrow keys no longer slide a sequence's header or note out of place.** On whatever had just
  been clicked, React Flow's own keys moved it a few pixels a press and saved nothing. The arrows are
  the editor's now; `Enter` or `Space` still picks what `Tab` reached, and `Esc` lets it go.
- A participant or message added past the edge of the canvas stayed out of view. The canvas pans to it.

## 0.8.0 — 2026-12-20

### Added

- **The legend can be hidden: View → Legend.** A check in the View menu puts the corner legend
  away and brings it back, for an editor and a reader alike. It is offered while the canvas has
  a legend to hide, and while it is hidden, so there is always a way back; turning **Symbol key**
  on brings a hidden legend back with it. Only the screen: the document is not touched and a
  picture exported keeps its legend. A host holds it with `legendShown`, `defaultLegendShown`
  and `onLegendShownChange`, or `getLegendShown()` / `setLegendShown()` on the `ref`;
  `legend={false}` still means no legend at all, and no check for one.

- **Type a hierarchy as an outline.** In the hierarchy view, naming a box just added and pressing
  `Enter` brings up the next box beside it — dashed, its name field open, not in the document
  until it is named. `Tab` takes it a level in, `⇧Tab` out, `Esc` stops without making anything.
  With a box picked, `Tab` and `⇧Tab` move it a level in or out. Pasted text becomes a branch:
  an indented or bulleted list (Markdown bullets, numbers, checkboxes, headings) is a box per
  line, under the picked box. In code: `parseOutline` and `addOutline`.

- **More building in the hierarchy.** `⇧`/`⌘` with a press picks several boxes — grouped or
  deleted together from the inspector, and dragged together under a box or along their row. A
  line that stands for several connections can be picked (and deleted) too. `⌘C`/`⌘V` there is
  the editor's own clipboard, shared with the diagram. Moving a box under another moves it on
  the canvas as well, beside its new parent's other children, and the line keeps its label. The
  arrow keys scroll to keep the box they walk to in sight. A toast for an edit that can be taken
  back has an **Undo** button. The building edits are public from the contract entry:
  `addSibling`, `moveUnder`, `reorderSiblings`, `connectBoxes`, `groupBoxes`, `parseOutline`,
  `addOutline`. `HierarchyCanvas` takes `selectedIds`, `onNameKey`, `nextBox`/`onNext`, and
  `onSelect`/`onReorder` say whether a press extended the pick and which box was dragged.

- **PowerPoint (.pptx) export.** A built-in exporter writes a deck of native, editable shapes: a
  slide per level with links between them, boxes as PowerPoint's own shapes holding their text,
  lines as connectors glued to their boxes (they follow a box that is moved), groups as real
  groups and icons as vector shapes, dressed like the picture exports. Hand-written OOXML in its
  own folder (`src/pptx`), no new dependency, loaded only when a deck is exported (the main
  bundle grows by about 1 KB); headless as `@mosphere/better-diagrams/pptx`
  (`renderTemplateToPptx`). The deck opens on a title slide with a linked contents list
  (`titleSlide: false` leaves it out) and carries speaker notes from the level's and the boxes'
  descriptions. **PowerPoint, as a hierarchy (.pptx)** (`pptx-hierarchy`, or `view: "hierarchy"`)
  exports the hierarchy view's levels and folds as slides of cells and glued elbow connectors.
  Sequence diagrams export to PowerPoint too (`renderSequenceToPptx`, and in the sequence
  editor's Export menu).

- **Build straight in the hierarchy view: a box beside a box.** Each box has a box-and-plus on
  its left and right sides that adds a sibling: a box led into by whatever leads into it, so the
  box above the two widens to span them both — its width split between them. On the canvas the
  new box goes across the flow from the box, level with it and one gap off its side: into free
  room where there is some, else the boxes past it move along (frames grow, rows stay lined up),
  so it lands next to the box in the hierarchy rather than past its other siblings. While the
  handle is pointed at, a dashed outline (or a bar in the gap, where a neighbour stands) shows
  where it will go, and the box it will hang from is lit. Beside a top box is another top box.
- **Handles on hover.** A box's handles — above, below and beside — come up while the pointer is
  on it, not only once it is picked, and stay up while the pointer crosses to one. With a box
  picked, `⌥↑`, `⌥↓`, `⌥←` and `⌥→` add above, below and beside from the keyboard.
- **Build a diagram from nothing in the hierarchy.** An empty level draws its first box ready to
  press, put in the document only once pressed; **Start inside** gives a box a level of its own,
  empty and ready the same way. A box made there that nothing connects yet stays drawn.
- **Drag to hang, reorder and connect.** A box dropped on the middle of another hangs under it
  (its lines in are replaced by one from the new parent; its branch comes with it), dropped
  along its row it takes another place among its siblings, and an above or below handle
  dropped on a box wires the two. A ghost beside the pointer says what letting go will do.
- **Delete, copy, paste, duplicate and the arrows in the hierarchy.** `Delete` removes the
  picked box or line (a press on a line picks it), `⌘D` duplicates the box beside it, `⌘C` /
  `⌘V` makes it again under another box, and the arrow keys walk up, down and along the rows.
  Only what the view draws is deleted.
- **A small inspector in the hierarchy.** A picked box's name, kind, status, icon, description
  and colour, with Start inside, Duplicate and Delete; **More** for every setting plus Add a user
  and Group the row, held from box to box until **Less**.
- `HierarchyCanvas` takes `canAdd(id, place)`, `onAddFirst`, `onConnect`, `onMoveUnder`,
  `onReorder`, `selectedEdgeIds` and `onSelectLine`; `HierarchyAddPlace` is `"above"`, `"below"`,
  `"left"` or `"right"`. `hierarchyView` takes `keep` and `openEmpty`.
- **`placeAdded(doc, ids)`: boxes added to a laid-out diagram, placed without laying it out
  again.** Each goes where the editor's quick-add would put a box beside the one it's wired to,
  a chain of new boxes runs out one after another, and a box wired to nothing in place is
  stacked below what its frame holds. Nothing else moves but what a grown frame pushes along.
  For an agent or script adding to an arrangement a person made; the VS Code extension's
  arrange tool uses it.

### Changed

- **Shift-click takes in a run.** On an element of the kind last clicked (a line, box, frame,
  note or region) it adds every one of that kind that the straight line from the last click to
  this one crosses, and carries the run on from there. On an element of another kind it adds
  that element alone, and the next run starts from it; a ⌘/Ctrl-click starts a new run too, of
  whatever it hits. Shift-click no longer takes an element out of the selection: ⌘/Ctrl-click
  does that. Under the Cursor tool, a Shift-click whose pointer drifts up to 4px is still a
  click; it used to start a rubber band that replaced the selection, and a Shift-press on a
  box no longer drops it.
- **A click may wobble.** A press that moves up to 4px before it lets go is a click, on a box
  and on bare canvas alike: it picks what it is on, where it used to count as a drag that went
  nowhere and pick nothing. A box starts to move once the pointer has gone further than that.
- The above and below arrows in the hierarchy stand just off the middle of the box, beside the
  line that runs into it rather than on its arrowhead.

### Fixed

- **A Shift- or ⌘/Ctrl-click on bare canvas changes nothing.** Under the Select and Pan tools
  it emptied the selection. Under the Cursor tool the boxes stayed lit while the editor held
  nothing selected, so the inspector closed and the next Shift-click could take a selected
  element out. It lifted the row marks of a followed reference too; those stay now, and only
  an open menu closes.

## 0.7.0 — 2026-12-17

### Added

- **The legend folds, a section at a time.** A click on a section's title (the key's
  **Elements** or **Lines**, **Plan**, **People**, **Styles** and the rest) folds it down to that
  title, and another opens it. Editors and readers can both fold, and the document isn't
  changed. A filter that is on stays in view in a folded section. Hosts hold it with
  `legendFolded`, `defaultLegendFolded` and `onLegendFoldedChange`, or `getLegendFolded()` /
  `setLegendFolded()` on the `ref`. `LEGEND_SECTIONS` names the sections, and `legendSections`
  keeps the ones a list names that the legend has. Exporters are told what is folded
  (`legendFolded` in their context). The interactive HTML page opens folded the same way, and
  its docked legend folds on a click or Enter on a title, every level's at once, its box
  shrinking to fit (`legendFolded` on `buildTimelineHtml` and `buildMultiViewHtml`). Picture
  exports keep every row.
- **The host's light or dark: `colorScheme`.** `"light"` or `"dark"` is the whole look for that
  scheme — `LIGHT_THEME` or `DARK_THEME`, image exports included — with `theme` laid over it, so
  a host passes its own mode and nothing else. `"system"` follows the operating system's
  setting, live; the editor never reads that setting otherwise. Absent, nothing changes. Both
  editors take it. `resolveTheme`, `useColorScheme` and `useResolvedTheme` are the same logic for
  a host's own surfaces.
- **A theme per scheme, and a theme from JSON.** `theme` takes `{ light, dark }` as well as one
  theme, each half laid over its scheme's preset (the three colour records merge per entry:
  `mergeThemes`). `parseTheme` reads a theme, or a pair, from JSON text or an object: only theme
  tokens are kept, each only when its value is what the token takes, and what was left out is
  listed. `themeJsonSchema()` describes the same for a settings file; `THEME_TOKENS` lists the
  tokens.
- **Theme tokens for the controls**: `buttonBg`, `buttonText`, `buttonBorder` (a button at rest;
  absent, the ghost it was), `controlRadius` and `controlHeight`.
- **`controls`: which of the editor's own controls a host shows.** `false` for none, or each by
  name, on unless it says `false`: `toolbar`, `brand`, `ai`, `tools`, `insert`, `arrange`, `view`,
  `paths`, `analyses`, `scenario`, `history`, `checks`, `search`, `zoom`, `export`, `import`,
  `timeline`, `compare`, `save`, `inspector`, `contextMenu`, `canvasControls`, `hints`. A hidden
  control's action stays on the keyboard and the `ref`, except where hiding it means the
  capability: `export: false` also switches off `⇧⌘E`, `import: false` also refuses a dropped
  file and doesn't open the welcome modal, `ai: false` never opens the AI panel, `search: false`
  leaves `⌘K` to the page, `contextMenu: false` leaves a right-click on a box, a line or a table's
  row to the browser (on the empty canvas a right-drag still pans), and
  `hints: false` leaves `?` to the page (View ▸ Keyboard shortcuts still opens the sheet).
  `export: false` is no files at all: the CSV and Markdown downloads of the fields grid and the
  analysis panels go too (a grid can still be copied).
  Both editors take it. `STUDIO_CONTROLS` and `resolveControls` are exported.
- **The toolbar's actions on the `ref`**, of both editors: `exportAs(format, { download? })`
  (the file handed back instead of downloaded, when asked), `importFile(file)` and `save()`,
  which resolves `true` once `onSave` has taken the document — for a host with its own buttons.
  Each acts on the document as it stands, an `update()` made just before included.
- **Actors and icons: what is not a box.** Two kinds, `actor` (someone who uses the system) and
  `icon` (a device, a building, anything else), draw as their icon alone — no card — at the size
  of the node's box, with the name beside it. The inspector has S, M, L and XL for the size and
  a corner drag scales it, keeping its proportions. Both are on the Insert menu, in the system prompt and in every
  export; an actor is a `Person` in C4-PlantUML and an actor in a derived sequence diagram, and
  an icon a plain `rectangle`. Auto-layout leaves room for a name wider than its icon, or stood
  beside or over it (`captionReach`), a picture export grows to hold a name on an outer side,
  and icons resized together or inside a resized zone keep their proportions.
- **`captionSide`** (`"bottom"` | `"top"` | `"right"` | `"left"`) on a node: the side a glyph's
  name stands on — an actor's, an icon's, an event's, a gateway's — kept whatever the lines do.
  Absent, the name goes under the mark or on the first side no line uses, as before.
- **Forty-four more icons**, for what stands on a diagram without being a box: people (`actor`,
  `admin`, `headset`, `developer`, `guest`, `badge`), places (`building`, `bank`, `factory`,
  `store`, `hospital`, `school`, `home`, `warehouse`), devices (`laptop`, `desktop`, `tablet`,
  `watch`, `printer`, `camera`, `microphone`, `router`, `sensor`, `disk`), things that move
  (`truck`, `car`, `plane`, `ship`), the network (`wifi`, `antenna`, `satellite`, `firewall`,
  `plug`) and everyday things (`chat`, `phone`, `coin`, `wrench`, `bug`, `lightbulb`, `tag`,
  `flag`, `star`, `receipt`, `briefcase`). Each has search words, so the picker finds `truck`
  for "delivery".
- **Six more icons for software**: `brain`, `braces` (an API, a schema), `function` (a
  serverless one), `webhook`, `puzzle` (a plugin, an integration) and `workflow`.
- **A host's own icon as a whole SVG.** `registry.icons` takes an SVG string as well as path
  data, for a logo or a mark with its own colours. It is checked (`svgIconDataUrl`: well-formed
  SVG up to 64 kB, parsed strictly and rebuilt from what a picture is made of, so nothing that
  could run or fetch is left in it) and only ever shown as a picture, on the canvas and in
  every export; `iconArt` looks an icon up either way, and `loadIconImages` loads
  the pictures a canvas export needs (the PNG and PDF exporters call it).
- **The key to the notation: `settings.legend`.** `symbols: "show"` (View → Symbol key) leads
  the legend with every kind of element on the canvas — its own shape, colour and icon — and
  what the lines' styles and colours mean, on screen and in every picture export.
  `lineStyles` and `lineColors` hold what a style or colour means in this document, typed into
  its row of the key; the rest is derived from what is drawn. `legend="symbols"` shows it
  whatever the document says. While the key is shown, fitting the view leaves the legend's
  side of the canvas free. The HTML page carries the key a host or a viewer turned on, as the picture
  exports already did: an exporter of the whole document that draws it says `dressed: true`. `symbolKey`, `setLegendSymbols` and `setLegendMeaning` are exported.
- **Which C4 level a canvas is: `meta.level`.** `"context"`, `"container"`, `"component"` or
  `"code"` names what the top canvas shows, and each drill counts on from it (View → Top
  level). A `system` kind is a whole software system as one box. A document that states its
  level is checked against it (`c4-level` in Checks: an application or a data store on a
  context canvas) and exported to C4-PlantUML as the diagram on screen, a drilled level
  included. `topLevel`, `levelAt`, `levelLabelAt`, `drillDepth` and `setTopLevel` are exported.
- `example/embed.html`: the editor inside a host page, in one file.
- **The hierarchy view: a level as what goes through what.** **Hierarchy** on the toolbar draws
  the level the canvas shows as an org chart: each element a quiet rounded area as wide as
  everything that can only be reached through it, a faint arrow down to what is under it, what
  branches share on a shelf under exactly those branches, groups as frames, and the people who
  use the system beside it. Derived from the document as it is — nothing is authored for it,
  the system prompt is unchanged, and switching views edits nothing. An arrow is drawn only
  where it has a clear run. By default the view keeps what shapes the hierarchy and says what
  it left out; **Show all** leaves nothing out. A level past 36 cells folds its groups shut, then
  folds what sits under a cell into it (`▾ n`), a step away on the same breadcrumbs. For a
  host: `view` / `defaultView` / `onViewChange` and `hierarchyShowAll` /
  `defaultHierarchyShowAll` / `onHierarchyShowAllChange` on the component, `hierarchyMaxCells`
  for where folding starts, `getView()` / `setView()` and `getHierarchyShowAll()` /
  `setHierarchyShowAll()` on the `ref`, and a `hierarchy` control for the toolbar's buttons.
  Drilled into a card or stepped into a fold, the level is framed and what it sits between
  stands round it in grey — what sends into it above, what it sends to below, the elements the
  drilled diagram draws as ghosts — with each line run straight in to its cell where it can.
  Search, a Checks finding and `navigateTo` find an element in the hierarchy — into its fold,
  or with Show all on if it was left out — and ring it; Paths, Analyses and the Timeline stand
  down while the hierarchy is up.
  A box is picked with one click (the editor's selection), and two arrows off it add a box
  above it — one that leads into it — or below it, one it leads to; a **+** on a line sets a
  box into it. The new box is picked and open for its name (`F2` or `Enter` renames the picked
  one), one `⌘Z` takes it back, and it is placed on the canvas as it is added: beside the box
  it is wired to, on the side the flow runs — along the lane, in the same lane, in a swimlane
  chart — at the nearest free spot, its frame grown to hold it and every lane of the pool with
  it. A box added where the fold or level on screen would hide it is shown, as search shows an
  element, and a group grown to hold it moves what is beside it along. A **+** is only on a line
  that can take a box: not one into a card's inside, which is drawn to the card.
  `HierarchyCanvas` takes `selectedId` / `onSelect`, `onAdd`, `onInsert` (with `canInsert`, the
  lines that can take one) and `onRename`, with `renamingId` / `onRenamingChange` to open a
  cell's name, for a host drawing it on its own.
  A line from above a frame to a member under the frame's first cell runs straight down to that
  member, past the cell, rather than stopping at the frame — the swimlane chart's last gateway
  into the worker's join — and a line that skips a step on one level is drawn the same way.
  A name too long for its box wraps onto as many lines as the box is tall enough for — two in
  a plain box, more in one grown down beside a longer branch — and trails off only on the
  last; a description takes the lines the name leaves.
  **In the interactive HTML page too.** Each level the view has something to say about is drawn
  that way beside its diagram, and a **Hierarchy** button in the page's bar switches every level
  between the two, with **Show all** beside it where the plain reading leaves something out.
  The page opens on the view the editor was showing; nothing is folded away. Every element
  carries the diagram's tag, so a click into a level, back out through its frame or an outside
  element, search, pins, paths, routes and the timeline all work on it. `controls={{
  hierarchy: false }}` leaves it out of the page as well. Exporters are told which view is on
  screen (`view`) and whether the hierarchy is offered (`hierarchy`) in their context.
  In the contract: `hierarchyView`, `hasHierarchy`, `HIERARCHY_METRICS` and
  `HIERARCHY_MAX_CELLS`; `HierarchyCanvas` draws a view on its own.

### Changed

- **The level pill counts from the level the top canvas shows.** It was the drill depth alone,
  so the inside of a service on an ordinary diagram of services and databases read "C2 ·
  Containers". Now a top canvas that holds a container — a database, a queue, a gateway, a
  language model, a cloud service — is the container level, and the inside of one of its boxes
  is "C3 · Components". A top canvas of plain boxes is still the context, as before, and a
  plan, a process or a data model, which has no C4 level, reads "Level 2". The interactive HTML
  export names its levels the same way.
- **Opening a group is not a level.** A group draws what it holds on the canvas it sits on, so
  the pill no longer counts it: inside a group that is inside a service reads the service's
  level, where it read one deeper. The pill, the interactive HTML export, the `c4-level` check
  and a level's own export all count a drill the same way now (`drillDepth`).
- The system prompt teaches `meta.level` (each of C1 to C4 by number, and one flat canvas at
  whichever level fits when none is asked for), the `actor`, `icon` and `system` kinds,
  `captionSide` and `settings.legend`, and tells a model that `client` is a client application,
  not its user.
- **C4-PlantUML**: a `client` is written as a `Container` in a document that has actors or
  states its level, and as the `Person` it always was in one that has neither.
- **Picture exports work out every theme colour to `#rrggbb`** (`themeColorToHex`), so a theme
  written with `#fff`, `rgb()` or `hsl()` exports as it looks on screen; a `var()` the page
  doesn't define at its root exports as the preset's colour. `theme={DARK_THEME}` exports the
  built-in dark's faint text tier, as no theme does.
- A zone resize moves the events, gateways and icons in it without stretching them, and a
  resize shared across a selection no longer passes a card's size to a mark or a mark's to a
  card. Auto-layout spaces a mark by its name as well as its box.
- The dependency-cycle check ignores a loop through a person, and the owning-team check a
  thing that is not software.
- **A name stood beside or over its mark is laid out there.** `hangBelow` and `hangAbove` read
  `captionSide`, so lanes, Tidy and inserting on a line keep a name on the right, the left or
  the top clear of its neighbours, as they did one under the mark. A locked mark's room
  starts where its name does, and a group or zone fitted to what it holds holds its members'
  names, tabs and bubbles too, not only their boxes. `hasOpenGate` is the gate test
  `hangAbove` used to be.
- `wrap: true` on an event, a gateway, a start, an end, an actor or an icon no longer grows it
  into a tall strip: its name is beside the mark, not in its box.
- A new `start`, `end`, `event` or gateway from the Insert menu arrives at its own size: it was
  widened to fit its name, which a glyph carries beside it.
- `Breadcrumbs` takes the level pill's text as `level`; `levelLabel(depth)` stays, for a host
  that has only a depth.
- **`meta.level` as a person writes it.** "C2", "Containers", `2` and "level 2" are read as
  `"container"`, and the validation report says so; what names no level is
  dropped, with a note, as before.
- **A client beside an actor is an application.** With no level stated, a top canvas with an
  actor and a client is the container level, and a derived sequence diagram makes that client a
  participant of its own — as the C4-PlantUML export already drew it. With no actor a client
  still stands for its user.
- The `c4-level` check counts with the registry's own frame, note and record kinds, as the level
  pill does: a database in a host's own frame on a context canvas is circled.
- A host's own kind named `actor` or `icon` now takes the built-in's shape and size (an icon, 48
  by 48) unless its registry entry says otherwise; give it a `shape` to keep it a card.
- Picture exports work out a theme's colours inside the editor, when the picture is made: a
  `var()` a host sets on its own container is followed, a colour that can't be worked out is
  the preset's for the theme's own scheme (the light one's for a light theme), and a fully
  transparent one is the preset's too. `paletteFromTheme` and `themeColorToHex` take the element
  to work them out in.

### Fixed

- **A host's stroke-path icons can't carry markup into an export.** Path data was written into
  picture exports and the interactive HTML page as given, so a registered path with a quote and a
  `<script>` in it ran in the page. Paths are now refused unless they are path commands and
  numbers, and the SVG writer escapes every string it puts in an attribute.
- A registered SVG whose nested `<use>` references come to more than 5,000 elements, or lead
  round in a loop, is refused: a kilobyte of them froze the canvas, the exports and every
  reader of the HTML page.
- PNG and PDF exports draw a picture icon in its own proportions, centred in its box, as the
  screen and the SVG export do; they stretched it to the box.
- A name beside or above an icon at the edge of a picture export is measured generously, so the
  page grows enough to hold it.
- An icon name like `toString` or `constructor` (a style rule could ask for one) is no icon: it
  crashed the SVG and HTML exports.
- A picture icon that never loads is left out of a PNG or PDF after five seconds, not waited on
  for ever.
- What a line style or colour means is cut at 60 characters, never in half of one (an emoji);
  the JSON schema refuses a meaning of only spaces, and the validation report names one.
- The hierarchy view, the HTML export and **Show all** no longer fail on a level with a line to a
  note. The hierarchy is not laid out again when a box is picked in it.
- The `ref`'s setters (`setLegendFolded`, `setView`, `setHierarchyShowAll`) each start from the
  call before, in one handler, and a get straight after reads what was set. `save()` called
  while a save is under way, after an edit, saves that edit and answers for it, rather than
  answering with the older save's result; and `exportAs` straight after an `update()` that turned
  the symbol key on or off draws it as the update left it.

## 0.6.0 — 2026-12-14

### Changed

- **A selected box's sides are easier to take.** Each side that resizes the width or the height
  alone is a 10px band across the border, where it was the 1px line drawn on it; it looks the
  same. The connect dot on each side and the corner squares still win where they sit, a box you
  only hover has no bands, and a zone's sides take from just outside it (its inside is the
  zone's move surface).
- A group's fill strength is a percent box (0–100%) beside its fill colour, in a **Fill**
  section of its own, where it was a 0–60% slider in **Frame**.
- **The examples are kept by use.** `templates/examples/` may hold a folder per use
  (`software-factory/`, `delivery/`, `architecture/`, `operations/`); the disk store lists the
  examples folder at any depth, and Settings → Templates groups them under a caption per folder.
  `agent-factory`, `architecture-change` and `delivery-plan-states` moved into theirs, and
  `agent-factory`'s `isValidated` is now `agentValidated`.
- **Boxes grow to show their whole name, by default.** `validateTemplate` now widens a box
  whose name would be cut off (measured for both presentation modes), wraps one too long for
  the widest box should go, and opens the layout out round what grew: what lies wholly right of
  a grown box moves right, what lies wholly below moves down, by as much as it grew, so gaps,
  rows and columns are kept; groups grow to keep holding their children, zones stretch and line
  waypoints move. Growth validation already made — a wrapped name's lines, a table's rows —
  makes room the same way. A document that fits is unchanged, and validation stays idempotent.
  Opening an existing document whose names were cut off shows them whole; the file changes
  only with the next edit. `settings.nodeLabels: "truncate"` keeps the old behaviour. Roadmaps
  and locked boxes are left as they are. Widths are measured in macOS's system font with a little
  over for others; on Linux, whose fallback sans is wider, a name in the marketing look can still
  end in "…" by a few pixels.
- Tidy's `fitText` defaults to the document's `nodeLabels`, so a document that keeps its sizes
  keeps them through a Tidy.
- The built-in examples (`EXAMPLE_TEMPLATE`, `EXAMPLE_ZONED_TEMPLATE`) ship with their boxes
  already fitted.

### Added

- **Backgrounds for boxes, set the way a group's fill is.** `fillColor` (`#rrggbb`) is any
  node's background — a card's, a note's, or a frame's fill — drawn at `opacity` (0–1; solid
  when absent, and an alpha written on the hex, `#rrggbbaa` or `#rrggbb/NN`, becomes the
  opacity). A group without one keeps its tint from `color` exactly as before. Drawn on the
  canvas and in every export, described in the JSON Schema and the system prompt; a style
  rule's `fill` still wins over it. The validation report names an `opacity` on a card with no
  `fillColor`, and a `fillColor` that isn't a colour.
- **One colour field, hex first, in every host.** The inspector's colours — a box's **Colour**
  and new **Background**, a group's frame **Colour** and **Fill**, a zone's colour — are one
  field: a swatch, the colour in hex, and for a background or fill an opacity in percent. A
  button switches it to RGB or HSL; it opens on hex every time. The hex box reads `#rgb`,
  `#rrggbb`, `#rrggbbaa` and a pasted `rgb()` or `hsl()`. The studio, the example app and the VS
  Code extension share it.
- **`settings.nodeLabels`** (`"fit"` | `"truncate"`) and **`settings.assignees`** (`"show"` |
  `"hide"`), each stored only when not the default, described in the JSON Schema and the
  system prompt. The editor's **View** menu has **Fit boxes to names** and **Show assignees**
  — document edits, undoable; a read-only reader's **Show assignees** is their own view, and
  reaches their picture exports. Hidden assignees leave every card and picture export,
  drilled levels included; the People legend keeps listing them.
- While names fit, a card's resize handle (and a multi-selection's) stops where its name would
  be cut off, so a box is never grown straight back and its neighbours pushed.
- A group's label bar, which is what an open group is dragged by, shows a grab cursor and says
  so in its tooltip; the space inside the frame stays free for drag-selecting what it holds.
- `titleWidthBound(text, size)`, beside `approxTextWidth`: a per-character measure of a semibold
  title as drawn, never under the mean. `NODE_LABEL_MODES`, `ASSIGNEE_DISPLAYS` and their types
  are exported with the other settings' vocabularies.

- **Style rules.** `settings.styleRules` is how a document says what its elements look like by
  what they hold: an ordered list of rules, each a condition (`when`) and a style. They are for
  state that changes (an agent's run, work awaiting validation); the system prompt tells a model
  so, and to report progress through `data` alone, leaving the rules as set. A node rule
  takes `accent`, `fill` (a tint, `fillOpacity` 0.05–1), `border`, `borderStyle`, `borderWidth`,
  `ring`, `text`, `opacity`, `strike`, `icon`, `badge`, `badgeColor` and `pulse`; an edge rule
  takes `color`, `style`, `width`, `opacity` and `animated`. Later rules win, property by
  property; badges add up, three to a card. The canvas, the PNG, PDF and SVG exports and the
  interactive HTML page all draw them; `pulse` and `animated` move on the canvas only, and never
  under reduced motion.
- A condition tests one field — `{ "field": "data.agentValidated", "equals": true }`, with `equals`,
  `notEquals`, `in`, `notIn`, `exists`, `gt`, `gte`, `lt`, `lte`, `contains` and `startsWith` —
  or combines several with `all`, `any` and `not`. A field is `data.<key>` (dots go deeper), any
  field of the element but its geometry, a computed one (`$state`, `$blocked`, `$ready`,
  `$overdue`, `$reached`, `$children`, `$in`, `$out`, `$degree`), `parent.<field>` on a node, or
  `source.<field>` / `target.<field>` on an edge. A list passes when one item does, equality is
  loose between kinds (`3` is `"3"`, `true` is `"true"`), and `"$today"` compares with today.
- **Style is data, never CSS.** A colour is a hex or one of `STYLE_COLOR_NAMES`; numbers are
  clamped, words come from short lists, and text is capped and drawn as text. A rule styles only
  the elements it matches: there are no selectors, no `url()`, no regular expressions, and a
  condition is bounded in depth and size. A condition is read in full or not at all: a rule with
  any part that can't be read is dropped, since leaving the part out would widen what it marks.
  `validateTemplateReport` names every property, colour and rule it
  dropped (`styleRuleIssues`), with its JSON Pointer.
- The legend has a **Styles** section: each rule with a `label`, a swatch of its look, and how
  many elements it marks now. A row is a toggle that keeps what the rule marks bright, cleared
  from the highlight strip. Picture exports draw the same key. A picture of a drilled level,
  timeline slice or selection judges rules on the whole document, as the canvas does
  (`ExportContext.wholeDocument`, `PictureOptions.wholeDocument`, which also carry the
  document-wide settings a level's view lacks), and its key counts what it draws.
- **Document fields.** `settings.dataFields` names the custom fields a document's nodes carry in
  `data` (`text`, `number`, `checkbox`, `select`, limited by `kinds`), and the node inspector
  offers an input for each under Data, after the host's own `dataFields`. A model can invent a
  field, style by it and hand a person a checkbox to change it, with no host code. The inspector
  also lists the rules that style the selected node.
- `ArchitectureStudio` takes `styleRules`: rules of the host's own, applied after the document's
  and reaching the exports too (`ExportContext.styleRules`, `PictureOptions.styleRules`). Never
  saved.
- The system prompt teaches `data`, `settings.dataFields` and `settings.styleRules` from the same
  lists the validator checks, and the JSON Schema describes both settings.
- Exported from the contract: `validateStyleRules`, `validateDataFields`, `styleRuleMatches`,
  `styleLegend`, `styleRuleIssues`, `nodeMatches`, `dataFieldsFor`, `dataFieldLabel`,
  `ruleColor`, `ruleHex`, their limits and vocabularies, and the types `StyleRule`,
  `StyleRuleInput`, `StyleCondition`, `StyleTest`, `NodeRuleStyle`, `EdgeRuleStyle`,
  `DocumentDataField`, `ResolvedNodeStyle`, `ResolvedEdgeStyle`, `StyleRuleMatches` and
  `StyleLegendEntry`.
- Three examples: `software-factory/agent-factory` (agents' work, checked by the agent),
  `architecture/architecture-change` (a change review: added, changed, removed, PII, risk) and
  `delivery/delivery-plan-states` (a plan styled by blocked, ready, review and overdue).

- **Gates.** A node's `gates` are what it waits on that isn't a task — an approval, access, a
  decision — up to eight, each `{ id, label, met?, until?, setBy? }`. An open gate blocks its task
  (`$blocked`, and the new `$gated`), holds a milestone back from reached, and is drawn as a speech
  bubble rising from the blocked check ("Needs: Security sign-off", "+1"), or over a milestone's
  top point, on the canvas and in every picture export. Pressing it, or the blocked check, grows
  it into a panel: the unfinished tasks first (each a way to go to it), then each gate with its
  verb — **Approve** for a person's sign-off (`setBy: "person"`), **Confirm** for any other, and
  for one that opens by itself (`until`, a condition on the node's data) what it is watching and
  its value now, with a quiet **Override**. What was just done shows who did it, with **Undo**.
  Task reports and CSVs name the gates a task waits on. `openGates`, `gatedWork`, `gateWatch`,
  `MAX_GATES`.
- A person's change undone within the minute (a gate confirmed, then Undo; a check ticked and
  unticked) leaves nothing in the run history, instead of a "cleared" entry.
- **Links.** A node's `links` are its artifacts beyond `url` — `{ url, label?, kind?: "pr" | "ci"
  | "log" | "doc" | "other" }`, up to twenty (`LINK_KINDS`, `MAX_NODE_LINKS`). A card with
  several stacks up to three link icons; pressing them opens a chooser of every one. Exports
  draw the stack, and an exported page's link opens the first.
- **Metrics.** A `metric` kind: a card that reads its value, unit and target ("$12.4  target $20")
  in large type, meant to sit inside the step it measures so the level above stays quiet. Fitting
  names measures its value line too. `metricText`.
- **Heartbeats.** `settings.heartbeat` (`{ after: "15m", when? }`) says when a running element's
  silence (since `data.updatedAt`) means it stalled. New computed fields `$stale`, `$sinceUpdate`
  (minutes) and `$quietFor` (`45m`, `3h`, `2d`); conditions compare date-times by time and take
  `"$now-30m"`-style moments. `parseDuration`, `NOW_TOKEN`, `DEFAULT_HEARTBEAT_AFTER`.
- **Badge templates.** A badge may read fields in braces — `"Attempt {data.attempts}"`,
  `"Stalled · {$quietFor}"` — filled per card and cut to 24 characters. `badgeText`.
- **Approvals.** A `settings.dataFields` field of type `approval` (or any field with
  `setBy: "person"`) is set only by a person in the editor: the inspector's **Approve** records
  `{ by, at }`, from `ArchitectureStudio`'s new `currentUser` prop. An outside edit to one is put
  back when the document arrives, the person is told, and the corrected document goes back to
  the host through `onChange`. `guardPersonFields`, `personOnlyKeys`.
- **Run history.** A document's `events` (the newest 500, `MAX_EVENTS`) record each change to a
  node's state — `{ at, node, by?, set, was? }` — appended by the editor (a person's edits, as
  `person:<name>`, coalesced within a minute) and by state patches. **History** on the toolbar
  steps the canvas through them, showing each card as it stood; the inspector lists one node's
  history. The folder format keeps it in its manifest. `stateAt`, `stateEvents`.
- **State patches.** `applyStatePatch(doc, patch)` and `applyStatePatchToText(text, patch)` apply
  an agent's progress by node id — `data`, `stage`, `done`, `increment`, `gates`, `links`,
  `heartbeat`, with `expect` to refuse a node someone moved on since — stamping `data.updatedAt`
  and appending the history. The text form rewrites only the touched nodes and the history.
  Refusals are per node, with why. A **`bd-state`** command does it from a shell (`set`,
  `heartbeat`, `fix` to heal damaged JSON, `history`).
- **Layout keeps room for gate bubbles.** `hangAbove(node)` (`GATE_BUBBLE_ROOM`) is the room an
  open gate's bubble takes over its box; Arrange, lanes and Polish space boxes by it as they do by
  what hangs below (Polish now spaces by both), and the layout linter counts a box on a bubble as
  an overlap.
- The system prompt teaches gates, links, metrics one level down, attempts as `data.attempts`,
  heartbeats, `agentValidated`, and a person's approval only when the user asks for one; it tells
  a model never to write `events`.
- Six more examples, each in a folder for its use: `software-factory/agent-pipeline` and
  `delivery/release-train` and `architecture/platform-migration` (each with a level to open:
  stages onto agents' steps and metrics, epics onto team work, services onto internals and
  latency), `software-factory/human-sign-off`, `delivery/incident-response` and
  `operations/nightly-data-pipeline`.
- **Insert on a line.** Right-click a line and pick what goes into it — a box like the ones it
  joins (a step between steps, a task between tasks, a table between tables), a decision on a
  process, a group, or a junction dot — and A → B becomes A → new → B. The box lands near where
  the line was picked, inside the group or lane under the pointer, level with the ends when they
  are level. Where there is no room for it and a gap either side (the gap the ends kept, no wider
  than the arrangement's rank gap), the layout opens out the way it does for a name that grew:
  what is past the spot moves along, groups grow, zones stretch, and in a swimlane every lane
  opens at once so the lanes stay one length. The first half keeps the line's id, label and start;
  the second its end; both keep its look. A path that walked the line goes through the new box.
  One ⌘Z takes it all back.

### Fixed

- After a paste, a duplicate or an insert, the inspector shows what was just added, not what was
  selected before.
- A card's rule badges keep clear of its link as well as its check, on the canvas and in picture
  exports, where the row now shrinks to fit as the canvas's does instead of running over.
- A rule's border or fill on a diamond, cylinder or person no longer draws a box round it in the
  technical look; it goes on the shape.
- The neighbours shown beside a drilled level keep their wrapped names, instead of one cut-off
  line.
- `badge` in the JSON Schema takes a template's 80 characters, as validation does.

## 0.5.0 — 2026-12-06

### Added

- **Processes.** Eleven kinds for the diagrams a process is drawn as: `process`, `subprocess` and
  `document` steps; `state`; the events `start`, `end` and `event` (a ring, a heavy ring round a
  dot, a double ring holding the kind's icon); the gateways `exclusive`, `parallel` and `inclusive`
  (a diamond holding ×, + or ○); and `lane`, a container. Nine silhouettes draw them (`rounded`,
  `document`, `subroutine`, `circle`, `circle-bold`, `circle-double`, `diamond-cross`,
  `diamond-plus`, `diamond-ring`), the same on the canvas and in every picture export. Insert has
  Process step, State, Start event, End event, Gateway and Swimlane; the kind picker has them all.
- Events and gateways are **glyphs**: a mark with its name outside the box, under it unless a line
  uses that side, then above, right or left. The side is derived from the lines and never stored
  (`captionSides`), and every arrangement allows for the name's room (`hangBelow`). Lines meet a
  diamond or a ring only at its four points. Retyping a card to a glyph, or back, resizes it about
  its middle.
- **Swimlanes.** A document with `lane` nodes is set out by its process whichever arrangement is
  chosen: lanes of one length laid against each other, as rows or (with
  `settings.layout.direction: "down"`) as columns, each step placed along its lane by the whole
  process and kept on its role's line, a gateway's branches leaving by the point that faces where
  they go. A lane draws its name in a band along one edge, turned on its side for a row.
  `laneLayout`, `hasLanes`, `lanesRun`, `laneRuns`, `laneBandRect` and `LANE_BAND` are exported.
  A diagram that has just arrived is set out the same way, whatever placement it came with:
  `arrangeBest` (a generated diagram in the editor, `bd-layout best`) does not weigh the author's
  arrangement for a document in lanes, since neither polishing it nor placing it from the graph
  keeps lanes together.
- The layout linter has **`uneven-lanes`** (an error): the lanes of one pool are not one length, or
  stand apart, so they read as separate boxes and not as one chart. Polish leaves a swimlane as it
  is rather than fit each lane to its own steps.
- Directed flow has a fifth method, **As read** (`settings.directed.method: "reading"`): the ranks
  a reader meets the boxes in and nothing searched, so only the line that closes a loop runs back.
- A way back that would arrive at a decision by a side one of its answers leaves from now comes
  round and joins the flow where the flow arrives.
- `settleLines` takes `keepSides`: a right-angle connector keeps a side an arrangement gave one end
  of it, with the other end left to the router.
- Mermaid export draws events as circles, gateways as diamonds, a subprocess as `[[…]]`, a state
  as a rounded box and a lane as a `subgraph`, and opens with `flowchart TD` for a flow chart or a
  document whose direction is `down`. C4-PlantUML draws a lane as a boundary.
- The system prompt (`buildSystemPrompt`) describes flow charts, process models, swimlanes and
  state machines, and says a loop is an ordinary edge and a step is never drawn twice. For
  swimlanes it says how to ask for columns (`settings.layout.direction: "down"`) and to leave the
  placement of lanes and their steps out, which the lane layout sets.
- Five examples in `templates/examples/`, each a well-known diagram redrawn: `flowchart-euclid`,
  `bpmn-shipment`, `swimlane-approvals`, `state-machine-turnstile`, `automation-job-poller`.
- Exported from the contract: `PROCESS_KINDS`, `LANE_KINDS`, `processReads`, `isGlyphKind`,
  `isGlyphShape`, `isPointedShape`, `captionLines`, `captionSize`, `CAPTION_WIDTH`, and the type
  `CaptionSide`, beside the functions named above.
- **A file's path opens the file.** `onOpenPath` on both editors and the welcome modal: a file
  path pasted into the modal's JSON box, where the JSON itself was expected, offers **Open file**
  in place of Insert diagram, and the host opens that file where it is. A path is one line that
  starts `/`, `~/`, `./`, `../`, with a drive letter or `file://`; a shell's quotes and escaped
  spaces are read through, and the box no longer marks it as broken JSON. In the example app and
  `better-diagrams` the server links the file as **Link a file on disk…** does, with no dialog in
  between, so it works where the system has none: edits save back to the file and nothing is
  copied. A path with nothing at it, or a file that isn't a diagram, says so under the box.
- **Save as… without a save dialog** (the example app and `better-diagrams`). Where the server has
  no system save dialog to show (Windows, a Linux without `zenity`), Save as… used to be missing
  from the file menu, `⇧⌘S` and Settings. It is offered now, and the Settings menu asks for the
  file's path: typed or pasted, written and bound exactly as the dialog's pick is, with a diagram
  already there replaced only on a second, **Replace**, press. A server that finds it has no
  dialog only when asked falls back to the same form.

### Changed

- **Best fit arranges a process as a process.** A document where at least half the boxes are flow
  chart, process-model or state kinds is laid out as a directed flow in the order it is followed:
  down the page for a flow chart, across for a model with events or gateways. It used to get the
  compact arrangement any other graph gets, which could run a flow chart bottom to top. Asking Best
  fit for a particular algorithm or shape still gets that.
- A line from a box to itself is a rounder loop that leaves by the right side and returns by the
  top, with its words outside it; ends pinned to one side make a lobe on that side, and ends on
  opposite sides go round the box. The words used to sit on the stroke.
- `terminator` and `io` boxes centre their words, as a decision always did, and so do the new step
  kinds. A box with a stored `textAlign` keeps it.
- In marketing mode the flow-chart and process kinds draw their titles at the stored size, not the
  larger one a service card gets: a chart's boxes are sized for their words.
- The layout linter no longer calls a swimlane, or the pool holding lanes, loose for its empty
  room, or a glyph's name clipped for being wider than its mark.

### Fixed

- **An arrow's point is its end.** A line was stroked all the way to the point of its arrowhead,
  and a stroke is wider than a point: the point was buried, and a stub of line showed between the
  head and the box. The stroke now stops inside a filled head (the arrow, the filled diamond) and
  at the back of a hollow one (the diamond, the triangle and the ring, which the line used to run
  straight through), so the head's own point meets the box. On the canvas, in every picture export
  and the HTML page, and in the two relationship keys. What a pointer grabs is still the whole
  line, and a chevron, a tee and a crow's foot are still drawn on a line that reaches the box.
- **Sequence diagrams:** a solid arrowhead was drawn forward of the lifeline it arrives at, its
  point nine pixels past it and through any activation bar there. It is drawn back from its point,
  like the open one, the line stops inside it, and a lost message points at its dot instead of
  through it. A message that meets an activation bar stops at the bar's edge and leaves from it,
  where it used to run to the lifeline in the middle of the bar; in the editor the arrows follow a
  bar as it is dragged or stretched. A message to itself leaves and returns at its bar's edge, or
  on the lifeline when there is no bar: it used to float six pixels off a bare lifeline. In the
  editor and the picture export, where a message to itself also had its head hanging in the middle
  of the loop instead of on the line coming back.
- **Sequence diagrams:** in a picture export an activation bar painted over the guard of a frame
  it runs through, so "[retry ×3]" read "[retry  3]". The picture now paints in the order the
  canvas stacks: bars, then frames, then notes, then messages. A guard wears a halo of the page,
  on the canvas and in the picture, so a bar's border behind it does not read as one more letter.
  The `order-flow` template had its note printed across the arrow it explains; it sits beside the
  database, where the built-in example already had it.

## 0.4.0 — 2026-12-03

### Added

- A **Highlighting** strip above the canvas names whatever is lighting or dimming it: lit paths,
  the routes between pins, a shown or followed reference, key coverage, key usage, a neighbourhood,
  an impact, a lineage trace, the critical path, a person's focus, the task and tag filters. Each
  is a chip with its own way off, and Clear turns them all off. `highlightBar={false}` hides it;
  `clearHighlights()` on the `ref` does what Clear does.
- Lines on hover can keep the lines to groups, on the canvas and in the interactive HTML page
  alike. `edgesOnHover="structure"` on `ArchitectureStudio` always draws a connection that touches
  a group, or joins two nodes outside every group. `settings.htmlLines: "structure"` opens the page
  the same way (a third choice in Page settings…), the page's ⋯ menu has a **Keep group lines**
  check beside **Show all lines**, and `buildTimelineHtml` and `buildMultiViewHtml` take
  `strictLines`. The web app's Settings has **Keep group lines** under **Lines on hover**.

### Changed

- The interactive HTML page opens with every line drawn, as the canvas draws them. Lines on hover
  is now the setting a document asks for: `settings.htmlLines: "hover"` (Export ▸ Interactive HTML ▸
  Page settings…), or the reader unticking the page's **Show all lines**. `"all"` is the default
  and is no longer stored; a document that says nothing used to open with lines on hover.
- `settings.htmlLines: "hover"` now hides every line until its box is hovered, the structure
  included, as the canvas's `edgesOnHover` does. `"structure"` is what `"hover"` was: the lines to
  groups, and between boxes outside every group, stay drawn.
- **Right-angle connectors have a router of their own** (`contract/route-orthogonal.ts`, run by
  `settleLines` and so by every arrangement, for a document or a line whose routing is
  `"orthogonal"`). They used to be drawn over routes found for curves, with the elbows guessed:
  connectors shared a segment and read as one, jogged a few pixels on the way into a box, and ran
  along a box's edge. Now each connector is routed along tracks beside the boxes and down the
  middle of the gaps (length, plus a price for a corner, a crossing and a stretch shared with
  another line), ends that share a side are given places along it in the order that keeps them
  from crossing, runs on one track are set side by side, and small jogs and staircases are taken
  out. Foreign keys into one row arrive as one trunk. A line somebody routed by hand is left as it
  is; curved and straight lines are untouched. Moving, nudging, aligning or resizing a box routes
  the canvas's right-angle connectors again in the same undo step (`rerouteAfterMove`), so a
  routed connector follows its box instead of still going by way of where the box was; past 90
  boxes and lines the moved box's connectors are let go instead, and the next Tidy routes them.
- **Best fit compares itself with Directed flow and Untangle** and takes one of them where it
  measures clearly better (40% cheaper by the linter's cost): a hub with a dozen spokes, a graph
  with shortcuts, services calling each other across groups. Trees, rings and simple flows keep
  the auto-placer's own picture, as does a document that asks for an algorithm, a direction or a
  shape, or one past 100 boxes and lines. The document still says Best fit. Over the gallery its
  mean score goes from 88.8 to 90.8; in a blind paired review the new picture was picked 11 times
  of 12.
- A label is kept off a spot where another line runs right beside it, not only where one runs
  through it; and a way back's arc clears the lanes of lines that skip a rank as well as the boxes.
- **Line ends that don't fit on a side go round the corner.** Past about one end every 13 pixels,
  the outermost leave by the adjacent side instead (a hub of twelve spokes no longer leaves from
  one blot). In every arrangement.
- *Left to right* and *Untangle* grow a box to show its words, as Best fit does (`fitText: false`
  leaves sizes alone), and draw a line back to an earlier rank as a flat arc under the flow (or
  over it, where that clears fewer boxes), nested shortest inside, instead of through the ranks.
- `Esc` has one more step, after dropping the selection and before leaving the timeline: it clears
  what is still highlighted — lit paths, a person's focus, the task and tag filters, the critical
  path. Before, a lit path could only be turned off from the Paths menu.
- Arrange ▸ *Left to right* and *Untangle* (`settings.arrange: "flow"` / `"untangle"`) draw their
  lines. They used to place the boxes and leave every line as it fell: straight through whatever
  stood in a rank it skipped (over the gallery, 417 and 336 lines through a box; now 8 each).
  Now a line goes round, leaves and arrives by the sides facing the next rank instead of hooking
  into a box's top or bottom, and the gap between two ranks grows with the steepest line across
  it. A loop, a retry or a two-way pair is ranked as a flow (it used to land whole in one column).
  A long rank that lines run into is no longer split into side-by-side columns unless the picture
  would be three times taller than wide. *Left to right* keeps a lane for a line that skips a
  rank, parks unconnected boxes after the flow and sets a box level with what it connects to, as
  *Untangle* does; it still orders each rank once where *Untangle* keeps re-ordering. In both, a
  line that skips a rank is drawn through the lane kept for it (it used to be kept and not used),
  and groups are ranked by the lines between what they hold, so a flow through three tiers reads
  left to right instead of stacking the tiers.

## 0.3.0 — 2026-11-27

### Added

- Task states. A task is in one of an ordered list of states: `"notDone"` then `"done"` unless the
  document names its own in `settings.taskStates`, or one task does in `states`. The first is where
  a task starts and the last counts as done, so blocking, milestones and roll-ups read a custom list
  as they read the default. A state between the two is stored in `stage`, which now takes any of
  the task's own states. `taskState`, `taskStatesOf`, `setTaskState`, `setTaskStates`,
  `taskStateChanges`, `isDoneState`, `taskStateLabel`, `normalizeTaskStates`, `DEFAULT_TASK_STATES`,
  `MAX_TASK_STATES` and `MAX_TASK_STATE_LENGTH` in the contract. A task with states of
  its own wears its state as a pill on its card and in picture exports; the task inspector's state
  picker lists them, and its Edit states… row names them.
- `onTaskDoneChange(nodeId, state, detail)` on `ArchitectureStudio`: fires once per task whose state
  changed, whatever changed it. `detail` is `{ previous, done, states, node }`
  (`TaskStateChangeDetail`).
- `onDocumentChange(diff, template)`: every edit made in the editor or through its `ref`, itemised
  as a `TemplateDiff`, positions included.
- `onNodesMove(moves, template)`: once per finished move (a drag let go, a nudge, Align, Tidy, an
  undo) with every node it moved and where each was and is. `nodeMoves(before, after)` and
  `NodeMove` in the contract give the same list for any two versions of a document.
- `onNodeClick`, `onNodeDoubleClick` and `onEdgeClick`, by document id.
- `onBeforeChange(next, previous)`: asked before an edit lands. `false` or a string refuses it, a
  document is committed in its place. Not asked for undo, redo or a new `value`.
  `isValidConnection({ source, target }, template)` refuses a connection as it is drawn
  (`StudioConnection`); that gesture only. A refused `ref.setTaskState` returns `false`.
- `onNodesAdd`, `onNodesDelete`, `onEdgesAdd` and `onEdgesDelete`: what an edit added and removed,
  one call per edit. `onNodeHover`, `onViewportChange` (when a pan or zoom ends) and `onError` (the
  message of a failed save, export, import, file open or AI request).
- `contextMenuItems(target)`: a host's rows in the right-click menu (`StudioMenuItem`,
  `StudioMenuTarget`).
- `nodeDecorations`: a badge and a ring on nodes from the host's live state, never saved or
  exported (`NodeDecoration`).
- `dataFields`: inputs in the node inspector for keys of a node's `data` bag (`StudioDataField`).
- On the `ref`: `getTaskState`, `setTaskState`, `getViewport` and `setViewport` (`StudioViewport`).
- The states panel's **Use for every task in this diagram** names the states once for the whole
  diagram (`settings.taskStates`), which until now only JSON or `setTaskStates` could.
- The interactive HTML export shows a task's own state on its card, and its last state once the
  task is ticked in the page.
- The task report and the tasks CSV name a task's own states, first and last included, where they
  said "To do" and "Done".

### Changed

- `DiagramNode.stage` is typed `TaskStage | string`: with states of its own, a task's stage is one
  of them. The JSON editor no longer flags a stage outside the built-in two; the validation report
  still names one the task can't be in.
## 0.2.0 — 2026-11-16

### Security

- The disk store (behind `npm run dev`'s live files and the `better-diagrams` command) refuses a
  request from another origin, another port on localhost included, preflights too. A local web page
  could read any file and write JSON anywhere through `npm run dev`, where Vite's own CORS answered
  for it. A reverse proxy that rewrites `Host` is now refused as well. The example's dev server
  turns Vite's CORS off.
- The AI route (`serveAiRequest`, `createFetchHandler`) answers 415 unless the body is
  `application/json`, so a page on another site can't post it as `text/plain` (no preflight) and
  spend the key. The library's own generator always sent JSON. In the example app the route also
  refuses other origins, and `example/server.mjs` listens on 127.0.0.1 unless `HOST` says otherwise.
- A symlinked file inside a linked folder or `examples/` is no longer written through to a target
  outside that folder.

### Added

- An auto-placer and a layout linter. `autoPlace` lays a document out from its graph, choosing per
  connected piece between ranks, a tidy tree, rings around a hub, an organic mesh and a grid, by
  what measures best, in whatever shape that is. `polishLayout` keeps an arrangement and fixes what
  the linter finds; `arrangeBest` keeps an author's arrangement unless the auto-placer's is clearly
  better; `arrangeSelection` arranges part of a canvas; `straightenLines` runs a line dead straight;
  `layoutCandidates` gives the different arrangements a document could take. `lintLayout` scores the
  picture as drawn, with `LAYOUT_RULES` and `LAYOUT_LINT_RULES`. `buildScene` and `settleLines` are
  the parts underneath.
- `settings.arrange: "auto"`, and `settings.layout` (`LayoutPreferences`: `algorithm`, `direction`,
  `inner`, `shape`, `spacing`, `ends`, `rankGap`, `nodeGap`) for how it arranges. `edge.secondary` marks a
  line that shouldn't shape the layout. `EdgeAnchor.auto` marks a side the placer chose, which the
  next Tidy may change where a person's pin stays.
- The Layout panel, from Arrange: a score and what's behind it, Polish, Arrange selection, Straighten,
  the layout settings, and thumbnails of the other arrangements. Pointing at a finding picks it out on
  the canvas. Arrange also gains Polish, Arrange selection and Best fit. The edge inspector gains "Doesn't shape the layout".
- `bd-layout`, a command for the same: `lint`, `fix`, `place` and `best`. `--kinds` and
  `--container-kinds` name kinds of your own; an unknown flag or a file that isn't a diagram exits 2.
- Seven more layout rules, for what readers noticed that the first ones missed: `shallow-crossing`,
  `close-lines`, `line-hook`, `curve-bulge`, `ambiguous-words`, `crowded-ends` and `too-dense` (reported and counted in the cost, but not in
  the score, since it depends on how big the picture is).
  `lintLayout`'s cost now counts how small the words come out when the picture is fitted
  to a window, which the auto-placer used to add on its own, and `LayoutReport.metrics.zoom` says how
  far it's scaled.
- **Directed flow**, a fifth way to arrange (Arrange ▸ *Directed flow*, `settings.arrange: "directed"`,
  `directedLayout`, `bd-layout place --mode directed`): for a flow, lines kept from crossing first and
  running one way second (or, by the `stress` method, which is only ever used when asked for, boxes
  placed near what they are joined to with the direction held by constraint), traded against each
  other at a rate the document sets (`settings.directed.priority`, `DIRECTED_PRIORITIES`; a Priority
  slider in the menu and the Layout panel) and found by a method it names
  (`settings.directed.method`, `DIRECTED_METHODS`). Lines that go round nest on both sides of their
  column like brackets, a line that skips ranks runs level through a channel of its own, two-way
  traffic runs as two lanes, and a box that collects a fan sits in the middle of it. Groups that
  follow one another line up where the most lines between them run straight, at one width, in place
  of stepping sideways down the page. A box isn't moved into a column of its own to save a crossing
  or two: a rank more than the flow needs has a price, which *Crossings above all* still pays.
  Where frames flow the way the page does, a frame's boxes stand on the ranks its own lines need,
  so each frame is a tier of the page and not a staircase; a box nothing leads to goes before the
  frame it points at; a frame is as wide as what it holds, however long its name; and tables joined
  row to row stand in rows by their heads, with a line that has to pass one going round its corners.
  `directedCost` and `directedWeights` are how it tells one picture from another.
- `settleLines` takes `tight` (`SettleOptions`), which Directed flow sets: a line between table rows
  that has to pass a table goes round its corners, where the one bend it would otherwise take has
  to swing far out to clear it.
- `measureFlow` (`FlowMetrics`): how a drawn picture reads as a flow, in numbers a reader would
  recognise: crossings and their angle, lines running backward and how many must, travel with the
  flow, ports, bends, the straightness of the main path, stress, how many ranks and how even,
  symmetry. And
  `layoutStability`: how much of the old picture survives a new arrangement. `npm run gallery --
  metrics` prints them for every gallery document in every arrangement, which now include twelve
  small flows.
- `npm run gallery` (in the repo, not the package): draws the gallery's documents with two versions of
  the code, or in every arrangement, in the real studio; makes blind pairs for reviewers, records
  their picks, and fits the layout rules' costs to them.
- A **Model** picker in the AI panel, in both editors. `aiModels`, `aiModel` and `onAiModelChange` on
  `ArchitectureStudio` and `SequenceStudio` offer the choice, and it travels as `GenerateRequest.model`
  (`AiModelOption`). On the server, `AiRouteStatus.models` lists every model the environment's keys
  open up, its default first, a request can name one, and the route answers any other with a 400.
- How the interactive HTML page opens is the document's to say, like `settings.htmlLines`:
  `settings.htmlTimeline` (`HTML_TIMELINES`: the timeline bar shown or put away),
  `settings.htmlTimelineDate` (`HTML_TIMELINE_DATES`: open on today, the first date or the last),
  `settings.htmlLater` (`HTML_LATER`: what is dated later ghosted or hidden) and
  `settings.htmlLegend` (`HTML_LEGENDS`). The page builders take them as `hideTimeline`,
  `timelineDate`, `hideLater` and `hideLegend`. The reader can still change each from the page's
  ⋯ menu.
- Export → Interactive HTML → **Page settings…** sets all five in one dialog, one undo step. It
  replaces the menu's **Show all lines in the page** check.
- `ToolbarMenu`, the studio's own toolbar dropdown, for a host's menu in `toolbarExtras`: the
  same look and arrow keys as Insert, Arrange and Export. The VS Code extension's Settings menu
  is one.
- `SchemaCopyModal` takes `copy`, the host's clipboard, for a page whose own is blocked.
- Under Directed flow in the Arrange menu, a **Direction** choice; in the Layout panel, **Reset**,
  which puts every layout and directed-flow choice back to its default and arranges again, keeping
  the arrangement, in one undo step.
- `bd-layout place --mode` takes every arrangement the Arrange menu offers (`auto`, `flow`,
  `untangle`, `directed`, `roadmap`), and without it arranges the way the document says
  (`settings.arrange`), as Tidy does. What it chose is written into the document's settings, so the
  next Tidy in the editor arranges it the same way. `PlaceWith.lean` (for `autoPlaceWith`): how much
  cheaper a picture running another way has to be to be chosen.

### Changed

- **Directed flow reads left to right** unless the other way round is plainly the better picture
  (about a third cheaper as drawn; down the page stays first for a flowchart, and `settings.layout.direction`
  still decides when set). It used to turn whenever another direction measured 3% cheaper, which
  stood 14 of the gallery's 35 documents on end. Now 31 of 35 read across; readers shown both,
  blind, chose the left-to-right picture 24 times to 12. A loop laid across the page starts where
  the document starts it. Best fit is unchanged.
- **Directed flow is five to ten times quicker on large graphs**, and Best fit about twice as quick
  over the gallery, with the same pictures: the candidate layouts share their ranking searches, a
  graph of more than 160 boxes and lines together compares two of them rather than five, and the
  router tests a step only against the boxes it could cross. 80 boxes and 120 lines took 11 seconds
  on the editor's thread and take one; 200 and 300 took 21 and take under three.
- `bd-layout fix`, `place` and `best` refuse to write a file that reading changed (an unknown key, a
  line to a box that isn't there), listing what, unless `--force` is given; and write beside the file
  and move it into place, so a run cut short leaves it as it was.
- Best fit, and every ranked layout, draws the lines that can't run straight the way Directed flow
  does. Lines that skip ahead down a column or run back against the flow nest like brackets on both
  sides of it, where they used to pile up on one side at one distance; traffic both ways between
  neighbours runs as two lanes; a box that collects a fan sits in the middle of it. A document
  tidied again can come out different: on the gallery's flows, 17 crossings where there were 42.
- Fit (the toolbar's Fit, ⇧1, the canvas's own fit button, and the fit after an arrangement) takes in
  lines that reach past the boxes: an arc round a column, a line that goes round the outside. Fitted
  to the boxes alone, as before, such a line was cut off at the edge of the view. With no line
  reaching out, the fit is what it was.
- A layout score below 40 keeps falling ever more slowly rather than stopping at 0, and more of one
  problem past its cap still counts a little, so a mess and a worse mess score differently. Scores
  of 40 and up are unchanged. The Layout panel shows the count of errors, warnings and notes beside it.
- Tidy and the auto-tidy after a generation now use the auto-placer unless the document chose
  otherwise, so `autoLayout` with no mode means `"auto"`, not `"flow"`, and can move zones and grow a
  box that its words don't fit. A document with `settings.arrange: "flow"` or `"untangle"` arranges
  as it always did; pass `mode: "flow"` for the old default.
- The system prompt no longer asks for a left-to-right layout or 6-14 nodes per level. Placement is
  optional and free-form, and a diagram may be any shape and any size.
- A line ends on the outline of the shape it meets, not on the box around it: at a diamond's point,
  on a parallelogram's slanted side, around a pipe's rounded end and a cylinder's lid. On the canvas
  and in every export. `EdgePathSpec` gains `startShape` and `endShape`.
- A pinned line that leaves on one axis and arrives on the other draws one clean turn, rather than
  overshooting the far end's level and coming back to it. One that leaves and arrives on the same side
  no longer swings out further the longer it is.
- Lines landing on one table row sit side by side inside the row, rather than on a single point.
- Fit stops at 125%, so a few boxes aren't blown up to fill the window.
- Lines that meet one side of a box enter it side by side: their ends are bundled, arrowhead
  beside arrowhead a pixel apart, centred on the side and ordered by where each line comes from,
  on the canvas and in every export. The bundle stays put while the boxes at the lines' other
  ends are dragged; before, every line into a side landed on its middle, on top of the others,
  or slid along it as its box moved. `lineEndSlots` is the pass; `EndSlots` gains `startSide` and
  `endSide` for an end it places, and `withEndSlots` applies them.
- A text note's description is edited on the canvas too: double-clicking the note opens its
  sentence and, under it, its description, as one edit (Tab moves between them, Escape puts both
  back), with the caret at the end of the text. A note the text then runs past grows to hold it.
  The inspector's description field takes lines, and image exports draw every line of it rather
  than three.
- A node's `file:` link draws its ↗ in the interactive HTML page too, as the canvas does: it opens
  that diagram's own page, where exporting the two side by side puts it (`payments.json` →
  `payments.html`, a workspace's `Order flow` → `Order flow.html`), in the same tab.

### Fixed

- A read-only editor no longer undoes or redoes, by key, toolbar or handle, so it can't hand the
  host an older document through `onChange`; with `hostHistory` the keys don't reach the host either.
- Keys meant for a focused control stay with it: arrows step a slider, walk a menu or change a select
  instead of nudging the selected box, Enter presses the focused button instead of renaming, and ⌘Z
  works straight after a pick from a list. Compare mode no longer moves, locks or restacks the
  hidden selection.
- Dragging an opacity slider or sweeping a colour picker is one undo step, and so is a run of typing
  in a sequence-diagram inspector field.
- The sequence editor guards its keyboard like the architecture editor: only the editor in use
  answers, nothing happens behind a dialog, and ⌘S saves from a text field.
- A toolbar menu is as tall as the editor has room for below its button. It stopped at 340px
  whatever the window, which hid most of the Arrange menu, Directed flow and its choices included,
  behind a scroll; a short embed still gets a menu that fits it.
- The AI chat keeps an arrangement chosen on a blank canvas and lays the new diagram out by it; an
  arrangement picked while drilled into a group says it arranged that level.
- The web app: a second tab no longer reverts edits on disk (tabs merge each other's workspace file
  by file, and the store announces its own saves); a hand-broken or unreadable diagram file in any
  folder is never written over by the browser's older copy; live edits reach the browser's storage
  within half a second and on page close, so a reload or a failed disk save loses nothing; a save no
  longer lands in a file switched to mid-save.
- `better-diagrams -h` and `bd-folder --help` exit 0; `better-diagrams --port` without a number, and an
  unknown `bd-folder` flag, exit 2. A request for `/__templates/constructor/…` is a 400, not a 500.
  The linked-folders file is written whole.
- The interactive HTML page no longer carries a data profile's column `min` and `max`, or anything
  else a profiler wrote beyond the counts it shows (row count, null rate, distinct, orphan rate):
  those are values out of the data, and the page is a file that gets shared.

## 0.1.0 — 2026-11-01

This changelog starts with the editing API (October 2026). For what changed between
0.1.0-beta.0 and then, see the git history.

### Added

- **Editing the document from code** (`contract`): `addNode`, `updateNode`, `renameNode`,
  `removeNodes`, `addEdge`, `updateEdge`, `removeEdges`, `addZone`, `updateZone`, `removeZones`,
  `removeElements` and `uniqueId` — pure edits that keep every reference consistent and refuse,
  rather than repair, a reference to nothing.
- `validateTemplateReport` — `validateTemplate` plus a list of every repair it made, with a JSON
  Pointer into the input and a code from `VALIDATION_ISSUE_CODES`.
- `diagramJsonSchema()` and the shipped `@mosphere/better-diagrams/schema.json` — the document as
  JSON Schema (draft 2020-12). A document's `$schema` key now survives validation.
- `StudioHandle`: `getTemplate`, `update` (one undo step, returns the validation report), `undo`,
  `redo`, `canUndo`, `canRedo`, `getSelection`, `select` and `fitView`.
- `SequenceStudio` takes a `ref`: `SequenceStudioHandle` with `getTemplate`, `update`, `undo`,
  `redo`, `canUndo`, `canRedo`.
- `registryValidateOptions(registry)` — the validation options a registry implies, for validating
  its documents outside the editor.
- `@mosphere/better-diagrams/server` — the AI route: `createDiagramRoute`, `serveAiRequest`
  (node:http), `createFetchHandler` (Fetch API: Next.js, Hono, Bun, Deno), `resolveProvider`,
  `createCompleter`, `RouteError`. `@anthropic-ai/sdk` and `openai` are optional peer
  dependencies; `complete` plugs in any other model call.
- The **Adjust with AI** chat, and wrapped cards that show all of their text.
- **Roadmaps**: Arrange → **By date** lays a plan out on a calendar — `"roadmap"` joins
  `ARRANGE_MODES`, and `settings.roadmap` (`RoadmapAxis`) stores the time axis. Tasks take a
  `startDate` and run as bars from it to their due date; dragging a card sideways reschedules it.
  `settleRoadmap`, `roadmapLayout`, `roadmapAxisOf` and `roadmapTicks` do the same outside the
  editor, and `autoLayout` dispatches to it.
- The `task-start-after-due` plan check, and a start date column in tracker CSV imports.
- `@mosphere/better-diagrams/disk` — the disk store behind live files: `createDiskStore` (lists,
  reads and writes diagram JSON, links folders and single files, saves wherever the person picks,
  tells the page about outside edits), `startStandalone` (the built editor and the store on
  127.0.0.1), `formatDiagram`, `plainJson`, `writeFileAtomic`, `isDiagram`. Prettier is an
  optional peer dependency.
- The `better-diagrams` command: `npx @mosphere/better-diagrams [file.json | folder]…` opens a
  repo's diagrams live, with no checkout of this repo; `--new` starts a file that isn't there.
- `onSaveFileAs` on both editors: **Save as…** in the file menu and on `⇧⌘S`. In the example app
  it writes the file wherever the system's save dialog says and keeps editing it there.
- `onNewFileOnDisk` on both editors and the welcome modal: **New file on disk…**, beside **Link a
  file on disk…**, for a file that isn't there yet. In the example app the system's save dialog
  names it and the dev server makes it blank, titled after its name, and links it; a name that is
  there already is linked as it is, never written over. The store's `POST symlinks` takes
  `create` (the diagram to make the file with) for it.
- `NODE_SHAPES` and `NodeShape` from `contract`; `ValidateOptions.kindShapes`, which
  `registryValidateOptions` now fills from the registry, so validation measures a wrapped card in
  its kind's shape. `wrappedNodeHeight` takes the `shape`; `wrapText` and `wrappedLineCount` take
  `breakWords`, which cuts a word too wide for the line as `overflow-wrap: anywhere` does.
- `hostHistory` (`HostHistory`) on both editors: a host that keeps the document's undo history
  itself (the VS Code extension: its text's) gets the toolbar's Undo and Redo and `⌘Z`, `⇧⌘Z`
  and `⌘Y`, so there is one history rather than two. The handle's `undo` and `redo` are unchanged.
- `settings.htmlLines` (`HTML_LINES`, `HtmlLines`): `"all"` opens the interactive HTML page with
  **Show all lines** on, for every export of that document; `"hover"`, the default, is never
  stored. The Export menu's **Show all lines in the page**, under Interactive HTML, sets it, and
  one undo takes it back. `buildTimelineHtml` and `buildMultiViewHtml` take it as `allLines`.

### Changed

- The interactive HTML page docks the legend in the window's top-right corner, where it stays as
  the picture scrolls, and hides every line except the hovered box's and the structure (a line
  touching a group, or joining two boxes outside every group). Its ⋯ menu has **Show all lines**
  (off) and **Legend** (on). `buildTimelineHtml` and `buildMultiViewHtml` take this as
  `dockLegend` and `hoverLines`, over an SVG drawn with the new `viewerHooks` picture option.
- The interactive HTML page shows a card's ↗ where the canvas does, as a link that opens in a new
  tab and does nothing else (no selection, no drill); a `file:` link, which names a diagram in the
  editor's workspace, is left out. A card or group with things inside wears the canvas's `⊞ N`,
  counted on the whole document, so a level shows what opens a level of its own. The picture
  options `links` and `drillCounts` draw them; PNG, SVG and PDF exports leave both out.
- A new `value` from the host is an undo step instead of clearing the undo history; a change of
  `activeFileId` starts a fresh history.
- The build keeps one file per module, so hosts tree-shake what they don't use, and the HTML page
  builder and the JSON code editor (with CodeMirror) load on first use. As a result
  `BUILTIN_EXPORTERS.html.run` and `BUILTIN_SEQUENCE_EXPORTERS.html.run` return a Promise — which
  `ExporterDef.run` always allowed.
- `htmlExplorerData` moved module internally; it is still exported from the root entry.
- `engines.node` is now `>=22`.
- `tasksCsv` has a `start` column, before `due`.
- Live files on disk are written the way their repo writes JSON — by its own Prettier, with its
  config, `.editorconfig` and `.prettierignore`, where it has a Prettier config — and atomically,
  through a temporary file renamed over the old one.
- A linked folder lists its diagrams at any depth (by git's own idea of the project, in a work
  tree), and leaves JSON that isn't a diagram out of the listing, counting it instead.
- With `onLinkFile` set, the Import menu puts **Link a file on disk…** right after **Open file…**,
  whose hint says it reads a copy, and a diagram read in through Open file… says so in a note.
- `onOpenFile` on both editors runs **Open file…** through the host's own dialog. In the example
  app the dev server shows the system's dialog: a diagram `.json` picked there is linked, as Link a
  file on disk… links it, and anything else is read in as a copy. The store's `POST symlinks`
  takes `open` for it, answering `copy` with the file's text when it isn't a diagram, and its
  listing says `openPicker`; `BD_OPEN_PICKER` stands in for that dialog, and `none` turns a
  dialog off. The Import menu's four hints are shorter.
- The disk store no longer counts a React Flow export as a diagram: it is converted on import,
  never edited in place, so it is neither listed, linked nor written over.
- The inspector's pickers search: each opens with a search box at its top, and a key typed on a
  closed one opens it already filtered — every picker for a node, a line or a zone.
- A decision's and a milestone's text is centred unless the document says otherwise, so on those
  kinds `"textAlign": "center"` is the default validation drops and `"left"` is the value it keeps.
  Existing diamonds with no alignment set now draw centred.
- A wrapped diamond (a decision, a milestone) too small for its text grows in proportion, about
  its middle: `validateTemplate` scales its `w` and `h` together and moves its `x`/`y` so the
  centre stays, and an edit fits it both ways. Its text sits in the middle, in the column that
  needs the shortest diamond, widening when the diamond is taller than that. A document laid out
  for smaller diamonds may need **Arrange → Tidy** afterwards.
- A pipe's rounded ends stop at a 40px radius (and half its width), so a pipe grown tall keeps
  straight sides rather than becoming a capsule whose ends eat its text.
- An unpinned line runs straight wherever its two boxes' facing sides overlap: both ends sit in
  the middle of the overlap, where they used to sit at the middle of each side, so boxes that
  were only roughly level, or of different heights, drew a jog or an S. Its sides come from the
  gap between the boxes rather than the angle between their centres, so a line between two wide,
  slightly offset boxes no longer leaves one's side and doubles back across both. An unpinned end
  opposite a pinned one lines up with it. Lines between boxes whose middles already match are
  unchanged; other documents redraw, on screen and in exports.
- A connection drawn out of a box's dot, or dropped on one, keeps that side (`start`/`end`,
  side only) when it isn't the side the line would take anyway.
- Edge labels wrap to the room between the line's ends and stack upward above it, so a long
  label on a short arrow no longer runs over both boxes; on an up-and-down line the label,
  `[tech]` and date sit beside the line, the step badge on it. The same in every image export.
- Double-click on an empty box names it in place; a box with something inside still opens on
  double-click. An empty box's level is **Open its level** on its right-click menu.
- The node inspector has a **Colour** row for any box (the six line colours, a picker, *Auto*),
  where only groups had one. The icon picker shows each glyph, searches by what an icon stands
  for, and suggests icons from the box's name and description.

### Fixed

- Marketing cards keep their fills and icon strokes on a page that declares no `color-scheme` of
  its own. Built for browsers without `light-dark()` (Vite's lightningcss does this, for this
  package's stylesheet and most hosts'), those paints only switch under a literal `color-scheme`,
  which the root now declares from the theme, as `data-color-scheme`.
- `better-diagrams file.json --no-open` printed the editor's bare address, which opens on its
  starter diagram; it prints the link that opens the file, the one a browser would be sent to.
- The types compile under `@types/react` 19, and the suite passes on React 19; CI now runs both.
- Deleting a node also drops the per-view layout (`meta.views`) recorded for it.
- Exports that split a document into content and layout now keep custom annotation kinds' options.
- Exports in marketing mode: a team pill holds its whole name; the bold text ran past the pill's end.
- Exports lay out a card's top row as the canvas does — kind and status, then the pills, in that
  order, centred or right-aligned as one row. A right-aligned task listed its pills before its
  kind, a centred one centred only the kind, a marketing task's pills overlapped its status or
  estimate, and a centred or right-aligned deprecated card dropped the word "deprecated".
- A diamond's label (a decision, a milestone) sits in its middle, on the canvas and in exports;
  centred text in one no longer drifts right in exports, and text in a pipe, diamond or
  parallelogram no longer runs into the shape's right side there.
- A wrapped decision, milestone or other shaped card draws its description over the shape on the
  canvas, not hidden behind it, and keeps all of its text inside the outline — on the canvas and
  in exports, which dropped the lines that didn't fit. Wrapped shapes were measured as plain cards.
- Exports: a wrapped card's date chip sits under the last line of its title rather than over the
  second, and a centred or right-aligned node's chip is centred or right-aligned, as on the canvas.
- An empty drilled-in level names the level it is ("at C2 · Containers"), as the breadcrumb bar
  does, instead of "its next C4 level".
- Live files: a file opened through a link answers to the file the link pointed at, so a link
  removed outside the app and remade under its name for another file never reads or writes that
  file as this one; linking the same file again asks before the edits made meanwhile meet it,
  rather than replacing them with the file's copy.
- Live files: a save that would drop something from the file — a key the editor doesn't know, a
  value outside its vocabulary — asks first, and nothing is written until it's answered.
- Live files: a watcher reporting a write made before it looked no longer replaces an edit made
  since; Save as… into a linked folder no longer reloads its own write over the next edit.

## 0.1.0-beta.0 — 2026-08-02

First public preview.
