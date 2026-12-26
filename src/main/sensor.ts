/**
 * The only place that talks to the SmartSpectra SDK.
 *
 * It asks the SDK for four things and nothing else: face landmarks, the blink flag, the
 * talking flag and the chest breathing waveform. Pulse, breathing rate and HRV are never
 * requested, and SDK telemetry is switched off.
 *
 * While the chest waveform is requested, the SDK reports no face landmarks unless the chest
 * is in the picture too. Yawns matter more than breathing here, so each session starts by
 * asking for both, and if the chest keeps the landmarks away it starts again asking for the
 * face alone. `state.breath` says which of the two is running.
 *
 * The camera is opened by the SDK itself in this process. No frame is written anywhere;
 * a small preview is passed to a window only while that window asks for it.
 */
import { EventEmitter } from 'node:events';
import { faceFeatures, LANDMARK_COUNT, type FaceFeatures } from '../core/landmarks';
import type { Hint, PreviewFrame, SensorState, Trouble } from '../shared/types';

export type Source = { kind: 'camera' } | { kind: 'clip'; path: string };

export interface SensorEvents {
  /** One face frame (null: no usable face), with its time on the stream's clock in ms. */
  face: [features: FaceFeatures | null, t: number];
  /** The SDK's blink and talking flags changed. */
  flags: [flags: { blinking: boolean; talking: boolean }];
  breath: [t: number, value: number];
  state: [state: SensorState];
  preview: [frame: PreviewFrame];
  /** A clip finished playing. */
  ended: [];
}

const NO_FACE_AFTER_MS = 700;
const PREVIEW_EVERY_MS = 70;
const PREVIEW_WIDTH = 480;
/** No chest sample for this long: breathing is not being measured right now. */
const BREATH_STALE_MS = 2500;
const RETRY_MS = [4000, 15_000, 60_000];
/** Chest out of the picture for this long in all: stop asking for breathing this session. */
const CHEST_GIVE_UP_MS = 4000;
const HINT_CHEST = 7;

// Numeric codes from the SDK (stable across versions, see its API reference).
const STATUS_IDLE = 1;
const STATUS_RUNNING = 3;
const STATUS_ERROR = 5;
const METRIC = { CHEST_BREATHING: 0, FACE_LANDMARKS: 11, BLINKING: 12, TALKING: 13 };

const HINTS: Record<number, Hint> = {
  0: null,
  1: 'no-face',
  2: 'two-faces',
  3: 'off-centre',
  4: 'too-far',
  5: 'too-dark',
  6: 'too-bright',
  7: 'tuning', // chest not in the picture: shown only for the moment before breathing is dropped
  10: 'tuning',
  11: 'slow',
  12: 'moving',
  13: 'too-close',
  14: 'too-far',
  15: 'too-high', // the face sits too high in the picture: no landmarks are reported
  16: 'too-low', // too low: the same
  17: 'turned',
};

const TROUBLES: Record<number, Trouble> = {
  2: 'bad-key',
  4: 'no-credit',
  5: 'offline',
  6: 'offline',
  7: 'no-camera',
  13: 'bad-key',
};

function toMs(us: unknown): number {
  if (typeof us === 'number') return us / 1000;
  if (typeof us === 'bigint') return Number(us) / 1000;
  if (us && typeof (us as { toNumber?: () => number }).toNumber === 'function') {
    return (us as { toNumber: () => number }).toNumber() / 1000;
  }
  return Number(us) / 1000;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Sdk = any;

export class Sensor extends EventEmitter<SensorEvents> {
  private sdk: Sdk = null;
  private source: Source = { kind: 'camera' };
  private apiKey = '';
  private wanted = false;
  private previewOn = false;
  private previewWidth = PREVIEW_WIDTH;
  private previewEveryMs = PREVIEW_EVERY_MS;
  private lastPreviewAt = 0;
  private lastFaceAt = 0;
  /** The SDK's own clock at the last face frame, so that "no face" can be timed on the same clock. */
  private lastFaceT = 0;
  private watchdog: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retries = 0;
  private stopping: Promise<void> | null = null;
  private current: SensorState = { status: 'off', hint: null, trouble: null, source: 'camera', breath: false };
  private flags = { blinking: false, talking: false };
  /** This session asks the SDK for the chest waveform as well as the face. */
  private withBreath = true;
  private chestBlockedMs = 0;
  private lastHintAt = 0;
  private lastBreathAt = 0;

  get state(): SensorState {
    return this.current;
  }

  get running(): boolean {
    return this.wanted;
  }

  /** No SDK session exists and none is being shut down: the app can be closed safely. */
  get idle(): boolean {
    return this.sdk === null && this.stopping === null;
  }

  static sdkVersion(): string {
    try {
      return String(require('@smartspectra/node-sdk').SmartSpectraSDK.version);
    } catch {
      return 'missing';
    }
  }

  setPreview(on: boolean): void {
    this.previewOn = on;
  }

  /** A larger or smoother preview picture than the default (used when recording the screen). */
  setPreviewQuality(width: number, everyMs: number): void {
    this.previewWidth = Math.max(160, Math.min(1920, Math.round(width)));
    this.previewEveryMs = Math.max(16, Math.round(everyMs));
  }

  private set(patch: Partial<SensorState>): void {
    const next = { ...this.current, ...patch };
    if (
      next.status === this.current.status &&
      next.hint === this.current.hint &&
      next.trouble === this.current.trouble &&
      next.source === this.current.source &&
      next.breath === this.current.breath
    ) {
      return;
    }
    this.current = next;
    this.emit('state', next);
  }

  /** Turn the camera (or a clip) on. Safe to call again with the same arguments. */
  async start(apiKey: string, source: Source = { kind: 'camera' }): Promise<void> {
    const same =
      this.wanted &&
      this.apiKey === apiKey &&
      this.source.kind === source.kind &&
      (source.kind !== 'clip' || (this.source as { path?: string }).path === source.path);
    if (same) return;
    if (this.wanted) await this.stop();
    this.wanted = true;
    this.apiKey = apiKey;
    this.source = source;
    this.retries = 0;
    this.withBreath = true;
    await this.open();
  }

  private async open(switching = false): Promise<void> {
    if (this.stopping) await this.stopping;
    if (!this.wanted || this.sdk) return;
    this.chestBlockedMs = 0;
    this.lastHintAt = 0;
    this.lastBreathAt = 0;
    // Changing what is asked for is not a fresh start: the windows keep saying "getting ready".
    if (switching) this.set({ status: 'cant-see', hint: 'tuning', trouble: null, breath: false });
    else this.set({ status: 'starting', hint: null, trouble: null, source: this.source.kind, breath: false });

    let mod: any;
    let decode: (buf: Uint8Array) => any;
    try {
      mod = require('@smartspectra/node-sdk');
      decode = require('@smartspectra/node-sdk/messages').decodeMetrics;
    } catch (e) {
      console.error('[sensor] the SDK could not be loaded', e);
      this.set({ status: 'error', trouble: 'sdk-missing' });
      return;
    }

    const sdk = new mod.SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: this.withBreath
        ? [METRIC.FACE_LANDMARKS, METRIC.BLINKING, METRIC.TALKING, METRIC.CHEST_BREATHING]
        : [METRIC.FACE_LANDMARKS, METRIC.BLINKING, METRIC.TALKING],
      enableTelemetry: false,
    });
    this.sdk = sdk;
    // This session has shown signs of life: only then does "idle" mean that a clip has finished.
    let ran = false;

    sdk.on('processingStatus', (status: number) => {
      if (sdk !== this.sdk) return;
      if (status === STATUS_RUNNING) {
        ran = true;
        this.retries = 0;
        this.lastFaceAt = Date.now();
        if (this.current.status === 'starting') this.set({ status: 'cant-see', hint: 'tuning', trouble: null });
      } else if (status === STATUS_IDLE && this.source.kind === 'clip' && ran) {
        this.emit('ended');
      } else if (status === STATUS_ERROR) {
        this.fail(this.current.trouble ?? 'failed', true);
      }
    });

    sdk.on('validationStatus', (code: number) => {
      if (sdk !== this.sdk) return;
      const now = Date.now();
      const dt = this.lastHintAt ? Math.min(500, now - this.lastHintAt) : 0;
      this.lastHintAt = now;
      if (this.withBreath) {
        // Time with the chest out of the picture adds up; time in the picture pays it back slowly.
        if (code === HINT_CHEST) this.chestBlockedMs += dt;
        else if (code === 0) this.chestBlockedMs = Math.max(0, this.chestBlockedMs - dt * 0.1);
        if (this.chestBlockedMs >= CHEST_GIVE_UP_MS) {
          console.error('[sensor] the chest is not in the picture: carrying on with the face alone');
          this.withBreath = false;
          void this.close().then(() => {
            if (this.wanted) void this.open(true);
          });
          return;
        }
      }
      const hint = HINTS[code] ?? null;
      // The SDK stays in "starting" until the framing is right, but a hint means the camera
      // is on and it is looking: say what it needs rather than "getting ready" for ever.
      ran = true;
      if (this.current.status === 'starting') {
        this.lastFaceAt = Date.now();
        this.set({ status: 'cant-see', hint: hint ?? 'tuning', trouble: null });
      } else if (this.current.status === 'watching' || this.current.status === 'cant-see') {
        this.set({ hint });
      }
    });

    sdk.on('error', (code: number, message: string, retryable: boolean) => {
      if (sdk !== this.sdk) return;
      console.error(`[sensor] SDK error ${code}: ${message} (retryable: ${retryable})`);
      this.fail(TROUBLES[code] ?? 'failed', retryable);
    });

    sdk.on('metrics', (buf: Buffer) => {
      if (sdk !== this.sdk) return;
      let m: any;
      try {
        m = decode(buf);
      } catch {
        return;
      }
      // The SDK's own blink and talking flags: the latest value of each.
      const blink = m.face?.blinking?.at(-1);
      const talk = m.face?.talking?.at(-1);
      if (blink || talk) {
        const next = {
          blinking: blink ? !!blink.detected : this.flags.blinking,
          talking: talk ? !!talk.detected : this.flags.talking,
        };
        if (next.blinking !== this.flags.blinking || next.talking !== this.flags.talking) {
          this.flags = next;
          this.emit('flags', next);
        }
      }
      for (const lm of m.face?.landmarks ?? []) {
        const pts = lm.value as { x: number; y: number }[] | undefined;
        const t = toMs(lm.timestamp);
        if (!pts || pts.length < LANDMARK_COUNT) {
          this.emit('face', null, t);
          continue;
        }
        const flat = new Float32Array(LANDMARK_COUNT * 2);
        for (let i = 0; i < LANDMARK_COUNT; i++) {
          flat[i * 2] = pts[i]!.x;
          flat[i * 2 + 1] = pts[i]!.y;
        }
        const f = faceFeatures(flat, t);
        if (f) {
          this.lastFaceAt = Date.now();
          this.lastFaceT = t;
          if (this.current.status !== 'watching') this.set({ status: 'watching', trouble: null });
        }
        this.emit('face', f, t);
      }
      for (const s of m.breathing?.upperTrace ?? []) {
        this.lastBreathAt = Date.now();
        if (!this.current.breath) this.set({ breath: true });
        this.emit('breath', toMs(s.timestamp), Number(s.value));
      }
    });

    sdk.on('videoOutput', (buf: Buffer, width: number, height: number, stride: number, format: number) => {
      if (sdk !== this.sdk || !this.previewOn) return;
      const now = Date.now();
      if (now - this.lastPreviewAt < this.previewEveryMs) return;
      this.lastPreviewAt = now;
      const frame = shrink(buf, width, height, stride, format, this.previewWidth);
      if (frame) this.emit('preview', frame);
    });

    try {
      if (this.source.kind === 'clip') {
        // Played at its own pace so the windows react as they would to a camera.
        sdk.useFile(this.source.path, { interframeDelayMs: 33 });
      } else {
        sdk.useCamera(mod.CameraSelection.default);
      }
      sdk.start();
    } catch (e: any) {
      console.error('[sensor] could not start', e?.code, e?.message);
      this.fail(TROUBLES[e?.code as number] ?? 'failed', e?.retryable !== false);
      return;
    }

    this.watchdog = setInterval(() => {
      const gone = Date.now() - this.lastFaceAt;
      if (this.current.status === 'watching' && gone > NO_FACE_AFTER_MS) {
        this.set({ status: 'cant-see', hint: this.current.hint ?? 'no-face' });
      }
      // While there is no face, say so four times a second, timed on the SDK's clock: the
      // detector decides when a gap is too long, and the night's "could not see you" adds up.
      if (this.current.status === 'cant-see') this.emit('face', null, this.lastFaceT + gone);
      if (this.current.breath && Date.now() - this.lastBreathAt > BREATH_STALE_MS) this.set({ breath: false });
    }, 250);
  }

  private fail(trouble: Trouble, retryable: boolean): void {
    void this.close().then(() => {
      if (!this.wanted) return;
      this.set({ status: 'error', hint: null, trouble, breath: false });
      // A wrong key or an empty balance will not fix itself: wait to be started again.
      if (!retryable || trouble === 'bad-key' || trouble === 'no-credit') return;
      const wait = RETRY_MS[Math.min(this.retries, RETRY_MS.length - 1)]!;
      this.retries++;
      this.retryTimer = setTimeout(() => void this.open(), wait);
    });
  }

  private close(): Promise<void> {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const sdk = this.sdk;
    this.sdk = null;
    if (!sdk) return this.stopping ?? Promise.resolve();
    const done = (async () => {
      try {
        await sdk.stopAsync();
      } catch (e) {
        console.error('[sensor] stop', e);
      }
      try {
        await sdk.destroy();
      } catch (e) {
        console.error('[sensor] destroy', e);
      }
    })();
    const tracked: Promise<void> = done.finally(() => {
      if (this.stopping === tracked) this.stopping = null;
    });
    this.stopping = tracked;
    return tracked;
  }

  /** Turn the camera off and release it. */
  async stop(): Promise<void> {
    this.wanted = false;
    await this.close();
    this.set({ status: 'off', hint: null, trouble: null, breath: false });
  }
}

/** Shrinks an SDK frame to a small RGBA picture for the on-screen preview. */
function shrink(buf: Buffer, width: number, height: number, stride: number, format: number, maxWidth: number): PreviewFrame | null {
  // 0 RGB, 1 BGR, 2 RGBA, 3 BGRA. Other layouts are not drawn.
  if (format < 0 || format > 3 || width <= 0 || height <= 0) return null;
  const bpp = format <= 1 ? 3 : 4;
  const swap = format === 1 || format === 3;
  const w = Math.min(maxWidth, width);
  const h = Math.max(1, Math.round((height * w) / width));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / h));
    const row = sy * stride;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor((x * width) / w));
      const i = row + sx * bpp;
      const o = (y * w + x) * 4;
      out[o] = buf[i + (swap ? 2 : 0)]!;
      out[o + 1] = buf[i + 1]!;
      out[o + 2] = buf[i + (swap ? 0 : 2)]!;
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}
