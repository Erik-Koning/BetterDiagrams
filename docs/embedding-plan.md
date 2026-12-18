# Embedding in a host product: plan and status

The editor is being embedded in another product, as one panel of that product's own page. This
is what that needs, what is built on the `host-embedding` branch, and what is still a decision.

It has three parts: the six changes that were agreed, the six questions that were left open
(each with the answer this branch proposes, so there is something concrete to say yes or no to),
and the three asks that came after.

## 1. The agreed changes

| # | Change | Status | What it is |
|---|---|---|---|
| 1 | Light and dark from the host | Built | `colorScheme="light" \| "dark" \| "system"`. The editor never reads the operating system's setting unless it is told `"system"`. |
| 2 | Custom colour schemes | Built | `theme` as one object or `{ light, dark }`; `parseTheme` reads one from JSON and checks it; `themeJsonSchema()` for a settings file. |
| 3 | Configurable controls | Built | `controls`: each of the editor's own controls by name, or `false` for none. Import and export are switched off as capabilities, not only as buttons. The `ref` of both editors carries what the hidden buttons did. |
| 4 | Diagram legend | Built | `settings.legend.symbols: "show"` adds a key to the legend: every kind of element with its shape, colour and icon, and what the lines mean. On screen and in every picture export. |
| 5 | C4 hierarchy | Built, one call to confirm (Q4) | The level pill counts from the level the top canvas shows (`meta.level`, else its contents), not from the drill depth alone. Prompt, checks and the C4-PlantUML export follow. |
| 6 | Actors and users | Built, reworked after feedback (§3) | `actor` and `icon` kinds: the icon alone, no box, the name beside it, at any size. |

### What was found on the way

- **Nothing was reading the system setting.** The editor was dark unless a host passed a whole
  light theme, so a host with its own switch had to swap complete theme objects itself, and a
  host that passed `{ accent }` got a dark editor in a light page. `colorScheme` is the missing
  half: the mode picks the preset, and `theme` only has to say what differs.
- **The C4 labels were wrong by construction, not by prompt.** The pill was `C1`, `C2`, `C3` by
  drill depth. The commonest document — services and databases on the top canvas — is a
  container diagram, so the inside of one of its services is components, and it was labelled
  "C2 · Containers". No prompt change could fix that; the level has to be a fact about the
  document. See Q4.
- **A plan or a process was labelled with C4 levels too.** Drilling into a task read "C2 ·
  Containers". Documents that aren't software architecture now number their levels.
- **A new start event was born 140px wide.** The fit that makes a new box wide enough for its
  name ran on glyphs, whose name stands beside them. Fixed for every glyph while adding the icon
  kinds.

## 2. The open questions, with a proposed answer each

**Q1. Theme configuration: a JSON object, individual properties, or both? What defaults?**
Proposed: one JSON object, in which every property is individually optional — so both. A host
sets one colour or forty. The defaults are the preset for the scheme (`LIGHT_THEME`,
`DARK_THEME`), which are complete and clear WCAG AA; a host's object is laid over that. A pair
`{ light, dark }` carries a host's colours for both modes in one value. Not proposed: separate
props per colour — forty props that all mean "theme" — or CSS-only theming, which the image
exports can't read.

**Q2. Configurable internal controls, or a viewer with editing and saving through external APIs?**
Proposed: both, as one dial. `controls` hides any of the editor's own controls by name; the
`ref` carries the actions that were behind them (`exportAs`, `importFile`, `save`, with `update`,
`undo`, `fitView` and the rest already there). So a host can keep the toolbar minus a few
buttons, or pass `controls={false}` and put its own buttons round a bare canvas. Nothing has
to be decided globally: each host picks its point.

**Q3. How should embedded controls take the host's button styling?**
Proposed, in three steps of effort. First, the theme: `font`, `accent`, `radius` already reach
every control, and five tokens are the controls' own (`buttonBg`, `buttonText`, `buttonBorder`,
`controlRadius`, `controlHeight`) for a host whose buttons are filled or outlined. Second, CSS:
every button is `.as-btn` under `.as-root`, and a host stylesheet can restyle it. Third, for an
exact match: hide the editor's buttons and render the host's own components, calling the `ref`.
To confirm with the host's team: whether the five tokens are enough for their button, or which
property is missing.

**Q4. The correct C1/C2/C3 mapping, and whether the change is only in the generation prompt.**
Proposed mapping, C4's own: **C1 context** is a system among its users and neighbours (actors,
systems, externals); **C2 containers** is the applications and data stores inside one system;
**C3 components** is the parts of one container; **C4** is code. It is not only the prompt —
three places change together:

1. *The document* says which level its top canvas is: `meta.level`.
2. *The editor* counts drills from there. With no `meta.level` it reads the top canvas: a
   database, a queue, a gateway, a language model or a cloud service makes it the container
   level; otherwise it is the context, as before.
3. *The prompt* names all four levels by number and says what each holds, so "a C2" or "a C3"
   is the level asked for. With no level named, a model picks the one level that fits what the
   boxes are and draws one canvas, no box with a level inside it (a group framing boxes is not a
   level, and stays): a simple request gets a simple diagram. It
   uses `actor` and `system` at the context level — a neighbouring system is one box, `external`
   for a third party's and `system` for another of the organisation's own — and, when several
   levels are asked for, nests them (a system's containers are its children) instead of drawing
   them side by side.

**To confirm:** the inference in step 2. It changes what existing documents say when drilled:
a document with a database on its top canvas now reads "C3 · Components" inside a service,
where it read "C2 · Containers". That is the correction that was asked for, but it is a visible
change to documents nobody edited. The alternative is to change nothing unless `meta.level` is
stated, which keeps old documents exactly as they were and leaves them mislabelled until
someone sets the level (View → Top level). A top canvas of plain service boxes is ambiguous
either way, and stays the context.

**Q5. How legends are configured and displayed, and whether in a separate panel.**
Proposed: one legend, not two. The key leads the existing corner legend (Elements, then Lines),
above the sections that were already there. It is configured in the document
(`settings.legend`), so it travels with the diagram into every export, and switched from the
View menu; a host can force it (`legend="symbols"`) or remove the legend (`legend={false}`).
What a line style or colour means is typed into its row. A separate panel was considered and
not built: a second floating panel competes with the inspector for the canvas, and the picture
exports would need a second layout for it. While the key is shown, fitting the view leaves the
legend's side of the canvas free, so it doesn't sit on the picture. To confirm: whether the
host wants the key docked outside the canvas instead — `symbolKey()` returns the rows for a
host that draws its own.

**Q6. The icon format and configuration for user entities.**
Proposed: an icon is a name. A node says `"icon": "headset"`; the name is a built-in, or one
the host registered in `registry.icons`. A registered icon is either stroke paths on a 24×24
grid (takes the node's colour, follows the theme) or a whole SVG as a string (a logo, with its
own colours — checked, and only ever shown as a picture). Documents never carry SVG, so a
document can't bring markup in with it and stays small. See §3.

## 3. The three asks that came after

**Icons that are not nodes.** A thing that isn't a box of software is drawn as its icon alone,
with its text beside, below or above it, and its scale adjustable. Built as two kinds on one
shape:

- `actor` — someone who uses the system. Icon `user` unless the node names another.
- `icon` — anything else: a device, a building, a vehicle.
- The size is the node's box (`w`, `h`): 48 by default, twice an icon inside a card. A corner
  drag scales it; the inspector has S, M, L and XL.
- `captionSide` puts the name below, above, right or left; absent, it goes below, or wherever
  no line is.

The first version drew a person as C4's box with a head. That was replaced with the above. The
kind is `actor`, not `person`: documents already use `"person"` as a kind of their own for the
cards of an org chart, and making it a built-in would have redrawn them.

**A default set of twenty to fifty icons.** Fifty: forty-four for what is not a box, in six
groups, and six for software the set had no picture of. Each has search words:

| | |
|---|---|
| People | `actor`, `admin`, `headset`, `developer`, `guest`, `badge` |
| Places | `building`, `bank`, `factory`, `store`, `hospital`, `school`, `home`, `warehouse` |
| Devices | `laptop`, `desktop`, `tablet`, `watch`, `printer`, `camera`, `microphone`, `router`, `sensor`, `disk` |
| Things that move | `truck`, `car`, `plane`, `ship` |
| The network | `wifi`, `antenna`, `satellite`, `firewall`, `plug` |
| Everyday things | `chat`, `phone`, `coin`, `wrench`, `bug`, `lightbulb`, `tag`, `flag`, `star`, `receipt`, `briefcase` |
| Software | `brain`, `braces`, `function`, `webhook`, `puzzle`, `workflow` |

For AI the set already had `sparkle` (a model) and `robot` (an agent), and `cpu`, `server`,
`cloud`, `code`, `terminal`, `database` and the rest for technology. With the forty-five that
were there, ninety-five. To confirm: the list itself. It is a first
proposal; swapping, adding or dropping one is a few lines each.

**Custom SVG icons.** `registry.icons` takes an SVG string. See Q6 for the format and the
README ("Your own icons") for the check it passes.

## 4. Not done, and why

- **Reading the host's mode from its CSS.** A `colorScheme="inherit"` that follows the page's
  own `color-scheme` would need no wiring, but pages declare their mode in too many ways
  (a class, a data attribute, a CSS property, nothing) for it to be dependable. The explicit
  prop is.
- **Separate colours for node cards and for the toolbar.** Both draw from `surface`. Splitting
  them touches every node rule in the stylesheet and every card in the export drawing; worth
  doing only if a host needs it.
- **SVG icons inside a document.** See Q6. If documents must be self-contained, the same check
  can run in validation, at the cost of larger documents.
- **The VS Code extension and the example app** still choose their theme the way they did. Both
  could pass `colorScheme` now; neither needed to.
- **The sequence editor** takes `colorScheme`, `theme` pairs and `controls`. It has no legend key
  or C4 level: neither applies to a sequence diagram.

## 5. Checks

- Unit: all passing; see the audit below for what was added.
- The public API is pinned: `api-surface.test.ts` and the reports under
  `packages/better-diagrams/etc/` are updated with the new names.
- `example/embed.html` is the whole of this in one page, and `e2e/embed.spec.ts` drives it.

## 6. Audit

The work above was reviewed by three independent readers of the diff (the embedding props, the
document contract, the icons), and the default look was compared pixel for pixel with the last
commit: sixteen screenshots (canvas, a hovered button, a selected box with its inspector, the
Export menu; light and dark; both looks), all identical. What the review found and what was
done:

| Found | Done |
|---|---|
| `contextMenu: false` left a table's rows as buttons that did nothing | Rows are inert without a menu; a right-click is the browser's |
| `ref.save()` and `exportAs()` straight after `update()` used the document from before it; `save()` never said whether it worked | Both read the document as it stands; `save()` resolves `true` or `false` |
| A theme colour not written `#rrggbb` (`#fff`, `rgb()`, a name) drew on screen but broke picture exports | Colours are worked out to `#rrggbb` for exports (`themeColorToHex`); `colorScheme="dark"` exports exactly what no theme does |
| `SequenceStudio` hid Export, Import and Save with nothing on its `ref` to replace them | Its `ref` has `exportAs`, `importFile` and `save` |
| `controls={false}` left the hint line, the shortcuts sheet and Compare's zoom buttons | A `hints` control; Compare's canvas follows `canvasControls` |
| `ai: false` hid the button but the panel still opened on an error | It never opens; the error bar says it |
| `parseTheme` took `banana`, an open bracket, a negative length; refused `payment_gateway` and `1vw` | Named colours only, brackets and quotes balanced, lengths strict; any kind name, more units |
| A `null` token blanked the preset's colour; a host's `--as-hover` no longer reached buttons | `null` is "not set"; the hover rule is the old one unless the theme fills its buttons |
| A drilled canvas exported to C4-PlantUML as the top canvas's level | A level's view states its own level |
| The pill, the HTML page and the check counted a drill three ways (a group was a level in two of them) | One count, `drillDepth`: a box opened, never a frame |
| The `c4-level` check flagged people and neighbouring systems on a component diagram, and missed a service on a context | It flags an application or a data store on a context canvas, and nothing else |
| A data model in a host's own kinds was called a C4 context | A registry's `record` kinds have no C4 level |
| The validation report was silent about legend repairs | Every drop and cut is listed |
| The prompt told a model to size icons and never to write sizes; to leave `settings` out and to write a legend in it | Both resolved |
| A truck was exported as a `Container`, a web app as a `Person`; an actor in a loop was a "dependency cycle"; a truck "had no owning team" | Fixed, each with a test |
| A stand-in for several lines into a folded group was keyed "Solid: Synchronous" | Stand-ins are not counted in the key |
| A registered SVG with half a character pair crashed the editor; a crafted one stalled it; the cleaner could be bypassed | A strict parser of its own with an allowlist; refuses what isn't well-formed; never throws |
| Icons resized together, or in a resized zone, stopped being square (110 wide at a card's floor) | Marks follow only marks and keep their proportions; a zone resize moves an icon without stretching it |
| A name on an outer side ran off an exported picture; auto-layout ran names into each other | The page grows to hold it; layout leaves room on both sides |
| A bare icon could not be ringed or clicked in the interactive HTML page | Its box is drawn, unpainted |

A second pass, by two more readers who had not seen the first one's conclusions (the contract,
the React side), found:

| Found | Done |
|---|---|
| Layout spaced every name as if under its mark: three actors with names stated on the right ran into each other | `captionReach`: a name's room on the side it stands; layout, lanes, Tidy, a locked mark and a frame fitted to its members all use it |
| `wrap: true` on an actor turned it into a 48×99 strip (a `start` too, before this work) | A mark's name isn't in its box; wrap grows nothing |
| An `onSave` that threw at once left every later save answering `false` | The in-flight save is cleared after it is stored |
| The SVG cleaner wrote `href` twice for an icon carrying `href` and `xlink:href`, so it never drew | Each name written once; the plain `href` wins |
| Exporting several states left out the key the screen showed | Each state starts from what the screen shows, and keeps its whole document's settings |
| `hints: false` left "Or press ?" on the menu; the sequence editor's welcome stayed open after import was taken away | Both follow the control |
| The canvas measured itself after every render, a reflow per drag frame | Only while the key is up |
| Comments and the `c4-level` description said more than the code does; the prompt said a name is "beside" an icon, then "under" it, and "nothing nested" could read as no groups | Each says what is so; the prompt says a group is not a level |
| Tests named for what they didn't check (icon loading, proportions, the dark palette) | Each now checks it |

How it was checked after the fixes: the unit suite and both typechecks pass; the extension's
webview tests pass built from this source; the end-to-end suite passes in full with
`npx playwright test --workers=2`. (At the default worker count on a busy machine the disk-sync
tests time out here and there, a different one each run, and a failed run leaves `zz-w*` links
in the suite's temp folders that fail later runs until they are removed. An earlier note that
`disk-sync.spec.ts:852` fails on the original code was that, not a real failure.) In Chromium,
a custom SVG icon was drawn into a canvas export at the expected size with the canvas still
exportable and its script not run, and `themeColorToHex` resolved a named colour, an `oklch()`
and a page variable. Not checked: Firefox, which has refused to draw an SVG with no size of its
own onto a canvas; a registered icon is now given one from its `viewBox`.

Left as they are, and why:

- **A host's own kind with `shape: "icon"`** is drawn bare but sized and captioned as a card:
  the caption and default-size rules read the built-in kinds. The README no longer promises it.
- **Compare does not show a change to `settings`** (what a legend colour means, say). It never
  compared settings; that is its own piece of work.
- **An icon with no name has no accessible name, and an actor with children shows no ⊞ badge**
  (a double-click still opens it). Both are true of every glyph, events included.
- **The VS Code extension follows VS Code's light or dark and has its own accent setting**; it
  does not take VS Code's colours. With the theme now data, an opt-in "match VS Code's colours"
  is a mapping of its CSS variables onto tokens. Not built: it would change how the extension
  looks, which is a decision.

## 7. Before release

Four more readers, one each on the hierarchy view, the embedding props, the document contract
and the icons and exports, went over the merged work before 0.7.0. What they proved, and what
was done, each with a test that fails on the code before it:

| Found | Done |
|---|---|
| A line to a note made Show all throw, unmounting the editor, and failed every interactive HTML export of such a document | A line to what has no cell yet is not followed |
| A box added from the hierarchy inside a fold, or below a folded box, was not drawn, so its name never opened | It is shown as search shows an element |
| A box added in a group could land on a box outside it, the group grown over it | What is beside the grown group moves along (the room maker) |
| A **+** was offered on a line into a card's inside, which does nothing | `canInsert`: only lines whose ends share a canvas |
| A standalone `HierarchyCanvas` could never call `onRename` | `renamingId` / `onRenamingChange` |
| Every pick in the hierarchy laid the whole level out again (1.5 s at 4,000 elements) | Laid out by the document's content, not its selection |
| The `ref`'s setters read their state as of the last render; `save()` mid-save answered for an older document; `exportAs` after `update()` used the old key setting | Each reads what was just set |
| `export: false` left the panels' CSV and Markdown downloads | Gone with the Export menu |
| A `var()` set on the host's container, or `transparent`, exported a dark page under light cards, or black lines | Worked out in the editor at export time; else the theme's own preset |
| `meta.level: "C2"` was dropped | Read as `"container"`, with a note |
| A client beside an actor read as the context level, while the export drew it as a container | One rule for all three |
| The `c4-level` check ignored a host's own frames | It counts with the registry's kinds |
| A legend meaning could be cut in half an emoji | Cut by characters |
| A host's stroke-path icon could carry a `<script>` into an exported HTML page (older than this work) | Refused unless path data; every SVG attribute escaped |
| A kilobyte of nested `<use>` froze every reader | Refused past 5,000 elements |
| PNG and PDF stretched a picture icon; a name beside an edge icon ran off the page; `toString` as an icon crashed exports | Each fixed |

Left as they are: a dependency chain over about 1,100 deep overflows the hierarchy's recursion,
in Show all and the HTML export; such documents are not expected.
