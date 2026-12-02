import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearCommands, dispatch, installKeyboard, keyToCommand, register } from "../src/app/commands";

beforeEach(() => clearCommands());

describe("command bus", () => {
  it("dispatches to the registered handler with its argument", () => {
    const h = vi.fn();
    register("scrub", h);
    expect(dispatch("scrub", 1)).toBe(true);
    expect(h).toHaveBeenCalledWith(1);
  });

  it("returns false for unknown commands and honours unregister", () => {
    expect(dispatch("nope")).toBe(false);
    const off = register("split", vi.fn());
    off();
    expect(dispatch("split")).toBe(false);
  });
});

describe("keyToCommand", () => {
  it("maps the Requirement 12 keys", () => {
    expect(keyToCommand({ key: " " })?.name).toBe("playPause");
    expect(keyToCommand({ key: "ArrowLeft" })).toEqual({ name: "scrub", arg: -1 });
    expect(keyToCommand({ key: "ArrowRight" })).toEqual({ name: "scrub", arg: 1 });
    expect(keyToCommand({ key: "ArrowRight", shiftKey: true })).toEqual({ name: "scrub", arg: 0.1 });
    expect(keyToCommand({ key: "ArrowLeft", shiftKey: true })).toEqual({ name: "scrub", arg: -0.1 });
    expect(keyToCommand({ key: "Enter" })?.name).toBe("dropSelected");
    expect(keyToCommand({ key: "Tab" })?.name).toBe("nextBinItem");
    expect(keyToCommand({ key: "s" })?.name).toBe("split");
    expect(keyToCommand({ key: "Delete" })?.name).toBe("rippleDelete");
    expect(keyToCommand({ key: "Backspace" })?.name).toBe("rippleDelete");
    expect(keyToCommand({ key: "e" })?.name).toBe("export");
    expect(keyToCommand({ key: "?", shiftKey: true })?.name).toBe("toggleHelp");
  });

  it("maps undo and redo for Ctrl and Cmd", () => {
    expect(keyToCommand({ key: "z", ctrlKey: true })?.name).toBe("undo");
    expect(keyToCommand({ key: "z", metaKey: true })?.name).toBe("undo");
    expect(keyToCommand({ key: "Z", metaKey: true, shiftKey: true })?.name).toBe("redo");
    expect(keyToCommand({ key: "z", ctrlKey: true, shiftKey: true })?.name).toBe("redo");
  });

  it("ignores unmapped keys and other modifier combos", () => {
    expect(keyToCommand({ key: "a" })).toBeNull();
    expect(keyToCommand({ key: "s", ctrlKey: true })).toBeNull();
    expect(keyToCommand({ key: "s", altKey: true })).toBeNull();
  });
});

describe("installKeyboard", () => {
  function fakeTarget() {
    let listener: ((e: KeyboardEvent) => void) | undefined;
    return {
      target: {
        addEventListener: (_t: "keydown", l: (e: KeyboardEvent) => void) => (listener = l),
        removeEventListener: () => (listener = undefined),
      },
      fire: (e: object) => listener?.(e as KeyboardEvent),
    };
  }

  it("dispatches the same command as the gesture and prevents default", () => {
    const h = vi.fn();
    register("split", h);
    const { target, fire } = fakeTarget();
    installKeyboard(target);
    const preventDefault = vi.fn();
    fire({ key: "s", target: {}, preventDefault });
    expect(h).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalled();
  });

  it("ignores keys typed into inputs and stops after detach", () => {
    const h = vi.fn();
    register("split", h);
    const { target, fire } = fakeTarget();
    const off = installKeyboard(target);
    fire({ key: "s", target: { tagName: "INPUT" }, preventDefault: vi.fn() });
    expect(h).not.toHaveBeenCalled();
    off();
    fire({ key: "s", target: {}, preventDefault: vi.fn() });
    expect(h).not.toHaveBeenCalled();
  });
});
