/** The daily look for updates. Runs without a window and ends right away. */
import path from "node:path";
import { getPlatform } from "../platform";
import { buildKey, examine, fetchCatalog } from "./catalog";
import { loadSettings, saveSettings } from "./settings";
import { knownCatalog, places } from "./store";

const AGAIN = 7 * 24 * 3600 * 1000;

const platform = getPlatform();
const data = path.join(platform.dataRoot, "Maslyon Desktop");
const files = places(data);
const settings = await loadSettings(files.settings, platform.systemLanguage());

if (settings.check && settings.notify) {
  const known = await knownCatalog({ data, bundled: path.join(import.meta.dirname, "list") });
  const catalog = await fetchCatalog(files.list, known).catch((error) => {
    // No connection: tomorrow is another day
    console.log(`No app list: ${error.message}`);
    process.exit();
  });
  const key = buildKey(platform.id);
  const apps = catalog.apps.filter((app) => app.builds[key]);
  const versions = await platform.installedVersions(apps.flatMap((app) => app.builds[key]!.files.map((file) => file.package)));
  const updates = apps.filter((app) => examine(app, key, versions).update);
  // The same version is not brought up every day
  const isNew = updates.some((app) => Date.now() - (settings.notified[`${app.id} ${app.version}`] ?? 0) > AGAIN);
  if (isNew) {
    const turkish = settings.language === "tr";
    platform.notifyUpdate({
      title: updates.map((app) => `${app.name} ${app.version}`).join(", "),
      text: turkish ? "Güncelleme hazır" : "Update ready",
      update: turkish ? "Güncelle" : "Update",
      later: turkish ? "Sonra" : "Later",
      ids: updates.map((app) => app.id),
    });
    settings.notified = Object.fromEntries(updates.map((app) => [`${app.id} ${app.version}`, Date.now()]));
    await saveSettings(files.settings, settings);
  }
}
