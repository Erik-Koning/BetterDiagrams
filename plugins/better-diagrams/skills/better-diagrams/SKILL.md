---
name: better-diagrams
description: Draws and edits diagrams as JSON files the person can open, drag around and keep in git. Use when the user wants a diagram of code, a system, a database schema, a process, a plan or a sequence of calls (architecture, C4, ERD, flow chart, swimlanes, roadmap, UML, IDEF0, ArchiMate, threat model), or a change to an existing Better Diagrams .json file.
---

# Better Diagrams

A diagram is one JSON file in the repo. You write it, the person opens it in an editor in their
browser, and you both go on editing the same file. Its **arrangement**, where the boxes stand,
belongs to whoever set it last: lay out what you made, and leave what they placed.

Two commands do everything. Below, `bd` and `bd-layout` stand for:

```bash
npx -y @mosphere/better-diagrams@latest               # bd
npx -y -p @mosphere/better-diagrams@latest bd-layout  # bd-layout
```

and `<tmp>` for your scratchpad, or another temporary folder, written out as a path. Run each command on
its own, with no redirect or shell variable, so that the person is asked about it once and not each time.

## 1. Learn the format

```bash
bd prompt --out <tmp>/bd-format.md
```

Then read that file to its end. Where it says
to respond with JSON, write that JSON to the diagram's file.

- `bd prompt` covers architecture, C4, data models, processes and state machines; `bd prompt tasks`
  a plan of tasks; `bd prompt sequence` calls over time.
- `--clouds aws,azure,gcp` adds those clouds' components.
- `--methods idef0,archimate` adds a notation's elements. `--methods list` is refused with the names
  there are.

## 2. Find out what is true

Read the code, schema or documents the diagram is about. Done when every box and every line you plan
stands for something you found there, and you can say where. Ask about what the source can't settle.

## 3. Write it

**A new diagram** goes in `docs/<name>.json`, or where the repo keeps its others. Leave out `x`, `y`,
`w` and `h`, then lay it out:

```bash
bd-layout best docs/<name>.json --write
```

**An existing diagram** may have changed in the person's browser since you last saw it, so read the
file again now. Edit it in place and keep every id and every position. Give new boxes no `x` or `y`,
then place just those, beside what they are wired to:

```bash
bd-layout add docs/<name>.json --write
```

Use `best` on an existing diagram when the person asks for a new arrangement. A sequence diagram sets
out its own layout: skip `bd-layout` for one, here and below.

## 4. Check it

```bash
bd check docs/<name>.json        # what the editor would drop or change
bd-layout lint docs/<name>.json  # what is wrong with the picture
```

Fix the file and run both again until `check` says it is fine and `lint` lists no `error`.

## 5. Look at it

```bash
bd render docs/<name>.json --out <tmp>/<name>.png
```

Read the picture and hold it against what the person asked for: does it answer their question, does
each line say what happens along it, can every name be read? `render` names the boxes that have an
inside; draw each one you wrote with `--level <id>`. Change what is wrong, and go back to step 4.
Done when you have looked at a picture made after your last change. If `render` says it can't make a
PNG here, tell the person the diagram was checked but not looked at.

## 6. Hand it over

Run this in the background: it opens the person's browser, stays running, and the page follows the
file as you change it. One is enough, so leave it if it is already serving this file.

```bash
bd docs/<name>.json
```

Tell the person the link it prints and the file's path, that they can drag, rename and connect boxes
there and it saves to the file, and that the page's Export menu has PNG, SVG, PowerPoint and a web
page. On a machine with no browser of theirs, give them the path and the command instead.
