# Next features: plan

Written 2026-12-25, after going through the sessions since 0.8.0. It lists what to build next, in
order, with the choice made for each open question. Change any default; nothing here has been started.

Sizes are relative: **S** touches one or two files, **M** one area with its tests, **L** several areas
or a new layout.

## Order

| # | What | Why now | Size |
|---|---|---|---|
| 0 | Release what is built | Everything since 0.8.0 is waiting, and a bug fix can't go out without it | S |
| 1 | The editor keeps kinds it doesn't know | The last place a document can lose something by being opened | M |
| 2 | Best fit for large grouped systems | The lowest-scoring pictures, and the most common kind of real document | L |
| 3 | Lanes and process charts keep their shape under every arrangement | Known crossings and collapses in swimlanes | M |
| 4 | Hotspots, second round | New view, with one gap people will meet at once | M |
| 5 | Agents: an MCP server and a smaller schema | The commands exist; this puts them where agents look | M |
| 6 | Methods: exchange files and checks | Makes ArchiMate and BPMN usable beside other tools | L |
| 7 | Small editor work | Each stands alone; pick up between the others | S each |

## 0. Release what is built

- One release, 0.9.0, with everything in *Unreleased*. Splitting the bug fixes out as 0.8.1 would mean
  untangling them from the same files.
- Before it: open one exported deck in PowerPoint and one in Keynote. Every part passes the file
  format's own checks, but no deck has been opened in either.
- After it: the grouped minor updates (#50), then one pull request each for the major ones: jest-dom 8
  (#41), jsdom 31 (#43), the Anthropic SDK (#42) and React Flow 13 (#44). React Flow is last and on its
  own, because the canvas, the sequence editor and several fixes depend on how version 12 behaves.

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

1. A **Tiers** arrangement: outer groups become rows that wrap, ordered by what feeds what, and a group of
   groups flows like the page. Each group's inside is laid out as it is now.
2. Best fit tries it on documents with groups, and takes it only where its cost is clearly lower, as it
   does with Directed and Untangle.
3. A cost for a line that passes through a group neither end is in. The linter has none, so the search
   can't see the fault readers mention first.
4. Then line ends: several ends on one side spread by where they are going, not in the order drawn.

**Default:** no new entry in the Arrange menu until it wins on its own; it is one more thing Best fit tries.

**Done when:** in blind pairs against today's Best fit it wins at least 70% on the grouped documents and
loses none of the others. `real-platform` crosses fewer than 90 times.

**Decision it needs:** whether the score should count size. It would agree with readers more often (79%
against 71%), but works against "don't force a shape or size". **Default: leave it out.**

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

**Problem.** An agent outside VS Code has to know that `better-diagrams prompt`, `check` and `bd-layout`
exist.

**Build.**

1. **An MCP server** in the package, `better-diagrams mcp`: the prompt, check, repair, build-by-id and
   arrange tools VS Code already has, on files in one folder. It reads and writes nothing outside that
   folder, and opens no port.
2. **Insert on a line** as one of the build tool's steps.
3. **A smaller schema** that fits a model's structured output limits, for one diagram type at a time. The
   full one is too large for that and says so.
4. `packages/vscode/src/agent.ts` split by tool first, so both servers share the code.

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
4. A **trust boundary** of its own for data flow diagrams. Today every group counts as one, which stays
   the default: **a diagram with no explicit boundary is read as it is now.**
5. Two-axis charts (quadrants, radars), value stream maps and fishbone, only if someone asks. They need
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
