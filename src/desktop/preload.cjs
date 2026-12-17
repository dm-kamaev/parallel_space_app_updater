const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("updater", {
  listPackages: () => ipcRenderer.invoke("registry:list"),
  pickApk: () => ipcRenderer.invoke("pick-apk"),
  run: options => ipcRenderer.invoke("run-update", options),
  onLog: callback => ipcRenderer.on("log", (_event, line) => callback(line)),
  onExit: callback => ipcRenderer.on("exit", (_event, code) => callback(code)),
});
