# EQ Stack

Interactive prototype of a compact digital guitar pedal: two stackable 7-band EQs, foot-switchable scenes, and a real Web Audio signal path. Built to try the hardware idea before cutting metal.

The pedal opens in **Play**. **Edit** is where the curves live. Hold **Edit** (or press E) to open it, and tap **Back to Play** (or Esc) to leave.

## Play

The display shows `Preset n`, the order (`1 → 2` or `2 → 1`), and a live curve for each EQ in signal order: the first stage on the left, the second on the right. Swap slides those panels. A bypassed EQ is dim and marked BYP. SET on a curve means that block is stored in the current preset. Stepping onto an empty slot changes nothing. The enclosure reads right to left, like a pedal on the floor: the input jack and the Gain knob are on the right, the display is in the middle, and the Volume knob and output jack are on the left. Tap a knob to aim it at EQ 1, then EQ 2, then overall. Turn it to set that target. After a few quiet seconds it returns to overall. Hold EQ 1 or EQ 2 and, while it is down, Volume steps the bands and Gain sets the selected band. Let go to keep the curve. A short tap still toggles the EQ. Drag a knob, use the wheel, or the arrow keys; the value shows on the display for a moment. There is no loop row on the pedal. Suggested setups live in the Preset guide under the pedal, and nothing there loads until you ask. A loaded slot still shows only its number.

- **Footswitches in two staggered rows.** The front row, closest to you, is EQ 1, EQ 2, Boost. Behind them, sitting in the gaps, are Swap and Preset. Each has an LED above it. The display and the Preset switch say `Preset n`.
- **Hold EQ 1 and Preset** (keys 1 and 4) saves EQ 1 into this preset, or clears it if it was already stored. Cleared means the next time you land on this preset, EQ 1 is left as it is. **Hold EQ 2 and Preset** (keys 2 and 4) does the same for EQ 2. A tap of one switch still only does that switch. Feedback is `EQ 1 SAVED` or `EQ 1 CLEARED`.
- **Boost** is the right-hand switch on the front row, or hold B. It stays on while you hold, and drops when you let go.
- **Ride** a band by tapping its curve, or press D. Tap more frequencies to stack a series. − / + moves only those bands. Left and right step the stops (each band, then Lows, Mids, Highs, then a saved set). Esc or D exits. **Keep** stores a series on the preset.
- **Volume** is the knob on the output side, the only level trim. While Boost is held, the display shows the set level. **Edit** is the small button at the back right.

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
