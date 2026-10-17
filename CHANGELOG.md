# Changelog

Handover notes for whoever runs this next. Newest first.

## v1 — 2026-10-17

First working version. Author a sound system and print a handoff pack.

**Authoring**

- Inputs grid with inline editing. `Enter` on the last row adds a row and moves focus
  into it; arrow keys move between rows; `Tab` moves across.
- Paste a TSV block from a spreadsheet into any cell — it fills right and down from
  there and extends the grid as needed.
- Three templates: 4-piece band, Sunday worship, conference.
- Reorder rows (↑ ↓), duplicate a row, delete a row. Channel numbers follow row order,
  so reordering can never desynchronise the patch or the label sheet.
- Mix assignment works two ways: type numbers in the channel's `Mixes` cell, or click
  the channels × mixes grid.

**Derived (never typed)**

- Bus/mix matrix, both-ends patch, output list, 5-character scribble-strip label sheet,
  equipment counts (mics, DIs, stands, 48V, sockets, mixes, outputs).

**Printed handoff (A4 portrait)**

- Cover head with system name, venue, designer, date, desk, firmware, schema version.
- Input list — one line per cable, both ends on the line.
- Mix assignment matrix with a destination footer row.
- Outputs, FX, DCAs/mute groups, label sheet on its own page for cutting.
- An *Unresolved before build* sheet listing anything still missing.

**Safety rails**

- Duplicate stage sockets and duplicate output sockets are flagged, not silently allowed.
- Channels missing a name, a source, or a stage end are flagged.
- A mix with channels assigned but no output socket or destination is flagged.

**Persistence**

- `localStorage` autosave on every edit.
- `Download JSON` / `Open JSON`. **The downloaded file is the real copy.**
- A dismissible download prompt appears after ten edits.
- `Ctrl`/`Cmd` + `S` downloads.

**Deliberately not here**

- No build step, no dependencies, no network, no analytics, no webfonts, no service
  worker. It runs from `file://` and off a USB stick.
- No `.scn` import or generation, no live console connection, no signal-flow diagram,
  no stage plot, no multi-user. See `PLAN.md` for why each was cut or deferred.

**Verified**

- Loads with no console errors (also no accessibility warnings).
- Paste extends the grid and parses mix lists.
- Deleting a mix shifts higher channel assignments down and drops references to the
  deleted mix — assignments are positional, so they can never silently repoint.
- `Open JSON` survives a truncated or hand-edited file by filling in defaults.
- The `@media print` block was checked against the real DOM: chrome and tabs hidden,
  only the pack renders, label sheet forced onto its own page.
