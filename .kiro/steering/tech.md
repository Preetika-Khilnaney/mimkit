---
inclusion: always
---

# Tech stack and constraints

## Stack

- **Build:** Vite + TypeScript (strict mode). No UI framework – plain DOM + Canvas 2D.
- **Hand tracking:** `@mediapipe/tasks-vision` → `GestureRecognizer`, `runningMode: "VIDEO"`, `numHands: 2`.
  - Model: `https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task`
  - WASM: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm` (pin the version to match package.json).
  - Built-in gesture labels used: `Open_Palm`, `Closed_Fist`, `Pointing_Up`, `Victory`, `Thumb_Up`, `Thumb_Down`, `ILoveYou`, `None`.
- **Audio:** Web Audio API only (`OscillatorNode`, `GainNode`, `DelayNode`, `ConvolverNode`, `MediaStreamAudioDestinationNode`).
- **Recording/export:** `MediaRecorder` + `canvas.captureStream()`. Output is WebM. **Do not use ffmpeg.wasm** (heavy, and its multi-threaded build needs COOP/COEP headers that GitHub Pages can't set).
- **Handwriting recognition:** `tesseract.js` (runs in the browser, free).
- **Tests:** Vitest for all pure logic (timeline model, gesture state machine, theremin mapping, undo).

## Hard constraints

- Zero cost: no API keys, no paid services, no backend.
- Must run in current Chrome and Edge on a laptop webcam. Firefox is nice-to-have.
- Target 30 fps for hand tracking and preview on a mid-range laptop.

## Browser gotchas to respect

- `AudioContext` must be created or resumed inside a user click. The app has one "Start" button that also requests camera permission.
- File pickers need a real user click. Files are therefore loaded into the **media bin** by click or drag-and-drop. Gestures then move bin items onto the timeline; gestures never open a file dialog.
- `createMediaElementSource()` can only be called once per `<video>` element. Create it once and reuse the node.
- The webcam preview is mirrored for the user. Mirror x-coordinates from MediaPipe (`x = 1 - x`) before using them, and verify MediaPipe's `handedness` label against the mirrored view (it's reported from the camera's perspective).

## Code conventions

- Pure logic (no DOM, no Web APIs) lives in modules that can be unit tested.
- Gestures and keyboard shortcuts both dispatch the same named commands through one command bus. No feature reads gestures directly except the gesture state machine and the continuous-mode controllers (scrub, theremin, air-writing).
- All timeline edits go through the store so undo works for everything.
- Times are in seconds as numbers. Normalised hand coordinates are 0–1.
