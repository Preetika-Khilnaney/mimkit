# Implementation Plan

Prerequisite: editor-core tasks 1–11 are done. Can be built before or after the theremin spec.

- [ ] 1. Implement ink capture
- [ ] 1.1 Write `airtext/ink.ts`
  - Pure helpers: coordinate mapping, EMA smoothing with a minimum point distance, pen up/down stroke splitting with flicker tolerance.
  - Live drawing of strokes and the cursor dot on the preview canvas.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
- [ ] 1.2 Write unit tests for the ink helpers
  - _Requirements: 2.2, 2.4_

- [ ] 2. Implement the air-writing mode controller
  - Register `enterAirText` (one-hand `ILoveYou`, released between 600 and 1500 ms) and `T` with mouse-as-pen.
  - Pause playback on enter; writing frame and hint; cancel on `Closed_Fist` 500 ms; finish on `Open_Palm` 500 ms; keep strokes if the hand is lost.
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [ ] 3. Checkpoint: ink appears live on the video and can be committed as handwriting
  - Temporarily commit straight to an ink overlay on finish. Check it plays back and exports.
  - _Requirements: 4.1, 4.3, 4.4_

- [ ] 4. Add recognition
- [ ] 4.1 Write `airtext/recognize.ts`
  - Add `tesseract.js`; background worker creation after Start; whitelist and single-line mode; `renderForOcr`; `recognize()` returning text and confidence.
  - _Requirements: 3.1, 3.2, 3.5_
- [ ] 4.2 Build the confirm step
  - Show the recognised text; `Thumb_Up` typed, `Thumb_Down` ink, `Closed_Fist` cancel; low-confidence path offers only ink or cancel.
  - _Requirements: 3.3, 3.4, 4.1, 4.2, 4.3_

- [ ] 5. Final checkpoint
  - Write "HI" and "WOW", accept one as text and one as ink, undo, redo, export and check both appear in the file.
  - _Requirements: 4.4_

- [ ]* 6. (Optional) Letter-by-letter recognition mode
  - A pen-up pause over 0.8 s ends a letter; recognise each letter as a single character; show letters appearing one by one.
  - _Requirements: 3.1_
