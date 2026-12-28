// Uygulama listesini hazırlar ve imzalar. İnternete hiçbir şey koymaz.
//   node betikler/liste.mjs --anahtar                       imza anahtarını bir kez oluşturur
//   node betikler/liste.mjs <hedef> <paket klasörü>...      apps.json ve resimler
//     --yerel    paket adresleri listenin yanındaki paketler/ klasörü olur (deneme için)
//     --kendisiz Maslyon Desktop listeye girmez (paketin içindeki ilk liste için)
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const keyFile = process.env.MASLYON_IMZA ?? path.join(os.homedir(), ".config/maslyon-yayin/imza.pem");
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const [target, ...folders] = args.filter((arg) => !arg.startsWith("--"));
const publicOf = (key) => createPublicKey(key).export({ type: "spki", format: "pem" });
const settingsFile = path.join(root, "yayin.json");
const settings = JSON.parse(await readFile(settingsFile, "utf8"));

if (has("--anahtar")) {
  if (existsSync(keyFile)) throw new Error(`Anahtar zaten var: ${keyFile}`);
  const { privateKey } = generateKeyPairSync("ed25519");
  await mkdir(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  await writeFile(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  settings.publicKeys.push(publicOf(privateKey));
  await writeFile(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  console.log(`Oluşturuldu: ${keyFile}\nBu dosyayı güvenli bir yere de yedekle, kimseyle paylaşma.`);
  process.exit();
}
if (!target || !folders.length) throw new Error("Kullanım: liste.mjs <hedef> <paket klasörü>... [--yerel] [--kendisiz]");

const hash = async (file) => {
  const sum = createHash("sha256");
  for await (const chunk of createReadStream(file)) sum.update(chunk);
  return sum.digest("hex");
};
const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;

await mkdir(path.join(target, "pictures"), { recursive: true });
await rm(path.join(target, "paketler"), { recursive: true, force: true });
if (has("--yerel")) await mkdir(path.join(target, "paketler"));

const picture = async (file) => {
  const sha256 = await hash(file);
  const url = `pictures/${sha256}${path.extname(file)}`;
  await cp(file, path.join(target, url));
  return { url, sha256 };
};
const findPackage = async (name) => {
  let best;
  for (const folder of folders)
    for (const entry of await readdir(folder)) {
      const version = entry.match(/^(.+)_(.+)_(amd64|all)\.deb$/);
      if (version?.[1] === name && (!best || newer(version[2], best.version)))
        best = { file: path.join(folder, entry), entry, version: version[2] };
    }
  if (!best) throw new Error(`Paket bulunamadı: ${name}`);
  return best;
};

const apps = [];
for (const id of (await readdir(path.join(root, "magaza"))).sort()) {
  const folder = path.join(root, "magaza", id);
  const { builds, notes, features = [], ...app } = JSON.parse(await readFile(path.join(folder, "app.json"), "utf8"));
  if (app.self && has("--kendisiz")) continue;
  const built = {};
  for (const [system, { open, packages }] of Object.entries(builds)) {
    const files = await Promise.all(
      packages.map(async (name) => {
        const { file, entry } = await findPackage(name);
        const version = execFileSync("dpkg-deb", ["-f", file, "Version"], { encoding: "utf8" }).trim();
        if (has("--yerel")) await symlink(path.resolve(file), path.join(target, "paketler", entry));
        const url = has("--yerel") ? `paketler/${entry}` : `${app.source}/releases/download/${name}-${version}/${entry}`;
        return { package: name, version, url, size: (await stat(file)).size, sha256: await hash(file) };
      }),
    );
    built[system] = { open, files };
  }
  const { version } = Object.values(built)[0].files.find((file) => file.package === id);
  if (!notes[version]) throw new Error(`${id} ${version} için yenilikler yazılmamış`);
  const shown = await Promise.all(
    features.map(async ({ picture: name, ...feature }) => ({
      ...feature,
      light: await picture(path.join(folder, `${name}-light.webp`)),
      dark: await picture(path.join(folder, `${name}-dark.webp`)),
    })),
  );
  // 1.0.x yalnızca tek resim gösterir
  const pictures = shown[0] && { shots: { light: shown[0].light, dark: shown[0].dark }, features: shown };
  apps.push({ ...app, version, notes: notes[version], icon: await picture(path.join(folder, "icon.svg")), ...pictures, builds: built });
}

const key = createPrivateKey(await readFile(keyFile));
if (!settings.publicKeys.includes(publicOf(key))) throw new Error("Bu anahtar yayin.json içinde yok");
const list = JSON.stringify({ format: 1, published: new Date().toISOString(), apps });
const signature = sign(null, Buffer.from(list), key).toString("base64");
await writeFile(path.join(target, "apps.json"), JSON.stringify({ signature, list }));
for (const app of apps) console.log(app.id, app.version);
