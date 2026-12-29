# Next features: plan

Written 2026-12-25, after going through the sessions since 0.8.0, and brought up to date 2026-12-28. It
lists what to build next, in order, with the choice made for each open question. Change any default.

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
searching for a better placement of boxes nobody has explained, and that changes the order below: item 2
now starts with asking whoever does know.

Sizes are relative: **S** touches one or two files, **M** one area with its tests, **L** several areas
or a new layout.

## Order

| # | What | Why now | Size |
|---|---|---|---|
| 0 | Release what is built | Rows, the comparison and the export fixes are waiting | S |
| 1 | The editor keeps kinds it doesn't know | The last place a document can lose something by being opened | M |
| 2 | Best fit for large grouped systems | The lowest-scoring pictures, and the most common kind of real document | L |
| 3 | Lanes and process charts keep their shape under every arrangement | Known crossings and collapses in swimlanes | M |
| 4 | Hotspots, second round | New view, with one gap people will meet at once | M |
| 5 | Agents: the diagram inside the chat, a smaller schema, and insert on a line | The MCP server, `render` and the Claude Code skill shipped in 0.9.0; rows and `compare` are built | M |
| 6 | Methods: exchange files and checks | Makes ArchiMate and BPMN usable beside other tools | L |
| 7 | Small editor work | Each stands alone; pick up between the others | S each |

## 0. Release what is built

- 0.9.0 is out. Next: the AI panel's fix (#51), then rows and the comparison. The Claude Code skill is read
  from `main`, so it lands together with the release that has the commands it names, never before.
- Before it: open one exported deck in PowerPoint and one in Keynote. Every part passes the file
  format's own checks, but no deck has been opened in either.
- The routine updates are one pull request (#52, in place of #50, #41 and #43), and React Flow 13 another on
  top of it (#53, in place of #44). Merge in order: #51, #52, #53.
- Then Anything Factory moves to that release, and drops its own way of marking active boxes. Its own tests
  were run against a build of all of this on 2026-12-29.

**Done when:** the release is out, the decks open without a repair prompt, and CI is green on each update.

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

## 2. Best fit for large grouped systems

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

## 3. Lanes and process charts

**Problem.** A few rules hold in one arrangement and not in the next.

**Build.**

1. The polish, arranging a selection, and placing new boxes all keep lanes: grow a box, then even the
   pool again.
2. Two decisions that send lines to one step stop crossing (`swimlane-approvals` still has two).
3. A self-loop takes the free side, not always the top right.
4. The check for clipped text covers diamonds and ellipses.

**Done when:** `swimlane-approvals` has no crossings, and lanes come out even after every command in the
Arrange menu and every `bd-layout` command.

## 4. Hotspots, second round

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

## 5. Agents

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

## 6. Methods

**Build, in this order.**

1. **ArchiMate relationship checks:** which relationship may join which elements, as a warning with the
   ones that may.
2. **ArchiMate Open Exchange**, in and out, for version 3.2, and for version 4 if the exchange format
   covers it by then.
3. **BPMN XML**, in and out, for the kinds there already are. Say what was left out on the way in.
4. Two-axis charts (quadrants, radars), value stream maps and fishbone, only if someone asks. They need
   a layout of their own.

**Done when:** a model exported to Archi and one exported to a BPMN tool open there, and come back with
nothing changed but position.

## 7. Small editor work

- **Focus view with many neighbours.** Past about two dozen on a side it becomes one long column. Wrap
  it into two, or fold the rest into "and 12 more".
- **Sequence editor:** one inspector for several messages, as the right-click menu already has.
- **VS Code:** the editor takes the window's theme colours, not only light or dark.
- **A folded or summarised group** that says "too much for one view" and offers to fold the busiest one
  (phase 6 of [visual-quality-plan.md](visual-quality-plan.md)).

## Not planned

- **A 3D view.** Hotspots answers the question it was meant for, with names that can be read.
- **By-distance layouts in Best fit.** Readers chose the ranked picture 16 times out of 17.
- **An outside line router.** Three were tried on the gallery; none makes up for boxes in the wrong places.

## Every pull request

Typecheck, unit tests and end-to-end tests, the build and the API report, `build:explorer` after an edit
to the geometry or the schema, the VS Code tests, and before-and-after gallery pictures for layout work.
Add a changelog entry, and a README change where behaviour changes.
