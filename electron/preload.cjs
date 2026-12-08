// The only link between the page and Electron (main.js): four named messages, no Node.js in the
// page. CommonJS because sandboxed preload scripts cannot be ES modules.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('touchwallApp', {
	heartbeat: () => ipcRenderer.send('watchdog:heartbeat'),
	ready: () => ipcRenderer.send('watchdog:ready'),
	restart: (reason) => ipcRenderer.send('watchdog:restart', reason),
	log: (level, message) => ipcRenderer.send('watchdog:log', level, message),
});
