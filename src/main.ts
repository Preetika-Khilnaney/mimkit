import { dispatch, installKeyboard } from "./app/commands";
import { store } from "./app/store";
import { createScrubController } from "./app/scrub";
import { duration } from "./timeline/model";
import { createGestureMachine, type GestureOutput } from "./vision/gestureMachine";
import { initCameraPreview } from "./ui/cameraPreview";
import { initHud } from "./ui/hud";
import { initMediaBin } from "./ui/mediaBin";
import { initExport } from "./export/exporter";
import { initPlayback } from "./playback/engine";
import { initTimeline, PX_PER_SEC } from "./timeline/view";
import { initStartFlow } from "./vision/handTracker";

// Entry point: wires the Start button and (in later tasks) the rest of the app.
const startBtn = document.getElementById("start-btn") as HTMLButtonElement | null;

/** Latest gesture-machine output; the HUD (task 9.3) reads this for the ring and gesture name. */
export let latestGesture: GestureOutput | null = null;
installKeyboard();
initMediaBin();
const engine = initPlayback();
initTimeline();
initExport(engine);
const hud = initHud();

const cameraVideo = document.getElementById("camera-video") as HTMLVideoElement | null;

if (startBtn && cameraVideo) {
  // Start click is the user gesture that unlocks camera and audio.
  const overlay = document.getElementById("camera-overlay") as HTMLCanvasElement | null;
  const drawHands = overlay ? initCameraPreview(cameraVideo, overlay) : null;
  initStartFlow(startBtn, cameraVideo, (tracker) => {
    if (drawHands) tracker.onFrame(drawHands);
    const machine = createGestureMachine();
    machine.setMode(store.getState().mode);
    store.subscribe((s) => machine.setMode(s.mode));
    const scrub = createScrubController();
    const timelineEl = document.getElementById("timeline");
    const enterScrub = () => {
      if (engine?.isPlaying()) engine.pause();
      store.set({ mode: "scrub" });
      scrub.enter(store.getState().playhead);
    };
    tracker.onFrame((frame) => {
      if (store.getState().mode === "scrub" && scrub.active) {
        const s = store.getState();
        const width = timelineEl?.clientWidth ?? 0;
        const r = scrub.update(frame, {
          visibleDuration: width > 0 ? width / PX_PER_SEC : duration(s.project),
          duration: duration(s.project),
        });
        if (r.playhead !== null) store.set({ playhead: r.playhead });
        if (r.exit) store.set({ mode: "edit" });
      }
      latestGesture = machine.update(frame);
      hud.update(latestGesture);
      for (const cmd of latestGesture.commands) {
        if (cmd === "enterScrub") enterScrub();
        else dispatch(cmd);
      }
    });
  });
} else {
  startBtn?.addEventListener("click", () => {
    document.getElementById("start-overlay")?.setAttribute("hidden", "");
  });
}
