const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("nwgrabio", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (partial) => ipcRenderer.invoke("settings:set", partial),
  chooseFolder: () => ipcRenderer.invoke("dialog:chooseFolder"),
  openFolder: (filePath) => ipcRenderer.invoke("shell:openFolder", filePath),
  openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url),
  getVersion: () => ipcRenderer.invoke("app:getVersion"),
  notify: (title, body) => ipcRenderer.invoke("app:notify", { title, body }),

  fetchInfo: (url) => ipcRenderer.invoke("ytdlp:fetchInfo", url),
  download: (payload) => ipcRenderer.invoke("ytdlp:download", payload),
  cancelDownload: () => ipcRenderer.invoke("ytdlp:cancel"),
  onProgress: (callback) => ipcRenderer.on("ytdlp:progress", (event, data) => callback(data)),
  onStatus: (callback) => ipcRenderer.on("ytdlp:status", (event, text) => callback(text)),

  // Local file converter
  chooseMediaFiles: () => ipcRenderer.invoke("dialog:chooseMediaFiles"),
  chooseConvertFolder: () => ipcRenderer.invoke("dialog:chooseConvertFolder"),
  probeFiles: (paths) => ipcRenderer.invoke("convert:probe", paths),
  convert: (payload) => ipcRenderer.invoke("convert:run", payload),
  cancelConvert: () => ipcRenderer.invoke("convert:cancel"),
  onConvertProgress: (callback) => ipcRenderer.on("convert:progress", (event, data) => callback(data)),
  // Drag & drop: File.path no longer exists in modern Electron, so the real
  // path has to be resolved here in the preload.
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch (e) {
      return "";
    }
  },

  checkForUpdates: () => ipcRenderer.invoke("update:check"),
});
