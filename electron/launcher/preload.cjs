// The launcher page's only link to the launcher (electron/launcher.js): four requests and one event,
// no Node.js in the page. The main process checks the sender and every argument again.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
	state: () => ipcRenderer.invoke('launcher:state'),
	start: (id) => ipcRenderer.invoke('launcher:start', String(id)),
	stop: () => ipcRenderer.invoke('launcher:stop'),
	folder: (id) => ipcRenderer.invoke('launcher:folder', String(id)),
	onState: (fn) => {
		ipcRenderer.on('launcher:state', (_e, state) => fn(state));
	},
});
