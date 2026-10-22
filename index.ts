/**
 * pi-lazygit - open lazygit from inside pi.
 *
 * Inside Herdr, `/lazygit` (or ctrl+shift+g) opens lazygit in a temporary zoomed Herdr pane.
 * Inside Rex, it opens in a split beside pi, zoomed to fill the tab; the pane closes with lazygit.
 * Elsewhere it suspends pi's TUI, hands lazygit the whole terminal, and
 * restores pi when lazygit exits.
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const COMMAND = "lazygit";
const SHORTCUT = "ctrl+shift+g";
const HERDR_PLUGIN_ID = "pi-lazygit";
const HERDR_PLUGIN_DIR = fileURLToPath(new URL("./herdr", import.meta.url));

function lazygitAvailable(): boolean {
  return !spawnSync(COMMAND, ["--version"], { stdio: "ignore" }).error;
}

function herdr(args: string[]): string | null {
  const result = spawnSync("herdr", args, { encoding: "utf8" });
  if (result.error) return result.error.message;
  if (result.status !== 0) return result.stderr.trim() || `exit ${result.status}`;
  return null;
}

function openHerdrPane(ctx: ExtensionContext): string | null {
  return (
    herdr(["plugin", "link", HERDR_PLUGIN_DIR]) ??
    herdr([
      "plugin",
      "pane",
      "open",
      "--plugin",
      HERDR_PLUGIN_ID,
      "--entrypoint",
      COMMAND,
      "--cwd",
      ctx.cwd,
      "--env",
      `PATH=${process.env.PATH ?? ""}`,
    ])
  );
}

/** Run a rex command; returns its stdout, or throws with the reason it failed. */
function rex(args: string[]): string {
  const result = spawnSync("rex", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `exit ${result.status}`);
  return result.stdout;
}

function openRexPane(ctx: ExtensionContext): string | null {
  const session = process.env.REX_SESSION!;
  try {
    const split = ["split", "-s", session, "-c", ctx.cwd, "--label", COMMAND, "--json"];
    if (process.env.REX_BLOCK) split.push("-b", process.env.REX_BLOCK);
    const block = JSON.parse(rex([...split, "--", COMMAND])).block_ids?.[0];
    if (!block) return "rex split returned no block id";
    rex(["zoom", "-s", session, block, "--on"]);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Suspend the TUI, run lazygit inheriting stdio, then restore the TUI. */
function runInline(ctx: ExtensionContext): Promise<void> {
  return ctx.ui.custom<void>((tui, _theme, _keybindings, done) => {
    tui.stop();
    process.stdout.write("\x1b[2J\x1b[H");

    spawnSync(COMMAND, {
      stdio: "inherit",
      env: process.env,
      cwd: ctx.cwd,
    });

    tui.start();
    tui.requestRender(true);
    done();
    return { render: () => [], invalidate: () => { } };
  });
}

async function open(ctx: ExtensionContext): Promise<void> {
  if (ctx.mode !== "tui") {
    ctx.ui.notify("lazygit needs an interactive terminal", "error");
    return;
  }
  if (!lazygitAvailable()) {
    ctx.ui.notify("Could not start lazygit - is it on your PATH?", "error");
    return;
  }
  if (process.env.HERDR_ENV === "1") {
    const error = openHerdrPane(ctx);
    if (!error) return;
    ctx.ui.notify(`Herdr pane failed, running inline: ${error}`, "warning");
  } else if (process.env.REX_SESSION) {
    const error = openRexPane(ctx);
    if (!error) return;
    ctx.ui.notify(`Rex pane failed, running inline: ${error}`, "warning");
  }
  await runInline(ctx);
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand(COMMAND, {
    description: "Open lazygit",
    handler: async (_args, ctx) => {
      await open(ctx);
    },
  });

  pi.registerShortcut(SHORTCUT, {
    description: "Open lazygit",
    handler: async (ctx) => {
      await open(ctx);
    },
  });
}
