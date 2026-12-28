import { existsSync } from "node:fs";
// The real program in its own small world: a server that can misbehave, a home
// folder of its own and stand-ins for the system commands. Pictures of every
// screen land in MASLYON_PICTURES, if that is set.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import electron from "electron";
import { bytes, publicPem, serve, signed, sum, temporary } from "./ortak.mjs";

const pictures = process.env.MASLYON_PICTURES;
const home = await temporary({ after });
const at = (...parts) => path.join(home, ...parts);
const config = at("config");
const desktopConfig = path.join(config, "Claude", "claude_desktop_config.json");
const codeConfig = at(".claude.json");
for (const folder of ["bin", "app", "config/Claude", "share/applications"]) await mkdir(at(folder), { recursive: true });

// Stand-ins. "versions" holds what is installed, "calls" what was asked for
await writeFile(at("versions"), "");
await writeFile(at("calls"), "");
await writeFile(at("claude-age"), "");
const script = async (name, text) => {
  await writeFile(at("bin", name), `#!/bin/bash\nH=${home}\n${text}\n`);
  await chmod(at("bin", name), 0o755);
};
await script("dpkg-query", 'sed "s/ /\\t/; s/$/\\tinstalled/" $H/versions');
await script("pkexec", `shift; echo "pkexec $*" >>$H/calls
sleep 0.4
[ ! -e $H/refuse ] || exit 126
[ ! -e $H/locked ] || { echo "Could not get lock" >&2; exit 100; }
action=$1; shift
if [ $action = install ]; then
  while [ $# -gt 0 ]; do
    echo "$1  $2" | sha256sum --check --status || exit 3
    read -r name version <"$2"
    sed -i "/^$name /d" $H/versions; echo "$name $version" >>$H/versions; shift 2
  done
else for name; do sed -i "/^$name /d" $H/versions; done; fi`);
for (const name of ["gtk-launch", "systemctl", "systemd-run", "xdg-open"]) await script(name, `echo "${name} $*" >>$H/calls`);
await script("ps", '[ ! -s $H/claude-age ] || echo " 1 $(cat $H/claude-age) /usr/lib/claude-desktop/claude-desktop"');
await script("claude", "");
await script("a-mcp", `exec ${process.execPath} -e 'require("readline").createInterface({input:process.stdin}).on("line",(l)=>{const m=JSON.parse(l);if(m.id)console.log(JSON.stringify({jsonrpc:"2.0",id:m.id,result:m.id===2?{tools:[{}]}:{}}))})'`);
await writeFile(at("share/applications/com.anthropic.Claude.desktop"), "");
await writeFile(desktopConfig, '{\n  "a": 1\n}');
await writeFile(codeConfig, '{\n  "b": 2\n}');

// The list
const files = {};
const picture = async (file) => {
  const data = await readFile(file);
  const name = `/pictures/${sum(data)}${path.extname(file)}`;
  files[name] = data;
  return { url: name.slice(1), sha256: sum(data) };
};
const pack = (name, version, size) => {
  const data = Buffer.concat([Buffer.from(`${name} ${version}\n`), bytes(size)]);
  files[`/${name}-${version}.deb`] = data;
  return { package: name, version, url: `${name}-${version}.deb`, size: data.length, sha256: sum(data) };
};
const look = {
  icon: await picture("magaza/maslyon-upscale/icon.svg"),
  features: await Promise.all(JSON.parse(await readFile("magaza/maslyon-upscale/app.json", "utf8")).features.map(async ({ picture: name, title }) => ({
    title, light: await picture(`magaza/maslyon-upscale/${name}-light.webp`), dark: await picture(`magaza/maslyon-upscale/${name}-dark.webp`),
  }))),
};
const models = pack("maslyon-a-models", "1.0.0", 4_000_000);
const publish = (version, more = []) => {
  const app = {
    id: "maslyon-a", name: "Maslyon Upscale", version, category: { tr: "Fotoğraf", en: "Photo" },
    notes: { tr: ["Büyük fotoğraflarda daha hızlı"], en: ["Faster with large photos"] },
    license: "AGPL-3.0", source: "https://example.com/a", dataFolder: "Maslyon Test", ...look,
    mcp: { name: "maslyon-a", command: { linux: at("bin", "a-mcp") } },
    builds: { "linux-x64": { open: "maslyon-a", files: [pack("maslyon-a", version, 2_000_000), models] } },
  };
  files["/apps.json"] = signed({ format: 1, published: new Date().toISOString(), apps: [app, ...more] });
  return app;
};
publish("1.0.0");
const server = await serve(files);
after(server.close);

// The program
await writeFile(at("key.pem"), publicPem);
execFileSync("node", ["betikler/derle.mjs", at("app"), at("key.pem")]);
await writeFile(at("app/package.json"), JSON.stringify({ name: "maslyon-desktop", version: "1.0.0", type: "module", main: "main.js" }));
const env = {
  ...process.env, HOME: home, XDG_CONFIG_HOME: config, XDG_DATA_HOME: at("share"), XDG_DATA_DIRS: `${at("share")}:/usr/share`,
  PATH: `${at("bin")}:/usr/bin:/bin`, LANG: "tr_TR.UTF-8", LC_ALL: "", LC_MESSAGES: "", CLAUDE_CONFIG_DIR: "",
  MASLYON_LIST: `${server.url}/apps.json`,
};
delete env.ELECTRON_RUN_AS_NODE;

// Draws without a screen: no windows pop up, and pictures never wait for one
const hidden = ["--ozone-platform=headless", "--ozone-override-screen-size=1600,1000"];
let log = "";
const open = async (...args) => {
  const child = spawn(electron, [at("app"), ...hidden, "--remote-debugging-port=0", ...args], { env });
  child.stdout.on("data", (data) => (log += data));
  const port = await new Promise((resolve, reject) => {
    const late = setTimeout(() => (child.kill(), reject(new Error(`Did not open\n${log}`))), 15_000);
    child.on("exit", (code) => reject(new Error(`Ended with ${code}\n${log}`)));
    child.stderr.on("data", (data) => {
      log += data;
      const found = String(data).match(/ws:\/\/127\.0\.0\.1:(\d+)/);
      if (found) clearTimeout(late), resolve(found[1]);
    });
  });
  let page;
  for (let i = 0; !page && i < 100; i++) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((target) => target.type === "page");
    if (!page) await sleep(50);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ready) => socket.addEventListener("open", ready));
  let id = 0;
  const waiting = new Map();
  child.on("exit", (code, signal) => {
    if (signal || code) console.error(`The program ended with ${code ?? signal}\n${log.slice(-3000)}`);
    for (const answer of waiting.values()) answer({ result: { exceptionDetails: { exception: { description: "The program is gone" } } } });
  });
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expression) => {
    if (process.env.MASLYON_TRACE) console.error(Date.now() % 100000, expression.slice(0, 90));
    const { result } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? expression);
    return result.result.value;
  };
  const until = async (expression, what = expression) => {
    for (let i = 0; i < 120; i++) {
      if (await run(expression).catch(() => false)) return;
      await sleep(50);
    }
    if (process.env.MASLYON_TRACE) console.error(await run("document.body.innerText + document.querySelector(\".main\").innerHTML.slice(0,900)"), log.slice(-1500));
    throw new Error(`Never: ${what}\nShown: ${await run("document.body.innerText")}\n${log.slice(-1500)}`);
  };
  const named = (name) => `((all, text) => all.find((b) => text(b) === ${JSON.stringify(name)}) ?? all.find((b) => text(b).startsWith(${JSON.stringify(name)})))([...document.querySelectorAll("button:enabled")], (b) => b.getAttribute("aria-label") ?? b.textContent)`;
  return {
    child, run, until,
    shows: (text) => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text),
    click: async (name) => {
      await until(`!!${named(name)}`, `button ${name}`);
      await run(`${named(name)}.click()`);
    },
    key: async (key) => {
      // Not waiting for the answer: a key that closes a dialog never gets one
      for (const type of ["rawKeyDown", "keyUp"]) void send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Escape: 27, ArrowDown: 40, Tab: 9 }[key] });
    },
    picture: async (name) => {
      if (!pictures) return;
      await sleep(450);
      // A window at rest draws nothing, and the picture would wait for that
      const nudge = setInterval(() => void run('document.body.style.outline = document.body.style.outline ? "" : "0 solid"'), 100);
      const answer = await Promise.race([send("Page.captureScreenshot", { format: "png" }), sleep(4000)]);
      clearInterval(nudge);
      if (!answer) return console.error(`No picture: ${name}`);
      const { result } = answer;
      await writeFile(path.join(pictures, `${name}.png`), Buffer.from(result.data, "base64"));
    },
    ended: () => new Promise((resolve) => (child.exitCode === null ? child.on("exit", resolve) : resolve())),
  };
};
const calls = async () => (await readFile(at("calls"), "utf8")).trim().split("\n");
const versions = async () => (await readFile(at("versions"), "utf8")).trim().split("\n").sort();
const entry = async (file) => JSON.parse(await readFile(file, "utf8")).mcpServers?.["maslyon-a"]?.command;
const saved = async () => JSON.parse(await readFile(path.join(config, "Maslyon Desktop", "settings.json"), "utf8"));

/** The steps build on each other: the first that fails ends the run. */
const step = async (t, name, run) => {
  let problem;
  await t.test(name, async () => {
    try {
      await run();
    } catch (error) {
      problem = error;
      throw error;
    }
  });
  if (problem) throw new Error(`Stopped at: ${name}\n${log.slice(-2000)}`);
};

test("the whole way", { timeout: 110_000 }, async (t) => {
  let app = await open();
  t.after(() => app.child.kill());
  after(() => app.child.kill());

  await step(t, "shows the app, installs it, stops and goes on", async () => {
    await app.shows("Maslyon Upscale");
    await app.until('document.querySelectorAll("img").length > 2');
    await app.picture("01-kurulmamis");
    await app.shows("Fotoğraf · 1.0.0");
    const shown = (title) => app.until(`(() => {
      const [slides, slide] = [document.querySelector(".slides"), document.querySelector(".slide[aria-hidden=false]")];
      return slide.querySelector("strong").textContent === ${JSON.stringify(title)}
        && document.querySelector(".dot[aria-current]").getAttribute("aria-label") === ${JSON.stringify(title)}
        && Math.abs(slides.scrollLeft - slide.offsetLeft + slides.offsetLeft) < 2;
    })()`, title);
    await shown("Büyüt");
    await app.click("Önceki");
    await shown("Vesikalık");
    await app.picture("01b-son-ozellik");
    await sleep(4000);
    // By itself, and from the last to the first without running back
    await shown("Büyüt");
    await app.click("Yazıyla Düzelt");
    await shown("Yazıyla Düzelt");
    await app.picture("01c-ozellik");
    server.behaviour.slow = 60_000;
    await app.click("Kur");
    await app.until('document.querySelector(".name small").textContent.includes(" / ")');
    await app.picture("02-iniyor");
    await app.click("Durdur");
    await app.shows("Fotoğraf");
    // At once again, while the stopped one is still ending
    for (let i = 0; i < 3; i++) {
      await app.click("Kur");
      await app.click("Durdur");
    }
    await app.shows("Fotoğraf");
    server.behaviour.slow = 200_000;
    await app.click("Kur");
    await app.until(`!!document.querySelector(".ring.wait")`);
    await app.click("Aç");
    assert.deepEqual(await versions(), ["maslyon-a 1.0.0", "maslyon-a-models 1.0.0"]);
    assert.ok(server.requests.some(([url, range]) => url.endsWith(".deb") && range), "went on where it stopped");
    assert.deepEqual(await readdir(path.join(config, "Maslyon Desktop", "downloads")), []);
    await app.until('!document.querySelector("dialog")');
    assert.ok((await calls()).includes("gtk-launch maslyon-a"));
    await app.picture("03-ana-ekran");
  });

  await step(t, "connects to Claude and asks to reopen it", async () => {
    await writeFile(at("claude-age"), "1000");
    await app.click("Claude");
    await app.click("Maslyon Upscale, Claude bağlantısı");
    await app.shows("Claude yeniden açılınca hazır");
    await app.picture("04-claude-yeniden-ac");
    assert.equal(await entry(desktopConfig), at("bin", "a-mcp"));
    assert.equal(await entry(codeConfig), at("bin", "a-mcp"));
    await writeFile(at("claude-age"), "0");
    await app.click("Claude Code");
    await app.until('!document.body.innerText.includes("yeniden açılınca")');
    assert.equal(await entry(codeConfig), undefined);
    await app.click("Claude Code");
    await app.until('document.querySelectorAll("[role=switch][aria-checked=true]").length === 3');
    assert.equal(await entry(codeConfig), at("bin", "a-mcp"));
    await app.picture("05-claude-bagli");
  });

  await step(t, "says so when Claude's file is broken, and leaves it alone", async () => {
    const before = await readFile(desktopConfig, "utf8");
    await app.click("Maslyon Upscale, Claude bağlantısı");
    await app.until('document.querySelectorAll("[role=switch][aria-checked=true]").length === 2');
    await writeFile(desktopConfig, "{ broken");
    await app.click("Maslyon Upscale, Claude bağlantısı");
    await app.shows("ayar dosyası okunamadı");
    await app.picture("06-claude-hata");
    assert.equal(await readFile(desktopConfig, "utf8"), "{ broken");
    await writeFile(desktopConfig, before);
    await app.click("Yeniden Dene");
    await app.until('document.querySelectorAll("[role=switch][aria-checked=true]").length === 3 && !document.querySelector(".bad")');
  });

  await step(t, "finds an update, survives a refusal and a busy system", async () => {
    publish("1.1.0");
    await app.click("Güncellemeler");
    await app.shows("Her şey güncel");
    await app.picture("07-guncel");
    await app.click("Denetle");
    await app.shows("1.0.0 → 1.1.0");
    await app.click("Maslyon Upscale, Yenilikler");
    await app.shows("Büyük fotoğraflarda");
    await app.picture("08-guncelleme");
    server.behaviour.slow = 0;
    await writeFile(at("refuse"), "");
    await app.click("Güncelle");
    await app.until('!!document.querySelector(".ring")');
    await app.until('!document.querySelector(".ring, dialog")');
    execFileSync("mv", [at("refuse"), at("locked")]);
    await app.click("Güncelle");
    await app.shows("Başka bir kurulum sürüyor.");
    await app.picture("09-kurulamadi");
    execFileSync("mv", [at("locked"), at("unlocked")]);
    await app.click("Yeniden Dene");
    await app.shows("Her şey güncel");
    assert.deepEqual(await versions(), ["maslyon-a 1.1.0", "maslyon-a-models 1.0.0"]);
    assert.equal((await calls()).at(-1).match(/\.deb/g).length, 1, "only the app came again, not its models");
  });

  await step(t, "a broken file on disk is not tried forever", async () => {
    await writeFile(at("versions"), "maslyon-a 1.0.0\nmaslyon-a-models 1.0.0\n");
    const { list } = JSON.parse(files["/apps.json"]);
    const [file] = JSON.parse(list).apps[0].builds["linux-x64"].files;
    const folder = path.join(config, "Maslyon Desktop", "downloads");
    await app.click("Denetle");
    await app.shows("1.0.0 → 1.1.0");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${file.sha256}.deb`), Buffer.alloc(file.size));
    await app.click("Güncelle");
    await app.shows("İndirilen dosya bozuk.");
    await app.click("Yeniden Dene");
    await app.shows("Her şey güncel");
    assert.deepEqual(await readdir(folder), []);
  });

  await step(t, "settings", async () => {
    await app.click("Ayarlar");
    await app.picture("10-ayarlar");
    await app.click("Koyu");
    await app.until('document.documentElement.dataset.appearance === "dark"');
    await app.picture("11-ayarlar-koyu");
    await app.click("Bildirim göster");
    await app.until(`document.querySelector('[aria-label="Bildirim göster"]').ariaChecked === "false"`);
    assert.ok((await calls()).at(-1).includes("disable --now maslyon-desktop.timer"));
    await app.click("Bildirim göster");
    await app.click("Dil");
    await app.key("ArrowDown");
    await app.picture("12-dil");
    await app.click("English");
    await app.shows("Check for updates");
    await app.click("Language");
    await app.key("Escape");
    await app.until('!document.querySelector(".menu")');
    await app.click("Language");
    await app.click("Türkçe");
    await app.shows("Güncellemeleri denetle");
    assert.equal((await saved()).appearance, "dark");
  });

  await step(t, "the app page, and removing", async () => {
    await mkdir(path.join(config, "Maslyon Test"), { recursive: true });
    await writeFile(path.join(config, "Maslyon Test", "x"), "");
    await app.click("Uygulamalar");
    await app.picture("13-ana-koyu");
    await app.click("Maslyon Upscale");
    await app.picture("14-uygulama-koyu");
    await app.click("Diğer");
    await app.picture("15-menu");
    await app.click("Kaldır…");
    await app.shows("kaldırılsın mı?");
    await app.picture("16-kaldirma");
    await app.key("Escape");
    await app.until('!document.querySelector("dialog")');
    await app.shows("Claude");
    // Only the app: models and settings stay
    await app.click("Diğer");
    await app.click("Kaldır…");
    await app.run('[...document.querySelectorAll("dialog button")].at(-1).click()');
    await app.click("Kur");
    await app.until('!document.querySelector(".ring, dialog")');
    await app.until('[...document.querySelectorAll(".button")].some((b) => b.textContent === "Aç")');
    assert.equal(await entry(desktopConfig), undefined);
    assert.equal((await readdir(config)).includes("Maslyon Test"), true);
    // Everything
    await app.click("Diğer");
    await app.click("Kaldır…");
    await app.run('document.querySelector("dialog input").click()');
    await app.run('[...document.querySelectorAll("dialog button")].at(-1).click()');
    await app.until('[...document.querySelectorAll(".button")].some((b) => b.textContent === "Kur")');
    assert.deepEqual(await versions(), [""]);
    assert.equal((await readdir(config)).includes("Maslyon Test"), false);
    await app.click("Geri");
  });

  await step(t, "offline", async () => {
    server.behaviour.down = true;
    await app.click("Güncellemeler");
    await app.click("Denetle");
    await app.shows("Çevrimdışı");
    await app.picture("17-cevrimdisi");
    await app.click("Uygulamalar");
    await app.until('[...document.querySelectorAll(".button")].find((b) => b.textContent === "Kur").disabled');
    server.behaviour.down = false;
  });

  await step(t, "the daily check shows a notification, once", async () => {
    await writeFile(at("versions"), "maslyon-a 1.0.0\nmaslyon-a-models 1.0.0\n");
    const check = () =>
      new Promise((resolve) => spawn(electron, [at("app/check.js")], { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit" }).on("exit", resolve));
    const shown = async () => (await readFile(at("calls"), "utf8")).split("Maslyon Upscale 1.1.0 Güncelleme hazır Güncelle Sonra").length - 1;
    assert.equal(await check(), 0);
    assert.equal(await shown(), 1);
    assert.equal(await check(), 0);
    assert.equal(await shown(), 1);
  });

  await step(t, "a second start with --update updates in the open window; closing waits for it", async () => {
    server.behaviour.slow = 150_000;
    const second = spawn(electron, [at("app"), ...hidden, "--update=maslyon-a"], { env });
    await new Promise((resolve) => second.on("exit", resolve));
    await app.until('!!document.querySelector(".ring")');
    await app.picture("18-guncelleniyor");
    await app.click("Kapat").catch(() => {});
    await app.ended();
    assert.deepEqual(await versions(), ["maslyon-a 1.1.0", "maslyon-a-models 1.0.0"]);
    server.behaviour.slow = 0;
  });

  await step(t, "several apps, and Maslyon Desktop itself", async () => {
    const another = (id, name) => ({ ...structuredClone(app2), id, name, version: "1.0.0", builds: { "linux-x64": { open: id, files: [pack(id, "1.0.0", 1000)] } }, mcp: undefined });
    const app2 = publish("1.1.0");
    publish("1.1.0", [another("maslyon-b", "Maslyon B"), another("maslyon-c", "Maslyon C"), { ...another("maslyon-desktop", "Maslyon Desktop"), self: true }]);
    await writeFile(at("versions"), "maslyon-a 1.0.0\nmaslyon-a-models 1.0.0\nmaslyon-desktop 0.9.0\n");
    app = await open();
    await app.shows("Maslyon C");
    assert.equal(await app.run('document.querySelectorAll(".card").length'), 3);
    await app.picture("19-cok-uygulama");
    // An app only the list knows about: its page has its features
    await app.click("Maslyon B");
    await app.until('document.querySelectorAll(".gallery .dot").length === 6');
    await app.click("Vesikalık");
    await app.until('document.querySelector(".slide[aria-hidden=false] strong").textContent === "Vesikalık"');
    await app.picture("19b-ikinci-uygulama");
    await app.click("Geri");
    await app.click("Güncellemeler");
    await app.shows("0.9.0 → 1.0.0");
    await app.picture("20-tumu");
    const before = (await calls()).length;
    await app.click("Tümünü Güncelle");
    await app.ended();
    const asked = (await calls()).slice(before).filter((line) => line.startsWith("pkexec"));
    assert.equal(asked.length, 1, "one password for all");
    assert.deepEqual(await versions(), ["maslyon-a 1.1.0", "maslyon-a-models 1.0.0", "maslyon-desktop 1.0.0"]);
    // It opened itself again
    let again = "";
    for (let i = 0; !again && i < 60; i++) {
      await sleep(100);
      again = execFileSync("sh", ["-c", `pgrep -f "^[^ ]*electron --ozone.* ${at("app")}$" || true`], { encoding: "utf8" }).trim();
    }
    assert.ok(again, `${execFileSync("ps", ["-eo", "args"], { encoding: "utf8" }).split("\n").filter((line) => line.includes(home)).join("\n")}\n${log.slice(-800)}`);
    for (const pid of again.split("\n").map(Number)) {
      try { process.kill(pid); } catch {}
      // It still writes to its folder while it ends
      for (let i = 0; i < 50 && existsSync(`/proc/${pid}`); i++) await sleep(100);
    }
  });
  assert.doesNotMatch(log, /TypeError(?!: fetch failed)|ReferenceError|Content Security/);
});
