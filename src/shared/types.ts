/** What the main program and the window tell each other, and the app list. */
export type System = "linux" | "mac" | "windows";
export type Language = "tr" | "en";
export type Local<T> = Record<Language, T>;

export type Picture = { url: string; sha256: string };
export type PackageFile = {
  package: string;
  version: string;
  /** Full, or relative to the app list, so that a list can move with its files. */
  url: string;
  size: number;
  sha256: string;
};
export type CatalogApp = {
  id: string;
  name: string;
  version: string;
  category: Local<string>;
  notes: Local<string[]>;
  license: string;
  source: string;
  icon: Picture;
  /** The first picture of the features, for 1.0.x. */
  shots?: { light: Picture; dark: Picture };
  features?: { title: Local<string>; light: Picture; dark: Picture }[];
  /** Maslyon Desktop itself: only shown among the updates. */
  self?: boolean;
  /** The settings folder, by its name in the place the system keeps those. */
  dataFolder?: string;
  mcp?: { name: string; command: Partial<Record<System, string>> };
  /** By system and processor: linux-x64, mac-arm64, windows-x64... */
  builds: Record<string, { open: string; files: PackageFile[] }>;
};
/** Signed as a whole. The checksums in it vouch for every other file. */
export type Catalog = { format: 1; published: string; apps: CatalogApp[] };

export type Settings = {
  check: boolean;
  notify: boolean;
  appearance: "auto" | "light" | "dark";
  language: Language;
  claudeDesktop: boolean;
  claudeCode: boolean;
};

export type Problem =
  | "network"
  | "damaged"
  | "disk"
  | "refused"
  | "busy"
  | "failed"
  | "claude-file"
  | "claude-server";
export type Job = {
  phase: "waiting" | "download" | "install";
  done: number;
  total: number;
};
export type ClaudeStatus = "off" | "on" | "restart" | "busy" | "error";
export type Feature = { title: string; light: string; dark: string };
export type AppState = {
  id: string;
  name: string;
  version: string;
  category: string;
  notes: string[];
  license: string;
  source: string;
  self: boolean;
  icon?: string;
  features: Feature[];
  installed?: string;
  update: boolean;
  /** What is left to download, in bytes. */
  size: number;
  job?: Job;
  problem?: Problem;
  /** Missing when the app has nothing to connect. */
  claude?: ClaudeStatus;
};
export type State = {
  version: string;
  apps: AppState[];
  offline: boolean;
  checking: boolean;
  claude: { desktop: boolean; code: boolean };
  settings: Settings;
};

/** Everything the window may ask for. */
export type Commands = {
  check(): void;
  install(ids: string[]): void;
  stop(id: string): void;
  open(id: string): void;
  remove(id: string, everything: boolean): void;
  dismiss(id: string): void;
  connect(id: string, on: boolean): void;
  restartClaude(): void;
  set(settings: Partial<Settings>): void;
  link(id: string, what: "source" | "claude"): void;
  window(action: "close" | "minimize" | "maximize"): void;
};
export const COMMANDS = [
  "check", "install", "stop", "open", "remove", "dismiss", "connect",
  "restartClaude", "set", "link", "window",
] as const satisfies (keyof Commands)[];
