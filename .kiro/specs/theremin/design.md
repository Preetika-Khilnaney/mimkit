# Design Document

## Overview

The theremin has two halves:

1. **Live synth** (`theremin/synth.ts`) – a real-time Web Audio graph the user hears while playing.
2. **Take recorder** (`theremin/recorder.ts`) – instead of recording audio with `MediaRecorder`, it records the **control data** (pitch, volume, vibrato) against timeline time on every vision frame. When the take ends, it re-renders that data into an `AudioBuffer` with an `OfflineAudioContext` using the same synth graph.

Why record control data instead of audio:
- **Perfect sync.** Each control point is stamped with the timeline time it was played at, so there's no `MediaRecorder` start latency to compensate for (meets the 50 ms requirement easily).
- **Clean take.** The take never contains the video's audio.
- **Re-renderable.** Later the user could change the tone or scale of an existing take (stretch goal).

```mermaid
flowchart LR
  HF[HandFrame] --> MAP[mapping.ts: hand → freq, vol, vibrato]
  MAP --> LIVE[Live synth → speakers]
  MAP --> REC[Recorder: control points + timeline time]
  REC -->|take ends| OFF[OfflineAudioContext render]
  OFF --> BUF[AudioBuffer]
  BUF --> STORE[Store: addAudioClip]
```

## Mapping (`theremin/mapping.ts`, pure)

```ts
type ThereminSettings = {
  scale: "minorPentatonic" | "major" | "naturalMinor" | "free";
  root: number;          // MIDI note, default 45 (A2)
  rangeSemitones: number; // default 36
  tone: "classic" | "warm" | "bright";
  echo: boolean; reverb: boolean;
  videoDuck: number;     // default 0.3
};

type ControlPoint = { t: number; freq: number; vol: number; vibrato: number }; // t = timeline seconds
```

- `usable(y) = clamp((y - 0.1) / 0.8, 0, 1)` – the middle 80% of the frame.
- Pitch: `semis = (1 - usable(rightHand.y)) * rangeSemitones`. If the scale isn't `free`, snap `semis` to the nearest note in the scale (intervals: minor pentatonic `[0,3,5,7,10]`, major `[0,2,4,5,7,9,11]`, natural minor `[0,2,3,5,7,8,10]`, repeated per octave). Use hysteresis: only change note when the raw value is more than 0.6 semitones past the midpoint, to stop flicker between neighbours. `freq = 440 * 2 ** ((root + semis - 69) / 12)`.
- Use the wrist-to-middle-knuckle midpoint (landmarks 0 and 9) as the hand's y, not the fingertip – it's steadier.
- Volume: `vol = usable(leftHand.y)` inverted (higher = louder), eased with `vol ** 1.5` for a natural curve. No left hand → 0.7.
- Vibrato: `pinch = clamp((dist(4, 8) / handSize - 0.2) / 0.6, 0, 1)`; `vibrato = pinch` (0–1). The synth sets the LFO depth to `freq × 0.009 × vibrato` Hz, which is about ±15 cents at full vibrato. No left hand → 0.
- Smoothing: EMA on y values, alpha 0.4.
- `noteName(freq)` → e.g. "A3", for the pitch guide.
- `scaleNoteFrequencies(settings)` → list for drawing guide lines.

## Synth graph (`theremin/synth.ts`)

Built by a function `buildThereminGraph(ctx: BaseAudioContext, settings)`, so the **same code** builds both the live graph and the offline render graph:

```
osc (type by tone) ──► lowpass filter (warm: 1800 Hz, bright: 3500 Hz, classic: bypass)
   ▲                         │
   │ frequency               ▼
lfo (5.5 Hz) ► lfoGain     ampGain (volume) ──► dry ──────────────► out
                             │
                             ├──► delay (0.28 s, feedback 0.35, wet 0.3) ──► out   [if echo]
                             └──► convolver (generated IR, wet 0.25) ──► out       [if reverb]
```

- Reverb impulse response is generated in code (2.5 s of stereo noise with exponential decay) – no audio files needed.
- Live updates use `setTargetAtTime(value, now, 0.03)` for frequency (gives the glide) and `0.02` for volume, avoiding clicks.
- Right hand lost → `ampGain.gain.setTargetAtTime(0, now, 0.03)`.
- Live `out` → theremin bus → master gain → speakers. An `AnalyserNode` taps the bus for the scope.

## Recorder (`theremin/recorder.ts`)

- `start(timelineTime)`: clear points; remember `takeStart`.
- On every HandFrame during the take: push `{ t: playhead, freq, vol, vibrato }` (vol = 0 when the right hand is missing).
- `stop()`: if duration < 0.5 s → discard. Otherwise:
  - `const off = new OfflineAudioContext(2, ceil(duration * 48000), 48000)`.
  - `buildThereminGraph(off, settings)`; for each point, `linearRampToValueAtTime` on frequency, volume and LFO depth at `t - takeStart`. (Apply the same snapping already baked into `freq`.)
  - Add 2.5 s of tail so reverb/echo ring out, then `startRendering()` → `AudioBuffer`.
  - Register the buffer in the side registry, compute waveform peaks, `store.commit(addAudioClip(...), "Theremin take")`.

## Mode controller

- Lives with the other mode controllers and is driven by the gesture state machine.
- States: `countdown` (3 s; cancel with both fists) → `recording` → back to `edit`.
- On `recording` start: duck the video's element gain to `settings.videoDuck`; start playback; `recorder.start(playhead)`.
- On stop: stop playback, restore video gain, `recorder.stop()`.
- Keyboard fallback `M`: mouse Y over the preview drives pitch, volume fixed at 0.7.

## UI

- **Pitch guide:** a narrow vertical canvas to the right of the preview. Scale notes as lines with labels on octaves, the current pitch as a moving dot, the current note name in large text.
- **Volume bar** and a **scope** (from the `AnalyserNode`) below the guide.
- **Recording badge** with elapsed time in the HUD.
- **Settings panel:** a small popover (scale, tone, echo, reverb, video volume during takes). Settings persist in `localStorage` (wrapped in try/catch).
- Audio clips from takes are drawn in a distinct accent colour on the audio track.

## Error handling

- AudioContext suspended → resume it on entering the mode (it was unlocked by the Start click).
- No hands for 2 s → stop and keep the take.
- Offline render fails → show a message and keep the control points so the user can retry.

## Testing strategy

- **Unit tests (`mapping.ts`):** usable-range clamping; frequency at top/bottom = A5/A2; scale snapping returns only scale notes; hysteresis prevents flicker at a boundary; free mode doesn't snap; volume curve; no-left-hand defaults; `noteName`.
- **Unit tests (recorder logic):** short takes discarded; points are relative to `takeStart`; clip is placed at `takeStart`.
- **Manual:** play a take over a clip, then play the timeline back and check the sync by ear with a clap in the video; export and check the take is in the file.
