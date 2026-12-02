---
inclusion: always
---

# Product: MimKit

MimKit is a browser-based video editor controlled entirely by hand gestures seen through the webcam. The user never needs the keyboard or mouse after a single "Start" click.

It stitches together three technologies that don't normally meet:

1. **Computer vision** – real-time hand tracking and gesture recognition (MediaPipe).
2. **Non-linear video editing** – a timeline with clips, a playhead, splitting, text overlays and export.
3. **Sound synthesis** – a theremin played with the hands in mid-air (Web Audio API). The performance is recorded straight onto the timeline as an audio track.

## Headline features (in priority order)

1. **Theremin mode** – right hand height controls pitch, left hand height controls volume, pinch adds vibrato. The video plays while the user performs, and the result lands on the audio track in sync.
2. **Gesture editing** – drop a clip from the media bin onto the timeline, scrub the playhead, play/pause, split, undo.
3. **Air-writing** – the user writes a word in the air with their index finger. The ink appears on the video live, then is recognised and becomes a text overlay.
4. **Export** – render the edit (video + text + theremin audio) to a downloadable WebM file.

## Principles

- **No accidental edits.** Every discrete command requires a gesture to be held steady for a short dwell time, with a visible progress ring. Continuous controls (scrub, theremin) only work inside their own mode.
- **Always show the user what the system sees.** A small camera preview with the hand skeleton, the current mode and the recognised gesture are always visible.
- **Every gesture has a keyboard fallback.** This helps with debugging, accessibility, and demos in bad lighting.
- **Sound musical by default.** The theremin snaps to a musical scale unless the user switches to free mode.
- **Plain, professional naming and UI.** No novelty or seasonal theming in names, copy or visuals.

## Out of scope

- Multiple video tracks, transitions, colour grading, effects on video.
- Server-side anything. The app is 100% client-side and must be hostable on free static hosting (GitHub Pages / Vercel).
- Paid APIs or services of any kind.

## Naming

- The product name is **MimKit** (capital M, capital K; no "e"). Use it in the page title, README and UI.
