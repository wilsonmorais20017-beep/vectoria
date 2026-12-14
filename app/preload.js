const { contextBridge, ipcRenderer } = require("electron");
const chamar = (modo, bytes) => ipcRenderer.invoke("ia", modo, bytes);
contextBridge.exposeInMainWorld("ia", {
  ampliar: b => chamar("ampliar", b),
  fundo: b => chamar("fundo", b),
  redesenhar: b => chamar("redesenhar", b),
  cancelar: () => ipcRenderer.invoke("cancelar"),
});
