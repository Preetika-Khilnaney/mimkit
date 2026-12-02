export type MediaSource = {
  id: string;
  kind: "video";
  name: string;
  url: string;
  duration: number;
  thumb: string;
};

export type VideoClip = {
  id: string;
  sourceId: string;
  start: number;
  inPoint: number;
  outPoint: number;
};

export type AudioClip = {
  id: string;
  bufferId: string;
  start: number;
  inPoint: number;
  outPoint: number;
  label: string;
};

export type TextOverlay = {
  id: string;
  start: number;
  duration: number;
  content: { kind: "text"; text: string } | { kind: "ink"; imageId: string };
  /** Normalised 0-1 position on the frame. Defaults: x 0.5, y 0.85. */
  x: number;
  y: number;
};

export type Project = {
  videoTrack: VideoClip[];
  audioTrack: AudioClip[];
  textTrack: TextOverlay[];
};

/** Minimum distance (seconds) from a clip edge for a split to take effect. */
export const MIN_SPLIT_MARGIN = 0.1;

type Clip = { start: number; inPoint: number; outPoint: number };

let idCounter = 0;
function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyProject(): Project {
  return { videoTrack: [], audioTrack: [], textTrack: [] };
}

export function clipLength(clip: { inPoint: number; outPoint: number }): number {
  return clip.outPoint - clip.inPoint;
}

export function clipEnd(clip: Clip): number {
  return clip.start + clipLength(clip);
}

/** Recompute `start` so video clips are back to back from time 0. */
function packVideo(clips: VideoClip[]): VideoClip[] {
  let t = 0;
  return clips.map((c) => {
    const packed = c.start === t ? c : { ...c, start: t };
    t += clipLength(c);
    return packed;
  });
}

/** Append the full source to the end of the video track. */
export function appendVideo(project: Project, source: MediaSource): Project {
  const clip: VideoClip = {
    id: newId("v"),
    sourceId: source.id,
    start: 0,
    inPoint: 0,
    outPoint: source.duration,
  };
  return { ...project, videoTrack: packVideo([...project.videoTrack, clip]) };
}

/** Add an audio clip at its own `start` (free placement, overlap allowed). */
export function addAudioClip(project: Project, clip: AudioClip): Project {
  return { ...project, audioTrack: [...project.audioTrack, clip] };
}

/** Add a text/ink overlay at its own `start` (free placement, overlap allowed). */
export function addOverlay(project: Project, overlay: TextOverlay): Project {
  return { ...project, textTrack: [...project.textTrack, overlay] };
}

/** The clip with start <= time < end, or undefined. */
export function clipAt<T extends Clip>(track: readonly T[], time: number): T | undefined {
  return track.find((c) => time >= c.start && time < clipEnd(c));
}

function splitClip<T extends Clip & { id: string }>(clip: T, time: number): [T, T] | undefined {
  const end = clipEnd(clip);
  if (time - clip.start < MIN_SPLIT_MARGIN || end - time < MIN_SPLIT_MARGIN) return undefined;
  const cut = clip.inPoint + (time - clip.start);
  const left = { ...clip, outPoint: cut };
  const right = { ...clip, id: newId("c"), start: time, inPoint: cut };
  return [left, right];
}

function splitTrack<T extends Clip & { id: string }>(track: T[], time: number): T[] | undefined {
  const clip = clipAt(track, time);
  if (!clip) return undefined;
  const parts = splitClip(clip, time);
  if (!parts) return undefined;
  return track.flatMap((c) => (c === clip ? parts : [c]));
}

/**
 * Split the video clip and the audio clip under `time`. A clip within
 * MIN_SPLIT_MARGIN of an edge is left alone. Returns the same project object
 * if nothing was split.
 */
export function splitAt(project: Project, time: number): Project {
  const video = splitTrack(project.videoTrack, time);
  const audio = splitTrack(project.audioTrack, time);
  if (!video && !audio) return project;
  return {
    ...project,
    videoTrack: video ? packVideo(video) : project.videoTrack,
    audioTrack: audio ?? project.audioTrack,
  };
}

/** Remove the video clip under `time` and close the gap. Returns the same project if none. */
export function rippleDeleteAt(project: Project, time: number): Project {
  const clip = clipAt(project.videoTrack, time);
  if (!clip) return project;
  return {
    ...project,
    videoTrack: packVideo(project.videoTrack.filter((c) => c !== clip)),
  };
}

/** End time of the latest item on any track (0 for an empty project). */
export function duration(project: Project): number {
  let end = 0;
  for (const c of project.videoTrack) end = Math.max(end, clipEnd(c));
  for (const c of project.audioTrack) end = Math.max(end, clipEnd(c));
  for (const o of project.textTrack) end = Math.max(end, o.start + o.duration);
  return end;
}
