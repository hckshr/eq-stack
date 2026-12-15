# EQ Stack

Interactive prototype of a compact digital guitar pedal: two stackable 7-band EQs, foot-switchable scenes, and a real Web Audio signal path. Built to try the hardware idea before cutting metal.

The pedal opens in **Play**. **Edit** is where the curves live. Hold **Edit** (or press E) to open it, and tap **Back to Play** (or Esc) to leave.

## Play

The screen shows the preset number and name, the order (`1 → 2` or `2 → 1`), and a live curve for each EQ. A bypassed EQ is dim and marked BYP. SET on a curve means that block is stored in the current preset. A fresh pedal has six empty slots: the screen says `PRESET n` and `Empty`, and stepping onto one changes nothing, so you can land on the slot you want and store into it. Under the screen, one row of knobs: **EQ 1 Gain**, master **Out** (larger, in the center), and **EQ 2 Gain**. Each EQ’s own level stays at unity. Drag a knob, use the wheel, or the small − / +. There is no loop row on the pedal. Suggested setups live in the Preset guide under the pedal, and nothing there loads until you ask.

- **Four footswitches in a square.** Bottom row: 1 toggles EQ 1 (left), 2 toggles EQ 2 (right), each with a status LED. Top row: 3 swaps the series order (left), 4 cycles to the next of the six presets (right). The screen flashes and shows `PRESET n · NAME`.
- **Hold 1 and 4** (two fingers, or keys 1 and 4) saves EQ 1 into this preset, or clears it if it was already stored. Cleared means the next time you land on this preset, EQ 1 is left as it is. **Hold 2 and 4** does the same for EQ 2. A tap of one switch still only does that switch. Feedback is `EQ 1 SAVED` or `EQ 1 CLEARED`.
- **Boost** is the small switch beside the knobs, or hold B. It stays on while you hold, and drops when you let go.
- **Ride** a band by tapping its curve, or press D. Tap more frequencies to stack a series. − / + moves only those bands. Left and right step the stops (each band, then Lows, Mids, Highs, then a saved set). Esc or D exits. **Keep** stores a series on the preset.
- **Out** is the center knob, the only output trim. While Boost is held, the face shows the set level under the boosted reading.

## Edit

Hold **Edit** until the button fills, or press E. Tap **Back to Play** or the nameplate **Play** button, or press Esc.

Everything from the workshop is here, still tap-only − / + / = (hold − or + to repeat):

- Seven bands per EQ (100 Hz–6.4 kHz, ±15 dB) and gain. Tap a band on the curve to select it. `< PREV` / `NEXT >` walks gain → bands. `=` zeros the selected control. **Flatten** zeros the seven bands on the focused EQ. Per-EQ level stays at 0 dB.
- Order swap, focus, both-curves view, amp + cab.
- Save, overwrite (confirm tap), and factory reset (confirm tap).
- Output level, the hold-boost level and gain, and the custom band sets for this scene.

## Scenes and loops

A new install has no presets stored. **Save** writes the rig to `localStorage` under `eq-stack.v1`. Anything already saved is kept as-is, including older files that still mention expression or MIDI. Those fields are ignored. The Preset guide lists five suggested setups (Clean Sparkle Boost, Mid-Hump OD, Stacked Lead, Fat Neck Push, Flat Unity) with their bands and gain. Older saves that stored a per-EQ volume still load; that trim is reset to unity. **Load into this slot** copies one into the preset you are on. **Clear** in Edit empties every slot. The test loops (Clean, Blues, Chug, Lead) and record sit in that guide, not on the pedal. Space still starts and stops playback.

Loops are synthesized in the page (clean chords, blues riff, rock chug, lead lick). **Rec** captures a short mic take and loops it through the pedal. The mic is never connected to the output, so it cannot feed back.

### Keys

Play:

| Key | Action |
| --- | --- |
| 1 2 3 4 | EQ 1, EQ 2, swap, next preset |
| 1+4 | Save or clear EQ 1 in the current preset |
| 2+4 | Save or clear EQ 2 in the current preset |
| B | Hold for boost |
| ↑ ↓ | Master output. While riding, cut or boost the selection |
| ← → | Previous / next loop. While riding, previous / next band or set |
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
| 1 2 3 4 | The four footswitches |
| B | Hold for boost |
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
