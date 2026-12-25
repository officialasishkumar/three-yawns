/** How a window reaches the main process, plus the hooks the screens use. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppState, Bridge, Cue, Live } from '../../shared/types';
import { stageBridge } from './stage';

declare global {
  interface Window {
    threeYawns?: Bridge;
  }
}

function connect(): Bridge {
  if (window.threeYawns) return window.threeYawns;
  // Opened in a plain browser while developing: a stand-in that shows chosen states so the
  // screens can be designed and photographed. It is left out of production builds.
  if (process.env.NODE_ENV !== 'production') return stageBridge();
  throw new Error('Three Yawns windows only run inside the app.');
}

export const api: Bridge = connect();

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let alive = true;
    void api.getState().then((s) => alive && setState(s));
    const off = api.onState(setState);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return state;
}

const QUIET: Live = { open: 0, breath: 0, eyes: 1, seen: false, following: false };

/** The latest values from the camera, in a ref so that they do not re-render anything. */
export function useLive(): { current: Live } {
  const ref = useRef<Live>({ ...QUIET });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = api.onLive((l) => {
      ref.current = l;
      // If the camera stops, the moon settles back instead of freezing mid-yawn.
      clearTimeout(timer);
      timer = setTimeout(() => (ref.current = { ...QUIET }), 600);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, []);
  return ref;
}

export function useCue(fn: (c: Cue) => void): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => api.onCue((c) => latest.current(c)), []);
}

/** "23:00" → "11:00 pm" in the reader's own clock style. */
export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
}

export function clockHm(hm: string): string {
  const [h, m] = hm.split(':').map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return clock(d.getTime());
}
