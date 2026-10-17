# patchplan — v1 plan

## One sentence

A single static web page where you author a sound system in a fast, spreadsheet-like grid,
and it compiles to a printable handoff document.

## What this is

An **author-first** design tool. You design a system that does not exist yet — channels,
mixes/buses, matrix, mains, FX, DCAs/mute groups, the physical patch — and the tool:

1. gives you a surface fast enough to actually type a 28-channel system into, and
2. **derives** everything that can be derived (bus matrix, both-ends patch, output list,
   label sheet, equipment counts) instead of making you hand-write it, and
3. prints a document another person can implement from without you present.

It is, honestly, an opinionated spreadsheet fork that compiles to a printable document.

## What this is not (v1)

Explicitly out of scope, not "later in v1":

- importing an existing `.scn` scene file
- generating a `.scn` for USB loading (deferred — see below)
- any live console connection, OSC, or bridge daemon
- drift audit against a real desk
- console-agnostic adapters / X-Air / other desks
- hosted or multi-user collaboration
- stage plot editor, signal-flow diagram
- the `scnplot` scene parser

## Origin and why the scope shrank

Started as "read and write and plot a whole live sound setup". Four rounds of adversarial
review (product, live-sound domain, architecture, prior art) plus a focused review of the
authoring UX produced three findings that reshaped it:

1. **Console import should not be the authoring path.** A hand-maintained mirror of the desk
   is a liability: the moment it is stale it is worse than nothing, because people trust the
   sheet over the desk. For *documenting an existing room*, import-first wins. But the
   fundamental need here is **design something new and hand it off**, which is author-first.
2. **A blank canvas dies at channel 6–9.** A form-per-channel designer costs 2.5–4 hours to
   build a 28-channel system, against 35–45 minutes in the spreadsheet the user already has.
   The only version that survives is a paste-tolerant grid that *derives* the outputs. The
   abandonment cliff is the third time duplicating a row costs more than a few keystrokes.
3. **The printed document is the product.** Paper survives a dark room, no wifi, and 1%
   battery. Everything else is in service of the print.

## Design decisions

- **Vocabulary is Midas M32-shaped** so a future scene export can map 1:1. Take exact counts
  (channels, aux in, bus, matrix, FX slots, DCAs, mute groups) off the actual desk. Never
  assert a count from memory.
- **Numbers are derived, not typed.** Channel number = position in the list. Spare channels
  stay in the list named `SPARE`, so numbering stays contiguous and reordering can never
  desynchronise the patch or the label sheet.
- **Nothing is stored that can be derived.** Outputs derive from mixes/matrix/mains. The
  label sheet derives from names. Counts derive from the channel list.
- **Fields carry their provenance in principle** — the tool must not pretend to know what it
  cannot. In v1 the honest version of this is: fields the tool cannot compute are visibly
  empty and flagged, never silently filled with a plausible default.
- **No colour-only encoding.** `✓` / `·`, never a tinted cell.
- **Plain HTML/CSS/JS, no build step, no TypeScript, no monorepo, no CI.** Annual student
  volunteer turnover makes a toolchain a bus-factor machine. It must run from `file://` and
  off a USB stick.
- **The downloaded JSON file is the real persistence.** `localStorage` dies on a shared or
  incognito chapel machine.

## Data model

```
System      name, venue, designedBy, date, desk, firmware, powerDrops, notes
Channel     number(derived), name, sourceType, sourceModel, position,
            standRequired, phantom, stageSocket, mixes[]
Mix (bus)   number, name, destinationType, outSocket, destination
Matrix      number, name, source, outSocket, destination
Main        name, outSocket, destination
FX slot     slot, type, purpose, source, ret
Group       kind(DCA|Mute), number, name, members
```

Derived, never stored: bus/mix matrix, both-ends patch, output list, label sheet,
equipment counts, validation flags.

### Fields deliberately not present in v1

Colour (selected, never read by an implementer) · per-channel notes (99% blank) ·
**send levels** (at design time the decision is on/off; levels are set at the desk) ·
gain · stand type per channel (only the *count* is read — derived) · 48V is a checkbox here
because it is a *plan* noted at design time, not a fact read from a desk.

## Authoring surface

v1, in priority order:

1. **Paste TSV from the clipboard into the grid** — doubles as Excel import. Biggest lever.
2. **Inline cells; `Enter` adds a row; `Tab`/arrows navigate.** Never a modal.
3. **Cross-matrix mix assignment** — channels × mixes, click to toggle.
4. **Templates** — "4-piece band", "Sunday worship", "conference".
5. **Duplicate row**, and **clone a whole system** from a saved JSON.
6. **Reorder** (move up/down) with patch and label sheet following automatically.

### Two safety rails

- Duplicate `stageSocket` or duplicate output socket assignments are **flagged**, not
  silently allowed.
- Channels missing a name, a source type, or a stage socket are flagged.

## The printed handoff (A4, dark-room legible)

1. **Input list** — one line per cable: ch, name, source, model, position, **stage end and
   console channel on the same line**. One line per physical cable, not two tables.
2. **Bus/mix matrix** — channels × mixes, `✓` cells; each mix also shows its destination and
   output socket.
3. **Output list** — socket, source, destination.
4. **Label sheet** — M32 scribble-strip 5-character set as a cut-out grid, matching the input
   list exactly.
5. **Derived counts** — by type: XLR runs, DIs, stands. Cable *lengths* are not derivable
   from a channel list and are therefore out of scope, not guessed.

Header stamped with system name, venue, designed-by, date, desk, schema version.
High contrast, bold channel numbers, 12pt+, no colour-only encoding.

Not in v1: signal-flow diagram (goes stale, prints badly at small sizes) — a numbered
`1→2→3` chain per source instead. FX routing detail. Branding.

## Persistence

`localStorage` autosave on every edit, plus explicit **JSON download** and **open file**.
An uninvited "download your file" prompt roughly every tenth edit, dismissible.

## Build order

1. Scaffold: `index.html`, `style.css`, `app.js`. No build step. No analytics, no webfonts,
   no service worker.
2. Grid: inline editing, TSV paste, templates, duplicate/clone, reorder.
3. Derivation: bus matrix, both-ends patch, output list, counts, duplicate flagging.
4. Print stylesheet + the five documents.
5. Save/load JSON + autosave + download prompt.

**Stop-and-use gate.** Design one real service setup, print it, hand it to an assistant with
no explanation. If they implement it correctly, v1 is done. Everything after that is guesswork.

## Deferred, and why

- **Scene generation for USB.** Wanted eventually. The honest framing is *"author a new
  mode/event offline instead of hand-dialling 40 channels"*, **not** disaster recovery —
  restore is a copy problem, not a generation problem, and a generated `.scn` is the least
  reliable restore path available.
- **Import an existing `.scn`.** The right answer for documenting the room as it currently
  is. A different product from this one; would reuse `scnplot`'s parser.
- **Signal-flow diagram, stage plot.** Print-led, later.
- **Modes** (Sunday / concert / funeral / conference). Each mode differs in the console
  *and* the physical room, so a mode is a short card: system file + physical delta + power
  state. Not a "variant" of one document.

## Known risks

- **Data-entry abandonment** at channel 6–9 if duplication is slow. Mitigation: TSV paste and
  templates are v1 features, not roadmap items.
- **Turnover.** Owner of record should be the staff coordinator, one URL owned by the *role*,
  a printed master in a binder in the amp room. Semester reset: re-open the file, retake
  photos, delete dead content.
- **The document rotting.** Mitigation: derive everything derivable; the only hand-maintained
  content is the design itself, which *is* the thing being communicated.
- **It must beat the spreadsheet.** It does so by deriving the matrix, patch, labels and
  counts that would otherwise be hand-written — not by being prettier.
