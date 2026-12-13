# EQ Stack

Interactive prototype of a compact digital guitar pedal: two stackable 7-band EQs, foot-switchable scenes, and a real Web Audio signal path. Built to try the hardware idea before cutting metal.

## What it does

- **EQ 1 → EQ 2** in series (or swapped). Each block is a drive into an asymmetric soft clipper, seven peaking bands (100 Hz–6.4 kHz, ±15 dB), and a post-EQ level (±15 dB). Either block can be bypassed.
- **OLED** shows the scene, chain, focused EQ, bar + curve display, gain/level, the selected control, and input/output headroom. Tap a band on the screen to select it. **FOCUS / BOTH** switches between one EQ and both curves overlaid.
- **Tap buttons only.** No draggable knobs. `< PREV` / `NEXT >` walks `GAIN → bands → LEVEL`. `−` / `+` adjust by 0.5 (hold to repeat). `=` zeros the selected control. **FLATTEN** zeros the seven bands on the focused EQ.
- **Three footswitches, two modes.** Scene Jump (default): A/B/C recall the three scenes in the current bank. A+B or B+C (or the Bank button) flips between Bank 1 and Bank 2. Stomp + Scene: A toggles EQ 1, B toggles EQ 2, C steps to the next scene.
- **Six factory scenes** (Clean Sparkle Boost, Mid-Hump OD, Stacked Lead, Fat Neck Push, Scooped Crunch, Flat Unity). Edits stay on the scene. **Save** writes the rig to `localStorage`. **Overwrite** asks for a confirm tap, then saves. **Factory** confirms, then restores the six presets.
- **Loops** are synthesized in the page (clean chords, blues riff, rock chug, lead lick). **Rec** captures a short mic take and loops it through the pedal. The mic is never connected to the output, so it cannot feed back.
- **AMP** puts a preamp and cab sim after the pedal.

### Keys

| Key | Action |
| --- | --- |
| ← → | Previous / next parameter |
| ↑ ↓ | Raise / lower the selected value |
| 0 | Reset the selected control to 0 |
| 1 2 3 | Footswitches A B C |
| Space | Play / stop |

## Develop

```bash
npm install
npm run dev
```

`npm run build` typechecks and writes the static site to `dist/`.

## Deploy

[`wrangler.jsonc`](wrangler.jsonc) is an assets-only Worker (`name: eq-stack`, `compatibility_date: 2026-01-01`, `assets.directory: ./dist`).

```bash
npm run build
npx wrangler deploy
```

That publishes to `eq-stack.hckshr.workers.dev`.
