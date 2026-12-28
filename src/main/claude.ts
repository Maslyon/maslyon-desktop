/**
 * Connects apps to Claude: one entry under "mcpServers" in the settings of
 * Claude Desktop and Claude Code. Nothing else in those files is touched.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { writeWhole } from "./catalog";

export type Server = { name: string; command: string };

type File = { file: string; text: string; data: any; mode: number };

/** Undefined when there is no file yet. Throws when it is not one we understand. */
const read = async (config: string): Promise<File | undefined> => {
  let file = config;
  try {
    file = await fs.realpath(config);
  } catch (error: any) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
  const [text, { mode }] = await Promise.all([fs.readFile(file, "utf8"), fs.stat(file)]);
  const data = text.trim() ? JSON.parse(text) : {};
  const isObject = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject(data) || (data.mcpServers !== undefined && !isObject(data.mcpServers)))
    throw new Error(`Not a settings file: ${file}`);
  return { file, text, data, mode: mode & 0o777 };
};

export const isConnected = async (config: string, server: Server) =>
  (await read(config))?.data.mcpServers?.[server.name]?.command === server.command;

const backUp = async ({ text }: File, config: string, folder: string) => {
  const name = path.basename(config).replace(/^\./, "");
  const time = new Date().toISOString().replace(/[:.]/g, "-");
  await writeWhole(path.join(folder, `${name}.${time}`), text);
  const old = (await fs.readdir(folder)).filter((entry) => entry.startsWith(`${name}.`)).sort().slice(0, -10);
  await Promise.all(old.map((entry) => fs.rm(path.join(folder, entry))));
};

/** Returns whether the file had to change. */
export const writeEntry = async (config: string, server: Server, on: boolean, backups: string): Promise<boolean> => {
  for (let tries = 0; tries < 5; tries++) {
    const found = await read(config);
    const data = found?.data ?? {};
    const entry = data.mcpServers?.[server.name];
    if (on ? entry?.command === server.command : !entry) return false;
    if (on) data.mcpServers = { ...data.mcpServers, [server.name]: { type: "stdio", args: [], ...entry, command: server.command } };
    else delete data.mcpServers[server.name];
    if (found) await backUp(found, config, backups);
    // Claude writes here too: start again if it did so in the meantime
    if ((await read(config))?.text !== found?.text) continue;
    const indent = found?.text.match(/^\{\r?\n([ \t]+)/)?.[1] ?? 2;
    const end = found?.text.endsWith("\n") ? "\n" : "";
    await writeWhole(found?.file ?? config, JSON.stringify(data, null, indent) + end, found?.mode ?? 0o600);
    return true;
  }
  throw new Error(`Keeps changing: ${config}`);
};

/** Starts the app's MCP server once and asks for its tools. */
export const tryServer = ({ command }: Server, timeout = 20_000) =>
  new Promise<number>((resolve, reject) => {
    const child = spawn(command, [], { stdio: ["pipe", "pipe", "ignore"] });
    const finish = (result: number | Error) => {
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      typeof result === "number" ? resolve(result) : reject(result);
    };
    const timer = setTimeout(() => finish(new Error("No answer")), timeout);
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    child.on("error", finish);
    child.on("exit", (code) => finish(new Error(`Stopped with ${code}`)));
    child.stdin.on("error", () => {});
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message: any;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.error) finish(new Error(message.error.message));
      else if (message.id === 1) {
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/list" });
      } else if (message.id === 2) {
        const tools = message.result?.tools?.length ?? 0;
        finish(tools || new Error("No tools"));
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "maslyon-desktop", version: "1" } },
    });
  });
