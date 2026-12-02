import { describe, expect, it } from "vitest";
import { createScrubController } from "../src/app/scrub";
import type { HandFrame } from "../src/vision/types";

function frame(t: number, x: number | null, gesture = "Pointing_Up"): HandFrame {
  if (x === null) return { t, hands: [] };
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  landmarks[8] = { x, y: 0.5, z: 0 };
  return { t, hands: [{ side: "right", gesture, score: 0.9, landmarks }] };
}
const ctx = { visibleDuration: 10, duration: 30 };

describe("scrub controller", () => {
  it("anchors on first pointing frame (no jump)", () => {
    const c = createScrubController();
    c.enter(5);
    expect(c.update(frame(0, 0.3), ctx).playhead).toBe(5);
  });

  it("maps relative movement with smoothing", () => {
    const c = createScrubController({ alpha: 1 });
    c.enter(5);
    c.update(frame(0, 0.3), ctx);
    expect(c.update(frame(16, 0.4), ctx).playhead).toBeCloseTo(6);
    const s = createScrubController();
    s.enter(5);
    s.update(frame(0, 0.3), ctx);
    // EMA alpha 0.35: smoothed = 0.3 + 0.35*0.1
    expect(s.update(frame(16, 0.4), ctx).playhead).toBeCloseTo(5 + 0.035 * 10);
  });

  it("applies sensitivity and clamps to [0, duration]", () => {
    const c = createScrubController({ alpha: 1, sensitivity: 2 });
    c.enter(1);
    c.update(frame(0, 0.5), ctx);
    expect(c.update(frame(16, 0.0), ctx).playhead).toBe(0);
    expect(c.update(frame(32, 1.0), ctx).playhead).toBe(11);
    c.setSensitivity(10);
    expect(c.update(frame(48, 1.0), ctx).playhead).toBe(30);
  });

  it("exits after 250 ms without pointing and tolerates brief loss", () => {
    const c = createScrubController();
    c.enter(0);
    c.update(frame(0, 0.5), ctx);
    expect(c.update(frame(100, null), ctx).exit).toBe(false);
    expect(c.update(frame(200, 0.5, "Open_Palm"), ctx).exit).toBe(false);
    expect(c.update(frame(260, 0.5), ctx).exit).toBe(false);
    expect(c.update(frame(300, null), ctx).exit).toBe(false);
    const r = c.update(frame(510, null), ctx);
    expect(r).toEqual({ playhead: null, exit: true });
    expect(c.active).toBe(false);
  });

  it("does nothing when not active", () => {
    const c = createScrubController();
    expect(c.update(frame(0, 0.5), ctx)).toEqual({ playhead: null, exit: false });
  });
});
