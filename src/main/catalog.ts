/** The app list: found, checked and kept for the next time. */
import { createHash, verify } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { compare } from "../shared/version";
import type { Catalog, CatalogApp, Picture } from "../shared/types";

declare const PUBLIC_KEYS: string[];
declare const LIST_ADDRESSES: string[];

/** The first that answers wins. The other one is for when it has moved. */
export const addresses = () => (process.env.MASLYON_LIST ? [process.env.MASLYON_LIST] : LIST_ADDRESSES);

/** The list travels as text next to its signature, so both always match. */
export const readSigned = (text: string, keys: string[] = PUBLIC_KEYS): Catalog => {
  const { list, signature } = JSON.parse(text);
  if (typeof list !== "string" || typeof signature !== "string") throw new Error("Not an app list");
  const bytes = Buffer.from(list);
  const signed = keys.some((key) => verify(null, bytes, key, Buffer.from(signature, "base64")));
  if (!signed) throw new Error("The app list is not signed by Maslyon");
  const catalog: Catalog = JSON.parse(list);
  if (catalog.format !== 1) throw new Error("The app list is too new");
  return catalog;
};

/** Relative addresses belong to the place the list came from. */
const withFullAddresses = (catalog: Catalog, from: string): Catalog => {
  const full = <T extends { url: string }>(item: T): T => {
    const url = new URL(item.url, from);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !local) throw new Error(`Not a safe address: ${url}`);
    return { ...item, url: url.href };
  };
  const app = (a: CatalogApp): CatalogApp => ({
    ...a,
    icon: full(a.icon),
    shots: a.shots && { light: full(a.shots.light), dark: full(a.shots.dark) },
    features: a.features?.map((one) => ({ ...one, light: full(one.light), dark: full(one.dark) })),
    builds: Object.fromEntries(
      Object.entries(a.builds).map(([system, build]) => [system, { ...build, files: build.files.map(full) }]),
    ),
  });
  return { ...catalog, apps: catalog.apps.map(app) };
};

const get = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return Buffer.from(await response.arrayBuffer());
};

export type Kept = { from: string; text: string };

export const openKept = async (file: string): Promise<Catalog | undefined> => {
  try {
    const data = await fs.readFile(file, "utf8");
    const { from, text }: Partial<Kept> = JSON.parse(data);
    // The first list that comes with the package is the signed list as it is
    return withFullAddresses(readSigned(text ?? data), from ?? LIST_ADDRESSES[0]!);
  } catch {
    return undefined;
  }
};

/** An older list than the one we have is refused: it could bring back old holes. */
export const fetchCatalog = async (file: string, known?: Catalog): Promise<Catalog> => {
  let problem: unknown;
  for (const from of addresses()) {
    try {
      const text = (await get(from)).toString("utf8");
      const catalog = withFullAddresses(readSigned(text), from);
      if (known && catalog.published < known.published) throw new Error("The app list is older than ours");
      await writeWhole(file, JSON.stringify({ from, text } satisfies Kept));
      return catalog;
    } catch (error) {
      problem = error;
    }
  }
  throw problem;
};

let written = 0;
export const writeWhole = async (file: string, data: string | Buffer, mode = 0o600) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}-${++written}.new`;
  await fs.writeFile(temporary, data, { mode });
  await fs.rename(temporary, file);
};

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** The name a picture has on disk. Only pictures the signed list vouches for. */
export const pictureName = ({ url, sha256: sum }: Picture) => {
  const type = path.extname(new URL(url, "https://x").pathname).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sum) || ![".svg", ".png", ".webp"].includes(type)) throw new Error("Not a picture");
  return sum + type;
};

export const fetchPicture = async (picture: Picture, folder: string) => {
  const data = await get(picture.url);
  if (sha256(data) !== picture.sha256) throw new Error(`Damaged picture: ${picture.url}`);
  await writeWhole(path.join(folder, pictureName(picture)), data);
};

export const buildKey = (system: string) => `${system}-${process.arch}`;

/** What an app still needs on this computer. */
export const examine = (app: CatalogApp, key: string, versions: Record<string, string>) => {
  const { files } = app.builds[key]!;
  const main = files.find((file) => file.package === app.id) ?? files[0]!;
  const needed = files.filter((file) => {
    const installed = versions[file.package];
    return !installed || compare(file.version, installed) > 0;
  });
  const installed = versions[main.package];
  return { main, needed, installed, update: !!installed && needed.length > 0 };
};
