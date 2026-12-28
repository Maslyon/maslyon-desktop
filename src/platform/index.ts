/**
 * Everything that depends on the system. The rest of the program holds no
 * paths and no system commands: a new system is one more file here.
 */
import type { Language } from "../shared/types";
import { linux } from "./linux";

export type Platform = {
  id: "linux" | "mac" | "windows";
  /** The window needs its own close, minimize and zoom buttons. */
  drawsWindowButtons: boolean;
  /** Where apps keep their settings; the name of the app comes after it. */
  dataRoot: string;
  installedVersions(packages: string[]): Promise<Record<string, string>>;
  /** Asks for permission by itself. Rejects with a PlatformError. */
  install(files: { path: string; sha256: string }[]): Promise<void>;
  remove(packages: string[]): Promise<void>;
  open(app: string): Promise<void>;
  /** Starts Maslyon Desktop again as soon as this one has ended. */
  reopen(args: string[]): void;
  /** The daily check, also when Maslyon Desktop is closed. */
  schedule(on: boolean): Promise<void>;
  /** Shown by the daily check. Must not keep this process waiting. */
  notifyUpdate(message: {
    title: string;
    text: string;
    update: string;
    later: string;
    ids: string[];
  }): void;
  claude: {
    desktopConfig: string;
    codeConfig: string;
    hasDesktop(): Promise<boolean>;
    hasCode(): Promise<boolean>;
    /** When the running Claude Desktop was opened, in ms. */
    desktopOpenedAt(): Promise<number | undefined>;
    restartDesktop(): Promise<void>;
  };
  systemLanguage(): Language;
};

export class PlatformError extends Error {
  constructor(readonly reason: "refused" | "busy" | "damaged" | "failed", details = "") {
    super(details || reason);
  }
}

const platforms: Partial<Record<NodeJS.Platform, () => Platform>> = { linux };

export const getPlatform = (): Platform => {
  const create = platforms[process.platform];
  if (!create) throw new Error(`Not made for ${process.platform} yet`);
  return create();
};
