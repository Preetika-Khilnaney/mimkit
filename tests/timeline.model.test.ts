import { describe, expect, it } from "vitest";
import {
  addAudioClip,
  appendVideo,
  clipEnd,
  emptyProject,
  rippleDeleteAt,
  splitAt,
  type AudioClip,
  type MediaSource,
} from "../src/timeline/model";

const src = (id: string, duration: number): MediaSource => ({
  id,
  kind: "video",
  name: id,
  url: `blob:${id}`,
  duration,
  thumb: "",
});

const audio = (start: number, inPoint: number, outPoint: number): AudioClip => ({
  id: "a1",
  bufferId: "b1",
  start,
  inPoint,
  outPoint,
  label: "rec",
});

function twoVideos() {
  return appendVideo(appendVideo(emptyProject(), src("A", 4)), src("B", 6));
}

function expectContiguous(p: ReturnType<typeof emptyProject>) {
  let t = 0;
  for (const c of p.videoTrack) {
    expect(c.start).toBeCloseTo(t);
    t = clipEnd(c);
  }
}

describe("appendVideo", () => {
  it("appends clips in order, back to back from 0", () => {
    const p = twoVideos();
    expect(p.videoTrack.map((c) => c.sourceId)).toEqual(["A", "B"]);
    expect(p.videoTrack.map((c) => c.start)).toEqual([0, 4]);
    expect(p.videoTrack[1].outPoint).toBe(6);
  });
});

describe("splitAt on video", () => {
  it("splits in the middle into two contiguous clips", () => {
    const p = splitAt(twoVideos(), 1.5);
    expect(p.videoTrack).toHaveLength(3);
    const [l, r, b] = p.videoTrack;
    expect(l).toMatchObject({ start: 0, inPoint: 0, outPoint: 1.5 });
    expect(r).toMatchObject({ start: 1.5, inPoint: 1.5, outPoint: 4, sourceId: "A" });
    expect(r.id).not.toBe(l.id);
    expect(b.start).toBe(4);
    expectContiguous(p);
  });

  it("is a no-op within 0.1 s of the clip start or end", () => {
    const p = twoVideos();
    expect(splitAt(p, 0.05)).toBe(p);
    expect(splitAt(p, 3.95)).toBe(p);
    expect(splitAt(p, 4.05)).toBe(p);
  });

  it("splits just outside the margin", () => {
    expect(splitAt(twoVideos(), 0.2).videoTrack).toHaveLength(3);
  });

  it("is a no-op past the end of the project", () => {
    const p = twoVideos();
    expect(splitAt(p, 50)).toBe(p);
  });
});

describe("splitAt on audio", () => {
  it("splits an audio clip, preserving source offsets", () => {
    const p = splitAt(addAudioClip(emptyProject(), audio(2, 1, 5)), 4);
    expect(p.audioTrack).toHaveLength(2);
    const [l, r] = p.audioTrack;
    expect(l).toMatchObject({ start: 2, inPoint: 1, outPoint: 3 });
    expect(r).toMatchObject({ start: 4, inPoint: 3, outPoint: 5 });
  });

  it("is a no-op near audio clip edges", () => {
    const p = addAudioClip(emptyProject(), audio(2, 0, 3));
    expect(splitAt(p, 2.05)).toBe(p);
    expect(splitAt(p, 4.95)).toBe(p);
  });

  it("splits video and audio together when both are under the time", () => {
    const p = splitAt(addAudioClip(twoVideos(), audio(0, 0, 4)), 2);
    expect(p.videoTrack).toHaveLength(3);
    expect(p.audioTrack).toHaveLength(2);
  });
});

describe("rippleDeleteAt", () => {
  it("removes the clip and closes the gap", () => {
    const p = rippleDeleteAt(twoVideos(), 1);
    expect(p.videoTrack).toHaveLength(1);
    expect(p.videoTrack[0]).toMatchObject({ sourceId: "B", start: 0 });
  });

  it("closes the gap in the middle of three clips", () => {
    const p3 = appendVideo(twoVideos(), src("C", 2));
    const p = rippleDeleteAt(p3, 5);
    expect(p.videoTrack.map((c) => c.sourceId)).toEqual(["A", "C"]);
    expect(p.videoTrack.map((c) => c.start)).toEqual([0, 4]);
  });

  it("returns the same project when no clip is under the time", () => {
    const p = twoVideos();
    expect(rippleDeleteAt(p, 99)).toBe(p);
  });
});
