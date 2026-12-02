# Design Document

## Overview

Air-writing is a mode controller (like scrub and theremin) driven by the gesture state machine. It has three parts:

1. **Ink capture** (`airtext/ink.ts`) – turns fingertip positions into smoothed strokes and draws them live.
2. **Recognition** (`airtext/recognize.ts`) – renders the strokes to a clean image and runs `tesseract.js` on it.
3. **Commit** – adds a `TextOverlay` (typed text or an ink image) to the store.

Honest expectation: Tesseract is designed for printed text, so recognition of air-written words will be hit-and-miss. Block capitals written large work best. The "keep handwriting" option means the feature **always works** in a demo, and recognition is a bonus when it succeeds.

## States

```mermaid
stateDiagram-v2
  [*] --> Writing: ILoveYou (600–1500 ms) or T
  Writing --> Writing: Pointing_Up = pen down, other = pen up
  Writing --> Recognising: Open_Palm 500 ms (≥1 stroke)
  Writing --> [*]: Closed_Fist 500 ms (cancel)
  Recognising --> Confirming: result ready
  Confirming --> [*]: Thumb_Up (typed) / Thumb_Down (ink) / Closed_Fist (cancel)
```

## Ink capture (`airtext/ink.ts`)

- Coordinate mapping (pure): `frameX = clamp((tip.x - 0.15) / 0.7, 0, 1)`, same for y. `tip` is landmark 8, already mirrored.
- Smoothing: EMA (alpha 0.5) and drop points closer than 0.004 (normalised) to the previous one.
- Pen state: down while the gesture is `Pointing_Up` (with the same 100 ms flicker tolerance as the gesture machine); a pen-up breaks the stroke.
- `strokes: { x: number; y: number }[][]` in normalised frame coordinates.
- Drawing: on the preview canvas, after the video frame, draw each stroke with quadratic curves through midpoints, `lineCap/lineJoin = "round"`, width 1.2% of frame width, white with a soft dark shadow. A cursor dot is drawn at the current fingertip.

## Recognition (`airtext/recognize.ts`)

- On app start (after the Start click), create a Tesseract worker in the background: `createWorker("eng")`, then `setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!? ", tessedit_pageseg_mode: "7" /* single line */ })`.
- `renderForOcr(strokes)`: find the bounding box, add 15% padding, draw black strokes on a white offscreen canvas scaled so the ink is ~160 px tall, line width ~8% of ink height.
- `recognize(strokes) → { text, confidence }`: run the worker on the canvas; trim and uppercase the text.
- Stretch goal (optional task): **letter-by-letter mode.** A pen-up pause longer than 0.8 s ends a letter; each letter is recognised separately with `pageseg_mode: "10"` (single character). This is usually more accurate for air-writing.

## Commit

- Typed text: `addOverlay({ start: playhead, duration: 3, content: { kind: "text", text }, x: 0.5, y: 0.85 })`.
- Handwriting: render the strokes at full frame size on a transparent canvas → `ImageBitmap` stored in the side registry → `content: { kind: "ink", imageId }`, `x/y` unused (drawn full-frame).
- Single `store.commit(..., "Add text")`.
- The playback engine's `renderFrame` already draws overlays (editor-core design); the exporter includes them automatically.

## Edge cases

- Open palm with no strokes → ignored (hint "Write something first").
- Hand lost for 2 s while writing → keep the strokes and wait (don't cancel – the user may be resting their arm).
- Tesseract worker not ready yet → show "Loading recognition…", and still allow "keep handwriting".

## Testing strategy

- **Unit tests:** coordinate mapping and clamping; smoothing drops tiny movements; pen up/down splitting into strokes with flicker tolerance; bounding box and padding in `renderForOcr`'s pure helper.
- **Manual:** write "HI", "OK", "WOW" in good light; check the ink follows the finger with no visible lag; accept as text and as ink; undo; export.
