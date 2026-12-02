import type { HandFrame, Landmark } from "../vision/types";
import { createEma, pinchDistance } from "../vision/handGeometry";

export type ScaleName = "minorPentatonic" | "major" | "naturalMinor" | "free";

export type ThereminSettings = {
  scale: ScaleName;
  /** MIDI note of the lowest pitch. Default 45 (A2). */
  root: number;
  /** Pitch range in semitones. Default 36 (three octaves, A2..A5). */
  rangeSemitones: number;
  tone: "classic" | "warm" | "bright";
  echo: boolean;
  reverb: boolean;
  /** Video audio gain while recording a take. Default 0.3. */
  videoDuck: number;
};

/** One sample of the performance. `t` is timeline seconds. */
export type ControlPoint = { t: number; freq: number; vol: number; vibrato: number };

export const DEFAULT_SETTINGS: ThereminSettings = {
  scale: "minorPentatonic",
  root: 45,
  rangeSemitones: 36,
  tone: "classic",
  echo: false,
  reverb: false,
  videoDuck: 0.3,
};

export const DEFAULT_VOLUME = 0.7;
export const EMA_ALPHA = 0.4;
/** Extra semitones past the midpoint required before the snapped note changes. */
export const HYSTERESIS_SEMITONES = 0.6;

const SCALE_INTERVALS: Record<Exclude<ScaleName, "free">, readonly number[]> = {
  minorPentatonic: [0, 3, 5, 7, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Middle 80% of the frame height mapped to 0..1 (0 = top of usable area). */
export function usable(y: number): number {
  return clamp((y - 0.1) / 0.8, 0, 1);
}

/** Steadier hand height: midpoint of wrist (0) and middle-finger MCP (9). */
export function handY(landmarks: readonly Landmark[]): number | undefined {
  const a = landmarks[0];
  const b = landmarks[9];
  return a && b ? (a.y + b.y) / 2 : undefined;
}

export function semitonesToFreq(root: number, semis: number): number {
  return 440 * 2 ** ((root + semis - 69) / 12);
}

/** Scale note offsets (in semitones above root), ascending, within 0..rangeSemitones. */
export function scaleOffsets(settings: ThereminSettings): number[] {
  if (settings.scale === "free") return [];
  const intervals = SCALE_INTERVALS[settings.scale];
  const out: number[] = [];
  for (let octave = 0; octave * 12 <= settings.rangeSemitones; octave++) {
    for (const i of intervals) {
      const s = octave * 12 + i;
      if (s <= settings.rangeSemitones) out.push(s);
    }
  }
  return out;
}

/** Frequencies of every scale note in range, for drawing guide lines. Empty for "free". */
export function scaleNoteFrequencies(settings: ThereminSettings): number[] {
  return scaleOffsets(settings).map((s) => semitonesToFreq(settings.root, s));
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** e.g. 440 -> "A4", 110 -> "A2". Rounds to the nearest semitone. */
export function noteName(freq: number): string {
  if (!(freq > 0) || !Number.isFinite(freq)) return "";
  const midi = Math.round(69 + 12 * Math.log2(freq / 440));
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Volume from left-hand y (higher hand = louder), eased with a 1.5 power. */
export function volumeFromY(y: number): number {
  return (1 - usable(y)) ** 1.5;
}

/** Vibrato depth 0..1 from a pinch ratio (thumb-index distance / hand size). */
export function vibratoFromPinch(pinch: number): number {
  if (!Number.isFinite(pinch)) return 0;
  return clamp((pinch - 0.2) / 0.6, 0, 1);
}

/** Raw (unsnapped) semitones above root from right-hand y. Higher hand = higher pitch. */
export function rawSemitones(y: number, rangeSemitones: number): number {
  return (1 - usable(y)) * rangeSemitones;
}

/**
 * Stateful scale snapper with hysteresis. The current note only changes once
 * the raw value is HYSTERESIS_SEMITONES past the midpoint to a neighbour
 * (capped at a quarter of the gap so close notes remain reachable).
 */
export function createSnapper(settings: ThereminSettings): { snap(semis: number): number; reset(): void } {
  const notes = scaleOffsets(settings);
  let idx = -1;
  const margin = (gap: number) => Math.min(HYSTERESIS_SEMITONES, gap / 4);
  return {
    snap(semis) {
      if (notes.length === 0) return semis;
      if (idx < 0) {
        idx = 0;
        for (let i = 1; i < notes.length; i++) {
          if (Math.abs(notes[i] - semis) < Math.abs(notes[idx] - semis)) idx = i;
        }
        return notes[idx];
      }
      for (;;) {
        if (idx + 1 < notes.length) {
          const gap = notes[idx + 1] - notes[idx];
          if (semis > notes[idx] + gap / 2 + margin(gap)) {
            idx++;
            continue;
          }
        }
        if (idx > 0) {
          const gap = notes[idx] - notes[idx - 1];
          if (semis < notes[idx] - gap / 2 - margin(gap)) {
            idx--;
            continue;
          }
        }
        break;
      }
      return notes[idx];
    },
    reset() {
      idx = -1;
    },
  };
}

export type ThereminMapper = {
  /** Map a hand frame to a control point stamped with timeline time `t` (seconds). */
  map(frame: HandFrame, t: number): ControlPoint;
  /** True if the last mapped frame contained a right hand. */
  readonly rightVisible: boolean;
  reset(): void;
};

/**
 * Stateful hand -> control mapping: EMA smoothing (alpha 0.4), scale snapping with
 * hysteresis. Right hand missing -> vol 0 (freq holds last value). Left hand
 * missing -> vol 0.7, vibrato 0.
 */
export function createThereminMapper(settings: ThereminSettings): ThereminMapper {
  const rightEma = createEma(EMA_ALPHA);
  const leftEma = createEma(EMA_ALPHA);
  const snapper = createSnapper(settings);
  let lastFreq = semitonesToFreq(settings.root, 0);
  let rightVisible = false;

  return {
    map(frame, t) {
      const right = frame.hands.find((h) => h.side === "right");
      const left = frame.hands.find((h) => h.side === "left");
      const ry = right ? handY(right.landmarks) : undefined;
      const ly = left ? handY(left.landmarks) : undefined;

      let vol = DEFAULT_VOLUME;
      let vibrato = 0;
      if (left && ly !== undefined) {
        vol = volumeFromY(leftEma.next(ly));
        vibrato = vibratoFromPinch(pinchDistance(left.landmarks));
      } else {
        leftEma.reset();
      }

      if (right && ry !== undefined) {
        rightVisible = true;
        const raw = rawSemitones(rightEma.next(ry), settings.rangeSemitones);
        lastFreq = semitonesToFreq(settings.root, snapper.snap(raw));
      } else {
        rightVisible = false;
        rightEma.reset();
        snapper.reset();
        vol = 0;
      }
      return { t, freq: lastFreq, vol, vibrato };
    },
    get rightVisible() {
      return rightVisible;
    },
    reset() {
      rightEma.reset();
      leftEma.reset();
      snapper.reset();
      rightVisible = false;
    },
  };
}
