// Shared by the tests: a key, a signed list and a server that can misbehave.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const { privateKey, publicKey } = generateKeyPairSync("ed25519");
export const publicPem = publicKey.export({ type: "spki", format: "pem" });
export const sum = (data) => createHash("sha256").update(data).digest("hex");
export const signed = (catalog, key = privateKey) => {
  const list = JSON.stringify(catalog);
  return JSON.stringify({ list, signature: sign(null, Buffer.from(list), key).toString("base64") });
};
export const temporary = async (t) => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "maslyon-test-"));
  t?.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return folder;
};
export const bytes = (size) => randomBytes(size);

/** files: path to data. behaviour: cutAfter (once), slow (bytes a tick), noRange, down */
export const serve = async (files, behaviour = {}) => {
  const requests = [];
  const server = http.createServer(async (request, response) => {
    requests.push([request.url, request.headers.range]);
    if (behaviour.down) return request.socket.destroy();
    const data = files[request.url];
    if (data === undefined) return response.writeHead(404).end();
    const whole = Buffer.from(data);
    const from = behaviour.noRange ? 0 : Number(request.headers.range?.match(/bytes=(\d+)-/)?.[1] ?? 0);
    response.writeHead(from ? 206 : 200, { "content-length": whole.length - from });
    let rest = whole.subarray(from);
    if (behaviour.cutAfter && request.url.endsWith(".deb")) {
      const cut = behaviour.cutAfter;
      behaviour.cutAfter = 0;
      response.write(rest.subarray(0, cut), () => setTimeout(() => request.socket.destroy(), 50));
      return;
    }
    if (!behaviour.slow || !request.url.endsWith(".deb")) return response.end(rest);
    while (rest.length && !response.destroyed) {
      response.write(rest.subarray(0, behaviour.slow));
      rest = rest.subarray(behaviour.slow);
      await new Promise((next) => setTimeout(next, 30));
    }
    response.end();
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, behaviour, close: () => (server.closeAllConnections(), server.close()) };
};
