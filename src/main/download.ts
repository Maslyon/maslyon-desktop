/** Downloads straight to disk and goes on where it stopped. */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { PackageFile, Problem } from "../shared/types";

export class DownloadError extends Error {
  constructor(readonly reason: Problem, message: string = reason) {
    super(message);
  }
}

const SILENCE = 30_000;
const TRIES = 4;

export const download = async (
  file: Pick<PackageFile, "url" | "size" | "sha256">,
  target: string,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) => {
  const part = `${target}.part`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  let hash = createHash("sha256");
  let done = 0;
  for await (const chunk of createReadStream(part, { flags: "a+" })) {
    hash.update(chunk);
    done += chunk.length;
    progress(done);
    signal.throwIfAborted();
  }

  for (let tries = 1; done !== file.size; tries++) {
    if (done > file.size) {
      await fs.rm(part, { force: true });
      hash = createHash("sha256");
      done = 0;
    }
    const before = done;
    const quiet = new AbortController();
    let timer = setTimeout(() => quiet.abort(), SILENCE);
    const output = await fs.open(part, "a");
    try {
      const response = await fetch(file.url, {
        headers: done ? { Range: `bytes=${done}-` } : {},
        signal: AbortSignal.any([signal, quiet.signal]),
      });
      if (!response.ok || !response.body) throw new Error(`${response.status} ${file.url}`);
      if (done && response.status !== 206) {
        // Does not know how to go on: from the start
        await output.truncate(0);
        hash = createHash("sha256");
        done = 0;
      }
      for await (const chunk of response.body) {
        clearTimeout(timer);
        timer = setTimeout(() => quiet.abort(), SILENCE);
        await output.appendFile(chunk);
        hash.update(chunk);
        done += chunk.length;
        if (done > file.size) break;
        progress(done);
      }
      if (done !== file.size) throw new Error(`${done} of ${file.size} bytes`);
    } catch (error: any) {
      signal.throwIfAborted();
      if (error.code === "ENOSPC") throw new DownloadError("disk");
      if (done > file.size) {
        await fs.rm(part, { force: true });
        throw new DownloadError("damaged");
      }
      // As long as something arrives, it is worth going on
      if (done > before) tries = 0;
      if (tries >= TRIES) throw new DownloadError("network", String(error.cause ?? error));
      await sleep(tries * 1000, undefined, { signal });
    } finally {
      clearTimeout(timer);
      await output.close();
    }
  }
  if (hash.digest("hex") !== file.sha256) {
    await fs.rm(part, { force: true });
    throw new DownloadError("damaged");
  }
  await fs.rename(part, target);
};
