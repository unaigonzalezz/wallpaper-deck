import streamDeck from "@elgato/streamdeck";
import { spawn } from "child_process";
import { basename, dirname } from "path";

/** Workshop wallpapers live in a folder named after their Steam Workshop id. */
export function workshopIdFromFolder(folderName: string | undefined): string | null {
  return folderName && /^\d+$/.test(folderName) ? folderName : null;
}

export function workshopIdFromProjectFile(projectFile: string): string | null {
  return workshopIdFromFolder(basename(dirname(projectFile)));
}

/** Opens the wallpaper's Workshop page in the Steam client. Returns false for non-Workshop wallpapers. */
export function openWorkshopPage(workshopId: string | null): boolean {
  if (!workshopId) return false;
  try {
    const child = spawn("cmd.exe", ["/c", "start", "", `steam://url/CommunityFilePage/${workshopId}`], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    return true;
  } catch (e) {
    streamDeck.logger.error(`Could not open Workshop page ${workshopId}: ${e}`);
    return false;
  }
}
