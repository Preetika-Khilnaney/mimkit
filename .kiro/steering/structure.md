---
inclusion: always
---

# Project structure

```
/
├── index.html
├── src/
│   ├── main.ts                  # Start button, wires everything together
│   ├── app/
│   │   ├── store.ts             # Project state + undo/redo history
│   │   └── commands.ts          # Command bus (gestures + keyboard dispatch here)
│   ├── timeline/
│   │   ├── model.ts             # Pure: clips, split, place, overlays (unit tested)
│   │   └── view.ts              # Canvas/DOM timeline rendering
│   ├── playback/
│   │   └── engine.ts            # Plays video clips, audio clips, draws preview canvas
│   ├── vision/
│   │   ├── handTracker.ts       # Camera + MediaPipe GestureRecognizer loop
│   │   ├── gestureMachine.ts    # Pure: dwell, cooldown, mode routing (unit tested)
│   │   └── handGeometry.ts      # Pure: pinch distance, mirroring, smoothing
│   ├── theremin/
│   │   ├── mapping.ts           # Pure: hand → frequency/volume, scale snapping
│   │   ├── synth.ts             # Web Audio graph
│   │   └── recorder.ts          # Records synth output into an audio clip
│   ├── airtext/
│   │   ├── ink.ts               # Stroke capture + live drawing
│   │   └── recognize.ts         # tesseract.js wrapper
│   ├── export/
│   │   └── exporter.ts          # canvas.captureStream + audio mix → WebM
│   └── ui/
│       ├── hud.ts               # Mode, gesture, dwell ring, cheat sheet
│       ├── cameraPreview.ts     # Mirrored webcam + hand skeleton
│       └── mediaBin.ts          # Loaded files, selection
├── tests/                       # Vitest, mirrors src/ for pure modules
└── .kiro/                       # Specs and steering – keep committed, never gitignore
```

Keep modules small. If a file passes ~300 lines, split it.
