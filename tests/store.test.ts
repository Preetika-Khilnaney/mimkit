import { describe, expect, it, vi } from "vitest";
import { createStore, UNDO_LIMIT } from "../src/app/store";
import { appendVideo, emptyProject, splitAt, type MediaSource } from "../src/timeline/model";

const src: MediaSource = { id: "s1", kind: "video", name: "a", url: "u", duration: 10, thumb: "" };

describe("store", () => {
  it("has sensible defaults", () => {
    const s = createStore().getState();
    expect(s.mode).toBe("edit");
    expect(s.playhead).toBe(0);
    expect(s.selectedBinIndex).toBe(0);
    expect(s.bin).toEqual([]);
    expect(s.project).toEqual(emptyProject());
  });

  it("commit then undo then redo restores projects", () => {
    const store = createStore();
    const p0 = store.getState().project;
    const p1 = appendVideo(p0, src);
    store.commit(p1, "place");
    expect(store.getState().project).toBe(p1);
    expect(store.undo()).toBe(true);
    expect(store.getState().project).toBe(p0);
    expect(store.redo()).toBe(true);
    expect(store.getState().project).toBe(p1);
  });

  it("undo/redo on empty stacks return false and do not notify", () => {
    const store = createStore();
    const fn = vi.fn();
    store.subscribe(fn);
    expect(store.undo()).toBe(false);
    expect(store.redo()).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it("commit clears the redo stack", () => {
    const store = createStore();
    store.commit(appendVideo(store.getState().project, src), "a");
    store.undo();
    expect(store.canRedo()).toBe(true);
    store.commit(appendVideo(store.getState().project, src), "b");
    expect(store.canRedo()).toBe(false);
  });

  it("skips no-op commits (same project object)", () => {
    const store = createStore();
    store.commit(appendVideo(store.getState().project, src), "place");
    const fn = vi.fn();
    store.subscribe(fn);
    const noop = splitAt(store.getState().project, 99);
    expect(store.commit(noop, "split")).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    store.undo();
    expect(store.getState().project).toEqual(emptyProject());
    expect(store.canUndo()).toBe(false);
  });

  it("limits the undo stack to 100 entries", () => {
    const store = createStore();
    for (let i = 0; i < UNDO_LIMIT + 20; i++) {
      store.commit(appendVideo(store.getState().project, src), `p${i}`);
    }
    let undone = 0;
    while (store.undo()) undone++;
    expect(undone).toBe(UNDO_LIMIT);
  });

  it("notifies subscribers on commit, undo, redo and set; unsubscribe stops it", () => {
    const store = createStore();
    const fn = vi.fn();
    const unsub = store.subscribe(fn);
    store.commit(appendVideo(store.getState().project, src), "a");
    store.undo();
    store.redo();
    store.set({ playhead: 2 });
    expect(fn).toHaveBeenCalledTimes(4);
    expect(store.getState().playhead).toBe(2);
    unsub();
    store.set({ mode: "scrub" });
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it("set ignores unchanged values", () => {
    const store = createStore();
    const fn = vi.fn();
    store.subscribe(fn);
    store.set({ playhead: 0, mode: "edit" });
    expect(fn).not.toHaveBeenCalled();
  });
});
