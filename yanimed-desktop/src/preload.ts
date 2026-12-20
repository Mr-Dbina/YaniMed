import { contextBridge, ipcRenderer } from 'electron';

// Exposed only to the local setup page; the main process also checks the sender URL.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('yanimed', {
    status: () => ipcRenderer.invoke('setup:status'),
    importFile: (kind: 'api' | 'web') => ipcRenderer.invoke('setup:import', kind),
    setManual: (kind: 'api' | 'web', values: Record<string, string>) => ipcRenderer.invoke('setup:manual', kind, values),
    save: () => ipcRenderer.invoke('setup:save'),
  });
}
