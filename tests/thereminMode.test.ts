import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCommands, dispatch, register, setCommandGate } from "../src/app/commands";
import { createStore } from "../src/app/store";
import { appendVideo, type MediaSource } from "../src/timeline/model";
import { createGestureMachine } from "../src/vision/gestureMachine";
import type { HandFrame } from "../src/vision/types";
import {
  COUNTDOWN_SECONDS,
  NO_HANDS_TIMEOUT_MS,
  createThereminController,
  type LiveSynth,
  type TakeHooks,
} from "../src/theremin/mode";

const source: MediaSource = { id: "s1", kind: "video", name: "a", url: "u", duration: 10, thumb: "" };

function setup(withClip = true) {
  const store = createStore();
  if (withClip) store.commit(appendVideo(store.getState().project, source), "place");
  let playing = false;
  const engine = {
    play: vi.fn(() => {
      playing = true;
    }),
    pause: vi.fn(() => {
      playing = false;
    }),
    isPlaying: () => playing,
  };
  const synth: LiveSynth = {
    output: {} as AudioNode,
    setControls: vi.fn(),
    fadeOut: vi.fn(),
    start: vi.fn(),
    dispose: vi.fn(),
  };
  const hooks: TakeHooks = { start: vi.fn(), point: vi.fn(), stop: vi.fn() };
  const videoGains: number[] = [];
  let clock = 0;
  const hint = vi.fn();
  const c = createThereminController({
    store,
    engine,
    setVideoGain: (g) => videoGains.push(g),
    createSynth: () => synth,
    hooks,
    hint,
    now: () => clock,
  });
  return { store, engine, synth, hooks, videoGains, c, hint, setClock: (t: number) => (clock = t) };
}

const hand = (side: "left" | "right", y: number, gesture = "None") => ({
  side,
  gesture,
  score: 0.9,
  landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y, z: 0 })),
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  clearCommands();
});

describe("theremin mode controller", () => {
  it("counts down 3-2-1, then starts playback and the take (Req 1.1, 1.2)", () => {
    const t = setup();
    t.c.enter("hands");
    expect(t.store.getState().mode).toBe("theremin");
    expect(t.c.getSnapshot()).toMatchObject({ phase: "countdown", countdown: COUNTDOWN_SECONDS });
    vi.advanceTimersByTime(1000);
    expect(t.c.getSnapshot().countdown).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(t.c.getSnapshot().countdown).toBe(1);
    expect(t.engine.play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(t.c.phase).toBe("recording");
    expect(t.engine.play).toHaveBeenCalledTimes(1);
    expect(t.hooks.start).toHaveBeenCalledWith(expect.objectContaining({ timelineTime: 0 }));
  });

  it("ducks video audio during the take and restores it afterwards (Req 6.1)", () => {
    const t = setup();
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    expect(t.videoGains).toEqual([0.3]);
    t.c.stop("gesture");
    expect(t.videoGains).toEqual([0.3, 1]);
  });

  it("stop ends playback, notifies the recorder hook and returns to Edit (Req 1.3)", () => {
    const t = setup();
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    t.c.stop("gesture");
    expect(t.engine.isPlaying()).toBe(false);
    expect(t.hooks.stop).toHaveBeenCalledWith({ reason: "gesture", endTime: 0 });
    expect(t.store.getState().mode).toBe("edit");
    expect(t.c.phase).toBe("idle");
  });

  it("cancelling during the countdown records nothing", () => {
    const t = setup();
    t.c.enter("hands");
    t.c.stop("gesture");
    vi.advanceTimersByTime(5000);
    expect(t.engine.play).not.toHaveBeenCalled();
    expect(t.hooks.start).not.toHaveBeenCalled();
    expect(t.hooks.stop).not.toHaveBeenCalled();
    expect(t.store.getState().mode).toBe("edit");
  });

  it("stops automatically when playback reaches the end of the timeline (Req 1.4)", () => {
    const t = setup();
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    t.engine.pause(); // the engine pauses itself at the end...
    t.store.set({ playhead: 10 }); // ...and then publishes the final playhead
    expect(t.hooks.stop).toHaveBeenCalledWith({ reason: "end", endTime: 10 });
    expect(t.c.phase).toBe("idle");
  });

  it("stops after 2 s without hands and keeps the take (Req 1.5)", () => {
    const t = setup();
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    t.setClock(1000);
    t.c.handleFrame({ t: 1000, hands: [hand("right", 0.5)] });
    t.setClock(1000 + NO_HANDS_TIMEOUT_MS);
    vi.advanceTimersByTime(500);
    expect(t.c.phase).toBe("recording");
    t.setClock(1000 + NO_HANDS_TIMEOUT_MS + 1);
    vi.advanceTimersByTime(500);
    expect(t.hooks.stop).toHaveBeenCalledWith(expect.objectContaining({ reason: "noHands" }));
    expect(t.c.phase).toBe("idle");
  });

  it("drives the synth and recorder from hand frames", () => {
    const t = setup();
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    t.c.handleFrame({ t: 0, hands: [hand("right", 0.1), hand("left", 0.1)] });
    expect(t.synth.setControls).toHaveBeenCalled();
    expect(t.hooks.point).toHaveBeenCalledTimes(1);
    const p = (t.hooks.point as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(p.freq).toBeCloseTo(880, 0);
    t.c.handleFrame({ t: 33, hands: [hand("left", 0.5)] });
    expect(t.synth.fadeOut).toHaveBeenCalled();
  });

  it("mouse fallback uses volume 0.7 and mouse Y for pitch (Req 1.6)", () => {
    const t = setup();
    t.c.enter("mouse");
    t.c.setMouseY(0); // top of the preview = highest note
    expect(t.synth.setControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ vol: 0.7, vibrato: 0, freq: expect.closeTo(880, 0) }),
    );
    t.c.toggle(); // M again stops
    expect(t.c.phase).toBe("idle");
  });

  it("refuses to start on an empty timeline with a hint", () => {
    const t = setup(false);
    expect(t.store.getState().project).toBeDefined();
    t.c.enter("hands");
    expect(t.c.phase).toBe("idle");
    expect(t.hint).toHaveBeenCalled();
  });

  it("does not start when the engine cannot play", () => {
    const t = setup();
    t.engine.play.mockImplementation(() => {});
    t.c.enter("hands");
    vi.advanceTimersByTime(3000);
    expect(t.c.phase).toBe("idle");
    expect(t.hooks.start).not.toHaveBeenCalled();
    expect(t.store.getState().mode).toBe("edit");
  });
});

describe("command gate and gestures", () => {
  it("vetoes commands except stopTheremin when the gate is installed (Req 1.7)", () => {
    const store = createStore();
    const run = vi.fn();
    register("split", run);
    register("stopTheremin", run);
    setCommandGate((n) => store.getState().mode !== "theremin" || n === "stopTheremin");
    store.set({ mode: "theremin" });
    expect(dispatch("split")).toBe(false);
    expect(dispatch("stopTheremin")).toBe(true);
    store.set({ mode: "edit" });
    expect(dispatch("split")).toBe(true);
  });

  const twoHands = (t: number, gesture: string): HandFrame => ({
    t,
    hands: [
      { side: "left", gesture, score: 0.9, landmarks: [] },
      { side: "right", gesture, score: 0.9, landmarks: [] },
    ],
  });

  it("both Open_Palm 600 ms enters theremin; in theremin only both fists stop", () => {
    const m = createGestureMachine();
    const fired: string[] = [];
    for (let t = 0; t <= 600; t += 50) fired.push(...m.update(twoHands(t, "Open_Palm")).commands);
    expect(fired).toEqual(["enterTheremin"]);

    m.setMode("theremin");
    const inMode: string[] = [];
    for (let t = 1000; t <= 1700; t += 50) {
      inMode.push(...m.update({ t, hands: [{ side: "left", gesture: "Victory", score: 0.9, landmarks: [] }] }).commands);
    }
    for (let t = 2000; t <= 2700; t += 50) inMode.push(...m.update(twoHands(t, "Open_Palm")).commands);
    expect(inMode).toEqual([]);
    for (let t = 3000; t <= 3600; t += 50) inMode.push(...m.update(twoHands(t, "Closed_Fist")).commands);
    expect(inMode).toEqual(["stopTheremin"]);
  });
});
