import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  DEFAULT_VOLUME,
  createSnapper,
  createThereminMapper,
  noteName,
  rawSemitones,
  scaleOffsets,
  semitonesToFreq,
  type ScaleName,
  type ThereminSettings,
} from "../src/theremin/mapping";
import type { HandFrame, Landmark } from "../src/vision/types";

function settings(scale: ScaleName): ThereminSettings {
  return { ...DEFAULT_SETTINGS, scale };
}

function hand(side: "left" | "right", y: number): HandFrame["hands"][number] {
  const landmarks: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y, z: 0 }));
  return { side, gesture: "", score: 1, landmarks };
}

function frame(...hands: HandFrame["hands"]): HandFrame {
  return { t: 0, hands };
}

describe("theremin mapping", () => {
  it("maps the range ends to A2 and A5", () => {
    const top = createThereminMapper(settings("free")).map(frame(hand("right", 0.1)), 0);
    const bottom = createThereminMapper(settings("free")).map(frame(hand("right", 0.9)), 0);
    expect(bottom.freq).toBeCloseTo(110, 5);
    expect(top.freq).toBeCloseTo(880, 5);
    expect(noteName(bottom.freq)).toBe("A2");
    expect(noteName(top.freq)).toBe("A5");
  });

  it("clamps hand positions outside the usable area", () => {
    expect(rawSemitones(0, 36)).toBe(36);
    expect(rawSemitones(1, 36)).toBe(0);
  });

  it.each(["minorPentatonic", "major", "naturalMinor"] as const)(
    "snaps only to %s scale notes",
    (scale) => {
      const s = settings(scale);
      const notes = new Set(scaleOffsets(s));
      const snapper = createSnapper(s);
      for (let v = 0; v <= 36; v += 0.1) {
        expect(notes.has(snapper.snap(v))).toBe(true);
      }
      // Mapper output is also on a scale note.
      const freqs = new Set([...notes].map((n) => semitonesToFreq(s.root, n)));
      const mapper = createThereminMapper(s);
      for (let y = 0.1; y <= 0.9; y += 0.037) {
        expect(freqs.has(mapper.map(frame(hand("right", y)), 0).freq)).toBe(true);
      }
    },
  );

  it("keeps the current note until the raw value is past the midpoint plus hysteresis", () => {
    const snapper = createSnapper(settings("minorPentatonic")); // ... 5, 7 ...
    expect(snapper.snap(5)).toBe(5);
    expect(snapper.snap(6.4)).toBe(5); // past midpoint 6 but within margin
    expect(snapper.snap(6.6)).toBe(7);
    expect(snapper.snap(5.8)).toBe(7); // below midpoint, still held
    expect(snapper.snap(5.4)).toBe(5);
  });

  it("does not quantize in free mode", () => {
    const s = settings("free");
    expect(scaleOffsets(s)).toEqual([]);
    expect(createSnapper(s).snap(12.34)).toBe(12.34);
    const p = createThereminMapper(s).map(frame(hand("right", 0.5)), 0);
    expect(p.freq).toBeCloseTo(semitonesToFreq(s.root, 18), 5);
  });

  it("uses default volume and zero vibrato with no left hand", () => {
    const p = createThereminMapper(settings("major")).map(frame(hand("right", 0.5)), 1.5);
    expect(p.vol).toBe(DEFAULT_VOLUME);
    expect(p.vibrato).toBe(0);
    expect(p.t).toBe(1.5);
  });

  it("silences and holds pitch when the right hand is lost", () => {
    const mapper = createThereminMapper(settings("major"));
    const on = mapper.map(frame(hand("right", 0.3)), 0);
    const off = mapper.map(frame(), 0.1);
    expect(off.vol).toBe(0);
    expect(off.freq).toBe(on.freq);
    expect(mapper.rightVisible).toBe(false);
  });

  it("names notes", () => {
    expect(noteName(440)).toBe("A4");
    expect(noteName(110)).toBe("A2");
    expect(noteName(880)).toBe("A5");
    expect(noteName(261.63)).toBe("C4");
    expect(noteName(0)).toBe("");
    expect(noteName(NaN)).toBe("");
  });
});
