---
name: better-diagrams
description: Draws and edits diagrams as JSON files the person can open, drag around and keep in git. Use when the user wants a diagram of code, a system, a database schema, a process, a plan or a sequence of calls (architecture, C4, ERD, flow chart, swimlanes, roadmap, BPMN, UML, IDEF0, ArchiMate, threat model, journey map, service blueprint, two-by-two, Wardley map, mind map, fishbone), a change to an existing Better Diagrams .json file, or one turned into or out of Mermaid, PlantUML, BPMN, DBML, Prisma or SQL.
---

# Better Diagrams

A diagram is one JSON file in the repo. You write it, the person opens it in an editor in their
browser, and you both go on editing the same file. Its **arrangement**, where the boxes stand,
belongs to whoever set it last: lay out what you made, and leave what they placed.

Three commands do everything. Below, `bd`, `bd-layout` and `bd-state` stand for:

```bash
npx -y @mosphere/better-diagrams@latest               # bd
npx -y -p @mosphere/better-diagrams@latest bd-layout  # bd-layout
npx -y -p @mosphere/better-diagrams@latest bd-state   # bd-state
```

and `<tmp>` for your scratchpad, or another temporary folder, written out as a path. Run each command on
its own, with no redirect or shell variable, so that the person is asked about it once and not each time.

## 1. Learn the format

```bash
bd prompt --no-geometry --out <tmp>/bd-format.md
```

Then read that file to its end. Where it says
to respond with JSON, write that JSON to the diagram's file.

- `bd prompt` covers architecture, C4, data models, processes and state machines; `bd prompt tasks`
  a plan of tasks; `bd prompt sequence` calls over time.
- `--clouds aws,azure,gcp` adds those clouds' components.
- `--methods bpmn,archimate` adds a notation's elements: use it whenever the person names one. `--methods list` is refused with the names
  there are.

## 2. Find out what is true

**What is already written down in a format needs no reading by you.** Mermaid, PlantUML, BPMN, an ArchiMate
model (its exchange file), DBML, a Prisma schema, SQL, a dbt manifest, a task list as CSV, or a Markdown page with any of them in it: import it, tell the person what the command
says it couldn't bring, and go to step 4. Don't redraw it by hand.

```bash
bd import <file> --out docs/<name>.json
```

A table of numbers (a CSV with a row for each box: incidents, cost, coverage) goes onto the boxes of a diagram that is
there, to rank and shade them by:

```bash
bd import <numbers.csv> --into docs/<name>.json
```

Read the code, schema or documents the diagram is about. Done when every box and every line you plan
stands for something you found there, and you can say where. Ask about what the source can't settle.

## 3. Write it

**A new diagram** goes in `docs/<name>.json`, or where the repo keeps its others. Leave out `x`, `y`,
`w` and `h`. With no groups and up to about a dozen boxes, lay it out from its lines:

```bash
bd-layout best docs/<name>.json --write
```

With groups or zones, or more boxes than that, you know better than its lines do what belongs
together and what a reader should meet first. Write that as rows, in `<tmp>/<name>-rows.txt`:

```text
web  api  mail
core core core

[core]
orders billing .
.      ledger  audit
```

- One line is one row, and each word a box's id. Boxes on a line stand side by side, and a dot is an
  empty cell. A name repeated, across or down, covers those cells: a group fills them, a box stands in
  the middle of them at its own size.
- The first rows are the top level, where a group or zone is one name. `[id]` starts the rows of what is
  inside that one: a zone's groups and loose boxes under the zone, a group's boxes under the group. Give
  every group its own, and name every box once.
- An element drawn open (UML, SysML, ArchiMate, a BPMN subprocess: its kind ends in `-frame`) is a group here:
  one name on the outside, and `[id]` rows for its parts. Ports and events on an edge take no cell.
- A chart (`"kind": "chart"`: a journey map, service blueprint, two-by-two or Wardley map) is one name, with no
  `[id]` rows: each box on it says its value in `at`, and stands there. `--methods chart` says how.
- A mind map, a fishbone or an organisation chart lays itself out and takes no rows. Write its outline as an
  indented list in `<tmp>/<name>.md` and run `bd import <tmp>/<name>.md --as mind-map --out docs/<name>.json` (or
  `--as fishbone`, or `--as org-chart` with a person to a line: `Ana Ruiz, Head of Operations`), then go to step 4.
  A CSV of people with who each reports to is an organisation chart: `bd import staff.csv`.
- A use case diagram takes no rows either: `bd-layout best` stands the actors beside the system.
- A plan with dates (`bd prompt tasks`) lays itself out by them: give its tasks a `startDate` and a `date`, set
  `"settings": { "arrange": "roadmap" }`, and skip the rows. `bd check` then says when it ends, how late that is and
  why: tell the person, since a plan is asked for to know that.
- A lane (`"kind": "lane"`) takes no rows: its steps stand in the order of the process. The rows of the group
  round the lanes say the order the lanes stand in.
- Put what is joined next to each other, side by side or one above the other. A line between two boxes
  in one row runs behind any box between them, so give those a row each, or move the one between.
- Where the diagram is a flow, let it run one way: right, or down. Where most lines meet at one box, put
  that in the middle and what it talks to round it, or at the edge facing them when they are all one side.
- Aim for five or six boxes across the whole picture, counting those side by side inside groups: a group
  three wide is three. Stack a wide group's boxes in two rows. Sizes, gaps and lines are worked out for you.

Then see it beside the editor's own arrangements, and look at the picture:

```bash
bd compare docs/<name>.json --rows <tmp>/<name>-rows.txt --out <tmp>/<name>-layouts.png
```

It also says what is plainly wrong with your rows, what they leave out, and how tall names come out in a
window: under 7px nobody can read them, so go narrower, or give a box an inside of its own to open.
Where it helps, one of the pictures is *Your rows, untangled*: what you put over what, with the boxes side by
side in the order that crosses fewest lines. That order is a sum, so don't work it out yourself: say the rows,
and start one with `>` where its order says something and must stay.
Judge the rest by eye. The score finds faults; it doesn't know what the diagram is for. Write the one
that reads best by its letter:

```bash
bd compare docs/<name>.json --rows <tmp>/<name>-rows.txt --pick <letter>
```

A large diagram is too small to judge on that sheet: pick the likeliest and look at it whole (step 5).

Where yours is close but something is in the wrong place, pick it, move that in the rows and compare
again: the one you picked is on the new picture as *As it is now*. Two or three rounds is plenty. Picking
sets the lines and their words afresh, so settle the wording first and nudge a label (`labelT`) last.

**An existing diagram** may have changed in the person's browser since you last saw it, so read the
file again now. Edit it in place and keep every id and every position. Give new boxes no `x` or `y`,
then place just those, beside what they are wired to:

```bash
bd-layout add docs/<name>.json --write
```

**Where a change moves more than the box you add**, say it as steps and have the editor's own edits make them: a box set
into a line, a branch hung elsewhere, a box drawn open with its parts, what stands on a chart or a map, a plan's later
work moved along or its dates kept as the baseline. Write the steps in `<tmp>/steps.json`:

```json
[{ "op": "insert_on_line", "from": "web", "to": "api", "label": "Cache" }, { "op": "add_below", "id": "api", "label": "Ledger", "kind": "database" }]
```

```bash
bd build docs/<name>.json <tmp>/steps.json
```

`bd build --help` lists the steps and what each takes. All of them go in or none do, and it says which couldn't and why.

**To report progress** on a plan or a run, send what changed and no more: it joins the diagram's history, which the person
can step back through. Write it in `<tmp>/patch.json`:

```json
{ "nodes": { "build": { "progress": 60 }, "design": { "done": true }, "api": { "data": { "status": "passed" } } } }
```

```bash
bd-state set docs/<name>.json <tmp>/patch.json --by agent:claude
```

`progress` (0 to 100) and `done` are a task's; `data` is any box's. An approval, and a gate only a person opens, are
theirs to set: it refuses those.

Once a person has it, `best` and `compare --pick` are for when they ask for a new arrangement. A sequence
diagram sets out its own layout: skip `bd-layout` and `compare` for one, here and below.

## 4. Check it

```bash
bd check docs/<name>.json        # what the editor would drop or change, and what its Checks find
bd-layout lint docs/<name>.json  # what is wrong with the picture
```

A check that ends in `Fix:` is made for you by `bd check docs/<name>.json --fix`; where the fix isn't what the person
meant, change the diagram instead. Fix the file and run both again until `check` says the editor keeps all of it and neither lists an `error`.
A warning from the Checks may be meant: fix it where the source says it is a mistake, and tell the person
about one that is true of what you drew. Of the rest of `lint`, mind a line through words, and words that
could belong to another line; leave the others.

## 5. Look at it

```bash
bd render docs/<name>.json --out <tmp>/<name>.png
```

Read the picture and hold it against what the person asked for: does it answer their question, does
each line say what happens along it, can every name be read? `render` names the boxes that have an
inside; draw each one you wrote with `--level <id>`. Change what is wrong, in the rows (step 3) when it is
where something stands, and go back to step 4. Done when you have looked at a picture made after your last change. If `render` says it can't make a
PNG here, tell the person the diagram was checked but not looked at.

## 6. Hand it over

Run this in the background: it opens the person's browser, stays running, and the page follows the
file as you change it. One is enough, so leave it if it is already serving this file.

```bash
bd docs/<name>.json
```

When you are running inside VS Code (`printenv TERM_PROGRAM` says `vscode`), open it as a tab there instead.
It says so when the person hasn't the extension, or an old one: tell them, and use the browser.

```bash
bd docs/<name>.json --vscode
```

Tell the person the link it prints and the file's path, that they can drag, rename and connect boxes
there and it saves to the file, and that the page's Export menu has PNG, SVG, PowerPoint and a web
page. Where they want it as Mermaid, BPMN, an ArchiMate model, SQL, DBML, a deck or an Excel sheet of its boundaries, `bd export docs/<name>.json --as mermaid` writes it beside
the diagram; `--as help` is refused with the formats there are. On a machine with no browser of theirs, give them the path and the command instead.
