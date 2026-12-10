const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('googleOsDesktop', {
  isElectron: true,
  openMeetEmbedded: (url, bounds) => ipcRenderer.invoke('meet:open', { url, bounds }),
  updateMeetBounds: (bounds) => ipcRenderer.send('meet:resize', bounds),
  closeMeetEmbedded: () => ipcRenderer.invoke('meet:close'),
  onMeetClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('meet:closed', listener);
    return () => ipcRenderer.removeListener('meet:closed', listener);
  },
});
