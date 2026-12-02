import { describe, expect, it } from "vitest";
import {
  MIN_TAKE_SECONDS,
  buildTakeClip,
  createTakeRecorder,
  isTooShort,
  relativePoints,
  takeDuration,
} from "../src/theremin/recorder";
import { createStore } from "../src/app/store";
import { DEFAULT_SETTINGS, type ControlPoint } from "../src/theremin/mapping";

const pt = (t: number, freq = 440): ControlPoint => ({ t, freq, vol: 0.5, vibrato: 0 });

describe("recorder pure logic", () => {
  it("re-stamps points relative to take start (Req 5.1)", () => {
    const out = relativePoints([pt(10), pt(10.5), pt(11)], 10, 1);
    expect(out.map((p) => p.t)).toEqual([0, 0.5, 1]);
  });

  it("keeps only the latest pre-start point, moved to 0, and drops points past the end", () => {
    const out = relativePoints([pt(8, 100), pt(9, 200), pt(10.5, 300), pt(20, 400)], 10, 1);
    expect(out).toEqual([
      { t: 0, freq: 200, vol: 0.5, vibrato: 0 },
      { t: 0.5, freq: 300, vol: 0.5, vibrato: 0 },
    ]);
  });

  it("computes duration, never negative", () => {
    expect(takeDuration(2, 5)).toBe(3);
    expect(takeDuration(5, 2)).toBe(0);
  });

  it("places the clip at the take start (Req 5.1)", () => {
    const clip = buildTakeClip({ id: "a1", bufferId: "b1", takeStart: 4.25, bufferDuration: 6, n: 2 });
    expect(clip).toMatchObject({ start: 4.25, inPoint: 0, outPoint: 6, bufferId: "b1", label: "Theremin take 2" });
  });

  it("discards takes under 0.5 s (Req 5.6)", () => {
    expect(isTooShort(MIN_TAKE_SECONDS - 0.01)).toBe(true);
    expect(isTooShort(0)).toBe(true);
    expect(isTooShort(NaN)).toBe(true);
    expect(isTooShort(MIN_TAKE_SECONDS)).toBe(false);
  });
});

describe("take recorder", () => {
  const fakeBuffer = { duration: 3 } as unknown as AudioBuffer;
  function setup() {
    const store = createStore();
    const hints: string[] = [];
    const audioRegistry = new Map<string, AudioBuffer>();
    let seen: ControlPoint[] = [];
    const rec = createTakeRecorder({
      store,
      audioRegistry,
      hint: (t) => hints.push(t),
      render: async (points) => {
        seen = [...points];
        return fakeBuffer;
      },
    });
    return { store, hints, audioRegistry, rec, seen: () => seen };
  }

  it("discards a short take without adding a clip", async () => {
    const { store, hints, audioRegistry, rec } = setup();
    const before = store.getState().project;
    rec.start({ timelineTime: 2, settings: DEFAULT_SETTINGS });
    rec.point(pt(2.1));
    rec.stop({ reason: "gesture", endTime: 2.3 });
    await rec.idle();
    expect(store.getState().project).toBe(before);
    expect(audioRegistry.size).toBe(0);
    expect(hints).toHaveLength(1);
  });

  it("adds a clip at the take start with relative point times", async () => {
    const { store, audioRegistry, rec, seen } = setup();
    rec.start({ timelineTime: 2, settings: DEFAULT_SETTINGS });
    rec.point(pt(2));
    rec.point(pt(3));
    rec.stop({ reason: "gesture", endTime: 5 });
    await rec.idle();
    expect(seen().map((p) => p.t)).toEqual([0, 1]);
    expect(audioRegistry.size).toBe(1);
    const clips = JSON.stringify(store.getState().project);
    expect(clips).toContain("Theremin take 1");
    expect(clips).toContain('"start":2');
  });
});
