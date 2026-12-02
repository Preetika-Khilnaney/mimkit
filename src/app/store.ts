import { emptyProject, type MediaSource, type Project } from "../timeline/model";

export type Mode = "edit" | "scrub" | "theremin" | "airtext" | "exporting";

export type State = {
  project: Project;
  playhead: number;
  mode: Mode;
  selectedBinIndex: number;
  bin: MediaSource[];
};

export const UNDO_LIMIT = 100;

type HistoryEntry = { project: Project; label: string };

export type Store = {
  getState(): State;
  /** Shallow-merge non-project fields (playhead, mode, bin, selection). */
  set(patch: Partial<Omit<State, "project">>): void;
  /** Replace the project, recording an undo step. No-op if the project object is unchanged. */
  commit(newProject: Project, label: string): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Returns an unsubscribe function. */
  subscribe(listener: (state: State) => void): () => void;
};

export function createStore(initial?: Partial<State>): Store {
  let state: State = {
    project: emptyProject(),
    playhead: 0,
    mode: "edit",
    selectedBinIndex: 0,
    bin: [],
    ...initial,
  };
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  const listeners = new Set<(s: State) => void>();

  function notify(): void {
    for (const l of [...listeners]) l(state);
  }

  return {
    getState: () => state,

    set(patch) {
      let changed = false;
      for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
        if (patch[key] !== undefined && patch[key] !== state[key]) changed = true;
      }
      if (!changed) return;
      state = { ...state, ...patch };
      notify();
    },

    commit(newProject, label) {
      if (newProject === state.project) return false;
      undoStack.push({ project: state.project, label });
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      redoStack = [];
      state = { ...state, project: newProject };
      notify();
      return true;
    },

    undo() {
      const entry = undoStack.pop();
      if (!entry) return false;
      redoStack.push({ project: state.project, label: entry.label });
      state = { ...state, project: entry.project };
      notify();
      return true;
    },

    redo() {
      const entry = redoStack.pop();
      if (!entry) return false;
      undoStack.push({ project: state.project, label: entry.label });
      state = { ...state, project: entry.project };
      notify();
      return true;
    },

    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Application-wide store instance. */
export const store: Store = createStore();
