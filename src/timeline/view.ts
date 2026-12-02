import { dispatch, register } from "../app/commands";
import { store as defaultStore, type Store } from "../app/store";
import { registry, showHint } from "../playback/engine";
import {
  AUDIO_CLIP_BG,
  AUDIO_WAVE_COLOR,
  TAKE_CLIP_BG,
  TAKE_WAVE_COLOR,
  isTakeLabel,
} from "../theremin/takeStyle";
import {
  MIN_SPLIT_MARGIN,
  clipEnd,
  duration,
  rippleDeleteAt,
  splitAt,
  type Project,
} from "./model";

export const PX_PER_SEC = 80;
export const RULER_H = 24;
export const TRACK_H = 48;
/** Extra empty seconds shown after the last item. */
const TAIL_SECONDS = 10;
/** Waveform peaks computed per second of audio. */
export const PEAKS_PER_SEC = 100;
const SCROLL_MARGIN = 40;

// ---- Pure helpers ----

export function timeToX(time: number, pxPerSec = PX_PER_SEC): number {
  return time * pxPerSec;
}

export function xToTime(x: number, pxPerSec = PX_PER_SEC): number {
  return Math.max(0, x / pxPerSec);
}

/** Max absolute amplitude for each of `count` equal slices of `data` (channels are merged). */
export function computePeaks(channels: ArrayLike<number>[], count: number): Float32Array {
  const peaks = new Float32Array(Math.max(0, count));
  const length = channels.reduce((m, c) => Math.max(m, c.length), 0);
  if (count <= 0 || length === 0) return peaks;
  const step = length / count;
  for (const ch of channels) {
    for (let i = 0; i < count; i++) {
      const from = Math.floor(i * step);
      const to = Math.min(ch.length, Math.max(from + 1, Math.floor((i + 1) * step)));
      let max = peaks[i];
      for (let j = from; j < to; j++) {
        const a = Math.abs(ch[j]);
        if (a > max) max = a;
      }
      peaks[i] = max;
    }
  }
  return peaks;
}

const peakCache = new Map<string, Float32Array>();

/** Peaks for a registered audio buffer, computed once per buffer id. */
export function peaksFor(bufferId: string): Float32Array | undefined {
  const cached = peakCache.get(bufferId);
  if (cached) return cached;
  const buf = registry.audio.get(bufferId);
  if (!buf) return undefined;
  const channels: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
  const peaks = computePeaks(channels, Math.max(1, Math.ceil(buf.duration * PEAKS_PER_SEC)));
  peakCache.set(bufferId, peaks);
  return peaks;
}

/** Visible scrollLeft needed to keep `x` on screen, or null if it already is. */
export function autoScrollTarget(
  x: number,
  scrollLeft: number,
  viewWidth: number,
  margin = SCROLL_MARGIN,
): number | null {
  if (viewWidth <= 0) return null;
  if (x < scrollLeft + margin) return Math.max(0, x - margin);
  if (x > scrollLeft + viewWidth - margin) return Math.max(0, x - viewWidth + margin);
  return null;
}

/** Whether `time` is within MIN_SPLIT_MARGIN of an edge of a video or audio clip containing/touching it. */
export function nearClipEdge(project: Project, time: number): boolean {
  const eps = 1e-9;
  for (const c of [...project.videoTrack, ...project.audioTrack]) {
    const end = clipEnd(c);
    if (time < c.start - eps || time > end + eps) continue;
    if (time - c.start < MIN_SPLIT_MARGIN || end - time < MIN_SPLIT_MARGIN) return true;
  }
  return false;
}

export type EditResult = { project: Project; hint?: string };

export function splitCommand(project: Project, time: number): EditResult {
  const next = splitAt(project, time);
  if (next !== project) return { project: next };
  return {
    project,
    hint: nearClipEdge(project, time)
      ? "Too close to a clip edge to split. Move the playhead further in."
      : "Nothing to split here. Move the playhead onto a clip.",
  };
}

export function rippleDeleteCommand(project: Project, time: number): EditResult {
  const next = rippleDeleteAt(project, time);
  if (next !== project) return { project: next };
  return { project, hint: "No video clip under the playhead to delete." };
}

// ---- View ----

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  css: string,
  cls?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = css;
  if (cls) e.className = cls;
  return e;
}

function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: Float32Array,
  from: number,
  to: number,
  color = AUDIO_WAVE_COLOR,
): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  const w = canvas.width;
  const h = canvas.height;
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  const i0 = Math.floor(from * PEAKS_PER_SEC);
  const i1 = Math.min(peaks.length, Math.ceil(to * PEAKS_PER_SEC));
  const n = Math.max(1, i1 - i0);
  for (let x = 0; x < w; x++) {
    const a = i0 + Math.floor((x / w) * n);
    const b = Math.max(a + 1, i0 + Math.floor(((x + 1) / w) * n));
    let m = 0;
    for (let i = a; i < b && i < peaks.length; i++) m = Math.max(m, peaks[i]);
    const bar = Math.max(1, m * h);
    g.fillRect(x, (h - bar) / 2, 1, bar);
  }
}

export type TimelineView = { dispose(): void };

export function createTimelineView(root: HTMLElement, store: Store = defaultStore): TimelineView {
  root.textContent = "";
  const scroller = el("div", "position:absolute;inset:0;overflow-x:auto;overflow-y:hidden;");
  const content = el("div", `position:relative;height:${RULER_H + 3 * TRACK_H}px;`);
  scroller.append(content);
  root.append(scroller);

  const playhead = el(
    "div",
    `position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#ff5252;pointer-events:none;z-index:5;`,
    "playhead",
  );

  let lastProject: Project | null = null;
  let lastBin: unknown = null;
  let pendingCut: number | null = null;

  function trackTop(i: number): number {
    return RULER_H + i * TRACK_H;
  }

  function clipBox(left: number, width: number, track: number, bg: string): HTMLDivElement {
    return el(
      "div",
      `position:absolute;left:${left}px;width:${Math.max(1, width)}px;top:${trackTop(track) + 3}px;` +
        `height:${TRACK_H - 6}px;background:${bg};border-radius:4px;overflow:hidden;` +
        "border:1px solid rgba(255,255,255,.25);box-sizing:border-box;",
    );
  }

  function rebuild(): void {
    const s = store.getState();
    const project = s.project;
    const width = Math.max(
      timeToX(duration(project) + TAIL_SECONDS),
      scroller.clientWidth,
    );
    content.textContent = "";
    content.style.width = `${width}px`;

    // Track lanes and labels
    const names = ["Video", "Audio", "Text"];
    names.forEach((n, i) => {
      const lane = el(
        "div",
        `position:absolute;left:0;right:0;top:${trackTop(i)}px;height:${TRACK_H}px;` +
          "border-bottom:1px solid rgba(255,255,255,.08);",
        "lane",
      );
      lane.dataset.track = n.toLowerCase();
      content.append(lane);
    });

    // Ruler
    const ruler = el(
      "div",
      `position:absolute;left:0;top:0;width:${width}px;height:${RULER_H}px;` +
        "background:#262a31;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.15);",
      "ruler",
    );
    const seconds = Math.floor(width / PX_PER_SEC);
    for (let t = 0; t <= seconds; t++) {
      const tick = el(
        "div",
        `position:absolute;left:${timeToX(t)}px;bottom:0;width:1px;height:${t % 5 === 0 ? 12 : 6}px;background:#8a9099;pointer-events:none;`,
      );
      ruler.append(tick);
      if (t % 5 === 0) {
        const label = el(
          "span",
          `position:absolute;left:${timeToX(t) + 3}px;top:2px;font-size:10px;color:#aab;pointer-events:none;`,
        );
        label.textContent = `${t}s`;
        ruler.append(label);
      }
    }
    let dragging = false;
    const seekFromEvent = (e: PointerEvent) => {
      const rect = ruler.getBoundingClientRect();
      const t = xToTime(e.clientX - rect.left);
      dispatch("scrub", t - store.getState().playhead);
    };
    ruler.addEventListener("pointerdown", (e) => {
      dragging = true;
      ruler.setPointerCapture?.(e.pointerId);
      seekFromEvent(e);
    });
    ruler.addEventListener("pointermove", (e) => {
      if (dragging) seekFromEvent(e);
    });
    const endDrag = () => {
      dragging = false;
    };
    ruler.addEventListener("pointerup", endDrag);
    ruler.addEventListener("pointercancel", endDrag);
    content.append(ruler);

    // Video clips with thumbnails
    for (const c of project.videoTrack) {
      const src = s.bin.find((b) => b.id === c.sourceId);
      const box = clipBox(timeToX(c.start), timeToX(c.outPoint - c.inPoint), 0, "#3b4a63");
      box.className = "clip clip-video";
      if (src?.thumb) {
        box.style.backgroundImage = `url("${src.thumb}")`;
        box.style.backgroundSize = "auto 100%";
        box.style.backgroundRepeat = "repeat-x";
      }
      const label = el(
        "span",
        "position:absolute;left:4px;top:2px;font-size:10px;color:#fff;text-shadow:0 0 3px #000;pointer-events:none;",
      );
      label.textContent = src?.name ?? "video";
      box.append(label);
      content.append(box);
    }

    // Audio clips with waveforms
    for (const c of project.audioTrack) {
      const w = Math.max(1, Math.round(timeToX(c.outPoint - c.inPoint)));
      const isTake = isTakeLabel(c.label);
      const box = clipBox(timeToX(c.start), w, 1, isTake ? TAKE_CLIP_BG : AUDIO_CLIP_BG);
      box.className = isTake ? "clip clip-audio clip-take" : "clip clip-audio";
      const canvas = el("canvas", "position:absolute;inset:0;width:100%;height:100%;");
      canvas.width = Math.min(w, 8192);
      canvas.height = TRACK_H - 8;
      const peaks = peaksFor(c.bufferId);
      if (peaks) drawWaveform(canvas, peaks, c.inPoint, c.outPoint, isTake ? TAKE_WAVE_COLOR : AUDIO_WAVE_COLOR);
      box.append(canvas);
      const label = el(
        "span",
        "position:absolute;left:4px;top:2px;font-size:10px;color:#fff;text-shadow:0 0 3px #000;pointer-events:none;",
      );
      label.textContent = c.label;
      box.append(label);
      content.append(box);
    }

    // Overlay labels
    for (const o of project.textTrack) {
      const box = clipBox(timeToX(o.start), timeToX(o.duration), 2, "#5b3f6e");
      box.className = "clip clip-text";
      const label = el(
        "span",
        "position:absolute;left:4px;top:50%;transform:translateY(-50%);font-size:12px;color:#fff;white-space:nowrap;",
      );
      label.textContent = o.content.kind === "text" ? o.content.text : "✎ ink";
      box.append(label);
      content.append(box);
    }

    content.append(playhead);
    updatePlayhead(s.playhead);

    if (pendingCut !== null) {
      flashCut(pendingCut);
      pendingCut = null;
    }
  }

  function flashCut(time: number): void {
    const flash = el(
      "div",
      `position:absolute;left:${timeToX(time)}px;top:${RULER_H}px;height:${3 * TRACK_H}px;` +
        "width:4px;margin-left:-2px;background:#fff;box-shadow:0 0 10px 3px #ffd54f;" +
        "pointer-events:none;z-index:4;",
      "cut-flash",
    );
    content.append(flash);
    if (typeof flash.animate === "function") {
      const a = flash.animate(
        [
          { opacity: 1, transform: "scaleX(3)" },
          { opacity: 0, transform: "scaleX(1)" },
        ],
        { duration: 600, easing: "ease-out" },
      );
      a.onfinish = () => flash.remove();
      a.oncancel = () => flash.remove();
    } else {
      setTimeout(() => flash.remove(), 600);
    }
  }

  function updatePlayhead(time: number): void {
    const x = timeToX(time);
    playhead.style.left = `${x}px`;
    const target = autoScrollTarget(x, scroller.scrollLeft, scroller.clientWidth);
    if (target !== null) scroller.scrollLeft = target;
  }

  const unsubscribe = store.subscribe((s) => {
    if (s.project !== lastProject || s.bin !== lastBin) {
      lastProject = s.project;
      lastBin = s.bin;
      rebuild();
    } else {
      updatePlayhead(s.playhead);
    }
  });

  const editable = () => store.getState().mode !== "exporting";

  const unregister = [
    register("split", () => {
      if (!editable()) return;
      const s = store.getState();
      const t = s.playhead;
      const r = splitCommand(s.project, t);
      if (r.hint) {
        showHint(r.hint);
        return;
      }
      pendingCut = t;
      if (!store.commit(r.project, "split")) pendingCut = null;
    }),
    register("rippleDelete", () => {
      if (!editable()) return;
      const s = store.getState();
      const r = rippleDeleteCommand(s.project, s.playhead);
      if (r.hint) {
        showHint(r.hint);
        return;
      }
      store.commit(r.project, "delete");
    }),
    register("undo", () => {
      if (!editable()) return;
      store.undo();
    }),
    register("redo", () => {
      if (!editable()) return;
      store.redo();
    }),
  ];

  lastProject = store.getState().project;
  lastBin = store.getState().bin;
  rebuild();

  return {
    dispose() {
      unsubscribe();
      for (const u of unregister) u();
      root.textContent = "";
    },
  };
}

/** Mount the timeline view into #timeline. */
export function initTimeline(store: Store = defaultStore): TimelineView | null {
  const root = document.getElementById("timeline");
  if (!root) return null;
  return createTimelineView(root, store);
}
