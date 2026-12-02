import { describe, expect, it } from "vitest";
import { createStore } from "../src/app/store";
import { planAudio } from "../src/playback/engine";
import { buildTakeClip } from "../src/theremin/recorder";
import { addAudioClip, duration, splitAt } from "../src/timeline/model";

describe("theremin take integration (Req 5.2, 5.5)", () => {
  const take = buildTakeClip({ id: "a1", bufferId: "theremin-1", takeStart: 2, bufferDuration: 6, n: 1 });

  it("is scheduled for playback/export at its timeline position", () => {
    const store = createStore();
    store.commit(addAudioClip(store.getState().project, take), take.label);
    const plans = planAudio(store.getState().project, 0);
    expect(plans).toHaveLength(1);
    expect(plans[0]!.clip.bufferId).toBe("theremin-1");
    expect(plans[0]!.delay).toBeCloseTo(2);
    expect(duration(store.getState().project)).toBe(8);
  });

  it("splits into two clips sharing the buffer, and one undo reverts the split", () => {
    const store = createStore();
    store.commit(addAudioClip(store.getState().project, take), take.label);
    store.commit(splitAt(store.getState().project, 4), "split");
    const [l, r] = store.getState().project.audioTrack;
    expect(l!.bufferId).toBe(r!.bufferId);
    expect(l!.outPoint).toBe(2);
    expect(r!.start).toBe(4);
    expect(r!.inPoint).toBe(2);
    store.undo();
    expect(store.getState().project.audioTrack).toHaveLength(1);
    store.undo();
    expect(store.getState().project.audioTrack).toHaveLength(0);
    expect(store.canUndo()).toBe(false);
  });
});
