const GAME_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "ShiftLeft", "ShiftRight",
  // < and > (the comma and full-stop keys): swap the camera between third person and first person (V too).
  "Comma", "Period",
  // Tab raises and puts away her phone (phone.ts).
  "Tab",
  "BracketRight", "BracketLeft", "Backslash", "KeyB", "KeyC", "KeyE", "KeyI", "KeyK", "KeyL", "KeyN", "KeyO", "KeyM", "KeyP", "KeyR", "KeyV", "KeyX", "Delete", "Enter", "Space", "Escape", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9",
]);

/** Whether a key went to a field you type into, rather than to the game. */
function typing(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !["range", "checkbox", "radio", "button"].includes(target.type);
  return target instanceof HTMLElement && target.isContentEditable;
}

export class Input {
  private readonly held = new Set<string>();
  private readonly justPressed = new Set<string>();
  /** Keys that went down this frame, counting the repeats a held key sends. */
  private readonly typed = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener("keydown", (e) => {
      if (!GAME_KEYS.has(e.code)) return;
      // Typing in a field (a name, a number) is typing, not playing; Esc still closes the menu it's in.
      if (e.code !== "Escape" && typing(e.target)) return;
      e.preventDefault();
      this.held.add(e.code);
      if (!e.repeat) this.justPressed.add(e.code);
      this.typed.add(e.code);
    });
    target.addEventListener("keyup", (e) => this.held.delete(e.code));
    // A key released while the window is unfocused would otherwise stay stuck.
    target.addEventListener("blur", () => this.held.clear());
  }

  private any(...codes: string[]): boolean {
    return codes.some((code) => this.held.has(code));
  }

  get left() { return this.any("KeyA", "ArrowLeft"); }
  get right() { return this.any("KeyD", "ArrowRight"); }
  get up() { return this.any("KeyW", "ArrowUp"); }
  get down() { return this.any("KeyS", "ArrowDown"); }
  get run() { return this.any("ShiftLeft", "ShiftRight"); }

  /** True during the one frame after a key goes down. */
  pressed(code: string): boolean {
    return this.justPressed.has(code);
  }

  /** True on the frame a key goes down, and again each time it repeats while held: for stepping through menus. */
  pressedOrHeld(code: string): boolean {
    return this.typed.has(code);
  }

  /** Presses a key for one frame, as if it had been tapped: a click standing in for E (viewmode.ts). */
  tap(code: string): void {
    this.justPressed.add(code);
    this.typed.add(code);
  }

  /** Whether a key is down right now: E held for a job (holdwork.ts). */
  isDown(code: string): boolean {
    return this.held.has(code);
  }

  /**
   * Holds a key down until `release`, as if it had been pressed: the left mouse button standing in for E, so a job
   * can be held with it too (viewmode.ts, holdwork.ts).
   */
  press(code: string): void {
    this.held.add(code);
    this.tap(code);
  }

  release(code: string): void {
    this.held.delete(code);
  }

  /** Uses up this frame's press of these keys, so nothing later in the frame acts on it too. */
  consume(...codes: string[]): void {
    for (const code of codes) {
      this.justPressed.delete(code);
      this.typed.delete(code);
    }
  }

  /** Call once at the end of every frame. */
  endFrame(): void {
    this.justPressed.clear();
    this.typed.clear();
  }
}
