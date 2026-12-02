import { describe, expect, it } from "vitest";
import { createGestureMachine } from "../src/vision/gestureMachine";
import type { GestureCommand } from "../src/vision/gestureMachine";
import type { HandFrame } from "../src/vision/types";

type H = { gesture: string; score?: number };

function frame(t: number, ...hands: H[]): HandFrame {
  return {
    t,
    hands: hands.map((h, i) => ({
      side: i === 0 ? "left" : "right",
      gesture: h.gesture,
      score: h.score ?? 0.9,
      landmarks: [],
    })),
  };
}

/** Feed frames every `step` ms from `from` to `to` inclusive; returns all fired commands. */
function run(
  m: ReturnType<typeof createGestureMachine>,
  from: number,
  to: number,
  hands: H[],
  step = 50,
): GestureCommand[] {
  const out: GestureCommand[] = [];
  for (let t = from; t <= to; t += step) out.push(...m.update(frame(t, ...hands)).commands);
  return out;
}

describe("gestureMachine", () => {
  it("fires once after the dwell time, not before", () => {
    const m = createGestureMachine();
    expect(run(m, 0, 350, [{ gesture: "Open_Palm" }])).toEqual([]);
    expect(run(m, 400, 400, [{ gesture: "Open_Palm" }])).toEqual(["playPause"]);
  });

  it("reports progress rising toward 1", () => {
    const m = createGestureMachine();
    m.update(frame(0, { gesture: "Open_Palm" }));
    expect(m.update(frame(200, { gesture: "Open_Palm" })).progress).toBeCloseTo(0.5);
  });

  it("a brief flicker to another label does not reset the dwell", () => {
    const m = createGestureMachine();
    run(m, 0, 150, [{ gesture: "Open_Palm" }]);
    m.update(frame(200, { gesture: "Closed_Fist" })); // single-frame flicker
    const cmds = run(m, 250, 400, [{ gesture: "Open_Palm" }]);
    expect(cmds).toEqual(["playPause"]);
  });

  it("a sustained label change cancels the pending gesture", () => {
    const m = createGestureMachine();
    run(m, 0, 200, [{ gesture: "Open_Palm" }]);
    const cmds = run(m, 250, 500, [{ gesture: "Thumb_Up" }]);
    expect(cmds).not.toContain("playPause");
    // Thumb_Up dwell counts from the change, so it fires 400ms after 250.
    expect(run(m, 550, 700, [{ gesture: "Thumb_Up" }])).toEqual(["nextBinItem"]);
  });

  it("does not repeat while held, but re-arms after release", () => {
    const m = createGestureMachine();
    const held = run(m, 0, 3000, [{ gesture: "Thumb_Down" }]);
    expect(held).toEqual(["undo"]);
    // release (no hands) longer than noHandsResetMs
    run(m, 3050, 3500, []);
    expect(run(m, 3550, 4100, [{ gesture: "Thumb_Down" }])).toEqual(["undo"]);
  });

  it("ignores hands below the score threshold", () => {
    const m = createGestureMachine();
    expect(run(m, 0, 1000, [{ gesture: "Open_Palm", score: 0.3 }])).toEqual([]);
  });

  it("two fists fire rippleDelete and never dropSelected", () => {
    const m = createGestureMachine();
    const cmds = run(m, 0, 1000, [{ gesture: "Closed_Fist" }, { gesture: "Closed_Fist" }]);
    expect(cmds).toEqual(["rippleDelete"]);
  });

  it("one fist fires dropSelected", () => {
    const m = createGestureMachine();
    expect(run(m, 0, 500, [{ gesture: "Closed_Fist" }])).toEqual(["dropSelected"]);
  });

  it("ILoveYou held to 1500ms exports, with stage 1 after 600ms", () => {
    const m = createGestureMachine();
    expect(m.update(frame(0, { gesture: "ILoveYou" })).stage).toBe(0);
    expect(m.update(frame(700, { gesture: "ILoveYou" })).stage).toBe(1);
    expect(run(m, 750, 1500, [{ gesture: "ILoveYou" }])).toEqual(["export"]);
  });

  it("ILoveYou released between 600ms and 1500ms enters air text", () => {
    const m = createGestureMachine();
    run(m, 0, 900, [{ gesture: "ILoveYou" }]);
    const cmds = run(m, 950, 1200, []);
    expect(cmds).toEqual(["enterAirText"]);
  });

  it("ILoveYou released before 600ms fires nothing", () => {
    const m = createGestureMachine();
    run(m, 0, 400, [{ gesture: "ILoveYou" }]);
    expect(run(m, 450, 800, [])).toEqual([]);
  });
});
