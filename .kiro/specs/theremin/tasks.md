# Implementation Plan

Prerequisite: editor-core tasks 1–11 are done (gesture machine, store, playback engine, timeline view).

- [x] 1. Implement the mapping module
- [x] 1.1 Write `theremin/mapping.ts`
  - Settings and ControlPoint types, `usable()`, pitch with scale snapping and hysteresis, volume curve, vibrato from pinch, EMA smoothing, `noteName`, `scaleNoteFrequencies`.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 3.1, 3.2_
- [x] 1.2 Write unit tests for mapping
  - Range ends = A2/A5; snapped values are always scale notes; hysteresis; free mode; defaults with no left hand; `noteName`.
  - _Requirements: 2.1, 2.4, 3.1_

- [x] 2. Build the synth graph
  - `buildThereminGraph(ctx, settings)` usable with both `AudioContext` and `OfflineAudioContext`.
  - Three tones, LFO vibrato, generated reverb IR, delay with feedback, analyser tap on the live graph.
  - Smooth parameter updates with `setTargetAtTime`; fade out when the right hand is lost.
  - _Requirements: 2.5, 2.7, 3.3, 3.4_

- [x] 3. Checkpoint: playable instrument
  - Temporary keyboard mode `M`: mouse Y controls pitch. Confirm it sounds good in each tone and scale.
  - _Requirements: 1.6_

- [x] 4. Implement the theremin mode controller
  - Register `enterTheremin` (both `Open_Palm`, 600 ms) in the gesture machine; countdown; stop on both `Closed_Fist`; auto-stop at the end of the timeline or after 2 s without hands.
  - Block Edit-mode commands while active.
  - Drive the live synth from HandFrames via `mapping.ts`.
  - Duck video audio during the take and restore it afterwards.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 6.1_

- [x] 5. Implement the take recorder
- [x] 5.1 Write `theremin/recorder.ts`
  - Record control points against timeline time; discard takes under 0.5 s; render with `OfflineAudioContext` using `buildThereminGraph` plus a 2.5 s tail; register the buffer; commit `addAudioClip` labelled "Theremin take N".
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 6.2_
- [x] 5.2 Write unit tests for the recorder's pure logic
  - Point timing relative to take start; clip start position; short-take discard.
  - _Requirements: 5.1, 5.6_

- [x] 6. Build the theremin UI
  - Pitch guide with scale lines and the current note name, volume bar, waveform scope, recording badge with elapsed time.
  - Settings popover (scale, tone, echo, reverb, video volume during takes), saved to `localStorage` inside try/catch.
  - Distinct colour for take clips on the audio track.
  - _Requirements: 3.5, 4.1, 4.2, 4.3, 5.3_

- [x] 7. Final checkpoint
  - Record a take over a video, play it back, check sync (clap test), split and undo the take, export and confirm the take is in the WebM file.
  - _Requirements: 5.2, 5.5_
