const LONG_PRESS_MS = 500;

/**
 * Tells short and long presses apart per key. Call `down` on key down and `up` on key up:
 * the long action fires as soon as the key has been held long enough, and `up` returns
 * true only for a short press, so the normal action runs on release.
 */
export class LongPressTracker {
  private readonly pending = new Map<string, { timer: ReturnType<typeof setTimeout>; fired: boolean }>();

  down(id: string, onLongPress: () => void | Promise<void>): void {
    this.cancel(id);
    const entry = {
      fired: false,
      timer: setTimeout(() => {
        entry.fired = true;
        void onLongPress();
      }, LONG_PRESS_MS),
    };
    this.pending.set(id, entry);
  }

  up(id: string): boolean {
    const entry = this.pending.get(id);
    this.cancel(id);
    return entry !== undefined && !entry.fired;
  }

  cancel(id: string): void {
    const entry = this.pending.get(id);
    if (entry) clearTimeout(entry.timer);
    this.pending.delete(id);
  }
}
