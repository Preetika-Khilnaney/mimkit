import { describe, expect, it } from "vitest";
import {
  correctHandedness,
  createEma,
  handSize,
  mirrorLandmarks,
  pinchDistance,
} from "../src/vision/handGeometry";
import type { Landmark } from "../src/vision/types";

function hand(overrides: Record<number, Landmark> = {}): Landmark[] {
  const lms = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lms[0] = { x: 0.5, y: 0.8, z: 0 };
  lms[9] = { x: 0.5, y: 0.5, z: 0 };
  for (const [k, v] of Object.entries(overrides)) lms[Number(k)] = v;
  return lms;
}

describe("handGeometry", () => {
  it("mirrors x and leaves y/z", () => {
    const out = mirrorLandmarks([{ x: 0.2, y: 0.3, z: 0.4 }]);
    expect(out[0]!.x).toBeCloseTo(0.8);
    expect(out[0]!.y).toBe(0.3);
    expect(out[0]!.z).toBe(0.4);
  });

  it("swaps handedness for the unmirrored camera input", () => {
    expect(correctHandedness("Left")).toBe("right");
    expect(correctHandedness("Right")).toBe("left");
  });

  it("normalises pinch distance by hand size", () => {
    const small = hand({ 4: { x: 0.5, y: 0.4, z: 0 }, 8: { x: 0.5, y: 0.45, z: 0 } });
    expect(handSize(small)).toBeCloseTo(0.3);
    expect(pinchDistance(small)).toBeCloseTo(0.05 / 0.3);
    // Same hand scaled 2x gives the same normalised value.
    const big = small.map((p) => ({ x: p.x * 2, y: p.y * 2, z: p.z * 2 }));
    expect(pinchDistance(big)).toBeCloseTo(pinchDistance(small));
  });

  it("returns Infinity for a degenerate hand", () => {
    expect(pinchDistance(hand({ 0: { x: 0.5, y: 0.5, z: 0 } }))).toBe(Infinity);
  });

  it("EMA seeds with the first value then smooths", () => {
    const ema = createEma(0.35);
    expect(ema.next(1)).toBe(1);
    expect(ema.next(0)).toBeCloseTo(0.65);
    ema.reset();
    expect(ema.next(5)).toBe(5);
  });
});
