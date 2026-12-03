// The one thing the page can ask the program for: open the folder or video that was dropped on the window.
// (A web page can't see where a dropped file lives; this hands its path to the main process, which checks it.)
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("frameNotesApp", {
  openDropped: (file) => ipcRenderer.invoke("open-path", webUtils.getPathForFile(file)),
});
