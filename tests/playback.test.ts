import { describe, expect, it } from "vitest";
import { activeOverlays, letterbox, planAudio, sourceTime } from "../src/playback/engine";
import { emptyProject, type AudioClip, type Project } from "../src/timeline/model";

describe("letterbox", () => {
  it("pillarboxes a 4:3 source in 16:9", () => {
    const r = letterbox(640, 480, 1280, 720);
    expect(r.h).toBe(720);
    expect(r.w).toBe(960);
    expect(r.x).toBe(160);
    expect(r.y).toBe(0);
  });
  it("letterboxes a tall-wide source", () => {
    const r = letterbox(1000, 250, 1280, 720);
    expect(r.w).toBe(1280);
    expect(r.h).toBe(320);
    expect(r.y).toBe(200);
  });
  it("fills the frame for unknown size", () => {
    expect(letterbox(0, 0, 1280, 720)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
  });
});

describe("activeOverlays", () => {
  const project: Project = {
    ...emptyProject(),
    textTrack: [{ id: "a", start: 1, duration: 2, content: { kind: "text", text: "hi" }, x: 0.5, y: 0.85 }],
  };
  it("includes start, excludes end", () => {
    expect(activeOverlays(project, 1)).toHaveLength(1);
    expect(activeOverlays(project, 2.99)).toHaveLength(1);
    expect(activeOverlays(project, 3)).toHaveLength(0);
    expect(activeOverlays(project, 0.5)).toHaveLength(0);
  });
});

describe("planAudio", () => {
  const clip: AudioClip = { id: "c", bufferId: "b", start: 2, inPoint: 1, outPoint: 5, label: "x" };
  const project: Project = { ...emptyProject(), audioTrack: [clip] };
  it("delays clips that start after the playhead", () => {
    const [p] = planAudio(project, 0);
    expect(p).toMatchObject({ delay: 2, offset: 1, length: 4 });
  });
  it("offsets into a clip already in progress", () => {
    const [p] = planAudio(project, 3);
    expect(p).toMatchObject({ delay: 0, offset: 2, length: 3 });
  });
  it("skips clips that already ended", () => {
    expect(planAudio(project, 6)).toHaveLength(0);
  });
});

describe("sourceTime", () => {
  it("maps timeline time into the source", () => {
    expect(sourceTime({ id: "v", sourceId: "s", start: 4, inPoint: 2, outPoint: 8 }, 5)).toBe(3);
  });
});
