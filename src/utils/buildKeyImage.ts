import streamDeck from "@elgato/streamdeck";
import { Jimp } from "jimp";
import {
  KEY_SIZE,
  LOGO_BADGE_PATH,
  LOGO_MARGIN,
  LOGO_PATH_TEXT,
  LOGO_WIDTH_TEXT,
  MONITOR_ALL_ICON_PATH,
  MONITOR_BADGE_WIDTH,
  MONITOR_INDEX_ICON_PATHS,
  MONITOR_UNKNOWN_ICON_PATH,
} from "../const/const";
import { drawText, KEY_TITLE_OPTIONS } from "./drawText";
import type { RawGifFrame } from "./parseGifFrames";

export type LogoMode = "logo" | "icon" | "none";
export type MonitorMode = "default" | "specific" | "all";

/** The wallpaper preview always fills the background; this only controls the badges on top of it. */
export type OverlayDisplayMode = "logo-monitor" | "icon-monitor" | "monitor" | "logo" | "icon" | "none";

export type LogoKind = "text" | "icon" | null;

export interface KeyFrame {
  png: string;
  delay: number;
}

export interface ResolvedOverlay {
  logo: LogoKind;
  showMonitorBadge: boolean;
}

const OVERLAY_DISPLAY_MODES: Record<OverlayDisplayMode, ResolvedOverlay> = {
  "logo-monitor": { logo: "text", showMonitorBadge: true },
  "icon-monitor": { logo: "icon", showMonitorBadge: true },
  monitor: { logo: null, showMonitorBadge: true },
  logo: { logo: "text", showMonitorBadge: false },
  icon: { logo: "icon", showMonitorBadge: false },
  none: { logo: null, showMonitorBadge: false },
};

export function resolveOverlayDisplayMode(mode: OverlayDisplayMode = "logo-monitor"): ResolvedOverlay {
  return OVERLAY_DISPLAY_MODES[mode] ?? OVERLAY_DISPLAY_MODES["logo-monitor"];
}

/** Maps the legacy `logoMode` setting to its equivalent OverlayDisplayMode. */
export function migrateLogoMode(logoMode: LogoMode): OverlayDisplayMode {
  if (logoMode === "none") return "none";
  return logoMode === "icon" ? "icon-monitor" : "logo-monitor";
}

function getMonitorBadgePath(monitorMode?: MonitorMode, monitorIndex?: string): string | null {
  if (monitorMode === "all") return MONITOR_ALL_ICON_PATH;
  if (monitorMode === "specific") {
    const index = monitorIndex !== undefined ? Number(monitorIndex) : NaN;
    return MONITOR_INDEX_ICON_PATHS[index] ?? MONITOR_UNKNOWN_ICON_PATH;
  }
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadLogo(kind: LogoKind): Promise<any> {
  if (!kind) return null;
  const path = kind === "text" ? LOGO_PATH_TEXT : LOGO_BADGE_PATH;
  try {
    const logo = await Jimp.read(path);
    if (kind === "text") logo.resize({ w: LOGO_WIDTH_TEXT });
    return logo;
  } catch (e) {
    streamDeck.logger.warn(`Logo not found at ${path}: ${e}`);
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawLogo(base: any, logo: any): void {
  if (logo) base.composite(logo, LOGO_MARGIN, KEY_SIZE - logo.height - LOGO_MARGIN);
}

export async function logoBottomInset(overlayDisplayMode: OverlayDisplayMode): Promise<number> {
  const logo = await loadLogo(resolveOverlayDisplayMode(overlayDisplayMode).logo);
  return logo ? LOGO_MARGIN + logo.height : 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadMonitorBadge(
  showMonitorBadge: boolean,
  monitorMode?: MonitorMode,
  monitorIndex?: string,
): Promise<any> {
  if (!showMonitorBadge) return null;
  const badgePath = getMonitorBadgePath(monitorMode, monitorIndex);
  if (!badgePath) return null;
  try {
    const badge = await Jimp.read(badgePath);
    badge.resize({ w: MONITOR_BADGE_WIDTH });
    return badge;
  } catch (e) {
    streamDeck.logger.warn(`Monitor badge icon not found at ${badgePath}: ${e}`);
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawMonitorBadge(base: any, badge: any): void {
  if (badge) base.composite(badge, KEY_SIZE - badge.width - 2, 2);
}

export async function buildKeyImage(
  preview: string | null,
  overlayDisplayMode: OverlayDisplayMode = "logo-monitor",
  monitorMode?: MonitorMode,
  monitorIndex?: string,
  title?: string,
): Promise<string> {
  const { logo: logoKind, showMonitorBadge } = resolveOverlayDisplayMode(overlayDisplayMode);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let base: any;

  if (preview) {
    const raw = Buffer.from(preview.split(",")[1], "base64");
    base = await Jimp.fromBuffer(raw);
    base.cover({ w: KEY_SIZE, h: KEY_SIZE });
  } else {
    base = new Jimp({ width: KEY_SIZE, height: KEY_SIZE, color: 0x1a1a1aff });
  }

  drawMonitorBadge(base, await loadMonitorBadge(showMonitorBadge, monitorMode, monitorIndex));
  drawLogo(base, await loadLogo(logoKind));

  if (title) drawText(base, title, KEY_TITLE_OPTIONS);

  const buf = await base.getBuffer("image/png");
  return "data:image/png;base64," + buf.toString("base64");
}

export async function buildKeyImageFrames(
  rawFrames: RawGifFrame[],
  overlayDisplayMode: OverlayDisplayMode = "logo-monitor",
  monitorMode?: MonitorMode,
  monitorIndex?: string,
  title?: string,
): Promise<KeyFrame[]> {
  const { logo: logoKind, showMonitorBadge } = resolveOverlayDisplayMode(overlayDisplayMode);
  const logo = await loadLogo(logoKind);
  const monitorBadge = await loadMonitorBadge(showMonitorBadge, monitorMode, monitorIndex);

  const result: KeyFrame[] = [];
  for (const frame of rawFrames) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const base: any = Jimp.fromBitmap({ data: frame.pixels, width: frame.width, height: frame.height });
    base.cover({ w: KEY_SIZE, h: KEY_SIZE });
    drawMonitorBadge(base, monitorBadge);
    drawLogo(base, logo);
    if (title) drawText(base, title, KEY_TITLE_OPTIONS);
    const buf = await base.getBuffer("image/png");
    result.push({ png: "data:image/png;base64," + buf.toString("base64"), delay: frame.delay });
  }

  return result;
}
