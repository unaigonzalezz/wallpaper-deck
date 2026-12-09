import streamDeck, {
  action,
  DidReceiveSettingsEvent,
  KeyDownEvent,
  KeyUpEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import { existsSync } from "fs";
import { Jimp } from "jimp";
import { PLAYLIST_POSITION_BG_PATH } from "../const/const";
import { buildKeyImage, logoBottomInset, OverlayDisplayMode } from "../utils/buildKeyImage";
import { drawText, renderKeyWithText } from "../utils/drawText";
import { getPlaylistItemDetails } from "../utils/getPlaylistItemDetails";
import { LongPressTracker } from "../utils/longPress";
import { openWorkshopPage, workshopIdFromProjectFile } from "../utils/openWorkshopPage";
import { runEngineCommand } from "../utils/runEngineCommand";
import { getTracker, MonitorWallpaper, playlistPosition, WallpaperTracker } from "../utils/wallpaperTracker";
import { EngineControlAction, EngineControlSettings } from "./engine-control-base";

/** Monitors a back/forward press applies to, or null when "specific" has no monitor picked. */
function targetMonitors(settings: EngineControlSettings, tracker: WallpaperTracker): number[] | null {
  if (settings.monitorMode === "specific") {
    if (settings.monitorIndex === undefined || settings.monitorIndex === "") return null;
    return [Number(settings.monitorIndex)];
  }
  return tracker.getState().map((w) => w.monitor);
}

/**
 * Goes back to the previously shown wallpaper. Opening a wallpaper that belongs to the
 * active playlist keeps the playlist running, so this doesn't break playlist mode.
 */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.previous-wallpaper" })
export class PreviousWallpaper extends EngineControlAction {
  override onWillAppear(ev: WillAppearEvent<EngineControlSettings>): void {
    getTracker(this.getEnginePath(ev.payload.settings)); // start recording history as soon as the key exists
  }

  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    const enginePath = await this.ensureEngine(ev);
    if (!enginePath) return;

    const tracker = getTracker(enginePath);
    const monitors = targetMonitors(ev.payload.settings, tracker);
    if (!monitors || monitors.length === 0) {
      streamDeck.logger.warn("Previous wallpaper: no monitor to target");
      await ev.action.showAlert();
      return;
    }

    let wentBack = false;
    await Promise.all(
      monitors.map(async (monitor) => {
        const target = tracker.takePrevious(monitor);
        if (!target) {
          streamDeck.logger.info(`Previous wallpaper: no history yet for monitor ${monitor}`);
          return;
        }
        try {
          await runEngineCommand(enginePath, "openWallpaper", ["-file", target, "-monitor", String(monitor)]);
          wentBack = true;
        } catch (e) {
          streamDeck.logger.error(`Previous wallpaper failed on monitor ${monitor}: ${e}`);
          tracker.cancelPending(monitor);
        }
      }),
    );

    if (!wentBack) await ev.action.showAlert();
  }
}

/** Skips forward: redoes a "previous" first if there is one, otherwise asks Wallpaper Engine for the next one. */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.next-wallpaper" })
export class NextWallpaper extends EngineControlAction {
  override onWillAppear(ev: WillAppearEvent<EngineControlSettings>): void {
    getTracker(this.getEnginePath(ev.payload.settings));
  }

  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    const enginePath = await this.ensureEngine(ev);
    if (!enginePath) return;

    const tracker = getTracker(enginePath);
    const monitors = targetMonitors(ev.payload.settings, tracker);
    if (monitors === null) {
      streamDeck.logger.warn("Next wallpaper: 'Specific monitor' selected but no monitor picked");
      await ev.action.showAlert();
      return;
    }

    // Config unreadable: behave like before and let Wallpaper Engine handle every monitor.
    if (monitors.length === 0) {
      await this.run(ev, "nextWallpaper");
      return;
    }

    let failed = false;
    await Promise.all(
      monitors.map(async (monitor) => {
        const redo = tracker.takeForward(monitor);
        try {
          if (redo) {
            await runEngineCommand(enginePath, "openWallpaper", ["-file", redo, "-monitor", String(monitor)]);
          } else {
            await runEngineCommand(enginePath, "nextWallpaper", ["-monitor", String(monitor)]);
          }
        } catch (e) {
          streamDeck.logger.error(`Next wallpaper failed on monitor ${monitor}: ${e}`);
          if (redo) tracker.cancelPending(monitor);
          failed = true;
        }
      }),
    );

    if (failed) await ev.action.showAlert();
  }
}

type DisplaySettings = EngineControlSettings & {
  showTitle?: boolean;
  overlayDisplayMode?: OverlayDisplayMode;
};

const CURRENT_WALLPAPER_DEFAULT_OVERLAY: OverlayDisplayMode = "icon";

const TITLE_LOGO_GAP = 3;

/**
 * Base for keys that display live Wallpaper Engine state. Re-renders whenever
 * config.json changes (playlist timer, other keys, the Wallpaper Engine app).
 */
abstract class LiveDisplayAction extends EngineControlAction {
  private readonly settingsCache = new Map<string, DisplaySettings>();
  private readonly lastRendered = new Map<string, string>();
  private readonly unsubscribers = new Map<string, () => void>();

  /** Returns the full key image; text is drawn into it with Geist instead of using the Stream Deck title. */
  protected abstract render(w: MonitorWallpaper | undefined, settings: DisplaySettings): Promise<string>;

  protected monitorOf(settings: DisplaySettings): number {
    const n = Number(settings.monitorIndex);
    return Number.isFinite(n) && settings.monitorIndex !== "" ? n : 0;
  }

  private async update(id: string, force = false): Promise<void> {
    const settings = this.settingsCache.get(id);
    const keyAction = [...this.actions].find((a) => a.id === id);
    if (!settings || !keyAction || !keyAction.isKey()) return;

    const tracker = getTracker(this.getEnginePath(settings));
    const w = tracker.get(this.monitorOf(settings));

    // Skip identical re-renders: decoding previews on every config write is wasteful.
    const signature = JSON.stringify([w?.file, w?.playlist?.name, w ? playlistPosition(w) : -1, settings]);
    if (!force && this.lastRendered.get(id) === signature) return;
    this.lastRendered.set(id, signature);

    try {
      await keyAction.setImage(await this.render(w, settings));
      await keyAction.setTitle(""); // clear any Stream Deck title, the text lives in the image
    } catch (e) {
      streamDeck.logger.error(`Could not update display key: ${e}`);
    }
  }

  private subscribe(id: string, settings: DisplaySettings): void {
    this.unsubscribers.get(id)?.();
    const tracker = getTracker(this.getEnginePath(settings));
    this.unsubscribers.set(
      id,
      tracker.onChange(() => void this.update(id)),
    );
  }

  override async onWillAppear(ev: WillAppearEvent<EngineControlSettings>): Promise<void> {
    this.settingsCache.set(ev.action.id, ev.payload.settings);
    this.subscribe(ev.action.id, ev.payload.settings);
    await this.update(ev.action.id, true);
  }

  override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<EngineControlSettings>): Promise<void> {
    this.settingsCache.set(ev.action.id, ev.payload.settings);
    this.subscribe(ev.action.id, ev.payload.settings);
    await this.update(ev.action.id);
  }

  override onWillDisappear(ev: WillDisappearEvent<EngineControlSettings>): void {
    this.unsubscribers.get(ev.action.id)?.();
    this.unsubscribers.delete(ev.action.id);
    this.settingsCache.delete(ev.action.id);
    this.lastRendered.delete(ev.action.id);
  }

  /** Pressing the key forces a refresh, handy if Wallpaper Engine was restarted. */
  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    await this.refresh(ev.action, ev.payload.settings);
  }

  protected async refresh(
    keyAction: { id: string; showAlert(): Promise<void> },
    settings: EngineControlSettings,
  ): Promise<void> {
    const enginePath = this.getEnginePath(settings);
    if (!existsSync(enginePath)) {
      await keyAction.showAlert();
      return;
    }
    getTracker(enginePath).refresh();
    await this.update(keyAction.id, true);
  }

  protected currentWallpaper(settings: DisplaySettings): MonitorWallpaper | undefined {
    return getTracker(this.getEnginePath(settings)).get(this.monitorOf(settings));
  }
}

/** Shows the preview of the wallpaper currently on a monitor. */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.current-wallpaper" })
export class CurrentWallpaper extends LiveDisplayAction {
  private readonly longPress = new LongPressTracker();

  /** Short press refreshes the key, holding it opens the wallpaper's Workshop page in Steam. */
  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    this.longPress.down(ev.action.id, async () => {
      const w = this.currentWallpaper(ev.payload.settings);
      if (!openWorkshopPage(w ? workshopIdFromProjectFile(w.file) : null)) await ev.action.showAlert();
    });
  }

  override async onKeyUp(ev: KeyUpEvent<EngineControlSettings>): Promise<void> {
    if (this.longPress.up(ev.action.id)) await this.refresh(ev.action, ev.payload.settings);
  }

  override onWillDisappear(ev: WillDisappearEvent<EngineControlSettings>): void {
    this.longPress.cancel(ev.action.id);
    super.onWillDisappear(ev);
  }

  protected async render(w: MonitorWallpaper | undefined, settings: DisplaySettings) {
    const overlay = settings.overlayDisplayMode ?? CURRENT_WALLPAPER_DEFAULT_OVERLAY;
    const monitorIndex = String(this.monitorOf(settings));

    if (!w) {
      const empty = await buildKeyImage(null, overlay, "specific", monitorIndex);
      return renderKeyWithText(empty, "No\nwallpaper", { align: "middle", fontSize: 12 });
    }

    const [details] = getPlaylistItemDetails([w.file]);
    const image = await buildKeyImage(details.preview, overlay, "specific", monitorIndex);
    if (!settings.showTitle) return image;

    const inset = await logoBottomInset(overlay);
    const bottomMargin = inset ? inset + TITLE_LOGO_GAP : undefined;
    return renderKeyWithText(image, details.title, { align: "bottom", maxLines: 2, bottomMargin });
  }
}

/** Shows "#position / total" of the active playlist on a monitor. */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.playlist-position" })
export class PlaylistPosition extends LiveDisplayAction {
  protected async render(w: MonitorWallpaper | undefined, settings: DisplaySettings) {
    if (!w?.playlist) {
      return renderKeyWithText(PLAYLIST_POSITION_BG_PATH, "No\nplaylist", { align: "middle", fontSize: 12 });
    }

    const idx = playlistPosition(w);
    const position = `${idx === -1 ? "?" : idx + 1} / ${w.playlist.items.length}`;
    const name = w.playlist.name || "Playlist";
    const img = await Jimp.read(PLAYLIST_POSITION_BG_PATH);

    if (settings.showTitle) {
      drawText(img, name, { align: "top", fontSize: 11, maxLines: 2 });
      drawText(img, position, { align: "bottom", fontSize: 16, maxLines: 1 });
    } else {
      drawText(img, position, { align: "middle", fontSize: 18, maxLines: 1 });
    }
    const buf = await img.getBuffer("image/png");
    return "data:image/png;base64," + buf.toString("base64");
  }
}
