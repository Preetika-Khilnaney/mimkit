# Design Document

## Overview

MimKit is a single-page, client-side TypeScript app. Three loops run in parallel:

1. **Vision loop** (`handTracker.ts`) – runs MediaPipe `GestureRecognizer.recognizeForVideo()` on each new webcam frame (`requestVideoFrameCallback`), producing a `HandFrame`.
2. **Gesture state machine** (`gestureMachine.ts`) – consumes `HandFrame`s and emits either discrete **commands** (to the command bus) or **continuous updates** (to the active mode controller).
3. **Render loop** (`requestAnimationFrame`) – the playback engine draws the preview canvas; the timeline view and HUD redraw when state changes.

```mermaid
flowchart LR
  Cam[Webcam] --> HT[handTracker]
  HT -->|HandFrame| GM[gestureMachine]
  KB[Keyboard] --> CB
  GM -->|discrete commands| CB[Command bus]
  GM -->|continuous updates| MC[Mode controllers: scrub / theremin / airtext]
  CB --> Store[(Store + undo)]
  MC --> Store
  Store --> TV[Timeline view]
  Store --> PE[Playback engine]
  PE --> Preview[Preview canvas]
  PE --> Exp[Exporter]
```

## Data model (`timeline/model.ts`, pure)

```ts
type MediaSource = { id: string; kind: "video"; name: string; url: string; duration: number; thumb: string };

type VideoClip = { id: string; sourceId: string; start: number; inPoint: number; outPoint: number };
type AudioClip = { id: string; bufferId: string; start: number; inPoint: number; outPoint: number; label: string };
type TextOverlay = {
  id: string; start: number; duration: number;
  content: { kind: "text"; text: string } | { kind: "ink"; imageId: string };
  x: number; y: number; // normalised 0–1 position on frame, default 0.5, 0.85
};

type Project = { videoTrack: VideoClip[]; audioTrack: AudioClip[]; textTrack: TextOverlay[] };
```

- Clip length = `outPoint - inPoint`. Video clips on the video track are kept **contiguous** (no gaps; `start` recomputed after every edit). Audio clips and overlays are positioned freely and may overlap.
- Pure functions, all returning a new `Project`: `appendVideo`, `splitAt(project, time)`, `rippleDeleteAt`, `addAudioClip`, `addOverlay`, `clipAt(track, time)`, `duration(project)`.
- Large binary data (AudioBuffers, ink images) is held in a side registry keyed by id, never in `Project`, so undo snapshots stay cheap.

## Store and undo (`app/store.ts`)

- Holds `{ project, playhead, mode, selectedBinIndex, bin }`.
- `commit(newProject, label)` pushes the old project onto an undo stack (limit 100) and clears redo.
- Subscribers are notified on change.

## Command bus (`app/commands.ts`)

Named commands: `playPause`, `dropSelected`, `nextBinItem`, `split`, `rippleDelete`, `undo`, `redo`, `export`, `toggleHelp`, `enterTheremin`, `enterAirText`, plus mode-specific ones defined in other specs. Gestures and keyboard both call `dispatch(name)`.

## Gesture state machine (`vision/gestureMachine.ts`, pure)

Input per frame:

```ts
type HandFrame = {
  t: number; // ms
  hands: { side: "left" | "right"; gesture: string; score: number; landmarks: { x: number; y: number; z: number }[] }[];
};
```

(Landmarks already mirrored, `side` already corrected for mirroring – done in `handGeometry.ts`.)

Modes: `edit` | `scrub` | `theremin` | `airtext` | `exporting`.

**Gesture → command table (Edit mode):**

| Gesture | Hands | Dwell | Command |
|---|---|---|---|
| `Open_Palm` | one | 400 ms | `playPause` |
| `Closed_Fist` | one | 400 ms | `dropSelected` |
| `Closed_Fist` | both | 600 ms | `rippleDelete` |
| `Thumb_Up` | one | 400 ms | `nextBinItem` |
| `Thumb_Down` | one | 400 ms | `undo` |
| `Victory` | one | 400 ms | `split` |
| `Pointing_Up` | one | 150 ms | enter `scrub` (continuous) |
| `Open_Palm` | both | 600 ms | `enterTheremin` (theremin spec) |
| `ILoveYou` | one | 600 ms | `enterAirText` (air-text spec) |
| `ILoveYou` | both | 600 ms | `toggleHelp` |
| `ILoveYou` | one, held | 1500 ms | `export` – implemented as a second stage of the same hold: release at 600–1500 ms → air-text; keep holding → export. The ring changes colour at 600 ms to show this. |

Two-hand gestures take priority: if both hands show the same gesture, the two-hand rule is evaluated and the one-hand rule is suppressed.

**Algorithm:**
- Keep `pending = { key, since }` where `key = gesture + handCount`. If the key is unchanged and `t - since >= dwell`, emit once and set `lastFired = key`.
- Cooldown: don't emit `key` again while `lastFired === key`. Clear `lastFired` when the key changes or no hands are present for more than 200 ms.
- Debounce label flicker: a single frame with a different label (or `None`) within 100 ms does not reset `pending`.
- Output also includes `progress` (0–1) for the HUD ring.
- Mode controllers register an exit gesture (e.g. scrub exits when `Pointing_Up` is gone for 250 ms).

## Scrub controller

- On enter: `anchorX = fingertip.x` (landmark 8), `anchorTime = playhead`.
- Each frame: `smoothedX = ema(fingertip.x, alpha = 0.35)`; `playhead = clamp(anchorTime + (smoothedX - anchorX) * visibleDuration * sensitivity, 0, duration)`. Default sensitivity 1.0.
- The playback engine seeks the preview (throttled to one seek per 50 ms).

## Playback engine (`playback/engine.ts`)

- One hidden `<video>` element per media source, `muted = false`, with audio routed through `createMediaElementSource` (once per element) → master `GainNode` → `AudioContext.destination`.
- Playing: on each rAF, compute the current video clip from the playhead; ensure the right `<video>` is playing at `inPoint + (playhead - clip.start)`; on clip boundaries, switch elements (pre-seek the next one ~0.5 s early to avoid stalls). The playhead advances from `AudioContext.currentTime` (the master clock).
- Audio clips: schedule `AudioBufferSourceNode`s with `start(when, offset, duration)` when play begins; stop all on pause.
- The preview canvas (e.g. 1280×720) draws the current video frame (`drawImage(video)`, letterboxed), then active text overlays (text: white with dark outline, 6% of frame height; ink: draw the stored image).
- `renderFrame(time)` is reused by the exporter.

## Exporter (`export/exporter.ts`)

- Real-time render: set mode `exporting`, seek to 0, play the timeline.
- Video: `previewCanvas.captureStream(30)`.
- Audio: a `MediaStreamAudioDestinationNode` connected to the master gain.
- Combine the tracks into one `MediaStream` → `MediaRecorder` (`video/webm;codecs=vp9,opus`, fall back to `vp8,opus`) → collect chunks → on end, create a Blob and download `mimkit-export.webm`.
- Progress = playhead / duration. Export takes as long as the edit (acceptable for short demo edits; noted in the UI).

## UI layout

```
┌──────────────────────────────────────────┬─────────────┐
│                                          │ Media bin   │
│        Preview canvas (16:9)             │ (thumbnails)│
│                                          ├─────────────┤
│                                          │ Camera +    │
│                                          │ skeleton    │
├──────────────────────────────────────────┴─────────────┤
│ HUD: [Mode] [Gesture ●progress ring] [hint text]       │
├────────────────────────────────────────────────────────┤
│ Ruler  0s      5s      10s      15s                    │
│ Video  [clip A      ][clip B   ]                       │
│ Audio        [~~~waveform~~~]                          │
│ Text            [HELLO]                                │
└────────────────────────────────────────────────────────┘
```

Dark neutral theme, one accent colour, system font. Plain labels.

## Error handling

- Camera denied or model load failure → banner with a retry button; keyboard fallback stays live.
- No hands for over 2 s while in a continuous mode → return to Edit mode safely (theremin recording stops and keeps what was recorded).
- `MediaRecorder` mime type unsupported → try the fallbacks, else show a message.

## Testing strategy

- **Vitest unit tests:** `timeline/model.ts` (append, split edge cases, ripple delete, contiguity), `store.ts` (undo/redo), `gestureMachine.ts` (dwell fires once, flicker tolerance, cooldown, two-hand priority, two-stage ILoveYou hold) using synthetic `HandFrame` sequences, `handGeometry.ts` (mirroring, pinch, EMA).
- **Manual test checklist** in `tests/MANUAL.md`: lighting conditions, each gesture, full demo flow.
