import path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, ipcMain, nativeTheme, net, protocol, screen, shell } from "electron";
import { getPlatform } from "../platform";
import { COMMANDS, type Commands, type State } from "../shared/types";
import { Store } from "./store";

const here = import.meta.dirname;
const platform = getPlatform();
const data = path.join(platform.dataRoot, "Maslyon Desktop");
app.setPath("userData", data);

const idsFrom = (args: string[]) =>
  args.find((arg) => arg.startsWith("--update="))?.slice(9).split(",").filter(Boolean);

// The ids go along by themselves: Chromium reorders what is on the command line
if (!app.requestSingleInstanceLock({ update: idsFrom(process.argv) })) app.exit();

let window: BrowserWindow | undefined;
let closed = false;
const send = (channel: string, value: unknown) => {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
};
const store = new Store(
  platform,
  { data, bundled: path.join(here, "list") },
  app.getVersion(),
  (state: State) => {
    nativeTheme.themeSource = state.settings.appearance === "auto" ? "system" : state.settings.appearance;
    send("state", state);
    // The window was closed during a download: now it is done
    if (closed && !store.busy) app.quit();
  },
  () => {
    if (!closed) platform.reopen(process.argv.slice(1).filter((arg) => !arg.startsWith("--update=")));
    app.quit();
  },
);

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true } }]);

const createWindow = () => {
  const { workAreaSize } = screen.getPrimaryDisplay();
  const own = platform.drawsWindowButtons;
  window = new BrowserWindow({
    width: Math.min(980, workAreaSize.width),
    height: Math.min(640, workAreaSize.height),
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: "Maslyon Desktop",
    // The page draws its own title bar and rounded corners
    frame: !own,
    transparent: own,
    ...(own ? { backgroundColor: "#00000000" } : { titleBarStyle: "hiddenInset" as const }),
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      additionalArguments: own ? ["--draws-window-buttons"] : [],
      spellcheck: false,
    },
  });
  const current = window;
  current.setMenuBarVisibility(false);
  current.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  current.webContents.on("will-navigate", (event) => event.preventDefault());
  const show = () => {
    if (!current.isDestroyed() && !current.isVisible()) current.show();
  };
  current.once("ready-to-show", show);
  // On Wayland without graphics acceleration ready-to-show never comes
  current.webContents.once("did-finish-load", () => setTimeout(show, 500));
  const tell = () => send("window", { focused: current.isFocused(), maximized: current.isMaximized() || current.isFullScreen() });
  for (const event of ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "focus", "blur"] as const)
    current.on(event as "focus", tell);
  current.on("focus", () => void store.refresh().catch(console.error));
  current.on("closed", () => {
    window = undefined;
    closed = true;
  });
  closed = false;
  void current.loadURL("app://maslyon/index.html");
};

const runs: { [C in keyof Commands]: (...args: Parameters<Commands[C]>) => unknown } = {
  check: () => store.check(),
  install: (ids) => store.install(ids),
  stop: (id) => store.stop(id),
  open: (id) => store.open(id),
  remove: (id, everything) => store.remove(id, everything === true),
  dismiss: (id) => store.dismiss(id),
  connect: (id, on) => store.connect(id, on === true),
  restartClaude: () => store.restartClaude(),
  set: (values) => store.set(values),
  link: (id, what) => {
    const url = store.link(id, what);
    if (url.startsWith("https://")) return shell.openExternal(url);
  },
  window: (action) => {
    if (action === "close") window?.close();
    else if (action === "minimize") window?.minimize();
    else if (window?.isMaximized()) window.unmaximize();
    else window?.maximize();
  },
};
ipcMain.on("run", (_, command: keyof Commands, args: any[]) => {
  if (!COMMANDS.includes(command)) return;
  Promise.resolve()
    .then(() => (runs[command] as (...args: any[]) => unknown)(...args))
    .catch((error) => console.error(command, error));
});
ipcMain.on("ready", () => {
  send("state", store.state());
  if (window) send("window", { focused: window.isFocused(), maximized: window.isMaximized() });
});

const update = (ids: string[]) => {
  send("page", "updates");
  void store.install(ids).catch(console.error);
};

app.on("second-instance", (_, _args, _folder, extra) => {
  if (!window) createWindow();
  if (window!.isMinimized()) window!.restore();
  window!.focus();
  const ids = (extra as { update?: string[] } | null)?.update;
  if (ids) update(ids);
});
app.on("window-all-closed", () => {
  if (!store.busy) app.quit();
});

// Not with await: Electron only gets ready after this file has run to its end
void app.whenReady().then(async () => {
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    const picture = pathname.match(/^\/pictures\/([0-9a-f]{64}\.(svg|png|webp))$/)?.[1];
    const file = picture ? store.picture(picture) : /^\/(index\.html|assets\/[\w-]+\.(js|css))$/.test(pathname) && path.join(here, "ui", pathname);
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
  });
  await store.start();
  createWindow();
  void store.schedule();
  const ids = idsFrom(process.argv);
  if (ids || store.saved.check) await store.check();
  if (ids) update(ids);
});
