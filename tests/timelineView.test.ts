import { describe, expect, it } from "vitest";
import {
  autoScrollTarget,
  computePeaks,
  nearClipEdge,
  rippleDeleteCommand,
  splitCommand,
  timeToX,
  xToTime,
} from "../src/timeline/view";
import { emptyProject, type Project } from "../src/timeline/model";

const project: Project = {
  ...emptyProject(),
  videoTrack: [
    { id: "a", sourceId: "s", start: 0, inPoint: 0, outPoint: 4 },
    { id: "b", sourceId: "s", start: 4, inPoint: 0, outPoint: 2 },
  ],
};

describe("time/x mapping", () => {
  it("round trips and clamps at 0", () => {
    expect(xToTime(timeToX(2.5))).toBeCloseTo(2.5);
    expect(xToTime(-10)).toBe(0);
  });
});

describe("computePeaks", () => {
  it("takes the max absolute value per slice across channels", () => {
    const p = computePeaks([[0, -0.5, 0.2, 0.1], [0, 0, -0.9, 0]], 2);
    expect(Array.from(p)).toEqual([0.5, 0.8999999761581421].map((v) => Math.fround(v)));
  });
  it("handles empty input", () => {
    expect(computePeaks([], 4)).toEqual(new Float32Array(4));
  });
});

describe("autoScrollTarget", () => {
  it("returns null when visible and scrolls when off-screen", () => {
    expect(autoScrollTarget(100, 0, 500)).toBeNull();
    expect(autoScrollTarget(600, 0, 500)).toBe(140);
    expect(autoScrollTarget(50, 400, 500)).toBe(10);
  });
});

describe("split and ripple delete commands", () => {
  it("splits in the middle of a clip", () => {
    const r = splitCommand(project, 2);
    expect(r.hint).toBeUndefined();
    expect(r.project.videoTrack).toHaveLength(3);
  });
  it("hints and keeps the project when within 0.1 s of an edge", () => {
    const r = splitCommand(project, 4.05);
    expect(r.project).toBe(project);
    expect(r.hint).toMatch(/edge/);
    expect(nearClipEdge(project, 0.05)).toBe(true);
  });
  it("hints when no clip is under the playhead", () => {
    const r = splitCommand(project, 10);
    expect(r.project).toBe(project);
    expect(r.hint).toMatch(/Nothing/);
  });
  it("ripple deletes the clip under the playhead, or hints", () => {
    const r = rippleDeleteCommand(project, 1);
    expect(r.project.videoTrack.map((c) => c.id)).toEqual(["b"]);
    expect(r.project.videoTrack[0].start).toBe(0);
    expect(rippleDeleteCommand(project, 10).hint).toBeDefined();
  });
});
