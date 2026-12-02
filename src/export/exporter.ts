import { register } from "../app/commands";
import { store as defaultStore, type Store } from "../app/store";
import type { Engine } from "../playback/engine";
import { duration } from "../timeline/model";

/** Preferred container/codec combinations, best first. */
export const MIME_CANDIDATES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus"] as const;

export const EXPORT_FILENAME = "mimkit-export.webm";
export const EMPTY_HINT = "Nothing to export. Add a clip to the timeline first.";
export const NO_MIME_HINT = "Export is not supported in this browser (no WebM recording available).";

/** First supported MIME type from the fallback list, or null if none is supported. */
export function pickMimeType(isSupported: (mime: string) => boolean): string | null {
  for (const m of MIME_CANDIDATES) if (isSupported(m)) return m;
  return null;
}

/** Export progress (0–1) as playhead / duration. */
export function exportProgress(playhead: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, playhead / total));
}

export function progressLabel(progress: number): string {
  return `Exporting… ${Math.round(progress * 100)}% (real time, editing is locked)`;
}

export type ExporterOptions = {
  engine: Engine;
  canvas: HTMLCanvasElement;
  store?: Store;
  /** Called with the finished file; defaults to a browser download. */
  onFile?: (blob: Blob, filename: string) => void;
  /** Called with status text (progress, hints, errors). */
  onMessage?: (text: string) => void;
};

export type Exporter = {
  run(): Promise<void>;
  isRunning(): boolean;
};

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function createExporter(opts: ExporterOptions): Exporter {
  const { engine, canvas } = opts;
  const store = opts.store ?? defaultStore;
  const message = opts.onMessage ?? (() => {});
  const onFile = opts.onFile ?? downloadBlob;
  let running = false;

  async function run(): Promise<void> {
    if (running) return;
    const state = store.getState();
    if (state.mode !== "edit") return;
    const total = duration(state.project);
    if (total <= 0) {
      message(EMPTY_HINT);
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      message(NO_MIME_HINT);
      return;
    }
    const mimeType = pickMimeType((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) {
      message(NO_MIME_HINT);
      return;
    }

    running = true;
    store.set({ mode: "exporting" });
    engine.pause();

    const audioDest = engine.audioContext.createMediaStreamDestination();
    engine.masterGain.connect(audioDest);
    let videoStream: MediaStream | null = null;
    let unsubscribe: (() => void) | null = null;
    let recorder: MediaRecorder | null = null;

    try {
      videoStream = canvas.captureStream(30);
      const stream = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...audioDest.stream.getAudioTracks(),
      ]);
      recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((resolve, reject) => {
        recorder!.onstop = () => resolve();
        recorder!.onerror = () => reject(new Error("Recording failed"));
      });

      // Avoid an unhandled rejection if the recorder errors after we stop waiting on it.
      stopped.catch(() => {});

      // The audio clock must be running before recording starts, otherwise the audio track
      // begins late relative to the first video frames.
      if (engine.audioContext.state !== "running") await engine.audioContext.resume();

      // Play the whole timeline from 0 in real time.
      store.set({ playhead: 0 });
      engine.renderFrame(0);
      recorder.start(250);

      const finished = new Promise<void>((resolve) => {
        unsubscribe = store.subscribe((s) => {
          message(progressLabel(exportProgress(s.playhead, total)));
          if (s.playhead >= total && !engine.isPlaying()) resolve();
        });
      });
      message(progressLabel(0));
      engine.play();
      if (!engine.isPlaying()) throw new Error("Playback did not start");
      await Promise.race([
        finished,
        stopped, // recorder stopping early means an error
      ]);

      // Let the last frame reach the recorder before stopping.
      await new Promise((r) => setTimeout(r, 200));
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;
      onFile(new Blob(chunks, { type: mimeType }), EXPORT_FILENAME);
      message(`Export finished: ${EXPORT_FILENAME}`);
    } catch (err) {
      message(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          /* ignore */
        }
      }
    } finally {
      (unsubscribe as (() => void) | null)?.();
      engine.pause();
      try {
        engine.masterGain.disconnect(audioDest);
      } catch {
        /* already disconnected */
      }
      videoStream?.getTracks().forEach((t) => t.stop());
      running = false;
      store.set({ mode: "edit" });
    }
  }

  return { run, isRunning: () => running };
}

/** Create the exporter on the preview canvas and register the `export` command and button. */
export function initExport(engine: Engine | null, store: Store = defaultStore): Exporter | null {
  const canvas = document.getElementById("preview-canvas") as HTMLCanvasElement | null;
  if (!engine || !canvas) return null;
  const hint = document.getElementById("hud-hint");
  const exporter = createExporter({
    engine,
    canvas,
    store,
    onMessage: (text) => {
      if (hint) hint.textContent = text;
    },
  });
  register("export", () => {
    void exporter.run();
  });
  document.getElementById("export-btn")?.addEventListener("click", () => {
    void exporter.run();
  });
  return exporter;
}
