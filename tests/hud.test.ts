import { describe, expect, it } from "vitest";
import { CHEAT_SHEET, RING_COLOR, RING_COLOR_STAGE1, hudView } from "../src/ui/hud";
import type { GestureOutput } from "../src/vision/gestureMachine";

const out = (p: Partial<GestureOutput>): GestureOutput => ({
  commands: [], progress: 0, gesture: null, stage: 0, mode: "edit", ...p,
});

describe("hudView", () => {
  it("shows mode, gesture name and progress", () => {
    const v = hudView(out({ gesture: "Victory", progress: 0.5 }), "edit");
    expect(v.modeText).toBe("Edit");
    expect(v.gestureText).toBe("Victory");
    expect(v.progress).toBe(0.5);
    expect(v.ringColor).toBe(RING_COLOR);
  });
  it("changes ring colour at stage 1", () => {
    const v = hudView(out({ gesture: "ILoveYou", stage: 1, progress: 0.2 }), "edit");
    expect(v.ringColor).toBe(RING_COLOR_STAGE1);
    expect(v.hint).toContain("export");
  });
  it("handles no output", () => {
    const v = hudView(null, "scrub");
    expect(v.gestureText).toBe("–");
    expect(v.modeText).toBe("Scrub");
  });
  it("cheat sheet covers all ten table rows", () => {
    expect(CHEAT_SHEET).toHaveLength(10);
  });
});
