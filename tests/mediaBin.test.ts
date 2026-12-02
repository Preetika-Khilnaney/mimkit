import { afterEach, describe, expect, it } from "vitest";
import { clearCommands, dispatch, register } from "../src/app/commands";
import { nextIndex } from "../src/ui/mediaBin";

describe("nextIndex", () => {
  it("advances and wraps around", () => {
    expect(nextIndex(0, 3)).toBe(1);
    expect(nextIndex(2, 3)).toBe(0);
  });
  it("returns 0 for an empty bin", () => {
    expect(nextIndex(0, 0)).toBe(0);
  });
  it("stays at 0 for a single item", () => {
    expect(nextIndex(0, 1)).toBe(0);
  });
});

describe("nextBinItem command", () => {
  afterEach(clearCommands);
  it("dispatches to a registered handler", () => {
    let called = 0;
    register("nextBinItem", () => called++);
    expect(dispatch("nextBinItem")).toBe(true);
    expect(called).toBe(1);
  });
});
