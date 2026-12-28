/** Everything the window shows and does, without the window itself. */
import fs from "node:fs/promises";
import path from "node:path";
import type { Platform } from "../platform";
import type {
  AppState, Catalog, CatalogApp, ClaudeStatus, Job, PackageFile, Picture, Problem, Settings, State,
} from "../shared/types";
import { buildKey, examine, fetchCatalog, fetchPicture, openKept, pictureName } from "./catalog";
import { isConnected, type Server, tryServer, writeEntry } from "./claude";
import { download } from "./download";
import { clean, loadSettings, type Saved, saveSettings } from "./settings";

export type Places = {
  /** Our own data folder. */
  data: string;
  /** What came with the package: a first list and its pictures. */
  bundled: string;
};
export const places = (data: string) => ({
  settings: path.join(data, "settings.json"),
  list: path.join(data, "apps.json"),
  pictures: path.join(data, "pictures"),
  downloads: path.join(data, "downloads"),
  backups: path.join(data, "claude-backups"),
});

/** The newer of the list kept from last time and the one in the package. */
export const knownCatalog = async ({ data, bundled }: Places) => {
  const lists = await Promise.all([openKept(places(data).list), openKept(path.join(bundled, "apps.json"))]);
  return lists.filter((list) => !!list).sort((a, b) => (a.published < b.published ? 1 : -1))[0];
};

type Running = Job & { abort: AbortController };
type Wanted = { app: CatalogApp; files: PackageFile[]; job: Running };

export class Store {
  private catalog?: Catalog;
  private settings!: Saved;
  private versions: Record<string, string> = {};
  /** Name to file. */
  private pictures = new Map<string, string>();
  private jobs = new Map<string, Running>();
  private problems = new Map<string, Problem>();
  private claude = new Map<string, ClaudeStatus>();
  private has = { desktop: false, code: false };
  private offline = false;
  private checking = false;
  /** Installing and removing: one after the other. */
  private turn: Promise<unknown> = Promise.resolve();
  private files: ReturnType<typeof places>;

  constructor(
    private platform: Platform,
    private where: Places,
    private version: string,
    private changed: (state: State) => void,
    /** Maslyon Desktop itself has a new version. */
    private restart: () => void,
  ) {
    this.files = places(where.data);
  }

  async start() {
    this.settings = await loadSettings(this.files.settings, this.platform.systemLanguage());
    this.catalog = await knownCatalog(this.where);
    await this.findPictures();
    await this.refresh();
  }

  get busy() {
    return this.jobs.size > 0;
  }
  get saved(): Readonly<Saved> {
    return this.settings;
  }

  private get apps(): CatalogApp[] {
    return (this.catalog?.apps ?? []).filter((app) => app.builds[buildKey(this.platform.id)]);
  }
  private app(id: string) {
    const app = this.apps.find((one) => one.id === id);
    if (!app) throw new Error(`Unknown app: ${id}`);
    return app;
  }
  private examine(app: CatalogApp) {
    return examine(app, buildKey(this.platform.id), this.versions);
  }
  private server(app: CatalogApp): Server | undefined {
    const command = app.mcp?.command[this.platform.id];
    return app.mcp && command ? { name: app.mcp.name, command } : undefined;
  }

  state(): State {
    const { language, claudeChanged, notified, ...settings } = this.settings;
    const picture = (item?: Picture) => {
      const name = item && pictureName(item);
      return name && this.pictures.has(name) ? `app://maslyon/pictures/${name}` : undefined;
    };
    const apps = this.apps.map((app): AppState => {
      const { needed, installed, update } = this.examine(app);
      // One whose pictures are not here yet waits for the next check
      const features = (app.features ?? []).flatMap((one) => {
        const [light, dark] = [picture(one.light), picture(one.dark)];
        return light && dark ? [{ title: one.title[language], light, dark }] : [];
      });
      const job = this.jobs.get(app.id);
      return {
        id: app.id,
        name: app.name,
        version: app.version,
        category: app.category[language],
        notes: app.notes[language],
        license: app.license,
        source: app.source,
        self: !!app.self,
        icon: picture(app.icon),
        features,
        installed,
        update,
        size: needed.reduce((sum, file) => sum + file.size, 0),
        job: job && { phase: job.phase, done: job.done, total: job.total },
        problem: this.problems.get(app.id),
        claude: this.server(app) && (this.claude.get(app.id) ?? "off"),
      };
    });
    return {
      version: this.version,
      apps,
      offline: this.offline,
      checking: this.checking,
      claude: this.has,
      settings: { ...settings, language },
    };
  }

  private last = 0;
  private later?: NodeJS.Timeout;
  private emit = () => {
    clearTimeout(this.later);
    this.last = Date.now();
    this.changed(this.state());
  };
  /** For progress: often enough to look smooth, not more. */
  private emitSoon() {
    const wait = this.last + 120 - Date.now();
    if (wait <= 0) return this.emit();
    clearTimeout(this.later);
    this.later = setTimeout(this.emit, wait);
  }

  private async save(values: Partial<Saved>) {
    Object.assign(this.settings, values);
    await saveSettings(this.files.settings, this.settings);
  }

  private refreshing?: Promise<void>;
  /** What is installed and connected right now. The last one asked for counts. */
  refresh(): Promise<void> {
    const mine: Promise<void> = this.look(() => this.refreshing === mine).then((last) => (last ? undefined : this.refreshing));
    return (this.refreshing = mine);
  }
  private async look(isLast: () => boolean) {
    const packages = this.apps.flatMap((app) => app.builds[buildKey(this.platform.id)]!.files.map((file) => file.package));
    const [versions, desktop, code, openedAt] = await Promise.all([
      this.platform.installedVersions(packages),
      this.platform.claude.hasDesktop(),
      this.platform.claude.hasCode(),
      this.platform.claude.desktopOpenedAt(),
    ]);
    if (!isLast()) return false;
    this.versions = versions;
    this.has = { desktop, code };
    const outdated = openedAt !== undefined && openedAt < this.settings.claudeChanged;
    for (const app of this.apps) {
      const server = this.server(app);
      if (!server || this.claude.get(app.id) === "busy") continue;
      const connected = await Promise.all(this.targets().map((config) => isConnected(config, server).catch(() => false)));
      const on = connected.length > 0 && connected.every(Boolean);
      this.claude.set(app.id, !on ? "off" : outdated && this.settings.claudeDesktop ? "restart" : "on");
    }
    this.emit();
    return true;
  }

  /** The settings files that are to know the apps. */
  private targets() {
    const { claude } = this.platform;
    return [
      ...(this.has.desktop && this.settings.claudeDesktop ? [claude.desktopConfig] : []),
      ...(this.has.code && this.settings.claudeCode ? [claude.codeConfig] : []),
    ];
  }

  private async findPictures() {
    this.pictures.clear();
    for (const folder of [path.join(this.where.bundled, "pictures"), this.files.pictures])
      for (const name of await fs.readdir(folder).catch(() => [])) this.pictures.set(name, path.join(folder, name));
  }
  picture(name: string) {
    return this.pictures.get(name);
  }

  private checkRunning?: Promise<void>;
  check() {
    return (this.checkRunning ??= this.checkNow().finally(() => (this.checkRunning = undefined)));
  }
  private async checkNow() {
    this.checking = true;
    this.emit();
    try {
      this.catalog = await fetchCatalog(this.files.list, this.catalog);
      this.offline = false;
      const wanted = this.apps
        .flatMap((app) => [app.icon, ...(app.features ?? []).flatMap((one) => [one.light, one.dark])])
        .filter((picture) => !!picture)
        .filter((picture) => !this.pictures.has(pictureName(picture)));
      const results = await Promise.allSettled(wanted.map((picture) => fetchPicture(picture, this.files.pictures)));
      for (const result of results) if (result.status === "rejected") console.error(result.reason);
      await this.findPictures();
      await this.tidy();
    } catch (error) {
      console.error("No app list:", error);
      this.offline = true;
    }
    this.checking = false;
    await this.refresh();
  }

  /** Throws away downloads of versions that no longer exist. */
  private async tidy() {
    if (this.busy) return;
    const known = new Set(this.apps.flatMap((app) => app.builds[buildKey(this.platform.id)]!.files.map((file) => file.sha256)));
    for (const name of await fs.readdir(this.files.downloads).catch(() => []))
      if (!known.has(name.split(".")[0]!)) await fs.rm(path.join(this.files.downloads, name), { force: true });
  }

  /** Downloads together, then asks for the password once. */
  async install(ids: string[]) {
    await this.refresh();
    const wanted = [...new Set(ids)]
      .filter((id) => !this.jobs.has(id))
      .map((id) => this.app(id))
      .map((app): Wanted => {
        const { needed: files } = this.examine(app);
        const total = files.reduce((sum, file) => sum + file.size, 0);
        return { app, files, job: { phase: "waiting", done: 0, total, abort: new AbortController() } };
      })
      .filter(({ files }) => files.length);
    if (!wanted.length) return;
    for (const { app, job } of wanted) {
      this.problems.delete(app.id);
      this.jobs.set(app.id, job);
    }
    this.emit();

    const ready: Wanted[] = [];
    for (const one of wanted) {
      try {
        await this.inOrder(one);
        ready.push(one);
      } catch (error) {
        this.fail(one, error);
      }
    }
    let done: Wanted[] = [];
    await this.inTurn(async () => {
      // Some may have been stopped while others were downloading or installing
      const still = ready.filter((one) => this.isCurrent(one));
      if (!still.length) return;
      const files = still.flatMap((one) => one.files);
      for (const { job } of still) job.phase = "install";
      this.emit();
      const forget = () => Promise.all(files.map((file) => fs.rm(this.packagePath(file), { force: true })));
      try {
        await this.platform.install(files.map((file) => ({ path: this.packagePath(file), sha256: file.sha256 })));
        await forget();
        for (const { app } of still) this.jobs.delete(app.id);
        done = still;
      } catch (error: any) {
        // Otherwise the same broken file would be tried again and again
        if (error.reason === "damaged") await forget();
        for (const one of still) this.fail(one, error);
      }
    });
    if (!done.length) return;
    await this.refresh();
    if (done.some(({ app }) => app.self && !this.examine(app).update)) this.restart();
  }

  private isCurrent = ({ app, job }: Pick<Wanted, "app" | "job">) => this.jobs.get(app.id) === job;

  /** One download of an app at a time: a stopped one may still be writing. */
  private writing = new Map<string, Promise<unknown>>();
  private async inOrder(one: Wanted) {
    const { id } = one.app;
    const next = (this.writing.get(id) ?? Promise.resolve()).then(() => this.fetchFiles(one));
    this.writing.set(id, next.catch(() => {}));
    await next;
  }

  private packagePath = (file: PackageFile) => path.join(this.files.downloads, `${file.sha256}.deb`);

  private async fetchFiles({ files, job }: Wanted) {
    job.abort.signal.throwIfAborted();
    job.phase = "download";
    this.emit();
    let before = 0;
    const missing: PackageFile[] = [];
    for (const file of files) {
      const { size } = await fs.stat(this.packagePath(file)).catch(() => ({ size: -1 }));
      if (size !== file.size) missing.push(file);
      else before += size;
    }
    await fs.mkdir(this.files.downloads, { recursive: true });
    const { bavail, bsize } = await fs.statfs(this.files.downloads);
    // Room for the download, the checked copy and the installed files
    const toFetch = missing.reduce((sum, file) => sum + file.size, 0);
    if (bavail * bsize < toFetch + 3 * job.total) throw Object.assign(new Error("Disk full"), { reason: "disk" });
    for (const file of missing) {
      await download(file, this.packagePath(file), job.abort.signal, (bytes) => {
        job.done = before + bytes;
        this.emitSoon();
      });
      before += file.size;
      job.done = before;
    }
    job.done = job.total;
    this.emit();
  }

  private fail(one: Pick<Wanted, "app" | "job">, error: any) {
    // Stopped by hand, and maybe started again since
    if (!this.isCurrent(one)) return;
    const { id } = one.app;
    this.jobs.delete(id);
    console.error(id, error);
    // Closing the password window is a decision, not a problem
    if (error.reason !== "refused") this.problems.set(id, error.reason ?? "failed");
    this.emit();
  }

  /** What is already downloaded stays, for the next time. */
  stop(id: string) {
    const job = this.jobs.get(id);
    if (!job || job.phase === "install") return;
    job.abort.abort();
    this.jobs.delete(id);
    this.emit();
  }

  private inTurn<T>(work: () => Promise<T>) {
    const next = this.turn.then(work);
    this.turn = next.catch(() => {});
    return next;
  }

  async open(id: string) {
    await this.platform.open(this.app(id).builds[buildKey(this.platform.id)]!.open);
  }

  async remove(id: string, everything: boolean) {
    const app = this.app(id);
    if (app.self || this.jobs.has(id)) return;
    const { files } = app.builds[buildKey(this.platform.id)]!;
    const { main } = this.examine(app);
    const packages = (everything ? files : [main]).map((file) => file.package).filter((name) => this.versions[name]);
    this.problems.delete(id);
    const job: Running = { phase: "install", done: 0, total: 0, abort: new AbortController() };
    this.jobs.set(id, job);
    this.emit();
    try {
      await this.inTurn(() => this.platform.remove(packages));
      const server = this.server(app);
      if (server) await this.write(server, false, this.allTargets()).catch(console.error);
      // Only a folder of ours, right in the place for settings
      if (everything && app.dataFolder && /^Maslyon [\w ]+$/.test(app.dataFolder) && !app.self)
        await fs.rm(path.join(this.platform.dataRoot, app.dataFolder), { recursive: true, force: true });
      this.jobs.delete(id);
    } catch (error) {
      this.fail({ app, job }, error);
    }
    await this.refresh();
  }

  dismiss(id: string) {
    this.problems.delete(id);
    this.emit();
  }

  private allTargets = () => [
    ...(this.has.desktop ? [this.platform.claude.desktopConfig] : []),
    ...(this.has.code ? [this.platform.claude.codeConfig] : []),
  ];

  private async write(server: Server, on: boolean, targets: string[]) {
    for (const config of targets) {
      const changed = await writeEntry(config, server, on, this.files.backups);
      if (changed && config === this.platform.claude.desktopConfig) await this.save({ claudeChanged: Date.now() });
    }
  }

  async connect(id: string, on: boolean) {
    const app = this.app(id);
    const server = this.server(app);
    if (!server || this.claude.get(id) === "busy") return;
    if (on && !this.examine(app).installed) return;
    this.problems.delete(id);
    this.claude.set(id, "busy");
    this.emit();
    let problem: Problem | undefined;
    if (on) await tryServer(server).catch((error) => (console.error(error), (problem = "claude-server")));
    if (!problem)
      await this.write(server, on, on ? this.targets() : this.allTargets())
        .catch((error) => (console.error(error), (problem = "claude-file")));
    this.claude.delete(id);
    if (problem) this.problems.set(id, problem);
    await this.refresh();
  }

  async restartClaude() {
    await this.platform.claude.restartDesktop().catch(console.error);
    await this.refresh();
  }

  async set(values: Partial<Settings>) {
    const { claudeChanged, notified, ...allowed } = clean(values);
    const connected = this.apps.filter((app) => ["on", "restart"].includes(this.claude.get(app.id) ?? ""));
    const before = this.targets();
    await this.save(allowed);
    const after = this.targets();
    try {
      for (const app of connected) {
        const server = this.server(app)!;
        await this.write(server, false, before.filter((config) => !after.includes(config)));
        await this.write(server, true, after.filter((config) => !before.includes(config)));
      }
    } catch (error) {
      console.error(error);
      for (const app of connected) this.problems.set(app.id, "claude-file");
    }
    if ("check" in allowed || "notify" in allowed) await this.schedule();
    await this.refresh();
  }

  schedule() {
    return this.platform.schedule(this.settings.check && this.settings.notify).catch(console.error);
  }

  link(id: string, what: "source" | "claude") {
    return what === "claude" ? "https://claude.ai/download" : this.app(id).source;
  }
}
