# EQ Stack

Interactive prototype of a compact digital guitar pedal: two stackable 7-band EQs, foot-switchable scenes, and a real Web Audio signal path. Built to try the hardware idea before cutting metal.

The pedal opens in **Play**. **Edit** is where the curves live. Hold **Edit** (or press E) to open it, and tap **Back to Play** (or Esc) to leave.

## Play

The screen shows the scene name, the bank, and a live curve for each EQ. A bypassed EQ is dim and marked BYP. Under each curve are that block's **Gain** and **Vol**, adjusted with − and +. Master output sits on the pedal row. There are no rotary knobs. The expression control is a pedal strip, the stand-in for a rocker.

- **Tap** a footswitch — release before about a third of a second — and it does the labeled action.
- **Hold** any footswitch and a boost comes up (a few dB of level plus a touch of gain). Release and you are back on the scene. A quick tap never leaves the boost on, and a hold never also fires the tap.
- **Double-tap** a footswitch (or press D) to **ride** bands without opening Edit. Tap a frequency on a curve to grab that band. Tap more frequencies to stack a series. − / + (or the pedal, if it is assigned to Bands) boosts or cuts only those bands, and the curve updates. A and B step to the previous and next stop: each band, then Lows, Mids, Highs, then any set saved on the scene. C, Esc, D, or another double-tap exits. **Keep** stores a series of two or more bands on the scene.
- **Expression.** The on-screen pedal (and `[` `]`) writes to the target named on the Screen button. Tap that button to cycle Off, EQ1 Gain, EQ1 Vol, EQ2 Gain, EQ2 Vol, Output, and Bands. MIDI does the same for its own target. **Learn** takes the next CC from a connected input (default CC 11, channel 1). MIDI catches: it takes over when the pedal passes the current value, so a scene change does not jump. Assignments are stored on the scene. The learned CC and channel are stored with the rig.
- **Scene Jump** (default): A, B, and C recall the three scenes in the current bank. Tap A+B or B+C (release both quickly) to change bank.
- **Stomp + Scene:** A turns EQ 1 off if it is on (and the reverse), B does the same for EQ 2, C steps to the next scene.
- The screen flashes when the scene changes. The loop keeps playing through scene, stomp, boost, ride, and Play/Edit changes. Levels, bands, bypass, order, and the amp all ramp.

## Edit

Hold **Edit** until the button fills, or press E. Tap **Back to Play** or the nameplate **Play** button, or press Esc.

Everything from the workshop is here, still tap-only − / + / = (hold − or + to repeat):

- Seven bands per EQ (100 Hz–6.4 kHz, ±15 dB), gain, and level. Tap a band on the curve to select it. `< PREV` / `NEXT >` walks gain → bands → level. `=` zeros the selected control. **Flatten** zeros the seven bands on the focused EQ.
- Order swap, focus, both-curves view, amp + cab.
- Scene Jump vs Stomp + Scene, bank, save, overwrite (confirm tap), factory reset (confirm tap).
- Output level, the hold-boost level and gain, and the custom band sets for this scene.

## Scenes and loops

Six factory scenes (Clean Sparkle Boost, Mid-Hump OD, Stacked Lead, Fat Neck Push, Scooped Crunch, Flat Unity). Edits stay on the scene. **Save** writes the rig to `localStorage` under `eq-stack.v1`. Older saves still load; output level and boost settings are filled in with defaults until the next save.

Loops are synthesized in the page (clean chords, blues riff, rock chug, lead lick). **Rec** captures a short mic take and loops it through the pedal. The mic is never connected to the output, so it cannot feed back.

### Keys

Play:

| Key | Action |
| --- | --- |
| 1 2 3 | Tap footswitch A B C. Hold for boost. Double-tap to ride bands |
| ↑ ↓ | Master output. While riding, cut or boost the selection |
| ← → | Previous / next loop. While riding, previous / next band or set |
| [ ] | Expression pedal down / up |
| 0 | Output to 0. While riding, zero the selection |
| D | Enter or leave band ride |
| Space | Play / stop |
| E | Edit |
| Esc | Leave band ride |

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
