import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

// Exposed only to Focus Browser's own pages (focus://app). Ordinary websites
// load with this preload too (one preload per tab), but receive no API. The
// main process independently checks every IPC sender's origin as well.
const EVENTS = new Set(['state', 'find-result', 'command', 'popup-blocked', 'downloads', 'focus', 'bookmarks']);

if (location.protocol === 'focus:' && location.host === 'app') {
  contextBridge.exposeInMainWorld('focusApi', {
    invoke: (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload),
    on: (event: string, cb: (payload: unknown) => void) => {
      if (!EVENTS.has(event)) throw new Error(`Unknown event ${event}`);
      const listener = (_e: IpcRendererEvent, payload: unknown) => cb(payload);
      ipcRenderer.on(event, listener);
      return () => ipcRenderer.removeListener(event, listener);
    },
  });
}
