import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { chmod, mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { bytes, publicPem, serve, signed, sum, temporary } from "./ortak.mjs";

const built = await temporary({ after });
await build({
  stdin: {
    contents: ["catalog", "download", "claude", "settings"].map((name) => `export * from "./src/main/${name}";`).join("") + 'export * from "./src/shared/version";',
    resolveDir: process.cwd(),
  },
  bundle: true, platform: "node", format: "esm", outfile: path.join(built, "core.mjs"),
  define: { PUBLIC_KEYS: JSON.stringify([publicPem]), LIST_ADDRESSES: '["http://127.0.0.1:1/a","http://127.0.0.1:1/b"]' },
});
const core = await import(pathToFileURL(path.join(built, "core.mjs")));

const listOf = (published = "2026-01-01") => ({
  format: 1, published,
  apps: [{
    id: "maslyon-a", icon: { url: "a.svg", sha256: "0".repeat(64) },
    builds: { "linux-x64": { open: "a", files: [
      { package: "maslyon-a", version: "1.10.0", url: "p/a.deb", size: 1, sha256: "" },
      { package: "maslyon-a-models", version: "1.0.0", url: "p/m.deb", size: 1, sha256: "" },
    ] } },
  }],
});

test("versions", () => {
  assert.ok(core.compare("1.10.0", "1.9.2") > 0);
  assert.ok(core.compare("1.2", "1.2.1") < 0);
  assert.equal(core.compare("1.2.0", "1.2"), 0);
});

test("only a list signed by us is read", () => {
  assert.equal(core.readSigned(signed(listOf())).apps.length, 1);
  assert.throws(() => core.readSigned(signed(listOf(), generateKeyPairSync("ed25519").privateKey)), /not signed/);
  const changed = JSON.parse(signed(listOf()));
  changed.list = changed.list.replace("1.10.0", "1.11.0");
  assert.throws(() => core.readSigned(JSON.stringify(changed)), /not signed/);
  assert.throws(() => core.readSigned(signed({ ...listOf(), format: 2 })), /too new/);
});

test("needs only what is missing or old", () => {
  const app = listOf().apps[0];
  const names = (versions) => core.examine(app, "linux-x64", versions);
  assert.equal(names({}).needed.length, 2);
  assert.equal(names({}).update, false);
  const old = names({ "maslyon-a": "1.9.0", "maslyon-a-models": "1.0.0" });
  assert.deepEqual([old.needed.map((file) => file.package), old.update], [["maslyon-a"], true]);
  assert.equal(names({ "maslyon-a": "1.10.0", "maslyon-a-models": "1.0.0" }).update, false);
});

test("the list that comes with the package is read as it was signed", async (t) => {
  const file = path.join(await temporary(t), "apps.json");
  await writeFile(file, signed(listOf()));
  assert.equal((await core.openKept(file))?.apps[0].icon.url, "http://127.0.0.1:1/a.svg");
  await writeFile(file, signed(listOf(), generateKeyPairSync("ed25519").privateKey));
  assert.equal(await core.openKept(file), undefined);
});

test("moves to the second address, keeps the list, refuses an older one", async (t) => {
  const folder = await temporary(t);
  const server = await serve({ "/x/apps.json": signed(listOf("2026-02-01")) });
  t.after(server.close);
  const file = path.join(folder, "apps.json");
  // The first two addresses do not answer
  await assert.rejects(core.fetchCatalog(file));
  process.env.MASLYON_LIST = `${server.url}/x/apps.json`;
  t.after(() => delete process.env.MASLYON_LIST);
  const list = await core.fetchCatalog(file);
  assert.equal(list.apps[0].builds["linux-x64"].files[0].url, `${server.url}/x/p/a.deb`);
  assert.deepEqual(await core.openKept(file), list);
  await assert.rejects(core.fetchCatalog(file, listOf("2026-03-01")), /older/);
  await writeFile(file, "{");
  assert.equal(await core.openKept(file), undefined);
});

test("only https, or this computer", async (t) => {
  const folder = await temporary(t);
  const list = listOf();
  list.apps[0].builds["linux-x64"].files[0].url = "http://example.com/a.deb";
  await writeFile(path.join(folder, "l"), JSON.stringify({ from: "https://example.com/apps.json", text: signed(list) }));
  assert.equal(await core.openKept(path.join(folder, "l")), undefined);
});

const downloading = async (t, behaviour, change = (data) => data) => {
  const folder = await temporary(t);
  const data = bytes(3_000_000);
  const server = await serve({ "/a.deb": change(data) }, behaviour);
  t.after(server.close);
  const target = path.join(folder, "a.deb");
  const file = { url: `${server.url}/a.deb`, size: data.length, sha256: sum(data) };
  const get = (signal = new AbortController().signal, progress = () => {}) => core.download(file, target, signal, progress);
  return { folder, data, server, target, get };
};

test("goes on after a cut connection", async (t) => {
  const { data, server, target, get } = await downloading(t, { cutAfter: 1_000_000 });
  await get();
  assert.ok((await readFile(target)).equals(data));
  assert.match(server.requests[1][1], /^bytes=\d+-$/);
});
test("starts again when the server cannot go on", async (t) => {
  const { data, target, get } = await downloading(t, { cutAfter: 1_000_000, noRange: true });
  await get();
  assert.ok((await readFile(target)).equals(data));
});
test("stops, and goes on the next time", async (t) => {
  const { data, server, target, get, folder } = await downloading(t, { slow: 100_000 });
  const stop = new AbortController();
  await assert.rejects(get(stop.signal, (done) => done > 500_000 && stop.abort()));
  assert.deepEqual(await readdir(folder), ["a.deb.part"]);
  server.behaviour.slow = 0;
  await get();
  assert.ok((await readFile(target)).equals(data));
  assert.ok(server.requests.at(-1)[1]);
});
test("throws a damaged or too long file away", async (t) => {
  for (const change of [(data) => bytes(data.length), (data) => Buffer.concat([data, bytes(9)])]) {
    const { folder, get } = await downloading(t, {}, change);
    await assert.rejects(get(), { reason: "damaged" });
    assert.deepEqual(await readdir(folder), []);
  }
});

const server = { name: "maslyon-a", command: "/usr/bin/a-mcp" };
test("changes one entry of Claude and nothing else", async (t) => {
  const folder = await temporary(t);
  const file = path.join(folder, ".claude.json");
  const backups = path.join(folder, "b");
  const before = JSON.stringify({ z: 1, mcpServers: { other: { command: "x", env: { K: "ş" } } }, a: [1.5, null] }, null, 2);
  await writeFile(file, before, { mode: 0o600 });
  assert.equal(await core.writeEntry(file, server, true, backups), true);
  assert.equal(await core.isConnected(file, server), true);
  assert.equal(await core.writeEntry(file, server, true, backups), false);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const [backup] = await readdir(backups);
  assert.equal(await readFile(path.join(backups, backup), "utf8"), before);
  assert.equal((await stat(path.join(backups, backup))).mode & 0o777, 0o600);
  assert.equal(await core.writeEntry(file, server, false, backups), true);
  assert.equal(await readFile(file, "utf8"), before);
});
test("keeps what the user added to the entry", async (t) => {
  const folder = await temporary(t);
  const file = path.join(folder, "c.json");
  await writeFile(file, JSON.stringify({ mcpServers: { "maslyon-a": { command: "/old", env: { A: "1" } } } }));
  await core.writeEntry(file, server, true, folder);
  assert.deepEqual(JSON.parse(await readFile(file)).mcpServers["maslyon-a"], { type: "stdio", args: [], command: server.command, env: { A: "1" } });
});
test("leaves a broken file alone, makes a missing one, follows a link", async (t) => {
  const folder = await temporary(t);
  for (const text of ["{ broken", "[]", '{"mcpServers":[]}']) {
    const file = path.join(folder, "broken.json");
    await writeFile(file, text);
    await assert.rejects(core.writeEntry(file, server, true, folder));
    assert.equal(await readFile(file, "utf8"), text);
  }
  const fresh = path.join(folder, "new", "c.json");
  assert.equal(await core.writeEntry(fresh, server, false, folder), false);
  await core.writeEntry(fresh, server, true, folder);
  assert.equal(await core.isConnected(fresh, server), true);
  await mkdir(path.join(folder, "real"));
  await writeFile(path.join(folder, "real", "c.json"), "{}");
  await symlink(path.join(folder, "real", "c.json"), path.join(folder, "link.json"));
  await core.writeEntry(path.join(folder, "link.json"), server, true, folder);
  assert.equal(await core.isConnected(path.join(folder, "real", "c.json"), server), true);
});
test("asks a server for its tools", async (t) => {
  const folder = await temporary(t);
  const script = async (name, text) => {
    const file = path.join(folder, name);
    await writeFile(file, text);
    await chmod(file, 0o755);
    return { name, command: file };
  };
  const good = await script("good", `#!/usr/bin/env node
require("readline").createInterface({input:process.stdin}).on("line",(l)=>{const m=JSON.parse(l);if(m.id)console.log(JSON.stringify({jsonrpc:"2.0",id:m.id,result:m.id===2?{tools:[{},{}]}:{}}))})`);
  assert.equal(await core.tryServer(good), 2);
  await assert.rejects(core.tryServer(await script("bad", "#!/bin/sh\nexit 3")), /Stopped with 3/);
  await assert.rejects(core.tryServer(await script("quiet", "#!/bin/sh\nexec sleep 5"), 200), /No answer/);
  await assert.rejects(core.tryServer({ name: "none", command: path.join(folder, "none") }));
});
test("settings leave out what does not belong", () => {
  assert.deepEqual(core.clean({ check: "yes", notify: false, language: "de", extra: 1, __proto__x: 2 }), { notify: false });
});
test("everything the program looks for next to itself is in the package", async () => {
  const { build } = JSON.parse(await readFile("package.json", "utf8"));
  const packed = build.linux.extraResources;
  const code = await readFile("src/platform/linux.ts", "utf8");
  const wanted = [...code.matchAll(/process\.resourcesPath, "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(wanted.includes("notify") && wanted.includes("helper"));
  const service = await readFile("paket/linux/maslyon-desktop.service", "utf8");
  wanted.push(service.match(/resources\/(\S+)/)[1]);
  for (const name of wanted) {
    const from = packed.find((one) => one.to === name)?.from;
    assert.ok(from, `${name} is not in the package`);
    assert.ok((await stat(from)).mode & 0o100, `${name} cannot be run`);
  }
});
