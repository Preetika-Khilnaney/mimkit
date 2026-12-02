import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/theremin/mapping";
import {
  SETTINGS_KEY,
  badgeView,
  createSettingsHolder,
  formatElapsed,
  freqToFraction,
  guideLines,
  loadSettings,
  saveSettings,
} from "../src/theremin/ui";
import { isTakeLabel } from "../src/theremin/takeStyle";

function memoryStorage(initial?: string) {
  const m = new Map<string, string>();
  if (initial !== undefined) m.set(SETTINGS_KEY, initial);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const throwing = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("quota");
  },
};

describe("settings persistence", () => {
  it("round-trips through storage", () => {
    const st = memoryStorage();
    const s = { ...DEFAULT_SETTINGS, scale: "major" as const, tone: "warm" as const, echo: true, videoDuck: 0.5 };
    expect(saveSettings(s, st)).toBe(true);
    expect(loadSettings(st)).toEqual(s);
  });
  it("falls back to defaults on bad JSON or invalid fields", () => {
    expect(loadSettings(memoryStorage("{nope"))).toEqual(DEFAULT_SETTINGS);
    const l = loadSettings(memoryStorage(JSON.stringify({ scale: "bogus", tone: 3, videoDuck: 9 })));
    expect(l.scale).toBe(DEFAULT_SETTINGS.scale);
    expect(l.tone).toBe(DEFAULT_SETTINGS.tone);
    expect(l.videoDuck).toBe(1);
  });
  it("never throws when storage throws", () => {
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS, throwing)).toBe(false);
    const h = createSettingsHolder(throwing);
    h.set({ echo: true });
    expect(h.get().echo).toBe(true);
  });
  it("holder persists patches", () => {
    const st = memoryStorage();
    createSettingsHolder(st).set({ reverb: true });
    expect(loadSettings(st).reverb).toBe(true);
  });
});

describe("pitch guide", () => {
  it("maps range ends to bottom and top", () => {
    expect(freqToFraction(110, DEFAULT_SETTINGS)).toBeCloseTo(1);
    expect(freqToFraction(880, DEFAULT_SETTINGS)).toBeCloseTo(0);
  });
  it("draws a line per scale note, labelling octave roots", () => {
    const lines = guideLines(DEFAULT_SETTINGS);
    expect(lines).toHaveLength(16); // 5 notes x 3 octaves + top A
    expect(lines.filter((l) => l.label).map((l) => l.label)).toEqual(["A2", "A3", "A4", "A5"]);
  });
  it("free scale shows octave lines only", () => {
    expect(guideLines({ ...DEFAULT_SETTINGS, scale: "free" })).toHaveLength(4);
  });
});

describe("recording badge", () => {
  const snap = (phase: "idle" | "countdown" | "recording") => ({ phase, source: "hands" as const, countdown: 2, point: null });
  it("formats elapsed time", () => {
    expect(formatElapsed(65.45)).toBe("1:05.4");
    expect(formatElapsed(-3)).toBe("0:00.0");
  });
  it("shows elapsed time only while recording", () => {
    expect(badgeView(snap("recording"), 3.2)).toMatchObject({ visible: true, recording: true, text: "● REC 0:03.2" });
    expect(badgeView(snap("countdown"), 0).recording).toBe(false);
    expect(badgeView(snap("idle"), 0).visible).toBe(false);
  });
});

describe("take clip style", () => {
  it("identifies take labels", () => {
    expect(isTakeLabel("Theremin take 2")).toBe(true);
    expect(isTakeLabel("voiceover.wav")).toBe(false);
  });
});
