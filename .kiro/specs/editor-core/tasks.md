# Implementation Plan

- [x] 1. Set up the project
  - Create a Vite + TypeScript (strict) project with the folder layout from `structure.md`.
  - Add dependencies: `@mediapipe/tasks-vision`, `vitest`. Add `npm test` and `npm run build` scripts.
  - Add an MIT `LICENSE` file and a minimal `README.md`.
  - Create `index.html` with the layout regions (preview, bin, camera, HUD, timeline) and the Start button.
  - _Requirements: 1.1_

- [x] 2. Build the timeline model and store
- [x] 2.1 Implement `timeline/model.ts`
  - Types from the design doc; pure functions `appendVideo`, `splitAt`, `rippleDeleteAt`, `addAudioClip`, `addOverlay`, `clipAt`, `duration`.
  - Keep video clips contiguous after every edit.
  - _Requirements: 5.1, 8.1, 8.2, 9.3_
- [x] 2.2 Write unit tests for the timeline model
  - Split in the middle, near edges (no-op within 0.1 s), on audio clips; ripple delete closes gaps; append order.
  - _Requirements: 8.1, 8.2, 9.3_
- [x] 2.3 Implement `app/store.ts` with undo/redo and subscriptions, plus tests
  - _Requirements: 9.1, 9.2, 9.4_

- [x] 3. Implement the command bus and keyboard shortcuts
  - `app/commands.ts` with `register(name, handler)` and `dispatch(name)`.
  - Keyboard map from Requirement 12.
  - _Requirements: 12.1, 12.2_

- [x] 4. Build the media bin
  - Drag-and-drop and "Add media" button; read duration and make a thumbnail via a hidden `<video>` + canvas.
  - Selection highlight; `nextBinItem` command.
  - _Requirements: 4.1, 4.2, 4.3_

- [x] 5. Build the playback engine and preview
  - Hidden video elements per source, `createMediaElementSource` once, master gain, AudioContext clock.
  - `renderFrame(time)` draws video + overlays to the preview canvas.
  - Play/pause, seeking, clip switching with pre-seek, scheduled audio clips.
  - Wire the `playPause` and `dropSelected` commands.
  - _Requirements: 5.1, 7.1, 7.2, 7.3_

- [x] 6. Build the timeline view
  - Ruler, three tracks, playhead, video thumbnails, audio waveforms (precompute peaks), overlay labels, auto-scroll.
  - Click on the ruler to move the playhead (mouse fallback).
  - Wire the `split`, `rippleDelete`, `undo`, `redo` commands; cut-point highlight animation.
  - _Requirements: 8.3, 10.1, 10.2, 10.3_

- [x] 7. Checkpoint: the whole editor works with the keyboard only
  - Run all tests. Manually: add 2 videos, drop both, scrub with arrows, split, delete, undo, play.

- [x] 8. Add hand tracking
- [x] 8.1 Implement `vision/handTracker.ts`
  - Start button flow: camera permission, AudioContext resume, model load with a loading indicator and error/retry banners.
  - `GestureRecognizer` in VIDEO mode, 2 hands, `requestVideoFrameCallback` loop, emit `HandFrame`.
  - _Requirements: 1.2, 1.3, 1.4, 2.4_
- [x] 8.2 Implement `vision/handGeometry.ts` with tests
  - Mirror x, correct handedness for the mirrored view, pinch distance normalised by hand size (landmark 0→9 distance), EMA smoothing.
  - _Requirements: 6.3_
- [x] 8.3 Implement `ui/cameraPreview.ts`
  - Mirrored webcam with the hand skeleton drawn (use the MediaPipe hand connections).
  - _Requirements: 2.1_

- [ ] 9. Build the gesture state machine
- [x] 9.1 Implement `vision/gestureMachine.ts`
  - Modes, gesture→command table, dwell, flicker debounce, cooldown, score threshold, two-hand priority, two-stage `ILoveYou` hold, progress output.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 11.1_
- [~] 9.2 Write unit tests with synthetic HandFrame sequences
  - Fires once after dwell; flicker doesn't reset; label change cancels; no repeat without release; low score ignored; both fists → rippleDelete not dropSelected.
  - _Requirements: 3.1, 3.2, 3.3, 3.4_
- [~] 9.3 Build the HUD and help overlay
  - Mode badge, gesture name, progress ring (colour change for the two-stage hold), hint text, cheat sheet overlay.
  - _Requirements: 2.2, 2.3, 3.5_

- [~] 10. Implement the scrub controller
  - Enter on `Pointing_Up`, relative fingertip mapping with EMA, throttled preview seek, exit after 250 ms without pointing.
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [~] 11. Checkpoint: the whole editor works with gestures only
  - Run all tests. Manually go through every gesture in `tests/MANUAL.md` in normal and dim lighting; tune dwell and threshold defaults.

- [~] 12. Implement export
  - `export/exporter.ts`: real-time render, canvas stream + audio destination, MediaRecorder with MIME type fallbacks, progress UI, editing locked, download.
  - _Requirements: 11.1, 11.2, 11.3, 11.4_

- [~] 13. Final checkpoint
  - Export an edit with 2 clips and a split; confirm audio and video are in sync in the downloaded file.
