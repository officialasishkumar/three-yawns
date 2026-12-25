/** The small, fixed set of things a window may ask the main process for. */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CHANNEL, type Action, type AppState, type Bridge, type Cue, type Live, type PreviewFrame } from '../shared/types';

function listen<T>(channel: string, fn: (value: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, value: T) => fn(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const bridge: Bridge = {
  getState: () => ipcRenderer.invoke(CHANNEL.getState) as Promise<AppState>,
  act: (action: Action) => ipcRenderer.invoke(CHANNEL.action, action) as Promise<void>,
  onState: (fn) => listen<AppState>(CHANNEL.state, fn),
  onLive: (fn) => listen<Live>(CHANNEL.live, fn),
  onPreview: (fn) => listen<PreviewFrame>(CHANNEL.preview, fn),
  onCue: (fn) => listen<Cue>(CHANNEL.cue, fn),
  onRoute: (fn) => listen<string>(CHANNEL.route, fn),
};

contextBridge.exposeInMainWorld('threeYawns', bridge);
