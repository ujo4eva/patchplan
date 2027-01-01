# patchplan

Design a live sound system and print a document to hand off for implementation.

You author channels, mixes/buses, matrix, mains, FX and DCAs in a fast grid — or paste
straight from a spreadsheet — and patchplan derives the bus matrix, the both-ends patch, the
output list, the scribble-strip label sheet and the equipment counts, then prints the whole
thing as an A4 handoff pack.

**No build step. No dependencies. No network.** Open `index.html` in a browser, or copy the
folder onto a USB stick and open it from there.

![patchplan walkthrough](assets/demo.gif)

Sample printed output: [4-piece band handoff pack (PDF)](assets/sample-handoff-pack.pdf) —
generated from the built-in `4-piece band` template.

## Screenshots

**Inputs grid** — spreadsheet-style authoring, TSV paste, templates, and `SPARE` rows:

![Inputs grid](assets/screenshots/inputs.png)

**Mixes & Outputs** — clickable channel-to-mix matrix and derived output list:

![Mixes and outputs](assets/screenshots/mixes.png)

**Printed handoff pack (A4)** — both-ends input list, bus matrix, outputs, FX/groups, notes,
and cut-out scribble-strip labels ([download sample PDF](assets/sample-handoff-pack.pdf)):

![Printed A4 handoff pack](assets/screenshots/handoff-pack.png)

## Why

A patch sheet on paper survives a dark room, no wifi and a flat battery. The goal is a
handoff good enough that someone else can implement the system without the designer present.

## Usage

1. Open `index.html`.
2. **Setup** — system name, venue, designer, desk, firmware.
3. **Inputs** — one row per input channel. Paste a block straight from a spreadsheet, or
   start from a template. `Enter` on the last row adds a row; arrows and `Tab` navigate.
4. **Mixes & Outputs** — name the mixes, set each one's destination and output socket, and
   click the grid to assign channels to mixes.
5. **FX & Groups** — FX slots as *planned* (not wired), DCAs and mute groups.
6. **Handoff** — print. That's the deliverable.

Save your work with **Download JSON**; patchplan also autosaves to this browser, but the
downloaded file is the real copy. Reload it with **Open JSON**.

## Fields

Only what an implementer actually reads. Deliberately absent: colour, per-channel notes,
send levels, gain, stand type per channel, cable lengths. Send levels are an on/off decision
at design time — the levels themselves are set at the desk.

Channel numbers are **derived from row order**, so reordering can never desynchronise the
patch or the label sheet. Unused channels stay in the list named `SPARE` rather than being
deleted, so numbering stays contiguous the way it does on a real desk.

## Safety rails

- Duplicate stage sockets and duplicate output sockets are flagged, never silently allowed.
- Channels missing a name, source, or stage socket are flagged (`SPARE` rows are exempt from
  missing-field warnings, though duplicate sockets are still flagged).
- Mixes, matrix rows, and mains missing an output socket or destination are flagged.

## Tests

Pure-logic unit tests run with Node's built-in test runner (no dependencies):

```sh
node --test tests/patchplan.test.js
```

## Not in this version

Importing or generating a console `.scn` scene file, live console control, signal-flow
diagrams, stage plots, multiple users. See `PLAN.md` for what's deferred and why.

## Credit

Inspired by [lucaelin/scnplot](https://github.com/lucaelin/scnplot) (MIT, © 2018 Luca
Haneklau), whose scene-file renderer is the ancestor of the table machinery here.

## Licence

MIT. See `LICENSE`.
