import type { HandFrame } from "../vision/types";
import { createEma } from "../vision/handGeometry";

export const SCRUB_ALPHA = 0.35;
export const SCRUB_EXIT_MS = 250;
export const INDEX_TIP = 8;

export type ScrubOptions = {
  alpha?: number;
  sensitivity?: number;
  exitMs?: number;
};

export type ScrubContext = {
  /** Seconds of timeline currently visible; a full camera sweep maps to this. */
  visibleDuration: number;
  /** Total timeline duration in seconds. */
  duration: number;
};

export type ScrubResult = {
  /** New playhead, or null if no pointing hand was seen in this frame. */
  playhead: number | null;
  /** True once pointing has been absent for `exitMs`. */
  exit: boolean;
};

export type ScrubController = {
  /** Begin a scrub session from the given playhead. The anchor is taken on the first pointing frame. */
  enter(playhead: number): void;
  update(frame: HandFrame, ctx: ScrubContext): ScrubResult;
  setSensitivity(value: number): void;
  readonly active: boolean;
};

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

export function createScrubController(opts: ScrubOptions = {}): ScrubController {
  const alpha = opts.alpha ?? SCRUB_ALPHA;
  const exitMs = opts.exitMs ?? SCRUB_EXIT_MS;
  let sensitivity = opts.sensitivity ?? 1.0;
  const ema = createEma(alpha);
  let active = false;
  let anchorTime = 0;
  let anchorX: number | null = null;
  let lastPointingT: number | null = null;
  let lastNotPointingStart: number | null = null;

  return {
    get active() {
      return active;
    },
    setSensitivity(v) {
      sensitivity = v;
    },
    enter(playhead) {
      active = true;
      anchorTime = playhead;
      anchorX = null;
      lastPointingT = null;
      lastNotPointingStart = null;
      ema.reset();
    },
    update(frame, ctx) {
      if (!active) return { playhead: null, exit: false };
      const hand = frame.hands
        .filter((h) => h.gesture === "Pointing_Up" && h.landmarks[INDEX_TIP])
        .sort((a, b) => b.score - a.score)[0];
      if (!hand) {
        lastNotPointingStart ??= lastPointingT ?? frame.t;
        if (frame.t - lastNotPointingStart >= exitMs) {
          active = false;
          return { playhead: null, exit: true };
        }
        return { playhead: null, exit: false };
      }
      lastNotPointingStart = null;
      lastPointingT = frame.t;
      const smoothed = ema.next(hand.landmarks[INDEX_TIP]!.x);
      anchorX ??= smoothed;
      const t = anchorTime + (smoothed - anchorX) * ctx.visibleDuration * sensitivity;
      return { playhead: clamp(t, 0, ctx.duration), exit: false };
    },
  };
}
