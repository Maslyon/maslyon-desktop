import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { type Platform, PlatformError } from "./index";

const run = promisify(execFile);
const home = os.homedir();
const config = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
const TIMER = "maslyon-desktop.timer";
const CLAUDE = "com.anthropic.Claude";

const exists = (file: string) => fs.access(file).then(() => true, () => false);
/** The only thing that runs as root, see paket/linux/helper. */
const helper = async (args: string[]) => {
  const file = path.join(process.resourcesPath, "helper");
  try {
    await run("pkexec", [file, ...args], { maxBuffer: 1 << 26 });
  } catch (error: any) {
    // 126: the password window was closed, 127: not allowed
    if (error.code === 126 || error.code === 127) throw new PlatformError("refused");
    const log = `${error.stdout ?? ""}${error.stderr ?? error.message}`.trim();
    // 3: not the file that the list names
    const reason = error.code === 3 ? "damaged" : /could not get lock|unable to (lock|acquire)/i.test(log) ? "busy" : "failed";
    throw new PlatformError(reason, log.slice(-1500));
  }
};

const claudeProcess = async () => {
  const { stdout } = await run("ps", ["-u", String(os.userInfo().uid), "-o", "pid=,etimes=,args="], { maxBuffer: 1 << 26 });
  for (const line of stdout.split("\n")) {
    const [, pid, seconds, args] = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/) ?? [];
    if (args && /^\S*\/claude-desktop(\s|$)/.test(args) && !args.includes("--type="))
      return { pid: Number(pid), openedAt: Date.now() - Number(seconds) * 1000 };
  }
};

export const linux = (): Platform => ({
  id: "linux",
  drawsWindowButtons: true,
  dataRoot: config,

  async installedVersions(packages) {
    if (!packages.length) return {};
    // Fails when one of them is unknown, but still lists the others
    const { stdout } = await run("dpkg-query", ["-W", "-f=${Package}\t${Version}\t${db:Status-Status}\n", ...packages])
      .catch((error) => ({ stdout: String(error.stdout ?? "") }));
    return Object.fromEntries(
      stdout.split("\n").map((line) => line.split("\t")).filter(([, , status]) => status === "installed"),
    );
  },
  install: (files) => helper(["install", ...files.flatMap(({ sha256, path }) => [sha256, path])]),
  remove: (packages) => helper(["remove", ...packages]),
  async open(app) {
    await run("gtk-launch", [app]);
  },
  reopen(args) {
    // Not with app.relaunch: what it starts may not gain rights, and without
    // that chrome-sandbox fails and the new one ends right away
    const wait = 'while kill -0 "$0" 2>/dev/null; do sleep 0.1; done; exec "$@"';
    spawn("sh", ["-c", wait, String(process.pid), process.execPath, ...args], { detached: true, stdio: "ignore" }).unref();
  },

  async schedule(on) {
    await run("systemctl", ["--user", on ? "enable" : "disable", "--now", TIMER]);
  },
  notifyUpdate({ title, text, update, later, ids }) {
    // A small script waits for the answer, apart from the daily check,
    // which would take it along when it ends
    execFileSync("systemd-run", [
      "--user", "--quiet", "--collect", "--expand-environment=no",
      path.join(process.resourcesPath, "notify"), title, text, update, later, process.execPath, `--update=${ids.join(",")}`,
    ]);
  },

  claude: {
    desktopConfig: path.join(config, "Claude", "claude_desktop_config.json"),
    codeConfig: path.join(process.env.CLAUDE_CONFIG_DIR || home, ".claude.json"),
    async hasDesktop() {
      const folders = [path.join(home, ".local/share"), ...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":")];
      const found = await Promise.all(folders.map((folder) => exists(path.join(folder, "applications", `${CLAUDE}.desktop`))));
      return found.includes(true);
    },
    async hasCode() {
      const folders = [path.join(home, ".local/bin"), ...(process.env.PATH ?? "").split(":")];
      const found = await Promise.all(folders.map((folder) => exists(path.join(folder, "claude"))));
      return found.includes(true);
    },
    desktopOpenedAt: async () => (await claudeProcess())?.openedAt,
    async restartDesktop() {
      const running = await claudeProcess();
      if (running) {
        process.kill(running.pid, "SIGTERM");
        // It may be saving something: wait, never force it
        for (let i = 0; (await claudeProcess())?.pid === running.pid; i++) {
          if (i > 60) throw new PlatformError("busy");
          await sleep(250);
        }
      }
      await run("gtk-launch", [CLAUDE]);
    },
  },
  systemLanguage: () => (/^tr/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "") ? "tr" : "en"),
});
