import streamDeck from "@elgato/streamdeck";
import { existsSync, readFileSync, unwatchFile, watchFile } from "fs";
import { dirname, join } from "path";

export type ActivePlaylist = {
  name: string;
  items: string[];
  order: string;
};

export type MonitorWallpaper = {
  monitor: number;
  file: string;
  playlist: ActivePlaylist | null;
};

const MAX_HISTORY = 50;
const POLL_INTERVAL_MS = 1000;

/** Wallpaper Engine mixes "/" and "\" and casing in paths, so compare a normalized form. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();
  return norm(a) === norm(b);
}

export function playlistPosition(w: MonitorWallpaper): number {
  return w.playlist ? w.playlist.items.findIndex((i) => samePath(i, w.file)) : -1;
}

type SelectedWallpapers = Record<string, { file?: unknown; playlist?: { name?: unknown; items?: unknown; settings?: { order?: unknown } } }>;

function getSelectedWallpapers(profile: unknown): SelectedWallpapers | null {
  if (typeof profile !== "object" || profile === null) return null;
  const selected = (profile as { general?: { wallpaperconfig?: { selectedwallpapers?: unknown } } }).general
    ?.wallpaperconfig?.selectedwallpapers;
  return typeof selected === "object" && selected !== null ? (selected as SelectedWallpapers) : null;
}

/**
 * Reads what Wallpaper Engine is showing right now from its live config.json
 * (general.wallpaperconfig.selectedwallpapers.MonitorN). It's rewritten within
 * ~0.5 s of every change, including playlist rotations.
 */
export function readActiveWallpapers(configPath: string): MonitorWallpaper[] {
  if (!existsSync(configPath)) return [];

  const raw = JSON.parse(readFileSync(configPath, "utf-8"));

  // Same idea as listPlaylists: find the real user profile by shape, preferring one with a wallpaper set.
  const profiles = Object.keys(raw)
    .map((k) => getSelectedWallpapers(raw[k]))
    .filter((s): s is SelectedWallpapers => s !== null);
  const selected = profiles.find((s) => Object.keys(s).length > 0) ?? profiles[0];
  if (!selected) return [];

  const result: MonitorWallpaper[] = [];
  for (const [key, value] of Object.entries(selected)) {
    const m = key.match(/^Monitor(\d+)$/);
    if (!m || typeof value?.file !== "string" || !value.file) continue;

    const p = value.playlist;
    const items = Array.isArray(p?.items) ? p.items.filter((i): i is string => typeof i === "string") : [];
    result.push({
      monitor: Number(m[1]),
      file: value.file,
      playlist:
        p && items.length > 0
          ? { name: typeof p.name === "string" ? p.name : "", items, order: String(p.settings?.order ?? "") }
          : null,
    });
  }
  return result.sort((a, b) => a.monitor - b.monitor);
}

/**
 * Watches Wallpaper Engine's config.json and keeps a per-monitor history of shown wallpapers,
 * so "previous" works even with shuffled playlists. Works like browser back/forward:
 * going back fills a forward stack, any other change clears it.
 */
export class WallpaperTracker {
  private readonly configPath: string;
  private state: MonitorWallpaper[] = [];
  private readonly back = new Map<number, string[]>();
  private readonly forward = new Map<number, string[]>();
  /** Wallpaper we just opened through back/forward (and the one we left), until Wallpaper Engine reports it. */
  private readonly pending = new Map<number, { target: string; from: string }>();
  private readonly listeners = new Set<(state: MonitorWallpaper[]) => void>();
  private watching = false;

  constructor(enginePath: string) {
    this.configPath = join(dirname(enginePath), "config.json");
  }

  start(): void {
    if (this.watching) return;
    this.watching = true;
    this.refresh();
    watchFile(this.configPath, { interval: POLL_INTERVAL_MS }, () => this.refresh());
  }

  stop(): void {
    if (!this.watching) return;
    this.watching = false;
    unwatchFile(this.configPath);
  }

  onChange(listener: (state: MonitorWallpaper[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): MonitorWallpaper[] {
    return this.state;
  }

  get(monitor: number): MonitorWallpaper | undefined {
    return this.state.find((w) => w.monitor === monitor);
  }

  refresh(): void {
    let next: MonitorWallpaper[];
    try {
      next = readActiveWallpapers(this.configPath);
    } catch (e) {
      // Wallpaper Engine may be mid-write; the next poll will pick it up.
      streamDeck.logger.debug(`Could not read ${this.configPath}: ${e}`);
      return;
    }

    let changed = next.length !== this.state.length;
    for (const w of next) {
      const prev = this.get(w.monitor);
      if (!prev || !samePath(prev.file, w.file) || prev.playlist?.name !== w.playlist?.name) changed = true;
      this.record(w.monitor, w.file);
    }

    this.state = next;
    if (changed) for (const l of this.listeners) l(next);
  }

  private record(monitor: number, file: string): void {
    const back = this.back.get(monitor) ?? [];
    const top = back[back.length - 1];
    const pending = this.pending.get(monitor);

    // Already the top of history: either nothing changed, or it's our own back/forward landing.
    if (top && samePath(top, file)) {
      if (pending && samePath(pending.target, file)) this.pending.delete(monitor);
      return;
    }

    // Config re-read before Wallpaper Engine applied our back/forward: still the old wallpaper, ignore.
    if (pending && samePath(pending.from, file)) return;

    // Any other change (playlist timer, Wallpaper Engine app, other actions) starts a new branch.
    this.pending.delete(monitor);
    back.push(file);
    if (back.length > MAX_HISTORY) back.shift();
    this.back.set(monitor, back);
    this.forward.set(monitor, []);
  }

  /**
   * In-order playlists ("sorted" in config.json) step through the item list directly, so
   * previous/next always match the playlist order and the position shown on the key.
   * Opening an item also re-syncs Wallpaper Engine's own pointer, so the timer carries on from it.
   * Returns null for shuffled playlists, no playlist, or a wallpaper that isn't in the playlist.
   */
  private takeInOrder(monitor: number, step: -1 | 1): string | null {
    const current = this.get(monitor);
    if (!current?.playlist || current.playlist.order === "random") return null;

    const idx = playlistPosition(current);
    if (idx === -1) return null;

    const { items } = current.playlist;
    const target = items[(idx + step + items.length) % items.length];
    // History stacks don't apply to in-order playlists; reset them so they can't mix with list order.
    this.back.set(monitor, [target]);
    this.forward.set(monitor, []);
    this.pending.set(monitor, { target, from: current.file });
    return target;
  }

  /**
   * Picks the wallpaper to go back to and updates the stacks.
   * In-order playlists go to the previous item; otherwise uses the recorded history.
   */
  takePrevious(monitor: number): string | null {
    this.refresh();
    const inOrder = this.takeInOrder(monitor, -1);
    if (inOrder) return inOrder;

    const back = this.back.get(monitor) ?? [];
    const forward = this.forward.get(monitor) ?? [];
    if (back.length < 2) return null;

    const from = back.pop()!;
    forward.push(from);
    this.forward.set(monitor, forward);
    const target = back[back.length - 1];
    this.pending.set(monitor, { target, from });
    return target;
  }

  /**
   * Returns the wallpaper to open for "next": the following item of an in-order playlist,
   * or the one to redo after going back. Null means Wallpaper Engine should pick the next one itself.
   */
  takeForward(monitor: number): string | null {
    this.refresh();
    const inOrder = this.takeInOrder(monitor, 1);
    if (inOrder) return inOrder;

    const forward = this.forward.get(monitor) ?? [];
    const target = forward.pop();
    if (!target) return null;

    const back = this.back.get(monitor) ?? [];
    const from = back[back.length - 1] ?? this.get(monitor)?.file ?? "";
    back.push(target);
    this.back.set(monitor, back);
    this.pending.set(monitor, { target, from });
    return target;
  }

  /** Called when opening the wallpaper failed, so the stacks don't drift from reality. */
  cancelPending(monitor: number): void {
    this.pending.delete(monitor);
    this.back.set(monitor, []);
    this.forward.set(monitor, []);
    this.refresh();
  }
}

const trackers = new Map<string, WallpaperTracker>();

/** One shared tracker per Wallpaper Engine install, started on first use. */
export function getTracker(enginePath: string): WallpaperTracker {
  const key = enginePath.toLowerCase();
  let tracker = trackers.get(key);
  if (!tracker) {
    tracker = new WallpaperTracker(enginePath);
    trackers.set(key, tracker);
    tracker.start();
  }
  return tracker;
}
