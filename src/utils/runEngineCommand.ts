import { execFile } from "child_process";

/**
 * Runs `wallpaper64.exe -control <command> [...extraArgs]`.
 */
export function runEngineCommand(enginePath: string, command: string, extraArgs: string[] = []): Promise<void> {
  const args = ["-control", command, ...extraArgs];
  return new Promise((resolve, reject) => {
    execFile(enginePath, args, { windowsHide: true }, (err) => (err ? reject(err) : resolve()));
  });
}
