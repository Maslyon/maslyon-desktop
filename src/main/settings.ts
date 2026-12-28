import fs from "node:fs/promises";
import type { Language, Settings } from "../shared/types";
import { writeWhole } from "./catalog";

/** Also what the program has to remember by itself. */
export type Saved = Settings & {
  /** When the settings of Claude Desktop last changed, in ms. */
  claudeChanged: number;
  /** When a notification last named this version of an app, in ms. */
  notified: Record<string, number>;
};

const isSaved: { [K in keyof Saved]: (value: any) => boolean } = {
  check: (v) => typeof v === "boolean",
  notify: (v) => typeof v === "boolean",
  appearance: (v) => ["auto", "light", "dark"].includes(v),
  language: (v) => ["tr", "en"].includes(v),
  claudeDesktop: (v) => typeof v === "boolean",
  claudeCode: (v) => typeof v === "boolean",
  claudeChanged: Number.isFinite,
  notified: (v) => typeof v === "object" && v !== null,
};

/** Leaves out what does not belong. */
export const clean = (values: any): Partial<Saved> =>
  Object.fromEntries(
    Object.entries(values ?? {}).filter(([key, value]) => Object.hasOwn(isSaved, key) && isSaved[key as keyof Saved](value)),
  );

export const loadSettings = async (file: string, language: Language): Promise<Saved> => {
  const saved = await fs.readFile(file, "utf8").then(JSON.parse).catch(() => ({}));
  return {
    check: true,
    notify: true,
    appearance: "auto",
    language,
    claudeDesktop: true,
    claudeCode: true,
    claudeChanged: 0,
    notified: {},
    ...clean(saved),
  };
};
export const saveSettings = (file: string, settings: Saved) => writeWhole(file, JSON.stringify(settings, null, 2));
