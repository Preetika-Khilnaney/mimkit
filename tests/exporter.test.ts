import { describe, expect, it } from "vitest";
import { exportProgress, pickMimeType, progressLabel } from "../src/export/exporter";

describe("pickMimeType", () => {
  it("prefers vp9,opus", () => {
    expect(pickMimeType(() => true)).toBe("video/webm;codecs=vp9,opus");
  });
  it("falls back to vp8,opus", () => {
    expect(pickMimeType((m) => m.includes("vp8"))).toBe("video/webm;codecs=vp8,opus");
  });
  it("returns null when nothing is supported", () => {
    expect(pickMimeType(() => false)).toBeNull();
  });
});

describe("exportProgress", () => {
  it("is playhead / duration, clamped", () => {
    expect(exportProgress(5, 10)).toBe(0.5);
    expect(exportProgress(-1, 10)).toBe(0);
    expect(exportProgress(12, 10)).toBe(1);
  });
  it("is 0 for an empty timeline", () => {
    expect(exportProgress(1, 0)).toBe(0);
  });
  it("formats a percentage label", () => {
    expect(progressLabel(0.256)).toContain("26%");
  });
});
