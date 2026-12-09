import streamDeck, {
  action,
  DidReceiveSettingsEvent,
  KeyDownEvent,
  KeyUpEvent,
  SendToPluginEvent,
  SingletonAction,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { execFile } from "child_process";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { DEFAULT_BASE, DEFAULT_ENGINE, DETECTED } from "../const/const";
import {
  buildKeyImage,
  buildKeyImageFrames,
  LogoMode,
  migrateLogoMode,
  MonitorMode,
  OverlayDisplayMode,
  type KeyFrame,
} from "../utils/buildKeyImage";
import { getPreviewBase64 } from "../utils/getPreviewBase64";
import { listMonitors } from "../utils/listMonitors";
import { LongPressTracker } from "../utils/longPress";
import { openWorkshopPage, workshopIdFromFolder } from "../utils/openWorkshopPage";
import { parseGifFrames } from "../utils/parseGifFrames";

type WallpaperSettings = {
  wallpaperId?: string;
  wallpaperTitle?: string;
  wallpaperEnginePath?: string;
  wallpaperBasePath?: string;
  /** @deprecated replaced by overlayDisplayMode, kept for migrating existing settings */
  logoMode?: LogoMode;
  overlayDisplayMode?: OverlayDisplayMode;
  showTitle?: boolean;
  animate?: boolean;
  monitorMode?: MonitorMode;
  monitorIndex?: string;
  longPressAction?: LongPressAction;
};

type LongPressAction = "workshop" | "all-monitors" | "none";

type KeyFeedback = { id: string; showOk(): Promise<void>; showAlert(): Promise<void> };

type PluginMessage = {
  event: string;
  wallpaperId?: string;
  basePath?: string;
  query?: string;
  isRefresh?: boolean;
};

type GlobalPluginSettings = {
  favoriteWallpaperIds?: string[];
};

@action({ UUID: "com.unai-gonzalez.wallpaper-deck.change-wallpaper" })
export class WallpaperChange extends SingletonAction<WallpaperSettings> {
  private readonly settingsCache = new Map<string, WallpaperSettings>();
  private readonly animationTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly searchCache = new Map<string, string>();
  private readonly longPress = new LongPressTracker();

  private cacheSettings(id: string, settings: WallpaperSettings): void {
    this.settingsCache.set(id, settings);
  }

  private async getFavoriteIds(): Promise<Set<string>> {
    const g = await streamDeck.settings.getGlobalSettings<GlobalPluginSettings>();
    return new Set(g.favoriteWallpaperIds ?? []);
  }

  private async toggleFavorite(wallpaperId: string): Promise<boolean> {
    const g = await streamDeck.settings.getGlobalSettings<GlobalPluginSettings>();
    const ids = new Set(g.favoriteWallpaperIds ?? []);
    const isFavorite = !ids.has(wallpaperId);
    if (isFavorite) {
      ids.add(wallpaperId);
    } else {
      ids.delete(wallpaperId);
    }
    await streamDeck.settings.setGlobalSettings<GlobalPluginSettings>({ ...g, favoriteWallpaperIds: Array.from(ids) });
    return isFavorite;
  }

  private getCachedBasePath(id: string): string {
    return this.settingsCache.get(id)?.wallpaperBasePath || DEFAULT_BASE;
  }

  private getCachedEnginePath(id: string): string {
    return this.settingsCache.get(id)?.wallpaperEnginePath || DEFAULT_ENGINE;
  }

  private resolveOverlayDisplayModeSetting(settings: WallpaperSettings): OverlayDisplayMode {
    if (settings.overlayDisplayMode) return settings.overlayDisplayMode;
    if (settings.logoMode) return migrateLogoMode(settings.logoMode);
    return "logo-monitor";
  }

  private stopAnimation(actionId: string): void {
    const timer = this.animationTimers.get(actionId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.animationTimers.delete(actionId);
    }
  }

  private startAnimation(actionId: string, setImage: (png: string) => Promise<void>, frames: KeyFrame[]): void {
    this.stopAnimation(actionId);
    let frameIndex = 0;

    const tick = () => {
      if (!this.animationTimers.has(actionId)) return;
      const frame = frames[frameIndex];
      frameIndex = (frameIndex + 1) % frames.length;
      setImage(frame.png).catch(() => this.stopAnimation(actionId));
      this.animationTimers.set(actionId, setTimeout(tick, frame.delay));
    };

    this.animationTimers.set(actionId, setTimeout(tick, 0));
  }

  private async updateButtonImage(
    actionId: string,
    setImage: (png: string) => Promise<void>,
    settings: WallpaperSettings,
  ): Promise<void> {
    const { wallpaperId, animate, monitorMode, monitorIndex } = settings;
    if (!wallpaperId) return;

    const overlayDisplayMode = this.resolveOverlayDisplayModeSetting(settings);
    const preview = getPreviewBase64(this.getCachedBasePath(actionId), wallpaperId);
    const title = settings.showTitle ? settings.wallpaperTitle || "" : "";

    this.stopAnimation(actionId);

    if (animate !== false && preview?.startsWith("data:image/gif")) {
      const raw = Buffer.from(preview.split(",")[1], "base64");
      const rawFrames = parseGifFrames(raw);
      if (rawFrames) {
        const frames = await buildKeyImageFrames(rawFrames, overlayDisplayMode, monitorMode, monitorIndex, title);
        this.startAnimation(actionId, setImage, frames);
        return;
      }
    }

    await setImage(await buildKeyImage(preview, overlayDisplayMode, monitorMode, monitorIndex, title));
  }

  private openWallpaper(enginePath: string, projectFile: string, monitorIndex?: number): Promise<void> {
    const args = ["-control", "openWallpaper", "-file", projectFile];
    if (monitorIndex !== undefined) args.push("-monitor", String(monitorIndex));
    return new Promise((resolve, reject) => {
      execFile(enginePath, args, (err) => (err ? reject(err) : resolve()));
    });
  }

  override async onKeyDown(ev: KeyDownEvent<WallpaperSettings>): Promise<void> {
    const settings = ev.payload.settings;
    this.cacheSettings(ev.action.id, settings);

    const longPressAction = settings.longPressAction ?? "workshop";
    if (longPressAction === "none") {
      await this.applyWallpaper(ev.action, settings);
      return;
    }
    this.longPress.down(ev.action.id, () => this.runLongPress(ev.action, settings, longPressAction));
  }

  override async onKeyUp(ev: KeyUpEvent<WallpaperSettings>): Promise<void> {
    if (this.longPress.up(ev.action.id)) await this.applyWallpaper(ev.action, ev.payload.settings);
  }

  private async runLongPress(keyAction: KeyFeedback, settings: WallpaperSettings, longPressAction: LongPressAction) {
    if (longPressAction === "workshop") {
      if (!openWorkshopPage(workshopIdFromFolder(settings.wallpaperId))) await keyAction.showAlert();
    } else if (longPressAction === "all-monitors") {
      await this.applyWallpaper(keyAction, settings, "all");
    }
  }

  private async applyWallpaper(
    keyAction: KeyFeedback,
    settings: WallpaperSettings,
    monitorModeOverride?: MonitorMode,
  ): Promise<void> {
    const { wallpaperId, monitorIndex } = settings;
    const monitorMode = monitorModeOverride ?? settings.monitorMode;

    if (!wallpaperId) {
      streamDeck.logger.error(`No wallpaper selected for action ${keyAction.id}`);
      await keyAction.showAlert();
      return;
    }

    const enginePath = this.getCachedEnginePath(keyAction.id);
    const basePath = this.getCachedBasePath(keyAction.id);
    const projectFile = join(basePath, wallpaperId, "project.json");

    streamDeck.logger.info(`Starting wallpaper change: ${enginePath}`);

    if (!existsSync(enginePath)) {
      streamDeck.logger.error(`Wallpaper Engine not found: ${enginePath}`);
      await keyAction.showAlert();
      return;
    }

    try {
      if (monitorMode === "specific" && monitorIndex !== undefined) {
        await this.openWallpaper(enginePath, projectFile, Number(monitorIndex));
      } else if (monitorMode === "all") {
        const monitors = await listMonitors();
        if (monitors.length === 0) {
          await this.openWallpaper(enginePath, projectFile);
        } else {
          await Promise.all(monitors.map((m) => this.openWallpaper(enginePath, projectFile, m.index)));
        }
      } else {
        await this.openWallpaper(enginePath, projectFile);
      }
      streamDeck.logger.info(`Wallpaper changed: ${wallpaperId}`);
      await keyAction.showOk();
    } catch (e) {
      streamDeck.logger.error(`Wallpaper change failed: ${e}`);
      await keyAction.showAlert();
    }
  }

  override async onWillAppear(ev: WillAppearEvent<WallpaperSettings>): Promise<void> {
    const settings = ev.payload.settings;
    if (settings.animate === undefined) {
      await ev.action.setSettings({ ...settings, animate: true });
      return;
    }
    if (!settings.overlayDisplayMode && settings.logoMode) {
      const { logoMode, ...rest } = settings;
      await ev.action.setSettings({ ...rest, overlayDisplayMode: migrateLogoMode(logoMode) });
      return;
    }
    this.cacheSettings(ev.action.id, settings);
    const { wallpaperId } = settings;
    if (wallpaperId) {
      await this.updateButtonImage(ev.action.id, (png) => ev.action.setImage(png), settings);
      await ev.action.setTitle(""); // text is drawn into the image with Geist
    }
  }

  override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<WallpaperSettings>): Promise<void> {
    this.cacheSettings(ev.action.id, ev.payload.settings);
    const { wallpaperId } = ev.payload.settings;
    if (wallpaperId) {
      await this.updateButtonImage(ev.action.id, (png) => ev.action.setImage(png), ev.payload.settings);
      await ev.action.setTitle("");
    }
  }

  override onWillDisappear(ev: WillDisappearEvent<WallpaperSettings>): void {
    this.stopAnimation(ev.action.id);
    this.longPress.cancel(ev.action.id);
  }

  override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, WallpaperSettings>): Promise<void> {
    const msg = ev.payload as PluginMessage;

    try {
      if (msg.event === "getDetectedPaths") {
        await streamDeck.ui.sendToPropertyInspector({
          event: "detectedPaths",
          enginePath: DETECTED?.enginePath ?? null,
          basePath: DETECTED?.basePath ?? null,
        });
      } else if (msg.event === "getWallpapers") {
        if (!msg.isRefresh) {
          this.searchCache.delete(ev.action.id);
        }
        const basePath = this.getCachedBasePath(ev.action.id);
        const search = (this.searchCache.get(ev.action.id) || "").trim().toLowerCase();
        streamDeck.logger.info(`Loading wallpapers from: ${basePath}`);
        const favorites = await this.getFavoriteIds();
        let wallpapers = listWallpapers(basePath);
        if (search) {
          wallpapers = wallpapers.filter(
            (w) => w.title.toLowerCase().includes(search) || w.id.toLowerCase().includes(search),
          );
        }
        wallpapers.sort((a, b) => {
          const aFav = favorites.has(a.id);
          const bFav = favorites.has(b.id);
          if (aFav !== bFav) return aFav ? -1 : 1;
          return a.title.localeCompare(b.title);
        });
        const items = wallpapers.map((w) => ({
          label: favorites.has(w.id) ? `★ ${w.title}` : w.title,
          value: w.id,
        }));
        streamDeck.logger.info(`Found ${items.length} wallpapers`);
        await streamDeck.ui.sendToPropertyInspector({ event: "getWallpapers", items });
      } else if (msg.event === "searchWallpapers") {
        this.searchCache.set(ev.action.id, msg.query ?? "");
      } else if (msg.event === "getFavoriteStatus" && msg.wallpaperId) {
        const favorites = await this.getFavoriteIds();
        await streamDeck.ui.sendToPropertyInspector({
          event: "favoriteStatus",
          wallpaperId: msg.wallpaperId,
          isFavorite: favorites.has(msg.wallpaperId),
        });
      } else if (msg.event === "toggleFavorite" && msg.wallpaperId) {
        const isFavorite = await this.toggleFavorite(msg.wallpaperId);
        await streamDeck.ui.sendToPropertyInspector({
          event: "favoriteStatus",
          wallpaperId: msg.wallpaperId,
          isFavorite,
          toggled: true,
        });
      } else if (msg.event === "getPreview" && msg.wallpaperId) {
        const basePath = this.getCachedBasePath(ev.action.id);
        const image = getPreviewBase64(basePath, msg.wallpaperId);
        await streamDeck.ui.sendToPropertyInspector({ event: "previewImage", image });
      } else if (msg.event === "getMonitors") {
        const monitors = await listMonitors();
        const items = monitors.map((m) => ({
          label: `Monitor ${m.index + 1}${m.name ? ` - ${m.name}` : ""}${m.primary ? " (Primary)" : ""}, ${m.width}x${m.height}`,
          value: String(m.index),
        }));
        await streamDeck.ui.sendToPropertyInspector({ event: "getMonitors", items });
      }
    } catch (e) {
      streamDeck.logger.error(`onSendToPlugin error: ${e}`);
    }
  }
}

function listWallpapers(basePath: string): { id: string; title: string }[] {
  if (!existsSync(basePath)) {
    streamDeck.logger.warn(`Wallpaper base path not found: ${basePath}`);
    return [];
  }

  const results: { id: string; title: string }[] = [];

  try {
    for (const entry of readdirSync(basePath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const id = entry.name;
      const projectFile = join(basePath, id, "project.json");
      let title = id;
      if (existsSync(projectFile)) {
        try {
          const proj = JSON.parse(readFileSync(projectFile, "utf-8"));
          title = proj.title || proj.name || id;
        } catch (e) {
          streamDeck.logger.error(`Error parsing project file ${projectFile}: ${e}`);
        }
      }
      results.push({ id, title });
    }
  } catch (e) {
    streamDeck.logger.error(`Error listing wallpapers at ${basePath}: ${e}`);
  }

  return results.sort((a, b) => a.title.localeCompare(b.title));
}
