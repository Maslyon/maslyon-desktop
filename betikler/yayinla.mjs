// Yeni sürümleri GitHub'a koyar; kullanıcılar bir gün içinde bildirim alır.
//   node betikler/yayinla.mjs           ne yapılacağını gösterir, hiçbir şey yüklemez
//   node betikler/yayinla.mjs --yukle   yükler
// Önce paketler yüklenir ve internetten denetlenir, liste en son değişir:
// kullanıcılar henüz inemeyen bir sürümü hiç görmez.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
process.chdir(root);
const upload = process.argv.includes("--yukle");
const folders = ["dist/packages", ...globSync("uygulamalar/*/dist/packages")];
const site = "yayin/site";
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options }).trim();
const repoOf = (url) => new URL(url).pathname.slice(1).split("/").slice(0, 2).join("/");

run("node", ["betikler/liste.mjs", site, ...folders]);
const { apps } = JSON.parse(JSON.parse(await readFile(path.join(site, "apps.json"), "utf8")).list);

// İnternet bir an kesilirse yeniden dener; 404 bir cevaptır, hata değil
const patiently = async (what) => {
  for (let i = 0; ; i++)
    try {
      return await what();
    } catch (error) {
      if (i === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
};
const reachable = (file) =>
  patiently(async () => {
    const response = await fetch(file.url, { method: "HEAD" });
    return response.ok && Number(response.headers.get("content-length")) === file.size;
  });
const sameAfterDownload = (file) =>
  patiently(async () => {
    const response = await fetch(file.url);
    if (!response.ok) return false;
    const sum = createHash("sha256");
    for await (const chunk of response.body) sum.update(chunk);
    return sum.digest("hex") === file.sha256;
  });
/** GitHub'ın kendi hesapladığı özet; sürüm yoksa undefined. */
const published = (repo, tag, name) =>
  patiently(async () => {
    const releases = run("gh", ["api", "--paginate", `repos/${repo}/releases`, "--jq", ".[] | @json"]).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const release = releases.find((one) => one.tag_name === tag);
    return release && { digest: release.assets.find((asset) => asset.name === name)?.digest, draft: release.draft };
  });

for (const app of apps)
  for (const file of Object.values(app.builds).flatMap((build) => build.files)) {
    const repo = repoOf(app.source);
    const tag = `${file.package}-${file.version}`;
    const name = path.basename(new URL(file.url).pathname);
    const there = await published(repo, tag, name);
    if (there) {
      if (there.draft) throw new Error(`${tag} yarım kalmış: GitHub'daki taslağı silip yeniden dene.`);
      // Yayınlanan bir sürüm değişmez: değişiklik yeni bir sürüm numarası ister
      if (there.digest !== `sha256:${file.sha256}`) throw new Error(`${tag} internette var ama içeriği farklı. Sürüm numarasını artır.`);
      if (!(await reachable(file))) throw new Error(`${tag} yayında ama indirilemiyor: ${file.url}`);
      console.log(`Zaten yayında: ${tag}`);
      continue;
    }
    console.log(`${upload ? "Yükleniyor" : "Yüklenecek"}: ${tag} (${Math.round(file.size / 1e6)} MB) -> ${repo}`);
    if (!upload) continue;
    const isMain = file.package === app.id;
    const notes = isMain ? [...app.notes.en, "", ...app.notes.tr].map((line) => line && `- ${line}`).join("\n") : `Files for ${app.name}. Installed together with it.`;
    const folder = folders.find((one) => existsSync(path.join(one, name)));
    run("gh", ["release", "create", tag, path.join(folder, name), "--repo", repo, "--title", `${isMain ? app.name : file.package} ${file.version}`, "--notes", notes, `--latest=${isMain}`]);
    // Yeni yüklenen dosya internette birkaç saniye sonra görünür
    for (let i = 0; i < 12 && !(await reachable(file)); i++) await new Promise((resolve) => setTimeout(resolve, 5000));
    if (!(await sameAfterDownload(file))) throw new Error(`Yüklendi ama internetteki dosya farklı: ${file.url}`);
  }

if (upload) {
  const repo = repoOf(apps.find((app) => app.self).source);
  const work = await mkdtemp(path.join(os.tmpdir(), "maslyon-liste-"));
  const git = (...args) => run("git", ["-C", work, ...args]);
  git("init", "-q", "-b", "liste");
  for (const key of ["user.name", "user.email"]) git("config", key, run("git", ["config", key]));
  git("remote", "add", "origin", `https://github.com/${repo}.git`);
  const exists = run("git", ["ls-remote", "--heads", `https://github.com/${repo}.git`, "liste"]);
  if (exists) git("pull", "-q", "origin", "liste");
  await cp(site, work, { recursive: true });
  await writeFile(path.join(work, ".nojekyll"), "");
  git("add", "-A");
  git("commit", "-q", "-m", apps.map((app) => `${app.name} ${app.version}`).join(", "));
  git("push", "-q", "origin", "liste");
  await rm(work, { recursive: true, force: true });
  console.log("Liste yayında. Adresinin yenilenmesi birkaç dakika sürebilir.");
}
