# What BetterDiagrams can do

Written 1 January 2027, for version 0.11.0. The [README](../README.md) has the detail behind each line.
The commands below (`better-diagrams`, `bd-layout`, `bd-folder`) come with the npm package:
`npm install -g @mosphere/better-diagrams`.

BetterDiagrams is a diagram editor where a person and an AI work on the same file. A diagram is a JSON file that can
sit beside your code. Anything can write it, several apps can draw it, and a change in one place shows in the others.
It is open source (MIT), and there is no account to make.

1. [What it provides](#1-what-it-provides)
2. [Ways to describe a diagram and get the JSON](#2-ways-to-describe-a-diagram-and-get-the-json)
3. [Places the JSON becomes a picture](#3-places-the-json-becomes-a-picture)
4. [Limits](#4-limits)

## 1. What it provides

### Diagram types: 41 methods in 8 families

| Family | Methods |
|---|---|
| **Software architecture** | C4 (levels 1 to 4), C4 landscape, C4 dynamic, cloud deployment, UML sequence, UML class and object, UML use case, UML component, package and deployment, state machines, AI agent systems |
| **Process and function** | Flow charts, BPMN 2.0, swimlanes, IDEF0, data flow |
| **Data** | Entity-relationship, column lineage |
| **Domain-driven design** | Context maps, event storming, domain storytelling |
| **Enterprise architecture** | ArchiMate 3.2 and 4, capability maps, 4+1 views and arc42 |
| **Systems, safety and security** | SysML requirements, SysML blocks, STRIDE threat models, fault and attack trees, assurance cases (GSN), fishbone, causal loops |
| **Strategy and organisation** | Wardley maps, quadrants, customer journeys, service blueprints, mind maps, organisation charts, Team Topologies, opportunity, impact and OKR trees |
| **Planning and delivery** | Task graphs with the critical path, roadmaps (Gantt), boards of agents' work |

### Capabilities

| Area | What you get |
|---|---|
| **Drawing** | Boxes, groups, zones, lines, notes and charts, with undo, copy and paste, and shortcuts. Sequence diagrams have an editor of their own |
| **Levels** | Any box can hold a diagram of its own. A hierarchy view shows a level as a tree |
| **Arranging** | Best fit, left to right, untangle lines, directed flow, by date, and round one box. Large diagrams are arranged in the background |
| **Cloud parts** | Components for AWS, Azure and Google Cloud, and switching between providers |
| **AI** | Create, change or rearrange a diagram from words |
| **Checks** | Circular calls, missing owners, tables without keys, open threats, rules of each notation, and rules of your own |
| **Hotspots** | Ranks what to work on first, by what relies on each box and by your numbers |
| **Compare** | Two versions in one view, marking what was added, removed and changed, and a rated report for a data schema |
| **Time** | Dates on anything, and a slider that shows the diagram on a given day |
| **Data models** | Key usage, paths between tables, impact of a change, and where a column's values come from |
| **Plans** | Dependencies, slack, a baseline, progress, approvals, and a history of agents' runs |
| **Look** | Light and dark, a presentation and a technical look, and styles that follow a box's own data |
| **Extending** | Your own box and line types, icons, checks, exports, themes and menus |

### Why use it

- **One tool for many notations.** Every type shares the same editor, checks, comparison and exports.
- **Diagrams stay current more easily.** They live with the code, and agents can update them.
- **Work isn't locked in.** It comes from and goes to common formats, and anything that can't be read is listed.
- **It knows what connects to what,** so it can point out risks and priorities as well as draw.

## 2. Ways to describe a diagram and get the JSON

Every route ends in the same kind of file, so you can start with one and carry on with another.

### Say it in words

| Route | How | Needs |
|---|---|---|
| **AI panel in VS Code** | Press **AI** in the diagram and describe it | The extension, and a language model in VS Code such as Copilot's. No key |
| **AI panel in the web editor** | Describe it under **Adjust with AI** | A server with an Anthropic or OpenAI key: `npm run dev` in this repo, or your own app. It is off in the hosted editor and in the `better-diagrams` command |
| **Claude Code** | Install the skill and ask, for example "draw how the services in this repo talk to each other". Claude can read the code first | `/plugin marketplace add Erik-Koning/BetterDiagrams`, then `/plugin install better-diagrams@better-diagrams` |
| **Claude Desktop** | Ask in the chat | `better-diagrams.mcpb` from the latest GitHub release |
| **VS Code's chat** | Ask Copilot's agent mode, naming `#betterDiagramsSchema` if it doesn't think of it | The extension |
| **Cursor and other agent apps** | Ask in the chat | The MCP server: `npx -y @mosphere/better-diagrams mcp <folder>` |
| **Any other AI chat** | Press **Copy Schema & System Prompt**, paste it into the chat with your description, and paste the reply back into the editor | Nothing |
| **A script or your own service** | `better-diagrams prompt` prints the instructions for a model. In code: `buildSystemPrompt()`, then `parseLlmTemplate(reply)` | A model of your choice |

### Draw it by hand

| Route | How |
|---|---|
| **On the canvas** | Add boxes and drag lines between them, or start from an example |
| **By typing an outline** | In the hierarchy view, type a name and press Enter for the next box, or Tab to go a level in |
| **As a mind map, fishbone or organisation chart** | Type topics with Tab and Enter; the map lays itself out |
| **As a sequence** | Drag from one lifeline to another to add a message |
| **From another diagram** | **Derive sequence** makes a sequence diagram from a diagram's numbered lines |

### Write it as text

Open the file, drop it on the canvas, paste the text, or run `better-diagrams import <file>`.

| Text | What is read |
|---|---|
| **Mermaid** | Flow chart, sequence, class, entity-relationship, state, Gantt, mind map, quadrant, journey, architecture, C4 and Wardley |
| **PlantUML** | Sequence, class, entity, state, use case, component, deployment, mind map, work breakdown and C4-PlantUML |
| **DBML and Prisma** | Tables or models, with their keys and references |
| **An indented or bulleted list** | A mind map, fishbone, organisation chart or boxes (`--as mind-map`, `fishbone`, `org-chart`, `boxes`) |
| **A Markdown page** | Every diagram in it. With none, its headings and bullets become a mind map |

### Bring in what you already have

| Source | File | Route |
|---|---|---|
| **A database** | SQL that creates its tables, such as `pg_dump --schema-only` writes | Editor or `import` |
| **A dbt project** | `manifest.json` | Editor or `import` |
| **A process model** | BPMN 2.0 | Editor or `import` |
| **An enterprise model** | ArchiMate exchange file, a diagram for each view | Editor or `import` |
| **A plan** | CSV of tasks, dates, owners and dependencies | Editor or `import` |
| **A staff list** | CSV of names, jobs, teams and managers | Editor or `import` |
| **A React Flow diagram** | Its JSON export | Editor |
| **A folder tree** | A folder for each box, or a data model's folders | `bd-folder import <folder>` |

Two more add to a diagram you already have: a CSV of numbers (`import numbers.csv --into <file.json>`), and
OpenLineage events, which add column lineage (**Analyses > Import lineage…**).

### Write the JSON yourself

Positions can be left out: the diagram is then laid out for you. This is a whole file:

```json
{
  "nodes": [
    { "id": "web", "label": "Web app", "kind": "client" },
    { "id": "api", "label": "API", "kind": "service" },
    { "id": "db", "label": "Orders", "kind": "database" }
  ],
  "edges": [
    { "source": "web", "target": "api", "label": "places an order" },
    { "source": "api", "target": "db", "label": "saves it" }
  ]
}
```

A sequence diagram is the other kind of file. Its order is the order of the list, so it has no positions at all:

```json
{
  "participants": [
    { "id": "shopper", "label": "Shopper", "kind": "actor" },
    { "id": "shop", "label": "Shop", "kind": "service" }
  ],
  "messages": [
    { "id": "m1", "from": "shopper", "to": "shop", "label": "Place order" },
    { "id": "m2", "from": "shop", "to": "shopper", "label": "Receipt", "style": "reply" }
  ]
}
```

| Help with it | What it does |
|---|---|
| **JSON Schema** | Point `$schema` at `@mosphere/better-diagrams/schema.json` and your text editor completes as you type |
| **`better-diagrams check <file>`** | Lists what the editor would drop or change, and what its checks find. `--fix` repairs what it can |
| **`better-diagrams build <file> <steps.json>`** | Changes a diagram by a list of steps, such as `add_below` or `insert_on_line` |
| **Rows** | Says what stands beside what, as lines of box ids, and the spacing is worked out: `bd-layout place <file> --rows <rows.txt>` |
| **From code** | `addNode`, `addEdge`, `updateNode` and others, in `@mosphere/better-diagrams/contract`. No browser needed |

## 3. Places the JSON becomes a picture

### Live, where you can edit it

| Place | How | Good to know |
|---|---|---|
| **Your browser, from a file** | `npx @mosphere/better-diagrams <file.json>` | Saves to the file, and follows changes an agent makes to it |
| **VS Code** | **Open With… > Better Diagrams**, or `better-diagrams <file.json> --vscode` | Also VS Code Insiders and Cursor. Undo and saving are VS Code's own |
| **The hosted web editor** | Open, drop or paste the JSON | Nothing to install. Saves in that browser only, and has no AI panel |
| **Your own product** | `<ArchitectureStudio>` and `<SequenceStudio>`, as React components | Your colours, your menus, your own saving |
| **This repo** | `npm run dev` | For working on BetterDiagrams itself |

### Live, to look at

| Place | How | Good to know |
|---|---|---|
| **Inside an AI chat** | Ask the agent to show it. Works in apps that show a tool's own page, such as Claude Desktop, and VS Code with the MCP server | Search, levels, timeline and checks. **Edit** opens the editor |
| **An interactive web page** | **Export > Interactive HTML**, or `export --as html` | One file that works offline. Open it, send it or put it on any website |
| **Your own product, to read only** | `readOnly` on the component, or `diffBase` to show what changed | Moving around, zooming and exporting still work |

### As a file

| File | From the editor | From a terminal | Good to know |
|---|---|---|---|
| **PNG** | Yes | `render` | In a terminal it needs Chrome, Edge, Chromium or Brave, or `@resvg/resvg-js` |
| **SVG** | Yes | `render --out <name>.svg` | Needs nothing else |
| **PDF** | Yes | No | |
| **PowerPoint** | Yes | `export --as pptx` | Real shapes you can edit, with a slide for each level |
| **PowerPoint, as a hierarchy** | Yes | No | |
| **Excel** | Yes | `export --as boundary-xlsx` | Tables of what crosses each boundary, not a picture |
| **Up to four arrangements on one sheet** | Shown in the Layout panel | `compare` | For choosing between them |

### In another tool, through an export

| Export | Where it can be drawn |
|---|---|
| **Mermaid** | GitHub, GitLab and many wikis and note apps |
| **Markdown** | The same places: a page with a Mermaid diagram for each level |
| **PlantUML** | PlantUML servers and editor plug-ins |
| **BPMN 2.0** | BPMN modellers |
| **ArchiMate exchange file** | ArchiMate tools |
| **DBML and SQL** | Schema viewers and databases |
| **React Flow JSON** | A React Flow app of your own |

### From code, with no editor

| Function | Gives you |
|---|---|
| `renderTemplateToSvg`, `renderSequenceToSvg` | An SVG. Works on a server |
| `renderTemplateToCanvas`, `renderSequenceToCanvas` | A drawing on a browser canvas |
| `renderTemplateToPptx`, `renderSequenceToPptx` | A PowerPoint file |
| `buildTimelineHtml`, `buildMultiViewHtml` | An interactive web page |
| `writeDiagram(doc, format)` | Mermaid, PlantUML and the other text formats |
| `toReactFlow` | Boxes and lines for a React Flow app |

## 4. Limits

- **Not supported as types:** value stream maps, technology radars and Petri nets.
- **Not read:** draw.io, Visio, Lucidchart and Excalidraw files, and PlantUML's activity diagrams and Gantt charts.
- **The AI panel takes words, not pictures.** An agent that can see images could draw from a photo of a whiteboard, but
  that hasn't been tried.
- **Agents in Claude Desktop and VS Code's chat can look at a picture but not save one** as PNG or SVG. The command line and
  the editor can.
- **Only AI models have judged the diagram types so far,** not people who use those notations at work.
- **BPMN and ArchiMate files haven't been opened in other tools** yet. They do come back into BetterDiagrams.
