# EQ Stack

Interactive prototype of a compact digital guitar pedal: two stackable 7-band EQs, foot-switchable scenes, and a real Web Audio signal path. Built to try the hardware idea before cutting metal.

The pedal opens in **Play**. **Edit** is where the curves live. Hold **Edit** (or press E) to open it, and tap **Back to Play** (or Esc) to leave.

## Play

What you see from standing height: two EQ lamps, the scene name and bank, and three footswitches. Each switch is labeled with exactly what a tap will do. There is one level control, output, adjusted with − and +. No band sliders, and no draggable knobs anywhere.

- **Tap** a footswitch — release before about a third of a second — and it does the labeled action.
- **Hold** any footswitch and a boost comes up (a few dB of level plus a touch of gain). Release and you are back on the scene. The boost amount is set in Edit. A quick tap never leaves the boost on, and a hold never also fires the tap.
- **Scene Jump** (default): A, B, and C recall the three scenes in the current bank. The lit switch is the one you are on. Tap A+B or B+C (release both quickly) to change bank. Edit also has a Bank button.
- **Stomp + Scene:** A turns EQ 1 off if it is on (and the reverse), B does the same for EQ 2, C steps to the next scene. The labels follow the mode.
- The screen flashes when the scene changes. The loop keeps playing through scene, stomp, boost, and Play/Edit changes. Levels, bands, bypass, order, and the amp all ramp, so the graph is not reconnected underneath the loop.

## Edit

Hold **Edit** until the button fills, or press E. Tap **Back to Play** or the nameplate **Play** button, or press Esc.

Everything from the workshop is here, still tap-only − / + / = (hold − or + to repeat):

- Seven bands per EQ (100 Hz–6.4 kHz, ±15 dB), gain, and level. Tap a band on the curve to select it. `< PREV` / `NEXT >` walks gain → bands → level. `=` zeros the selected control. **Flatten** zeros the seven bands on the focused EQ.
- Order swap, focus, both-curves view, amp + cab.
- Scene Jump vs Stomp + Scene, bank, save, overwrite (confirm tap), factory reset (confirm tap).
- Output level, and the hold-boost level and gain.

## Scenes and loops

Six factory scenes (Clean Sparkle Boost, Mid-Hump OD, Stacked Lead, Fat Neck Push, Scooped Crunch, Flat Unity). Edits stay on the scene. **Save** writes the rig to `localStorage` under `eq-stack.v1`. Older saves still load; output level and boost settings are filled in with defaults until the next save.

Loops are synthesized in the page (clean chords, blues riff, rock chug, lead lick). **Rec** captures a short mic take and loops it through the pedal. The mic is never connected to the output, so it cannot feed back.

### Keys

Play:

| Key | Action |
| --- | --- |
| 1 2 3 | Tap footswitch A B C. Hold for boost |
| ↑ ↓ | Output level |
| ← → | Previous / next loop |
| 0 | Output level to 0 |
| Space | Play / stop |
| E | Edit |

Edit:

| Key | Action |
| --- | --- |
| ← → | Previous / next parameter |
| ↑ ↓ | Raise / lower the selected value |
| 0 | Reset the selected control to 0 |
| 1 2 3 | Footswitches A B C (hold still boosts) |
| Space | Play / stop |
| Esc | Back to Play |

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
