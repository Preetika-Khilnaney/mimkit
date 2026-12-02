export type CommandName =
  | "playPause"
  | "dropSelected"
  | "nextBinItem"
  | "split"
  | "rippleDelete"
  | "undo"
  | "redo"
  | "export"
  | "toggleHelp"
  | "enterTheremin"
  | "enterAirText"
  | "scrub"; // keyboard-only: arg = signed seconds to move the playhead

export type CommandHandler = (arg?: number) => void;

const handlers = new Map<string, CommandHandler>();

/** Register (or replace) the handler for a command. Returns an unregister function. */
export function register(name: string, handler: CommandHandler): () => void {
  handlers.set(name, handler);
  return () => {
    if (handlers.get(name) === handler) handlers.delete(name);
  };
}

let gate: ((name: string) => boolean) | null = null;

/** Install a predicate that can veto commands (e.g. Edit commands while Theremin mode is active). */
export function setCommandGate(fn: ((name: string) => boolean) | null): void {
  gate = fn;
}

/** Run a command. Returns false if no handler is registered or the gate vetoes it. */
export function dispatch(name: string, arg?: number): boolean {
  if (gate && !gate(name)) return false;
  const handler = handlers.get(name);
  if (!handler) return false;
  handler(arg);
  return true;
}

/** Remove all handlers (used by tests). */
export function clearCommands(): void {
  handlers.clear();
  gate = null;
}

// ---- Keyboard map (Requirement 12) ----

export type KeyLike = {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

export type KeyBinding = { name: CommandName; arg?: number };

/** Pure mapping from a key event to the command it triggers, or null. */
export function keyToCommand(e: KeyLike): KeyBinding | null {
  if (e.altKey) return null;
  const mod = !!(e.ctrlKey || e.metaKey);
  const key = e.key;

  if (mod) {
    if (key.toLowerCase() === "z") return { name: e.shiftKey ? "redo" : "undo" };
    return null;
  }

  switch (key) {
    case " ":
      return { name: "playPause" };
    case "ArrowLeft":
      return { name: "scrub", arg: e.shiftKey ? -0.1 : -1 };
    case "ArrowRight":
      return { name: "scrub", arg: e.shiftKey ? 0.1 : 1 };
    case "Enter":
      return { name: "dropSelected" };
    case "Tab":
      return { name: "nextBinItem" };
    case "Delete":
    case "Backspace":
      return { name: "rippleDelete" };
    case "?":
      return { name: "toggleHelp" };
    case "s":
    case "S":
      return { name: "split" };
    case "e":
    case "E":
      return { name: "export" };
    default:
      return null;
  }
}

type KeyTarget = {
  addEventListener(type: "keydown", listener: (e: KeyboardEvent) => void): void;
  removeEventListener(type: "keydown", listener: (e: KeyboardEvent) => void): void;
};

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = el?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
}

/** Attach the keyboard shortcuts to a target (default: window). Returns a detach function. */
export function installKeyboard(target: KeyTarget = window): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return;
    const binding = keyToCommand(e);
    if (!binding) return;
    e.preventDefault();
    dispatch(binding.name, binding.arg);
  };
  target.addEventListener("keydown", onKeyDown);
  return () => target.removeEventListener("keydown", onKeyDown);
}
