import { register } from "../app/commands";
import { store as defaultStore, type Store } from "../app/store";
import {
  appendVideo,
  clipAt,
  clipEnd,
  duration,
  type AudioClip,
  type Project,
  type TextOverlay,
  type VideoClip,
} from "../timeline/model";

/** Side registry for large binary data, kept out of `Project` so undo snapshots stay cheap. */
export const registry = {
  audio: new Map<string, AudioBuffer>(),
  images: new Map<string, CanvasImageSource & { width?: number; height?: number }>(),
};

/** Seconds before a clip boundary at which the next clip's video is pre-seeked. */
export const PRESEEK_LEAD = 0.5;
/** Minimum interval between seeks while the playhead is being moved while paused. */
export const SEEK_THROTTLE_MS = 50;
const DRIFT_LIMIT = 0.25;
const HINT_MS = 3000;

// ---- Pure helpers ----

/** Fit a source into a destination box, preserving aspect ratio (letterbox/pillarbox). */
export function letterbox(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { x: number; y: number; w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: dstW, h: dstH };
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: (dstW - w) / 2, y: (dstH - h) / 2, w, h };
}

/** Overlays visible at `time` (start <= time < start + duration). */
export function activeOverlays(project: Project, time: number): TextOverlay[] {
  return project.textTrack.filter((o) => time >= o.start && time < o.start + o.duration);
}

export type AudioPlan = { clip: AudioClip; delay: number; offset: number; length: number };

/** Which audio clips to schedule when playback begins at `playhead`, relative to "now". */
export function planAudio(project: Project, playhead: number): AudioPlan[] {
  const plans: AudioPlan[] = [];
  for (const clip of project.audioTrack) {
    const end = clipEnd(clip);
    if (end <= playhead) continue;
    const skipped = Math.max(0, playhead - clip.start);
    plans.push({
      clip,
      delay: Math.max(0, clip.start - playhead),
      offset: clip.inPoint + skipped,
      length: end - Math.max(clip.start, playhead),
    });
  }
  return plans;
}

/** Position in the source for a video clip at timeline `time`. */
export function sourceTime(clip: VideoClip, time: number): number {
  return clip.inPoint + (time - clip.start);
}

// ---- Engine ----

export type EngineOptions = {
  canvas: HTMLCanvasElement;
  store?: Store;
  audioContext?: AudioContext;
};

export type Engine = {
  renderFrame(time: number): void;
  play(): void;
  pause(): void;
  isPlaying(): boolean;
  /** Move the playhead (clamped to the timeline) and update the preview. */
  seek(time: number): void;
  masterGain: GainNode;
  /** Gain applied to the video elements' own audio only (clips bypass it). Used to duck during takes. */
  videoGain: GainNode;
  audioContext: AudioContext;
  dispose(): void;
};

export function createEngine(opts: EngineOptions): Engine {
  const store = opts.store ?? defaultStore;
  const canvas = opts.canvas;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("2D canvas not available");
  const ctx2d: CanvasRenderingContext2D = g;
  const audioContext = opts.audioContext ?? new AudioContext();
  const masterGain = audioContext.createGain();
  masterGain.connect(audioContext.destination);
  const videoGain = audioContext.createGain();
  videoGain.connect(masterGain);

  const videos = new Map<string, HTMLVideoElement>();
  let playing = false;
  let rafId = 0;
  let startCtxTime = 0;
  let startPlayhead = 0;
  let audioNodes: AudioBufferSourceNode[] = [];
  let activeSourceId: string | null = null;
  let activeClipId: string | null = null;
  let preseeked: string | null = null; // clip id already pre-seeked
  let lastSeekAt = 0;
  let pendingSeek: number | null = null;
  let seekTimer: ReturnType<typeof setTimeout> | undefined;

  function videoFor(sourceId: string): HTMLVideoElement | undefined {
    const existing = videos.get(sourceId);
    if (existing) return existing;
    const source = store.getState().bin.find((s) => s.id === sourceId);
    if (!source) return undefined;
    const v = document.createElement("video");
    v.src = source.url;
    v.preload = "auto";
    v.playsInline = true;
    v.muted = false;
    v.style.display = "none";
    document.body.append(v);
    // createMediaElementSource may only be called once per element.
    audioContext.createMediaElementSource(v).connect(videoGain);
    v.addEventListener("seeked", () => {
      if (!playing) renderFrame(store.getState().playhead);
    });
    videos.set(sourceId, v);
    return v;
  }

  function seekVideo(v: HTMLVideoElement, t: number): void {
    if (Math.abs(v.currentTime - t) > 0.001) v.currentTime = t;
  }

  function renderFrame(time: number): void {
    const { project } = store.getState();
    const W = canvas.width;
    const H = canvas.height;
    ctx2d.fillStyle = "#000";
    ctx2d.fillRect(0, 0, W, H);
    const clip = clipAt(project.videoTrack, time);
    const v = clip ? videos.get(clip.sourceId) : undefined;
    if (v && v.readyState >= 2) {
      const r = letterbox(v.videoWidth, v.videoHeight, W, H);
      ctx2d.drawImage(v, r.x, r.y, r.w, r.h);
    }
    for (const o of activeOverlays(project, time)) drawOverlay(o, W, H);
  }

  function drawOverlay(o: TextOverlay, W: number, H: number): void {
    const x = o.x * W;
    const y = o.y * H;
    if (o.content.kind === "text") {
      const size = H * 0.06;
      ctx2d.font = `bold ${size}px system-ui, sans-serif`;
      ctx2d.textAlign = "center";
      ctx2d.textBaseline = "middle";
      ctx2d.lineJoin = "round";
      ctx2d.lineWidth = size * 0.18;
      ctx2d.strokeStyle = "rgba(0,0,0,0.85)";
      ctx2d.strokeText(o.content.text, x, y);
      ctx2d.fillStyle = "#fff";
      ctx2d.fillText(o.content.text, x, y);
    } else {
      const img = registry.images.get(o.content.imageId);
      if (!img) return;
      const iw = img.width || 1;
      const ih = img.height || 1;
      const w = W * 0.4;
      const h = (w * ih) / iw;
      ctx2d.drawImage(img, x - w / 2, y - h / 2, w, h);
    }
  }

  function stopAudioClips(): void {
    for (const n of audioNodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
      n.disconnect();
    }
    audioNodes = [];
  }

  function scheduleAudio(project: Project, playhead: number): void {
    const now = audioContext.currentTime;
    for (const plan of planAudio(project, playhead)) {
      const buffer = registry.audio.get(plan.clip.bufferId);
      if (!buffer) continue;
      const node = audioContext.createBufferSource();
      node.buffer = buffer;
      node.connect(masterGain);
      node.start(now + plan.delay, plan.offset, plan.length);
      audioNodes.push(node);
    }
  }

  function pauseAllVideos(): void {
    for (const v of videos.values()) v.pause();
    activeSourceId = null;
    activeClipId = null;
    preseeked = null;
  }

  /** Make the right <video> play at the right position for `time`. */
  function syncVideo(time: number): void {
    const { project } = store.getState();
    const clip = clipAt(project.videoTrack, time);
    if (!clip) {
      pauseAllVideos();
      return;
    }
    const v = videoFor(clip.sourceId);
    if (!v) return;
    const want = sourceTime(clip, time);
    if (activeSourceId !== clip.sourceId) {
      if (activeSourceId) videos.get(activeSourceId)?.pause();
      activeSourceId = clip.sourceId;
    }
    // A pre-seeked or contiguous clip is already close to `want`; only correct real drift
    // or a jump at a clip change.
    const drift = Math.abs(v.currentTime - want);
    const clipChanged = activeClipId !== clip.id;
    if (drift > DRIFT_LIMIT || (clipChanged && drift > 0.05)) seekVideo(v, want);
    activeClipId = clip.id;
    if (v.paused) void v.play().catch(() => {});

    // Pre-seek the next clip's element shortly before the boundary.
    const idx = project.videoTrack.indexOf(clip);
    const next = project.videoTrack[idx + 1];
    if (next && clipEnd(clip) - time < PRESEEK_LEAD && preseeked !== next.id) {
      if (next.sourceId !== clip.sourceId) {
        const nv = videoFor(next.sourceId);
        if (nv) {
          seekVideo(nv, next.inPoint);
          preseeked = next.id;
        }
      }
    }
  }

  function currentTime(): number {
    return startPlayhead + (audioContext.currentTime - startCtxTime);
  }

  function tick(): void {
    if (!playing) return;
    const total = duration(store.getState().project);
    const t = currentTime();
    if (t >= total) {
      pause();
      store.set({ playhead: total });
      renderFrame(total);
      return;
    }
    store.set({ playhead: t });
    syncVideo(t);
    renderFrame(t);
    rafId = requestAnimationFrame(tick);
  }

  function play(): void {
    if (playing) return;
    const { project } = store.getState();
    const total = duration(project);
    if (total <= 0) return;
    let from = store.getState().playhead;
    if (from >= total) from = 0;
    void audioContext.resume();
    playing = true;
    startPlayhead = from;
    startCtxTime = audioContext.currentTime;
    preseeked = null;
    store.set({ playhead: from });
    scheduleAudio(project, from);
    rafId = requestAnimationFrame(tick);
  }

  function pause(): void {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(rafId);
    stopAudioClips();
    pauseAllVideos();
  }

  function applyPausedSeek(t: number): void {
    const clip = clipAt(store.getState().project.videoTrack, t);
    const v = clip ? videoFor(clip.sourceId) : undefined;
    if (clip && v) seekVideo(v, sourceTime(clip, t));
    renderFrame(t);
  }

  /** Throttled to one video seek per SEEK_THROTTLE_MS. */
  function requestPausedSeek(t: number): void {
    const now = performance.now();
    const wait = lastSeekAt + SEEK_THROTTLE_MS - now;
    if (wait <= 0) {
      lastSeekAt = now;
      pendingSeek = null;
      applyPausedSeek(t);
      return;
    }
    pendingSeek = t;
    if (seekTimer === undefined) {
      seekTimer = setTimeout(() => {
        seekTimer = undefined;
        if (pendingSeek !== null) {
          lastSeekAt = performance.now();
          const target = pendingSeek;
          pendingSeek = null;
          applyPausedSeek(target);
        }
      }, wait);
    }
  }

  function seek(time: number): void {
    const total = duration(store.getState().project);
    const t = Math.min(Math.max(time, 0), total);
    const wasPlaying = playing;
    if (wasPlaying) pause();
    store.set({ playhead: t });
    if (wasPlaying) play();
  }

  // Keep the preview in sync when paused and the playhead or project changes.
  let lastPlayhead = store.getState().playhead;
  let lastProject = store.getState().project;
  const unsubscribe = store.subscribe((s) => {
    const changed = s.playhead !== lastPlayhead || s.project !== lastProject;
    lastPlayhead = s.playhead;
    lastProject = s.project;
    if (changed && !playing) requestPausedSeek(s.playhead);
  });

  renderFrame(store.getState().playhead);

  return {
    renderFrame,
    play,
    pause,
    isPlaying: () => playing,
    seek,
    masterGain,
    videoGain,
    audioContext,
    dispose() {
      pause();
      unsubscribe();
      if (seekTimer !== undefined) clearTimeout(seekTimer);
      for (const v of videos.values()) v.remove();
      videos.clear();
    },
  };
}

// ---- Commands, hint and animation ----

let hintTimer: ReturnType<typeof setTimeout> | undefined;

/** Show a short message in the HUD hint area. */
export function showHint(text: string): void {
  const el = document.getElementById("hud-hint");
  if (!el) return;
  el.textContent = text;
  if (hintTimer !== undefined) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    el.textContent = "";
  }, HINT_MS);
}

/** Brief animation of a bin thumbnail flying to the timeline (Req 5.2). */
function flyToTimeline(thumb: string): void {
  const from = (document.querySelector('.bin-item[data-selected="true"] img') ??
    document.getElementById("bin")) as HTMLElement | null;
  const to = document.getElementById("timeline");
  if (!from || !to || typeof document.body.animate !== "function") return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const el = document.createElement("img");
  el.src = thumb;
  el.alt = "";
  el.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width || 64}px;` +
    "pointer-events:none;z-index:20;border-radius:4px;";
  document.body.append(el);
  const dx = b.left + 20 - a.left;
  const dy = b.top + 40 - a.top;
  const anim = el.animate(
    [
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${dx}px,${dy}px) scale(0.8)`, opacity: 0.2 },
    ],
    { duration: 400, easing: "ease-in" },
  );
  anim.onfinish = () => el.remove();
  anim.oncancel = () => el.remove();
}

/** Create the engine on the preview canvas and register playPause, dropSelected and scrub. */
export function initPlayback(store: Store = defaultStore): Engine | null {
  const canvas = document.getElementById("preview-canvas") as HTMLCanvasElement | null;
  if (!canvas) return null;
  const engine = createEngine({ canvas, store });

  register("playPause", () => {
    if (store.getState().mode === "exporting") return;
    if (engine.isPlaying()) engine.pause();
    else engine.play();
  });

  register("dropSelected", () => {
    const s = store.getState();
    if (s.mode === "exporting") return;
    const item = s.bin[s.selectedBinIndex];
    if (!item) {
      showHint("Add media first: drop video files here or click “Add media”.");
      return;
    }
    store.commit(appendVideo(s.project, item), "place clip");
    flyToTimeline(item.thumb);
  });

  register("scrub", (delta = 0) => {
    if (store.getState().mode === "exporting") return;
    engine.seek(store.getState().playhead + delta);
  });

  return engine;
}
