import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopAPI, LayoutMode, ReadingPatch } from '../../../contracts/domain';
import type {
  OriginalPageState,
  OriginalPageAction,
  PageBounds,
} from '../../../contracts/original-page';

const api: DesktopAPI = Object.freeze({
  originalPage: Object.freeze({
    open: (id: string, url: string, bounds: PageBounds) =>
      ipcRenderer.invoke('veyleaf:original-open', id, url, bounds),
    resize: (id: string, bounds: PageBounds) =>
      ipcRenderer.invoke('veyleaf:original-resize', id, bounds),
    action: (id: string, action: OriginalPageAction) =>
      ipcRenderer.invoke('veyleaf:original-action', id, action),
    close: (id: string) => ipcRenderer.invoke('veyleaf:original-close', id),
    onState: (callback: (state: OriginalPageState) => void) => {
      const listener = (_event: unknown, state: OriginalPageState) => callback(state);
      ipcRenderer.on('veyleaf:original-state', listener);
      return () => {
        ipcRenderer.removeListener('veyleaf:original-state', listener);
      };
    },
  }),
  snapshot: () => ipcRenderer.invoke('veyleaf:snapshot'),
  getLayout: () => ipcRenderer.invoke('veyleaf:get-layout'),
  setLayout: (layout: LayoutMode) => ipcRenderer.invoke('veyleaf:set-layout', layout),
  article: (id: string) => ipcRenderer.invoke('veyleaf:article', id),
  image: (id: string, imageId: string, cacheOnly: boolean) =>
    ipcRenderer.invoke('veyleaf:image', id, imageId, cacheOnly),
  refresh: () => ipcRenderer.invoke('veyleaf:refresh'),
  updateReading: (id: string, patch: ReadingPatch) =>
    ipcRenderer.invoke('veyleaf:reading', id, patch),
  search: (query: string) => ipcRenderer.invoke('veyleaf:search', query),
  openExternal: (url: string) => ipcRenderer.invoke('veyleaf:external', url),
  onCloseRequested: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('veyleaf:close-requested', listener);
    return () => {
      ipcRenderer.removeListener('veyleaf:close-requested', listener);
    };
  },
  finishClose: () => ipcRenderer.invoke('veyleaf:finish-close'),
});
contextBridge.exposeInMainWorld('veyleaf', api);
