import { register } from "../app/commands";
import { store as defaultStore, type Store } from "../app/store";
import type { MediaSource } from "../timeline/model";

/** Next selection index, wrapping around. Returns 0 for an empty bin. */
export function nextIndex(selected: number, length: number): number {
  if (length <= 0) return 0;
  return (selected + 1) % length;
}

const THUMB_W = 160;
const THUMB_H = 90;

/** Load a video file's duration and a thumbnail (data URL) via a hidden <video> and canvas. */
export function probeVideo(url: string): Promise<{ duration: number; thumb: string }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    video.style.display = "none";
    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("Could not read video"));
    };
    video.onloadedmetadata = () => {
      const duration = video.duration;
      if (!Number.isFinite(duration)) {
        cleanup();
        reject(new Error("Unknown duration"));
        return;
      }
      video.currentTime = Math.min(0.1, duration / 2);
    };
    video.onseeked = () => {
      const canvas = document.createElement("canvas");
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(video, 0, 0, THUMB_W, THUMB_H);
      const thumb = canvas.toDataURL("image/jpeg", 0.7);
      const duration = video.duration;
      cleanup();
      resolve({ duration, thumb });
    };
    video.src = url;
  });
}

let counter = 0;

/** Add video files to the bin. Non-video files are ignored. Returns the number added. */
export async function addFiles(files: Iterable<File>, store: Store = defaultStore): Promise<number> {
  const added: MediaSource[] = [];
  for (const file of files) {
    if (!file.type.startsWith("video/")) continue;
    const url = URL.createObjectURL(file);
    try {
      const { duration, thumb } = await probeVideo(url);
      added.push({ id: `m${Date.now().toString(36)}${counter++}`, kind: "video", name: file.name, url, duration, thumb });
    } catch {
      URL.revokeObjectURL(url);
    }
  }
  if (added.length) store.set({ bin: [...store.getState().bin, ...added] });
  return added.length;
}

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function render(container: HTMLElement, store: Store): void {
  const { bin, selectedBinIndex } = store.getState();
  container.replaceChildren();
  if (bin.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "Drop video files here or click “Add media”.";
    empty.style.opacity = "0.7";
    container.append(empty);
    return;
  }
  bin.forEach((item, i) => {
    const el = document.createElement("div");
    el.className = "bin-item";
    el.dataset.selected = String(i === selectedBinIndex);
    el.style.cssText =
      "display:flex;gap:8px;align-items:center;padding:4px;margin-bottom:4px;border-radius:4px;cursor:pointer;" +
      (i === selectedBinIndex ? "outline:2px solid var(--accent);background:rgba(76,194,255,.15);" : "outline:2px solid transparent;");
    const img = document.createElement("img");
    img.src = item.thumb;
    img.alt = "";
    img.width = 64;
    img.height = 36;
    const label = document.createElement("span");
    label.textContent = `${item.name} (${fmt(item.duration)})`;
    label.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.85rem;";
    el.append(img, label);
    el.addEventListener("click", () => store.set({ selectedBinIndex: i }));
    container.append(el);
  });
}

/** Wire the bin UI (button, drag-and-drop, rendering) and register the nextBinItem command. */
export function initMediaBin(store: Store = defaultStore): () => void {
  const container = document.getElementById("bin-items");
  const button = document.getElementById("add-media");
  if (!container || !button) return () => {};

  const input = document.createElement("input");
  input.type = "file";
  input.accept = "video/*";
  input.multiple = true;
  input.hidden = true;
  document.body.append(input);

  const onButton = () => input.click();
  const onChange = () => {
    void addFiles(Array.from(input.files ?? []), store);
    input.value = "";
  };
  const onDragOver = (e: DragEvent) => e.preventDefault();
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    void addFiles(Array.from(e.dataTransfer?.files ?? []), store);
  };
  button.addEventListener("click", onButton);
  input.addEventListener("change", onChange);
  window.addEventListener("dragover", onDragOver);
  window.addEventListener("drop", onDrop);

  const unsubscribe = store.subscribe(() => render(container, store));
  const unregister = register("nextBinItem", () => {
    const { selectedBinIndex, bin } = store.getState();
    store.set({ selectedBinIndex: nextIndex(selectedBinIndex, bin.length) });
  });
  render(container, store);

  return () => {
    button.removeEventListener("click", onButton);
    input.removeEventListener("change", onChange);
    window.removeEventListener("dragover", onDragOver);
    window.removeEventListener("drop", onDrop);
    input.remove();
    unsubscribe();
    unregister();
  };
}
