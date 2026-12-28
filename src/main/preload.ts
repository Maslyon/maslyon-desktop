import { contextBridge, ipcRenderer } from "electron";
import type { Commands, State } from "../shared/types";

const api = {
  run: <C extends keyof Commands>(command: C, ...args: Parameters<Commands[C]>) => ipcRenderer.send("run", command, args),
  onState: (show: (state: State) => void) => {
    ipcRenderer.on("state", (_, state) => show(state));
    ipcRenderer.send("ready");
  },
  onWindow: (show: (state: { focused: boolean; maximized: boolean }) => void) =>
    void ipcRenderer.on("window", (_, state) => show(state)),
  onPage: (show: (page: string) => void) => void ipcRenderer.on("page", (_, page) => show(page)),
  drawsWindowButtons: process.argv.includes("--draws-window-buttons"),
};
export type Api = typeof api;
contextBridge.exposeInMainWorld("maslyon", api);
