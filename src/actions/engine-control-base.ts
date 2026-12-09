import streamDeck, {
  KeyDownEvent,
  SendToPluginEvent,
  SingletonAction,
  WillAppearEvent,
} from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { existsSync } from "fs";
import { DEFAULT_ENGINE, DETECTED } from "../const/const";
import { listMonitors } from "../utils/listMonitors";
import { runEngineCommand } from "../utils/runEngineCommand";

export type EngineControlSettings = {
  wallpaperEnginePath?: string;
  /** Only used by actions that can target a monitor. "all" or "specific". */
  monitorMode?: "all" | "specific";
  monitorIndex?: string;
};

type PluginMessage = {
  event: string;
};

/**
 * Shared logic for the simple "remote control" actions (play/pause, mute, next, stop, icons).
 * Handles the engine path, the Property Inspector requests and error reporting.
 */
export abstract class EngineControlAction extends SingletonAction<EngineControlSettings> {
  protected getEnginePath(settings: EngineControlSettings): string {
    return settings.wallpaperEnginePath || DEFAULT_ENGINE;
  }

  /** Returns false (and shows an alert) when Wallpaper Engine can't be found. */
  protected async ensureEngine(ev: KeyDownEvent<EngineControlSettings>): Promise<string | null> {
    const enginePath = this.getEnginePath(ev.payload.settings);
    if (!existsSync(enginePath)) {
      streamDeck.logger.error(`Wallpaper Engine not found: ${enginePath}`);
      await ev.action.showAlert();
      return null;
    }
    return enginePath;
  }

  protected async run(
    ev: KeyDownEvent<EngineControlSettings>,
    command: string,
    extraArgs: string[] = [],
  ): Promise<boolean> {
    const enginePath = await this.ensureEngine(ev);
    if (!enginePath) return false;

    try {
      await runEngineCommand(enginePath, command, extraArgs);
      streamDeck.logger.info(`Wallpaper Engine command sent: ${command} ${extraArgs.join(" ")}`.trim());
      return true;
    } catch (e) {
      streamDeck.logger.error(`Wallpaper Engine command "${command}" failed: ${e}`);
      await ev.action.showAlert();
      return false;
    }
  }

  override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, EngineControlSettings>): Promise<void> {
    const msg = ev.payload as PluginMessage;

    try {
      if (msg.event === "getDetectedPaths") {
        await streamDeck.ui.sendToPropertyInspector({
          event: "detectedPaths",
          enginePath: DETECTED?.enginePath ?? null,
          basePath: DETECTED?.basePath ?? null,
        });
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

/**
 * Two-state toggle (state 0 runs `commands[0]`, state 1 runs `commands[1]`).
 * Wallpaper Engine can't be queried for its current state, so the last known
 * state is remembered and shared across every key of the same action.
 */
export abstract class EngineToggleAction extends EngineControlAction {
  protected abstract readonly commands: [string, string];
  private knownState: 0 | 1 | null = null;

  override async onKeyDown(ev: KeyDownEvent<EngineControlSettings>): Promise<void> {
    // Inside a multi-action the user picks which state to run.
    const p = ev.payload;
    const raw = "userDesiredState" in p ? p.userDesiredState : p.state;
    const pressedState: 0 | 1 = raw === 1 ? 1 : 0;

    const ok = await this.run(ev, this.commands[pressedState]);
    if (!ok) return;

    const newState: 0 | 1 = pressedState === 0 ? 1 : 0;
    this.knownState = newState;

    // Keep the other keys of this action in sync. The pressed key flips by itself.
    for (const a of this.actions) {
      if (a.id === ev.action.id || !a.isKey() || a.isInMultiAction()) continue;
      a.setState(newState).catch(() => {});
    }
  }

  override onWillAppear(ev: WillAppearEvent<EngineControlSettings>): void {
    if (this.knownState === null || !ev.action.isKey() || ev.action.isInMultiAction()) return;
    ev.action.setState(this.knownState).catch(() => {});
  }
}
