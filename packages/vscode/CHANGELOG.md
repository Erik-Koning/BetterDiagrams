# Changelog

## 0.11.0 — 2026-12-31

- **Export → Boundary maps (.xlsx)**, under **Data & specification**: an Excel sheet with a titled section for each
  box or group that has a boundary map, and its sources, APIs and technology as rows. Agents can write it too, and so
  can **Export Diagram…**. A diagram with no boundary map gets a notice that says so.
- **A large diagram is arranged in the background**, with a small diagram sorting itself out over the canvas until it is
  done. The tab no longer stands still meanwhile, and Stop or Esc leaves everything as it was.
- **A diagram shown in the chat opens here.** With the `better-diagrams mcp` server added to VS Code, the agent can
  show a diagram in the chat itself. Its **Edit** button opens the file in a tab of this extension, and the chat
  follows what you save.
- **A diagram drawn with another app's own kinds is kept whole.** Editing one here used to turn those boxes into
  plain services in the file. They are now drawn as plain cards or frames under their own names, and Checks lists
  them, with a fix for a misspelt one.
- **BPMN 2.0.** Tasks by who does them, every kind of event, event-based gateways, data, annotations and message
  flows, under **Diagram methods** in the node picker, and `methods: ["bpmn"]` for agents. Drag an event onto a
  task's edge, or right-click the task, for what happens when it runs late or fails.
- **Elements drawn open.** A UML node, a SysML block, a BPMN subprocess or an ArchiMate process can be drawn
  round its parts, in its own outline: right-click it for **Open in place**, or press O, and again to close it.
  `#betterDiagramsBuild` does the same for agents.
- **Ports and junctions** for UML, SysML and ArchiMate. Right-click a component or a block to put a port on its edge.
- **Charts.** A quadrant, a Wardley map, a customer journey and a service blueprint, under Insert. A box stands where
  its value says: drag it to change the value, or type the value to move it. `#betterDiagramsBuild` can add one, put
  boxes on it and change its columns and rows.
- **Mind maps and fishbones**, under Insert, or paste an indented list on an empty canvas. Type to grow one: Tab for a
  topic under, Enter for the next, `/` to fold; drag a topic to move its branch. `#betterDiagramsBuild` can add one and
  change it.
- **Organisation charts**, under Insert, from a pasted list, or from a CSV of people: right-click it for **Import
  Diagram…**. Tab for somebody who reports to the picked person, Enter for a colleague; type `Ana Ruiz, Head of
  Operations`; drag somebody, with their team, to another manager. `#betterDiagramsBuild` can add one and change it.
- **Use case diagrams are arranged as such**: actors at the left, whoever the system calls on at the right.
- **Sequence diagrams have participants made and ended on the way, and references to other sequences.** Right-click a
  message for **Make** or **End … here**, or press R for a reference; its ↗ opens the diagram it names. Pick several
  messages to set their style or technology together.
- **PlantUML goes out and comes in as what it is**: classes, tables, states, use cases, components, mind maps and work
  breakdowns, not only C4 and sequences.
- **Plans that say when they end, and why they are late.** Percent complete, a baseline, lag and all four kinds of
  dependency; the critical path goes by dates; drag a bar's edge to change its dates, and move later work along in one
  step. Export a roadmap as a Mermaid Gantt chart. `#betterDiagramsBuild` can set the baseline and move work along, and
  `#betterDiagramsUpdateState` reports progress.
- **Too much for one view.** A level that can't be read whole says so once when it is opened, and offers to fold its
  busiest group until it can. `#betterDiagramsValidate` tells an agent, which folds nothing unasked.
- **The editor wears VS Code's own colours**: its panels, text, borders and accent, in any theme, high contrast too, and
  changes with it. Pictures you export stay plain light or dark. Pin the plain look with **Light** or **Dark**.
- **A crowded level can be read.** Inside a box seen **Compact**, more than a dozen neighbours on a side stand two abreast,
  and past two dozen the rest fold into *and 13 more*, which opens when it is pressed.
- **Checks that know the notation**: flow charts, state machines, BPMN, UML, ArchiMate, SysML, data flow diagrams, mind
  maps and plans, and sequence diagrams, which had none. Many come with a **Fix**. `#betterDiagramsValidate` says which,
  and `#betterDiagramsBuild` makes them with `fix_checks`.
- **Import Diagram… and Export Diagram…**, in the palette and on a file in the Explorer. In: Mermaid, PlantUML, BPMN 2.0,
  DBML, Prisma, SQL, dbt, a task list, or a Markdown page with several. Out: Mermaid, BPMN 2.0, SQL, DBML, PlantUML,
  PowerPoint and more, without opening the diagram. Paste any of them on the canvas too. Agents have
  `#betterDiagramsImport` and `#betterDiagramsExport`.
- **Classes and requirements show all they hold**: long operations, a rule under the attributes, and a requirement's whole
  text. UML's lines print their multiplicities, with no crow's feet.
- **More cloud kinds** for AWS, Azure and Google Cloud, and networks, subnets and clusters drawn round what runs in them.
- **Arrange → Ask the AI…**, where VS Code has a language model: it reads the names and says what should stand where,
  and you pick between that and Best fit, both drawn. `#betterDiagramsArrange` takes `untangle` with an agent's `rows`.
- **Threats on boxes and lines**: pick one to add what could go wrong, how bad it is and what was decided. Each wears a
  mark with how many are open, here and in every export; **View → Threats** lists them all.
- **ArchiMate models**: **Import Diagram…** opens a model's exchange file (`.xml`, as Archi exports it), a diagram for each
  view, and **Export** writes one.
- **Hotspots**: a box with no number of its own shows its parts' total. **From a CSV…** puts a table's numbers on the
  boxes, and so does **Import Diagram…** on a `.csv` of numbers, which asks for which diagram; both say what matched
  nothing first. **Shade the diagram** colours every box by the number. `#betterDiagramsImport` takes `into`.
- **Column lineage in pictures**: **View → Show lineage** draws a line from each column to the one made from it, on
  the canvas and in every export.
- **Best fit sets out a system of groups in rows**, from what comes in down to what is kept, with far fewer lines
  crossing. Swimlanes stay even and steps in their lane whatever arranges them.
- **Fixed:** double-clicking a box could type into the inspector that opened under the pointer.
- **Fixed:** ⌘S while a box is being named saves the name too. The file was saved without it.
- **Fixed:** F2 or Delete pressed the instant after adding a box went to what was picked before it.
- **Fixed:** the legend opens where no box is under it.
- **Fixed:** in the marketing look a table's rows were half a row off the lines that meet them.
- **Fixed:** PowerPoint reported some exported decks as damaged and lost the slide.
- **Fixed:** in a PowerPoint deck a long name or description wrapped over the dates or rows under it, and a line's hollow
  triangle or diamond came out filled, which says something else.
- **Fixed:** the second line of a requirement's or a table's name was drawn across its first row.

## 0.10.0 — 2026-12-29

- **Agents can look at a diagram.** `#betterDiagramsRender` gives the agent a picture of a file, and
  `#betterDiagramsCompare` the file arranged several ways to choose from by eye. Both need a Chromium browser on
  the machine and a model that takes pictures.
- **Agents can say how to arrange a diagram**, in rows: which boxes stand beside which. The editor works out
  sizes, gaps and lines.
- **Claude Code can open a diagram in a tab here**: `npx @mosphere/better-diagrams <file> --vscode`.
- When a diagram opens with names covered by lines or boxes, the editor offers once to arrange it.
- A **Trust boundary** switch on a group in a data flow diagram.
- The Layout panel says when names would be too small to read in a window that shows the whole diagram.
- **Fixed:** a pool with no lanes is arranged in the stack with the pools beside it; sequence frames that start at
  the same message no longer write over each other; a method's line keeps its arrowheads when it is given a colour.
- Tables and classes widen to show their whole name. A composition's diamond is at the whole, as UML has it.

## 0.9.0 — 2026-12-27

- **Add Agent Instructions…** now also tells an agent how to look at a picture of what it drew, and how to
  place only the boxes it added. A file an earlier version wrote is offered a refresh.
- **More kinds of diagram**: IDEF0, data flow and threat models, ArchiMate, UML, SysML, event storming,
  context maps, Wardley maps, Team Topologies, AI agents, assurance cases, fault trees, causal loops and
  opportunity trees. Pick them under **Diagram methods**, or name one when you ask an agent for a diagram.
  **Settings → Examples · Methods** has one to start from for each, and
  **Add Agent Instructions…** can write the methods you pick into the instructions.
- **Hotspots**, on the toolbar, ranks what to work on first: each box's number (incidents, complexity, cost,
  story points) beside how much relies on it, with the answer in a sentence. Type the numbers in there, or
  ask an agent to fill them in. **Settings → Examples** has *Where to start* to try it on.
- **Double-click any box to work inside it.** What feeds it stands on the left, what it serves on the
  right and what it runs on below, and the frame grows with what you put in it. The **+** on each side
  adds something new there with its arrow, or lets you click things on the level above to connect them.
  `⇧Enter` in a name adds the next one, and a pasted list adds one for each line. The frame
  itself can be selected, renamed, edited and connected. Renaming a box is `F2` or `Enter`.
- **View → Boundary map** shows the inside of a box three ways: a *Map* with everything round it as boxes,
  *Focus* with icons and names close in so the middle has the room, and *Summary* with one card a side.
  The document keeps it, and exports have it.
- **View → Boundary map → Infer from the level above** fills the inside of a box from the diagram it is
  in: everything the box is joined to there. It is off until a document turns it on, so an existing
  diagram's boxes show what is joined to something inside them and say how many others are not shown;
  click that to bring them in. **Hide on this level** takes one off again, here only.
- What stands round a box has the colours it has where it lives, is found by a tag filter, and is left out
  when the chosen provider hides it. `⌘A` inside a box takes what is in it, not its neighbours.
- The web page and PowerPoint exports have a page and a slide for a box's boundary map, though nothing is
  inside it, when the map is inferred or was made by hand.
- **Detail stays on its own level.** Point an arrow at a part inside a box, or draw more of them, and the
  level above keeps the one arrow it had, with its words. Its panel says where it goes further in.
- New boxes no longer land on top of each other, and one added inside another opens ready to be named.
- **Fixed: ungrouping inside a box deleted what was in the group**, and adding a zone there deleted the
  diagram's zones.
- **Lines can run straight out of a group**, behind the boxes in their way, and turn at its border:
  right-click a line and press the arrow for down, left, right or up.
- **Badges on lines.** Select a line and give either end a short word in a shape (squircle, circle,
  oval, square, rectangle or triangle, outlined or solid), and keep the line's label at its start or
  end. The legend can say what each badge means, and exports draw them.
- **Arrange → Context map** sets one box in the middle with its sources on the left, the interfaces it
  serves on the right and its technology below. Select the box first, or pick it under **Around**.
  `#betterDiagramsArrange` takes it as the mode `context-map`.
- **Sequence diagrams are edited on the canvas.** Drag across from one lifeline (or an activation bar)
  to another to draw a message where you pressed; drag a picked arrow's end onto another lifeline to
  re-point it. Double-click anything to rename it in place, and new things open ready to be named.
  A right-click menu adds participants, messages and notes where you click and sets a message's
  style, direction and frame. `⌥↑`/`⌥↓` move messages, `⌥←`/`⌥→` move participants, and the canvas
  pans to what is new or moved. Presses inside a loop or alt frame reach the lifelines again, and the
  arrow keys no longer slide a header or note out of place.
- **The hierarchy view always draws a line to a group**, from the box it starts at: straight down where
  it can, round what is in between where it can't. Such a line could be missing, or drawn from the
  group its box is in.
- **Repairing a diagram no longer costs people their arrangement.** `#betterDiagramsValidate` with
  `fix` wrote `0,0` for a box an agent had added without a position, so `#betterDiagramsArrange` took
  it for placed and moved other boxes round it. It is left unplaced now, and arranging places just it.
  A file whose JSON was damaged keeps the app's own kinds, and the answer lists what was dropped and
  says when the file had been cut off.
- **Repairing or arranging a diagram keeps kinds and icons the editor doesn't know**, and says which they
  are. They were turned into plain services, in the file.
- **Fixed: opening a diagram with a Region, a Vault or a Redis Cache lost part of it**: whether the region was
  folded and its outline, and an icon chosen from those kinds.
- **The agent instructions file can't go stale unnoticed.** When a new version teaches agents a different
  format, VS Code offers to refresh the file **Add Agent Instructions…** wrote, once.
- **The AI panel says what a reply asked for that isn't drawn**, a line to a box that isn't there or a
  kind that doesn't exist, and "fix that" works.
- **Sequence notes no longer cover the messages**: rows make room for them, and a note can stretch over two
  participants. **Fit** shows the whole of a sequence, and one opens that way.
- **Several things on a box's level change sides together**, from the panel, as one undo step.
- A `⇧`- or `⌘`-click that misses, on a sequence's bare canvas, keeps what is picked.
- **`#betterDiagramsValidate` says what is wrong in a sequence**, item by item, as it does for an
  architecture diagram, and no longer warns about one that only spells its defaults out.

## 0.8.0 — 2026-12-20

The library's 0.8.0 in the editor.

- **View → Legend hides the legend.** A check in the View menu puts the corner legend away and
  brings it back. Only the screen: the file is not changed, and a picture exported keeps its
  legend.
- **Agents build by box id: `#betterDiagramsBuild`.** A new tool adds to a diagram's hierarchy the
  way the hierarchy view does — a box beside or below another, a box moved under another,
  siblings reordered, boxes connected or grouped, an indented outline added under a box — each
  placed beside what it hangs from, the rest left where it is. One Undo, all or none.
- **Type a hierarchy as an outline.** In the hierarchy view, `Enter` after naming a new box
  brings up the next one, `Tab`/`⇧Tab` move it a level in or out, and pasting an indented list
  under a box builds its branch. `⇧`-click picks several boxes to group, delete or drag together;
  toasts have an Undo button.
- **Export → PowerPoint (.pptx).** A deck of native, editable shapes: a title slide, a slide per
  level, boxes holding their own text, lines glued to their boxes, groups as groups, and speaker
  notes from the descriptions. **PowerPoint, as a hierarchy** exports the hierarchy view's
  levels; sequence diagrams export to PowerPoint too.
- **Agents arrange what they draw, and leave yours alone.** A new tool, `#betterDiagramsArrange`,
  lays a diagram out with the editor's own arrangements: all of it (Best fit, or Flow, Untangle,
  Directed or Roadmap), only the boxes an agent added (beside what they're wired to; nothing
  else moves), or a polish. `#betterDiagramsValidate` now measures the layout too, says how new
  the diagram is, and what of it to arrange. A diagram an agent has just made is its own to lay
  out whole; one you have edited in the diagram editor, or committed, keeps your arrangement,
  and VS Code asks you before an agent lays it all out again. **Add Agent Instructions** gives
  agents that read files the same rule, and `bd-layout` to arrange with.
- **Shift-click takes in a run.** Click a line and Shift-click another, and every line between
  them is selected; ⌘-click a box and Shift-click another for every box on the way. ⌘-click
  is now the one that takes something out of the selection. A Shift-click whose pointer drifts
  a pixel or two no longer replaces the selection, and a Shift- or ⌘-click on bare canvas no
  longer empties it.
- **Build in the hierarchy view.** Point at a box and its handles come up: an arrow above and
  below, and on each side a box-and-plus that adds a box beside it — fed by what feeds it, so
  the box above widens to span both. A dashed outline shows where it will go first. With a box
  picked, `⌥` and an arrow key does the same. An empty level draws its first box ready to press, a
  box can be dragged under another or along its row, an arrow dragged onto a box connects the
  two, and a picked box has a small inspector with Start inside, Duplicate and Delete.

## 0.7.0 — 2026-12-17

The library's 0.7.0 in the editor.

- **People and things that are not boxes.** An **Actor** and an **Icon**, on the Insert menu,
  are drawn as the icon alone with the name beside it, at any size (S, M, L and XL in the
  inspector, or a corner drag), with the name on the side you choose. Fifty more icons to
  choose from: people, places, devices, vehicles, the network, and six for software (`brain`,
  `braces`, `function`, `webhook`, `puzzle`, `workflow`).
- **A key to the notation.** **View → Symbol key** leads the legend with every kind of element
  on the canvas and what the lines' styles and colours mean, on screen and in picture exports.
  What a style or colour means is typed into its row.
- **The hierarchy view.** **Hierarchy** on the toolbar draws the level as what goes through
  what: each element as wide as everything only reached through it, with the people who use
  it beside it. Click a box to add one above or below it, or **+** on a line to set one into
  it; each lands in its best spot on the diagram. Long names wrap. The interactive HTML export
  draws it too, with its own **Hierarchy** button, and opens on it when exported from it.
- **A legend that folds.** Click a section's title in the legend (**Plan**, **People**, the
  symbol key's **Elements** and **Lines**, and the rest) to fold it down to the title, and again
  to open it. A filter that is on stays in view. An interactive HTML export opens folded the
  same way, and its legend folds too.
- **C4 levels that are right.** The level pill counts from the level the top canvas shows
  (**View → Top level**, or the canvas's own contents), so the inside of a service on a diagram
  of services and databases reads "C3 · Components". Opening a group is not a level. The
  schema and prompt this extension hands an agent say the same, C1 to C4 by number.
- **The prompt, from the chat.** Ask for `#betterDiagramsPrompt` in VS Code's chat and the
  prompt Better Diagrams gives its own AI opens in a read-only tab and goes on your clipboard,
  to paste into another AI. It is what **Copy Schema & System Prompt** copies, and takes the
  same kind, clouds, positions-or-not and file to tailor it to as `#betterDiagramsSchema`, whose
  answer the chat never shows you: it goes to the agent only.
- A host's icons can't carry markup into an exported picture or HTML page, and the library's
  other fixes come with it.
- The editor still follows VS Code's light or dark, with its own accent; nothing about its
  look changes.

## 0.6.0 — 2026-12-14

The library's 0.6.0 in the editor.

- **Background colours, in hex.** A box has a **Background** and a group a **Fill**, set the
  same way: the colour in hex and an opacity in percent, with a button that switches the colour
  to RGB or HSL. Every colour in the inspector now takes a typed hex (`#rrggbb`, `#rgb`, or
  `#rrggbbaa` with its opacity) as well as the picker.
- **Whole names.** A box grows until its name shows in full, in the marketing look and the
  technical one, and what is beside and below it moves along to make room. A file opened with
  names cut off shows them whole and isn't changed until you edit it. **View → Fit boxes to
  names** turns it off for a diagram that keeps its sizes. On Linux, whose system font is wider,
  a name in the marketing look can still end in "…" by a few pixels.
- **View → Show assignees** takes the names of the people on each task off its card, on screen
  and in picture exports.
- **Style rules** and document fields: a diagram can say how its elements look by what they
  hold (`settings.styleRules`), and name fields for the inspector (`settings.dataFields`) — for
  state that changes, such as an agent's run or work waiting to be validated.
- A group's label bar shows a grab cursor: an open group is moved by its name, and the space
  inside it is for drag-selecting what it holds.
- **Software-factory diagrams.** Gates (what a task waits on that isn't a task, in a speech
  bubble over its check that opens into a panel: **Confirm**, **Approve** for a person's
  sign-off, and for a gate that opens by itself what it's watching now, with **Override** and
  **Undo**), several links per element (stacked icons, a chooser), metric cards one
  level down, stalled-run badges from heartbeats, and the run history: **History** on the toolbar
  steps the diagram back through every recorded change, and the inspector lists an element's.
- **Approvals only a person gives.** An `approval` field's **Approve** records your
  `git config user.name`; an agent's edit to one in the file is put back, with a note.
- A new language-model tool, **`update_better_diagram_state`**, lets an agent report progress
  on elements by id (status, attempts, gates, links, heartbeats) without rewriting the file:
  one edit to the touched elements and the history, with each refusal explained.
  **`validate_better_diagram`** takes `fix: true` to repair a file — damaged JSON healed, the rest
  as the editor reads it — and say what changed.
- **Settings → Examples** offers the use-case examples (software factory, delivery,
  architecture, operations), a caption for each use.
- **Insert on a line.** Right-click a line for **Insert on this line**: a box like the ones it
  joins, a decision on a process, a group, or a junction dot, set in between its two ends near
  where you clicked. Where there is no room, what is past it moves along (groups grow, zones
  stretch, every lane of a swimlane opens at once). It reaches the file as one edit, so ⌘Z
  takes it back in one step.
- **Sides that are easier to take.** A selected box resizes its width or height from a 10px band
  across each side, where it was the 1px line; the connect dot and the corners still win where
  they sit.
- After a paste, a duplicate or an insert, the inspector shows what was just added, not what was
  selected before.

## 0.5.0 — 2026-12-06

The library's 0.5.0 in the editor.

- **Better Diagrams: Open Diagram from File…** in the command palette opens a diagram by its
  path, wherever it is on disk: paste the path (quoted, `~`, a `file:` URI and a path relative to
  the workspace all read), or leave the box empty to browse. The file opens where it is; nothing
  is copied into the workspace.
- **Save As keeps the diagram.** VS Code's Save As wrote the copy and then reopened it as JSON
  text, since this editor is an option for a `.json` and not its default. **⇧⌘S** with a diagram
  in front is now **Better Diagrams: Save Diagram As…**: it asks where, writes the copy (unsaved
  edits included, the file saved from left as it is on disk) and opens it in the diagram editor
  in the first one's place. VS Code's own **File › Save As…** is followed too: when its text
  editor takes a diagram's place on the copy, the diagram editor is put back.
- **Processes.** Flow charts, BPMN-style processes, state machines and automations draw with
  their own kinds: process steps, documents, states, start, end and intermediate events,
  exclusive, parallel and inclusive gateways. Events and gateways are marks with the name beside
  them, on whichever side no line uses.
- **Swimlanes.** A diagram with lanes is set out by its process, as rows or as columns, each step
  kept in its role's lane, whichever arrangement is chosen. A diagram an agent has just written
  is set out the same way.
- The layout check reports lanes that are not one length or stand apart (`uneven-lanes`), and
  Directed flow has a fifth method, **As read**.

## 0.4.0 — 2026-12-03

The library's 0.4.0 in the editor.

- **The interactive HTML export opens with every line drawn**, as the editor draws them. Lines on
  hover is a choice in Export ▸ Interactive HTML ▸ Page settings…, with or without the lines to
  groups kept, and the exported page's ⋯ menu has **Show all lines** and **Keep group lines**.
- **Keep group lines** (`betterDiagrams.keepGroupLines`, and in the Settings menu under **Lines on
  hover**): with lines on hover, a connection that touches a group, or joins two nodes outside
  every group, is still drawn.
- **Right-angle connectors have a router of their own**: they run along tracks between the boxes,
  share a side without crossing, and follow a box when it is moved.
- **Best fit** takes Directed flow's or Untangle's picture where it measures clearly better, and
  *Left to right* and *Untangle* route their lines round the boxes.
- A **Highlighting** strip above the canvas names whatever is lighting or dimming it, each with its
  own way off; `Esc` clears what is still highlighted.

## 0.3.0 — 2026-11-27

The library's 0.3.0 in the editor.

- **Task states.** A task flow can name its own states (`todo, doing, review, shipped`) instead of
  done and not done. The task inspector's state picker lists them, its **Edit states…** row names
  them for one task or, with **Use for every task in this diagram**, for all of them, and each
  task wears its state as a pill. The first state is where a task starts and the last counts as
  done, so blocking, milestones and roll-ups work as before.
- The schema and the brief the agent tools hand out describe `settings.taskStates` and a task's
  own `states`, and `validate_better_diagram` names a stage a task can't be in.
- The interactive HTML export, the task report and the tasks CSV show a task's own states.

## 0.2.0 — 2026-11-16

- **Arrange like the web app does**, the library's 0.2.0 in the editor: Best fit, Left to right,
  Untangle and **Directed flow** (lines kept from crossing first and running one way second, left to
  right unless the other way is plainly better), with its Priority, Method and Direction under it in
  the Arrange menu; the **Layout panel** (a score, Polish, Arrange selection, Straighten, every
  layout choice, Reset, and thumbnails of the other arrangements). Each arrangement is one ⌘Z.
- ⌘Z, ⇧⌘Z and ⌘Y in a text field in the diagram editor (a label, the AI prompt, Edit JSON) undo and
  redo the typing, where they stepped the diagram back; ⌘A selects the field's text.
- A word typed into a label or field is one undo step, not one per letter, and ⌘S straight after
  typing saves the typing too.
- An undo that lands while an edit is still being written to the file is no longer overwritten: the
  newer text wins, and the toolbar's Undo waits for edits already sent.
- ⌘Y redoes on macOS, Ctrl+G groups without opening Go to Line, and ⌘A on the canvas selects the
  diagram rather than the page's text.
- An edit VS Code can't write shows a warning, and the diagram goes back to what the file holds.
- Edits replace only the part of the JSON that changed, so the JSON open beside the diagram keeps
  its scroll, folds and cursor.
- A read-only diagram can't be undone or redone into an older version.
- A **Settings** menu in the studio's toolbar with what the web app keeps in its header: Copy
  schema (scoped to the clouds you tick), Edit JSON (paste what an AI agent wrote), Derive
  sequence, the examples, and View: light or dark or follow VS Code, marketing or technical,
  gradients, minimap, lines on hover, the AI panel, the accent colour, and read-only for the
  editor. The view switches are settings (`betterDiagrams.presentation`, `.gradients`,
  `.minimap`, `.linesOnHover`, `.accent`, `.ai`), so they hold for every diagram.
- **Toggle Light/Dark** (◐ in the editor's title bar), **Copy Schema**, **Derive Sequence…** and
  **New Diagram from Example…** commands; **New Diagram File…** asks architecture or sequence.
- The AI panel (Generate, Adjust with AI), answered by one of VS Code's language models, such as
  GitHub Copilot's: no key to set. The panel's **Model** picker chooses between VS Code's models and
  keeps the choice in `betterDiagrams.aiModel`.
- Where the web app opens a new workspace file, VS Code writes one where you pick and opens it:
  an import into a diagram with things in it (it used to replace the diagram), a sequence started
  from the welcome screen, a derived sequence. Import › Open file… is VS Code's open dialog.
- What's selected on the canvas is lit in the JSON beside it; **⌘L** opens the JSON (Show JSON).
- Fixed: the canvas's shortcuts that VS Code also binds did both. ⌘K started VS Code's chord, so
  searching the canvas for a word starting with w closed the editors (⌘K W); ⌘=, ⌘− and ⌘0
  zoomed the window as well; ⇧⌘E and ⇧⌘G opened the Explorer and Source Control. While the
  diagram has focus they are the canvas's alone.
- Lines that meet one side of a box enter it side by side, and stay put while the boxes at their
  other ends are dragged (the library's change).

## 0.1.1 — 2026-11-04

- Found by its name written as one word, BetterDiagrams, in the Marketplace, Open VSX and VS
  Code's Extensions view, and by better-diagrams, diagrams, data-model and erd.

## 0.1.0 — 2026-11-03

- The Better Diagrams custom editor for `.json` diagrams: architecture and sequence, in the web
  app's studio, styling and default view, with VS Code's text as the only copy.
- Open Diagram, Open Diagram to the Side, Show JSON, New Diagram File….
- The studio's toolbar Undo and Redo step VS Code's history of the text, as ⌘Z does: one history.
- Edits formatted the way the repo writes JSON; the first edit that would drop something asks;
  JSON that isn't a diagram is never written over.
- Exports save through VS Code's save dialog; `file:` links open the diagram they name, and a
  node's ↗ (or the inspector's) opens its web link the way VS Code opens any link.
- `betterDiagrams.theme`: follow VS Code's light or dark, or pin one.
- For agents: the `#betterDiagramsSchema` and `#betterDiagramsValidate` language model tools,
  and **Add Agent Instructions…**, which writes the format into the repo for agents that read
  files and points `AGENTS.md` / `CLAUDE.md` / `.github/copilot-instructions.md` at it.
- Needs VS Code 1.95 or later.
