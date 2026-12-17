const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("updater", {
  listPackages: () => ipcRenderer.invoke("registry:list"),
  savePackage: (name, entry) => ipcRenderer.invoke("registry:save", { name, entry }),
  removePackage: name => ipcRenderer.invoke("registry:remove", name),
  pickApk: () => ipcRenderer.invoke("pick-apk"),
  run: options => ipcRenderer.invoke("run-update", options),
  onLog: callback => ipcRenderer.on("log", (_event, line) => callback(line)),
  onExit: callback => ipcRenderer.on("exit", (_event, code) => callback(code)),
});
