// Builds the program into out/. The app list in yayin/ilk (if any) goes along as the first one.
// The tests give another folder and their own public key: derle.mjs <folder> <key file>
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "esbuild";
import { build as vite } from "vite";

const settings = JSON.parse(await readFile("yayin.json", "utf8"));
const [folder = "out", testKey] = process.argv.slice(2);
const keys = testKey ? [await readFile(testKey, "utf8")] : settings.publicKeys;
await rm(folder, { recursive: true, force: true });
const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  external: ["electron"],
  define: {
    LIST_ADDRESSES: JSON.stringify(settings.addresses),
    PUBLIC_KEYS: JSON.stringify(keys),
  },
};
await Promise.all([
  build({ ...common, entryPoints: ["src/main/main.ts", "src/main/check.ts"], outdir: folder, format: "esm" }),
  build({ ...common, entryPoints: ["src/main/preload.ts"], outfile: `${folder}/preload.cjs`, format: "cjs" }),
  vite({
    root: "src/renderer",
    base: "./",
    configFile: false,
    logLevel: "warn",
    plugins: [react()],
    build: { outDir: path.resolve(folder, "ui"), emptyOutDir: true, assetsInlineLimit: 0, modulePreload: false },
  }),
]);
await mkdir(`${folder}/list`, { recursive: true });
if (!testKey) await cp("yayin/ilk", `${folder}/list`, { recursive: true }).catch((error) => {
  if (error.code !== "ENOENT") throw error;
});
