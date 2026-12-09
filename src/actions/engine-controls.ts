import streamDeck, { action, KeyDownEvent } from "@elgato/streamdeck";
import { EngineControlAction, EngineControlSettings, EngineToggleAction } from "./engine-control-base";

/** State 0 = wallpapers playing (key shows "pause"), state 1 = paused (key shows "play"). */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.play-pause" })
export class PlayPause extends EngineToggleAction {
  protected readonly commands: [string, string] = ["pause", "play"];
}

/** State 0 = sound on (key shows "mute"), state 1 = muted (key shows "unmute"). */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.mute" })
export class MuteToggle extends EngineToggleAction {
  protected readonly commands: [string, string] = ["mute", "unmute"];
}

/** State 0 = icons visible (key shows "hide"), state 1 = icons hidden (key shows "show"). */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.desktop-icons" })
export class DesktopIcons extends EngineToggleAction {
  protected readonly commands: [string, string] = ["hideIcons", "showIcons"];
}

function monitorArgs(settings: EngineControlSettings): string[] | null {
  if (settings.monitorMode !== "specific") return [];
  if (settings.monitorIndex === undefined || settings.monitorIndex === "") return null;
  return ["-monitor", String(settings.monitorIndex)];
}

/**
 * All monitors: `stop` (frees resources, press Play to resume).
 * Specific monitor: `closeWallpaper -monitor N`, since `stop` can't target a single screen.
 */
@action({ UUID: "com.unai-gonzalez.wallpaper-deck.stop-wallpaper" })
export class StopWallpaper extends EngineControlAction {
  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    const args = monitorArgs(ev.payload.settings);
    if (args === null) {
      streamDeck.logger.warn("Stop wallpaper: 'Specific monitor' selected but no monitor picked");
      await ev.action.showAlert();
      return;
    }
    const ok = args.length ? await this.run(ev, "closeWallpaper", args) : await this.run(ev, "stop");
    if (ok) await ev.action.showOk();
  }
}
