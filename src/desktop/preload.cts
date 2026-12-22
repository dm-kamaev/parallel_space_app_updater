const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

const updater: UpdaterApi = {
  listPackages: () => ipcRenderer.invoke('registry:list'),
  savePackage: (name, entry) => ipcRenderer.invoke('registry:save', { name, entry }),
  removePackage: name => ipcRenderer.invoke('registry:remove', name),
  pickApk: () => ipcRenderer.invoke('pick-apk'),
  run: options => ipcRenderer.invoke('run-update', options),
  deviceInfo: () => ipcRenderer.invoke('device-info'),
  listUsers: () => ipcRenderer.invoke('users:list'),
  lang: current => ipcRenderer.invoke('lang', current),
  onLog: callback => ipcRenderer.on('log', (_event, line) => callback(line)),
  onExit: callback => ipcRenderer.on('exit', (_event, code) => callback(code)),
};

contextBridge.exposeInMainWorld('updater', updater);
