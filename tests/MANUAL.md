# Manual test checklist

Automated checks (`npm test`, `npx tsc --noEmit`, `npm run build`) cover the pure logic. Everything below needs a real webcam and a browser (Chrome recommended), so it has to be run by a person.

Run `npm run dev`, open the page, click Start, allow camera access. Have two short video files ready (one with audio).

Record the result of each row for **Normal light** and **Dim light** (a single lamp or screen-lit room, face and hands still visible). Mark pass / fail / flaky.

## Gestures (Edit mode)

| # | Gesture | Hands | Hold | Expected | Normal | Dim |
|---|---|---|---|---|---|---|
| 1 | Open palm | one | 400 ms | Toggles play / pause | | |
| 2 | Closed fist | one | 400 ms | Drops the selected bin item at the end of the video track | | |
| 3 | Closed fist | both | 600 ms | Ripple-deletes the clip at the playhead. No extra clip is dropped | | |
| 4 | Thumb up | one | 400 ms | Selects the next bin item | | |
| 5 | Thumb down | one | 400 ms | Undo | | |
| 6 | Victory | one | 400 ms | Splits the clip at the playhead (cut highlight shows) | | |
| 7 | Pointing up | one | 150 ms | Enters Scrub mode. Mode badge changes | | |
| 8 | Pointing up, then move finger left/right | one | n/a | Playhead moves relative to where it started, smoothly; preview seeks | | |
| 9 | Lower the hand / stop pointing | one | 250 ms | Returns to Edit mode | | |
| 10 | I love you | both | 600 ms | Help overlay toggles | | |
| 11 | I love you, release between 600 ms and 1.5 s | one | | Ring changes colour at 600 ms. **Air text is not built yet (later spec): nothing should happen and nothing should crash** | | |
| 12 | I love you, keep holding past 1.5 s | one | 1500 ms | Starts export (see the Export section) | | |
| 13 | Open palm | both | 600 ms | **Theremin is a later spec: nothing happens yet** | | |

## Export (task 13, browser only)

Needs Chrome or Edge (WebM + MediaRecorder). Use a clip with clear audio and visible motion, ideally one with a clap or a beep that lines up with a visual event.

1. Add two videos and drop both on the timeline.
2. Scrub into the first clip and split it (Victory or `S`). The timeline now has 3 clips.
3. Press the Export button (or `I love you` held past 1.5 s).
4. Confirm: the hint shows `Exporting… N%` and editing/playback commands are ignored until it finishes.
5. When it finishes, `mimkit-export.webm` downloads and the hint shows `Export finished`.
6. Open the file in VLC or Chrome. Confirm:
   - [ ] Duration matches the timeline (within about 0.5 s).
   - [ ] Audio and video are in sync at the start, at the split, at the clip 1 → clip 2 switch, and at the end (clap/beep lands on the matching frame).
   - [ ] No audio dropouts or doubled audio at the split.
   - [ ] Audio is present in the whole file.
7. Export again immediately: it must work a second time with no sound on the speakers left over and no stuck "exporting" mode.
8. Export with an empty timeline: hint says nothing to export.

Result: pass / fail / notes: ______

## General gesture behaviour

- [ ] Ring fills during the hold and resets after firing.
- [ ] A held gesture fires once; it does not repeat until you drop the hand or change gesture.
- [ ] A brief label flicker (one bad frame) does not reset the ring.
- [ ] Changing gesture mid-hold cancels the pending command.
- [ ] Passing a hand through the frame does not trigger commands accidentally (watch for false fires while talking or reaching for the mouse).
- [ ] Hand skeleton is drawn on the mirrored camera preview and moves the same way as your hand.
- [ ] Left/right hand labels do not matter for any command above.
- [ ] Both-hand gestures never also fire the one-hand command (for example both fists must not drop a clip).
- [ ] Keyboard still works while the camera is running (Space, Enter, Tab, S, Delete, Ctrl/Cmd+Z, arrows, ?).
- [ ] Camera denied: banner with Retry appears and the keyboard keeps working.

## Full demo flow (gestures only after Start)

1. Add two videos with the Add media button or drag and drop (mouse is allowed for loading files).
2. Thumb up to select the second bin item; thumb up again to wrap to the first.
3. Closed fist: first video lands on the timeline.
4. Thumb up, closed fist: second video lands after it.
5. Pointing up and move the finger to scrub to the middle of clip 1; lower the hand.
6. Victory: clip splits.
7. Both fists: the right half is ripple-deleted and later clips close the gap.
8. Thumb down: delete is undone.
9. Open palm: preview plays with audio, clips switch without a visible stall. Open palm again: pauses.
10. Both I-love-you hands: help overlay opens and closes.

## Tuning notes

Defaults live in `src/vision/gestureMachine.ts` (`scoreThreshold` 0.6, `dwellMs` 400, two-hand dwell 600, scrub dwell 150, flicker 100 ms, no-hands reset 200 ms). `createGestureMachine(opts)` accepts overrides, and `main.ts` currently uses the defaults.

- **Score threshold (0.6).** If gestures do not register in dim light, the ring never starts: lower to about 0.5. If you see false fires, raise to 0.7. Below 0.5 expect random triggers.
- **Dwell (400 ms).** Accidental fires while moving: raise to 500–600 ms. Feels sluggish: lower to 300 ms. Do not go below about 250 ms, because hand transitions pass through other poses.
- **Flicker window (100 ms).** If the ring keeps resetting in dim light, raise to 150 ms. That also delays real changes by the same amount.
- **Scrub.** If the playhead lags, check the EMA alpha (0.35) and sensitivity (1.0) in the scrub controller. Exit time is 250 ms.
- Dim light mostly lowers scores for Pointing_Up, Victory and ILoveYou. If those fail while Open_Palm and Closed_Fist work, lower the threshold rather than the dwell.

Write down the values that worked for you and update the defaults.

## Status of this checkpoint

Automated: tests, typecheck and build pass. Live camera testing has not been done by the agent. Items 1–10 and the general behaviour list need your verification. Items 11 and 13 are expected to do nothing until the air-text and theremin specs land. Export (item 12 and the Export section) has not been run in a browser by the agent.
