import streamDeck, {
  action,
  DidReceiveSettingsEvent,
  KeyAction,
  KeyDownEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import { existsSync } from "fs";
import { Jimp } from "jimp";
import { drawText } from "../utils/drawText";
import { getPlaylistItemDetails } from "../utils/getPlaylistItemDetails";
import { parseGifFrames } from "../utils/parseGifFrames";
import { getTracker } from "../utils/wallpaperTracker";
import { EngineControlAction, EngineControlSettings } from "./engine-control-base";

type MosaicSettings = EngineControlSettings & {
  /** Play animated (GIF) previews. Defaults to true. */
  animate?: boolean;
  /** Leave out the physical gap between keys so the picture lines up like a real window. Defaults to true. */
  keyGap?: boolean;
};

/** Gap between two keys relative to the key size (≈ the physical spacing on a Stream Deck). */
const GAP_RATIO = 0.25;
/** Static tiles are rendered at @2x for sharpness, animated ones at 1x to keep updates light. */
const STATIC_TILE = 144;
const ANIMATED_TILE = 72;
/** Every frame updates every key of the group, so keep the frame rate reasonable. */
const MIN_FRAME_DELAY = 100;
const MAX_FRAMES = 150;
const REBUILD_DEBOUNCE_MS = 150;
const EMPTY_COLOR = 0x1a1a1aff;

type Tile = { action: KeyAction<MosaicSettings>; column: number; row: number };

type Group = {
  signature: string;
  /** Bumped on every re-render so stale async renders and animation loops stop by themselves. */
  generation: number;
  timer?: NodeJS.Timeout;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JimpImage = any;

/**
 * Splits the current desktop wallpaper across every visible key of this action on the same
 * device, so a block of keys looks like a window onto the desktop background.
 * Keys are grouped per device + monitor; the layout is the bounding box of their positions.
 */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.wallpaper-mosaic" })
export class WallpaperMosaic extends EngineControlAction {
  private readonly settingsCache = new Map<string, MosaicSettings>();
  private readonly groups = new Map<string, Group>();
  private readonly watchedEngines = new Set<string>();
  private rebuildTimer?: NodeJS.Timeout;
  private forceNextRebuild = false;

  override onWillAppear(ev: WillAppearEvent<EngineControlSettings>): void {
    this.settingsCache.set(ev.action.id, ev.payload.settings as MosaicSettings);
    this.watchEngine(ev.payload.settings);
    this.scheduleRebuild();
  }

  override onWillDisappear(ev: WillDisappearEvent<EngineControlSettings>): void {
    this.settingsCache.delete(ev.action.id);
    this.scheduleRebuild();
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<EngineControlSettings>): void {
    this.settingsCache.set(ev.action.id, ev.payload.settings as MosaicSettings);
    this.watchEngine(ev.payload.settings);
    this.scheduleRebuild();
  }

  /** Pressing any tile re-reads Wallpaper Engine's state and redraws the whole mosaic. */
  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    const enginePath = this.getEnginePath(ev.payload.settings);
    if (!existsSync(enginePath)) {
      await ev.action.showAlert();
      return;
    }
    getTracker(enginePath).refresh();
    this.scheduleRebuild(true);
  }

  private watchEngine(settings: EngineControlSettings): void {
    const enginePath = this.getEnginePath(settings);
    if (this.watchedEngines.has(enginePath)) return;
    this.watchedEngines.add(enginePath);
    getTracker(enginePath).onChange(() => this.scheduleRebuild());
  }

  private monitorOf(settings: MosaicSettings): number {
    const n = Number(settings.monitorIndex);
    return settings.monitorIndex !== undefined && settings.monitorIndex !== "" && Number.isFinite(n) ? n : 0;
  }

  /** Keys appear/disappear one event at a time on page switches, so batch them. */
  private scheduleRebuild(force = false): void {
    this.forceNextRebuild ||= force;
    clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => {
      const f = this.forceNextRebuild;
      this.forceNextRebuild = false;
      this.rebuild(f);
    }, REBUILD_DEBOUNCE_MS);
  }

  private rebuild(force: boolean): void {
    const byGroup = new Map<string, { settings: MosaicSettings; tiles: Tile[] }>();

    for (const a of this.actions) {
      if (!a.isKey() || a.isInMultiAction() || !a.coordinates) continue;
      const settings = this.settingsCache.get(a.id);
      if (!settings) continue;

      const key = `${a.device.id}|${this.monitorOf(settings)}|${this.getEnginePath(settings).toLowerCase()}`;
      let g = byGroup.get(key);
      if (!g) byGroup.set(key, (g = { settings, tiles: [] }));
      g.tiles.push({ action: a as KeyAction<MosaicSettings>, column: a.coordinates.column, row: a.coordinates.row });
    }

    // Stop groups whose keys are all gone (page switched, keys removed).
    for (const [key, group] of this.groups) {
      if (byGroup.has(key)) continue;
      clearTimeout(group.timer);
      this.groups.delete(key);
    }

    for (const [key, { settings, tiles }] of byGroup) {
      // The top-left key's settings drive options shared by the whole mosaic.
      tiles.sort((a, b) => a.row - b.row || a.column - b.column);
      const shared = this.settingsCache.get(tiles[0].action.id) ?? settings;
      const w = getTracker(this.getEnginePath(shared)).get(this.monitorOf(shared));

      const signature = JSON.stringify([
        w?.file ?? null,
        shared.animate !== false,
        shared.keyGap !== false,
        tiles.map((t) => [t.action.id, t.column, t.row]),
      ]);

      let group = this.groups.get(key);
      if (!group) this.groups.set(key, (group = { signature: "", generation: 0 }));
      if (!force && group.signature === signature) continue;

      group.signature = signature;
      group.generation++;
      clearTimeout(group.timer);
      group.timer = undefined;

      void this.render(group, group.generation, tiles, w?.file ?? null, shared).catch((e) =>
        streamDeck.logger.error(`Wallpaper mosaic render failed: ${e}`),
      );
    }
  }

  private async render(
    group: Group,
    generation: number,
    tiles: Tile[],
    file: string | null,
    settings: MosaicSettings,
  ): Promise<void> {
    const alive = () => group.generation === generation;

    const minCol = Math.min(...tiles.map((t) => t.column));
    const minRow = Math.min(...tiles.map((t) => t.row));
    const cols = Math.max(...tiles.map((t) => t.column)) - minCol + 1;
    const rows = Math.max(...tiles.map((t) => t.row)) - minRow + 1;

    const preview = file ? getPlaylistItemDetails([file])[0].preview : null;
    const gif =
      preview && settings.animate !== false && preview.startsWith("data:image/gif")
        ? parseGifFrames(Buffer.from(preview.split(",")[1], "base64"))
        : null;

    const size = gif ? ANIMATED_TILE : STATIC_TILE;
    const gap = settings.keyGap !== false ? Math.round(size * GAP_RATIO) : 0;
    const width = cols * size + (cols - 1) * gap;
    const height = rows * size + (rows - 1) * gap;

    const slice = async (canvas: JimpImage): Promise<string[]> =>
      Promise.all(
        tiles.map(async (t) => {
          const x = (t.column - minCol) * (size + gap);
          const y = (t.row - minRow) * (size + gap);
          const buf = await canvas.clone().crop({ x, y, w: size, h: size }).getBuffer("image/png");
          return "data:image/png;base64," + buf.toString("base64");
        }),
      );

    const show = (images: string[]) =>
      tiles.forEach((t, i) => t.action.setImage(images[i]).catch(() => {}));

    // No wallpaper on that monitor: plain tiles, message on the top-left one.
    if (!preview) {
      const empty: JimpImage = new Jimp({ width: size, height: size, color: EMPTY_COLOR });
      const blank = "data:image/png;base64," + (await empty.getBuffer("image/png")).toString("base64");
      drawText(empty, "No\nwallpaper", { align: "middle", fontSize: size === STATIC_TILE ? 24 : 12 });
      const message = "data:image/png;base64," + (await empty.getBuffer("image/png")).toString("base64");
      if (alive()) show(tiles.map((_, i) => (i === 0 ? message : blank)));
      return;
    }

    if (!gif) {
      const canvas: JimpImage = await Jimp.fromBuffer(Buffer.from(preview.split(",")[1], "base64"));
      canvas.cover({ w: width, h: height });
      const images = await slice(canvas);
      if (alive()) show(images);
      return;
    }

    // Animated: slice every frame once, show the first one right away, then loop all keys in sync.
    const frames = gif.slice(0, MAX_FRAMES);
    const sliced: { images: string[]; delay: number }[] = [];
    for (const frame of frames) {
      if (!alive()) return;
      const canvas: JimpImage = Jimp.fromBitmap({ data: frame.pixels, width: frame.width, height: frame.height });
      canvas.cover({ w: width, h: height });
      sliced.push({ images: await slice(canvas), delay: Math.max(frame.delay, MIN_FRAME_DELAY) });
      if (sliced.length === 1) show(sliced[0].images);
      await new Promise((r) => setImmediate(r)); // don't starve other keys while slicing
    }

    let index = 1 % sliced.length;
    const tick = () => {
      if (!alive()) return;
      const frame = sliced[index];
      show(frame.images);
      index = (index + 1) % sliced.length;
      group.timer = setTimeout(tick, frame.delay);
    };
    if (alive()) group.timer = setTimeout(tick, sliced[0].delay);
  }
}
