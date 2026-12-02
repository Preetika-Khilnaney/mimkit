import type { Landmark } from "./types";

/** Mirror x so landmarks match the mirrored webcam preview (selfie view). */
export function mirrorLandmarks(landmarks: readonly Landmark[]): Landmark[] {
  return landmarks.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
}

/**
 * MediaPipe assumes a mirrored (selfie) input image when labelling handedness.
 * We feed it the raw, unmirrored camera frame, so its label is inverted
 * relative to the user's physical hand. Returns the user's real hand.
 */
export function correctHandedness(mediapipeLabel: string): "left" | "right" {
  return mediapipeLabel === "Left" ? "right" : "left";
}

function dist(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Hand size reference: wrist (0) to middle-finger MCP (9). */
export function handSize(landmarks: readonly Landmark[]): number {
  const a = landmarks[0];
  const b = landmarks[9];
  return a && b ? dist(a, b) : 0;
}

/**
 * Thumb tip (4) to index tip (8) distance divided by hand size, so it is
 * independent of distance to the camera. Returns Infinity if the hand size
 * is degenerate or landmarks are missing.
 */
export function pinchDistance(landmarks: readonly Landmark[]): number {
  const thumb = landmarks[4];
  const index = landmarks[8];
  const size = handSize(landmarks);
  if (!thumb || !index || size <= 1e-6) return Infinity;
  return dist(thumb, index) / size;
}

/** Exponential moving average filter. `alpha` in (0, 1]; higher is less smooth. */
export function createEma(alpha: number): {
  next(value: number): number;
  reset(): void;
  readonly value: number | undefined;
} {
  let current: number | undefined;
  return {
    next(value) {
      current = current === undefined ? value : alpha * value + (1 - alpha) * current;
      return current;
    },
    reset() {
      current = undefined;
    },
    get value() {
      return current;
    },
  };
}
