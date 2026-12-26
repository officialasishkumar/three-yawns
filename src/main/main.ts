/**
 * Three Yawns: main process.
 *
 * One controller decides, every few seconds and after every event, whether the camera
 * should be on. It is on only (a) inside the evening window the person chose, until the
 * list is done, and (b) during the yawn test they start by hand. Whenever it is on, the
 * moon is on screen.
 */
import { app, ipcMain, Menu, nativeImage, powerMonitor, screen, session, shell, systemPreferences, Tray } from 'electron';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// In a packaged build the SDK's native library sits beside the app, not inside the archive.
// This has to be set before the SDK is first required (see sensor.ts).
if (app.isPackaged) {
  const lib = { darwin: 'libsmartspectra_capi.dylib', win32: 'smartspectra_capi.dll', linux: 'libsmartspectra_capi.so' }[
    process.platform as 'darwin' | 'win32' | 'linux'
  ];
  if (lib) process.env.SMARTSPECTRA_CAPI_PATH = join(process.resourcesPath, 'smartspectra', lib);
}

import { Evening } from '../core/evening';
import { currentSpan, nextSpan, windowMinutes, type WindowSpan } from '../core/window';
import { personalise, YawnDetector, type DetectorEvent } from '../core/yawn-detector';
import type { FaceFeatures } from '../core/landmarks';
import {
  CHANNEL,
  type Action,
  type AppState,
  type Cue,
  type Live,
  type Night,
  type Settings,
  TALK_MS,
  type Tonight,
  type YawnTest,
} from '../shared/types';
import { Sensor, type Source } from './sensor';
import { Store } from './store';
import { Windows } from './windows';

const DEV = !app.isPackaged;
const TEST_YAWNS = 3;
const LIVE_EVERY_MS = 33;

/**
 * Developing only: with THREE_YAWNS_LOG=<file>, every decision the detector makes and every
 * change in what the camera can see is appended to that file with its time, one JSON object
 * per line. It holds times, reasons and sizes of mouth openings: no pictures, no landmarks.
 */
/** Developing only: seconds on the off-screen recording's clock, when one is being made. */
let recordClock: (() => number) | null = null;

function devLog(entry: Record<string, unknown>): void {
  const file = DEV ? process.env.THREE_YAWNS_LOG : undefined;
  if (!file) return;
  try {
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...(recordClock ? { rec: Number(recordClock().toFixed(2)) } : {}), ...entry }) + '\n');
  } catch {
    // A log that cannot be written must never get in the way.
  }
}

/** Developing only: a `.env` beside package.json may hold SMARTSPECTRA_API_KEY. */
function loadDevEnv(): void {
  if (!DEV) return;
  const file = join(app.getAppPath(), '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
  }
}

class Controller {
  private readonly store = new Store();
  private readonly sensor = new Sensor();
  private readonly windows = new Windows();
  private detector = new YawnDetector();
  private evening = new Evening();
  private night: Night | null = null;
  private paused = false;
  /** A window started by hand before the usual time. */
  private early: WindowSpan | null = null;
  private goodnight = false;
  private test: YawnTest | null = null;
  private testPeaks: number[] = [];
  private testWidths: number[] = [];
  private testHolds: number[] = [];
  private testStartedAt = 0;
  private testYawnStepAt = 0;
  private testFinishTimer: NodeJS.Timeout | null = null;
  /** Windows (by webContents id) that are showing the camera picture right now. */
  private previewBy = new Set<number>();
  private asleep = false;
  /** macOS refused the camera for this app. */
  private cameraBlocked = false;
  /** What the last decision was: should the camera be on. */
  private cameraWanted = false;
  private quitting = false;
  /** Developing only: counts for the log, reset every few seconds. */
  private stat = { faces: 0, noFace: 0, breath: 0, previews: 0, at: Date.now() };
  private tray: Tray | null = null;
  private lastLiveAt = 0;
  private lastFaceWallAt = 0;
  private flags = { blinking: false, talking: false };
  /** During the read-aloud step: frames seen, and frames the SDK flagged as talking. */
  private talkFrames = 0;
  private talkFlagged = 0;
  private breathMean = 0;
  private breathDev = 0;
  private breathNow = 0;
  private broadcastQueued = false;
  /** Developing only: play a recorded clip through the SDK instead of opening the camera. */
  private readonly clip: string | null = DEV ? (process.env.THREE_YAWNS_CLIP ?? null) : null;

  start(): void {
    const saved = this.store.tonight;
    if (saved) {
      this.night = saved.night;
      this.paused = saved.paused;
      this.evening = new Evening({}, saved.evening);
    }
    this.detector = new YawnDetector(this.store.settings.fit);
    const recorder = this.windows.recorder;
    if (recorder) recordClock = () => recorder.now;
    // Developing only: a sharper, smoother camera picture for recording the screen.
    if (DEV && process.env.THREE_YAWNS_PREVIEW_WIDTH) {
      this.sensor.setPreviewQuality(Number(process.env.THREE_YAWNS_PREVIEW_WIDTH), 40);
    }

    this.sensor.on('state', (state) => {
      devLog({ event: 'sensor', ...state });
      this.broadcast();
    });
    this.sensor.on('face', (f, t) => this.onFace(f, t));
    this.sensor.on('breath', (t, v) => this.onBreath(t, v));
    this.sensor.on('flags', (flags) => (this.flags = flags));
    this.sensor.on('preview', (frame) => {
      this.stat.previews++;
      for (const w of this.windows.all()) {
        if (this.previewBy.has(w.webContents.id)) w.webContents.send(CHANNEL.preview, frame);
      }
    });
    this.sensor.on('ended', () => {
      // A clip ran out: nothing more to see.
      if (this.test) this.endTest(false);
      void this.sensor.stop();
    });

    ipcMain.handle(CHANNEL.getState, () => this.state());
    ipcMain.handle(CHANNEL.action, (e, action: Action) => this.act(action, e.sender.id));

    powerMonitor.on('suspend', () => this.sleep());
    powerMonitor.on('lock-screen', () => this.sleep());
    powerMonitor.on('shutdown', (e?: { preventDefault?: () => void }) => {
      this.sleep();
      // Ask the system to wait the moment it takes to release the camera.
      if (this.quitFromOutside()) e?.preventDefault?.();
    });
    powerMonitor.on('resume', () => this.wake());
    powerMonitor.on('unlock-screen', () => this.wake());
    screen.on('display-added', () => this.reconcile());
    screen.on('display-removed', () => this.reconcile());
    screen.on('display-metrics-changed', () => this.reconcile());

    this.makeTray();
    setInterval(() => this.reconcile(), 5000);
    this.reconcile();

    if (!this.store.settings.ready || this.morning()) this.openPanel();
    if (DEV && process.env.THREE_YAWNS_SCRIPT) void this.runScript(process.env.THREE_YAWNS_SCRIPT);
  }

  /**
   * Developing only (never in an installed copy): plays a list of steps against the real
   * app so that its real windows can be checked without a camera, for example
   *
   *   THREE_YAWNS_SNAP=/tmp/snaps THREE_YAWNS_SCRIPT='act:{"type":"start-now"};wait:3000;yawn;snap:one;quit'
   *
   * `yawn` stands in for the detector counting one. Nothing made this way is stored as a
   * real night: the script runs in whatever user-data folder the app was started with, and
   * that should be a throwaway one.
   */
  private async runScript(script: string): Promise<void> {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const dir = process.env.THREE_YAWNS_SNAP ?? '';
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await sleep(2500);
    for (const step of script.split(';').map((x) => x.trim()).filter(Boolean)) {
      const [verb, ...rest] = step.split(':');
      const arg = rest.join(':');
      if (verb === 'wait') await sleep(Number(arg));
      else if (verb === 'until') {
        // until:<phase>[:<timeout ms>] waits for the evening to reach that phase.
        const [phase, limit] = arg.split(':');
        const end = Date.now() + Number(limit ?? 120_000);
        while (this.tonight().phase !== phase && Date.now() < end) await sleep(100);
      }
      else if (verb === 'act') await this.act(JSON.parse(arg) as Action);
      else if (verb === 'yawn') {
        const now = Date.now();
        this.onDetector(
          { kind: 'yawn', t: now, startT: now - 1500, peakGape: 0.5, holdMs: 1500, width: 0.55, votes: { eyes: 'yes', breath: 'unknown' }, eyeRatio: 0.7, breathRatio: null },
          now,
        );
      } else if (verb === 'snap' && dir) {
        mkdirSync(dir, { recursive: true });
        const named: [string, Electron.BrowserWindow | null][] = [
          ['panel', this.windows.panel],
          ['moon', this.windows.moon],
          ['sees', this.windows.sees],
          ...[...this.windows.overlays.values()].map((w, i): [string, Electron.BrowserWindow] => [`overlay${i}`, w]),
        ];
        for (const [name, win] of named) {
          if (!win || win.isDestroyed()) continue;
          const image = await win.webContents.capturePage();
          writeFileSync(join(dir, `${arg}-${name}.png`), image.toPNG());
        }
        const t = this.tonight();
        console.log(`[script] ${arg}: phase ${t.phase}, stage ${t.stage}, sensor ${this.sensor.state.status}/${this.sensor.state.trouble}, windows ${named.filter(([, w]) => w && !w.isDestroyed()).map(([n]) => n).join(',')}`);
      } else if (verb === 'sleep') this.sleep();
      else if (verb === 'wake') this.wake();
      else if (verb === 'quit') this.quit();
    }
  }

  // ----- what is true right now ------------------------------------------------------------

  private span(now = Date.now()): WindowSpan | null {
    if (this.early && now < this.early.end) return this.early;
    this.early = null;
    return currentSpan(now, this.store.settings.window);
  }

  private morning(): Night | null {
    return this.store.nights.find((n) => !n.seen && n.endedAt !== null && n.yawns.length > 0) ?? null;
  }

  private tonight(now = Date.now()): Tonight {
    const span = this.span(now);
    const next = span ? null : nextSpan(now, this.store.settings.window);
    const snap = this.evening.snapshot(now);
    return {
      ...snap,
      span: span ? { start: span.start, end: span.end, nightId: span.nightId } : null,
      next: next ? { start: next.start, end: next.end } : null,
      paused: this.paused,
      early: span !== null && span === this.early,
      goodnight: this.goodnight,
      ticked: this.night?.ticked ?? [],
      lastYawnAt: snap.yawns.length ? snap.yawns[snap.yawns.length - 1]! : null,
    };
  }

  private state(): AppState {
    const sensor = this.cameraBlocked
      ? { ...this.sensor.state, status: 'error' as const, trouble: 'camera-denied' as const }
      : this.sensor.state;
    return {
      settings: this.store.settings,
      hasKey: this.store.getKey() !== null,
      sensor,
      tonight: this.tonight(),
      test: this.test,
      lastCheck: this.store.lastCheck,
      nights: this.store.nights.slice(0, 60),
      morning: this.morning(),
      seesOpen: !!this.windows.sees && !this.windows.sees.isDestroyed(),
      moon: this.windows.moonBounds(this.store.settings.moonAt),
      platform: process.platform as AppState['platform'],
      version: app.getVersion(),
      sdkVersion: Sensor.sdkVersion(),
    };
  }

  private broadcast(): void {
    if (this.broadcastQueued) return;
    this.broadcastQueued = true;
    setImmediate(() => {
      this.broadcastQueued = false;
      const s = this.state();
      for (const w of this.windows.all()) w.webContents.send(CHANNEL.state, s);
      this.refreshTray();
    });
  }

  private cue(c: Cue): void {
    for (const w of this.windows.all()) w.webContents.send(CHANNEL.cue, c);
  }

  // ----- deciding whether the camera is on -------------------------------------------------

  /** Developing only: how many frames arrived and how busy the app is, for THREE_YAWNS_LOG. */
  private logStats(now: number): void {
    const seconds = (now - this.stat.at) / 1000;
    if (seconds < 4 || !this.sensor.running) {
      if (!this.sensor.running) this.stat = { faces: 0, noFace: 0, breath: 0, previews: 0, at: now };
      return;
    }
    const metrics = app.getAppMetrics();
    const per = (n: number) => Number((n / seconds).toFixed(1));
    devLog({
      event: 'stats',
      facesPerSec: per(this.stat.faces),
      noFacePerSec: per(this.stat.noFace),
      breathPerSec: per(this.stat.breath),
      previewsPerSec: per(this.stat.previews),
      cpuMain: Math.round(metrics.find((m) => m.type === 'Browser')?.cpu.percentCPUUsage ?? 0),
      cpuAll: Math.round(metrics.reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0)),
      memMb: Math.round(metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024),
      sensor: this.sensor.state.status,
      hint: this.sensor.state.hint,
      breath: this.sensor.state.breath,
    });
    this.stat = { faces: 0, noFace: 0, breath: 0, previews: 0, at: now };
  }

  private reconcile(): void {
    if (this.quitting) return;
    const now = Date.now();
    if (DEV && process.env.THREE_YAWNS_LOG) this.logStats(now);
    const s = this.store.settings;
    const span = this.span(now);

    // A new evening window: file the old night and start a fresh one.
    if (span && s.ready && (!this.night || this.night.id !== span.nightId)) {
      this.closeNight(now);
      this.night = {
        id: span.nightId,
        startedAt: now,
        endedAt: null,
        seenMs: 0,
        unseenMs: 0,
        yawns: [],
        refused: {},
        bedtimeAt: null,
        notYets: 0,
        ticked: s.list.map(() => false),
        doneAt: null,
        lidClosedAt: null,
        seen: false,
      };
      this.evening = new Evening();
      this.paused = false;
      this.goodnight = false;
      this.detector = new YawnDetector(s.fit);
      this.persistNight();
    }
    // The window is over: the night is finished.
    if (!span && this.night && !this.goodnight) this.closeNight(now);

    const phase = this.evening.snapshot(now).phase;
    const key = this.store.getKey();
    const testing = this.test !== null && this.test.step !== 'done';
    const watching = !testing && !this.asleep && s.ready && !!span && !!this.night && !this.paused && phase !== 'done';

    this.cameraWanted = (testing || watching) && !!key;
    if (this.cameraWanted && key) {
      void this.ensureCamera().then((ok) => {
        if (this.cameraBlocked !== !ok) {
          this.cameraBlocked = !ok;
          this.broadcast();
        }
        // The answer can arrive after the evening was stopped: then the camera stays off.
        if (!ok || !this.cameraWanted) return;
        const source: Source = this.clip ? { kind: 'clip', path: this.clip } : { kind: 'camera' };
        void this.sensor.start(key, source);
      });
    } else if (this.sensor.running) {
      void this.sensor.stop();
    }
    // A window that has gone no longer wants a picture.
    const open = new Set(this.windows.all().map((w) => w.webContents.id));
    for (const id of this.previewBy) if (!open.has(id)) this.previewBy.delete(id);
    this.sensor.setPreview(this.previewBy.size > 0 && (testing || watching));

    // The moon is up exactly while the evening camera is (or would be) on.
    if (watching && phase !== 'bedtime') {
      this.windows.showMoon(s.moonAt);
    } else {
      this.windows.hideMoon();
    }

    // Overlays: clear and click-through until the second yawn, then warm, then the list.
    const stage = this.evening.snapshot(now).stage;
    const overlayNeeded = !!this.night && !this.paused && (this.goodnight || (watching && (stage >= 2 || phase === 'bedtime')));
    if (overlayNeeded) {
      this.windows.ensureOverlays();
      this.windows.setOverlayInteractive(phase === 'bedtime' || this.goodnight);
    } else {
      this.windows.closeOverlays();
    }

    this.broadcast();
  }

  /** macOS asks once; other systems have no per-app prompt. Returns false when access is refused. */
  private async ensureCamera(): Promise<boolean> {
    if (process.platform !== 'darwin' || this.clip) return true;
    const status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'granted') return true;
    if (status === 'not-determined') return systemPreferences.askForMediaAccess('camera');
    return false;
  }

  private persistNight(): void {
    this.store.setTonight(
      this.night ? { night: this.night, evening: this.evening.snapshot(Date.now()), paused: this.paused } : null,
    );
  }

  private closeNight(now: number): void {
    if (!this.night) return;
    const night = { ...this.night, endedAt: this.night.endedAt ?? now };
    // An evening with nothing in it is not worth a morning card.
    if (night.yawns.length > 0 || night.seenMs > 60_000) this.store.fileNight(night);
    this.night = null;
    this.evening = new Evening();
    this.goodnight = false;
    this.early = null;
    this.store.setTonight(null);
  }

  // ----- frames from the camera ------------------------------------------------------------

  private onBreath(t: number, v: number): void {
    this.stat.breath++;
    this.detector.pushBreath(t, v);
    // Scaled against its own recent swing, for drawing only.
    this.breathMean += (v - this.breathMean) * 0.01;
    this.breathDev += (Math.abs(v - this.breathMean) - this.breathDev) * 0.01;
    this.breathNow = this.breathDev > 1e-9 ? Math.max(-1, Math.min(1, (v - this.breathMean) / (2.5 * this.breathDev))) : 0;
  }

  private onFace(f: FaceFeatures | null, t: number): void {
    const now = Date.now();
    if (f) this.stat.faces++;
    else this.stat.noFace++;
    const dt = this.lastFaceWallAt ? Math.min(1000, now - this.lastFaceWallAt) : 0;
    this.lastFaceWallAt = now;
    if (this.night && !this.test) {
      if (f) this.night.seenMs += dt;
      else this.night.unseenMs += dt;
    }
    if (this.test?.step === 'talk' && f) {
      this.talkFrames++;
      if (this.flags.talking) this.talkFlagged++;
      this.test = { ...this.test, talkLeftMs: Math.max(0, this.test.talkLeftMs - dt) };
      if (this.test.talkLeftMs === 0) {
        this.test = { ...this.test, step: 'yawn' };
        this.testYawnStepAt = now;
      }
      this.broadcast();
    }

    for (const e of this.detector.push(f, t, this.flags)) this.onDetector(e, now);

    if (now - this.lastLiveAt >= LIVE_EVERY_MS) {
      this.lastLiveAt = now;
      const rest = this.detector.restingEye;
      const live: Live = {
        open: f ? this.detector.openness : 0,
        // Still when the chest is not being measured: the glow never invents a breath.
        breath: this.sensor.state.breath ? this.breathNow : 0,
        eyes: f && rest ? Math.min(1.2, f.eye / rest) : 1,
        seen: f !== null,
        following: this.detector.following,
      };
      for (const w of this.windows.all()) w.webContents.send(CHANNEL.live, live);
    }
  }

  private onDetector(e: DetectorEvent, now: number): void {
    devLog({
      event: e.kind,
      mode: this.test ? `test:${this.test.step}` : 'evening',
      ...(e.kind === 'rejected' ? { reason: e.reason } : {}),
      ...(e.kind === 'yawn' ? { eyes: e.votes.eyes, breath: e.votes.breath, eyeRatio: e.eyeRatio, breathRatio: e.breathRatio } : {}),
      peakGape: Number(e.peakGape.toFixed(3)),
      ms: Math.round(e.kind === 'closed' ? e.totalMs : e.holdMs),
      talkingFlag: this.flags.talking,
    });
    if (this.test) {
      this.onTestEvent(e, now);
      return;
    }
    if (!this.night) return;
    if (e.kind === 'rejected') {
      this.night.refused[e.reason] = (this.night.refused[e.reason] ?? 0) + 1;
      this.cue({ type: 'refused', reason: e.reason });
      this.persistNight();
      return;
    }
    if (e.kind !== 'yawn') return;

    this.night.yawns.push({ t: now, holdMs: Math.round(e.holdMs), eyes: e.votes.eyes, breath: e.votes.breath });
    const bedtime = this.evening.yawn(now);
    const snap = this.evening.snapshot(now);
    this.cue({ type: 'yawn', stage: snap.stage, needed: snap.needed });
    if (bedtime) {
      this.night.bedtimeAt ??= now;
      this.night.ticked = this.store.settings.list.map((_, i) => this.night!.ticked[i] ?? false);
      this.cue({ type: 'bedtime' });
    }
    this.persistNight();
    this.reconcile();
  }

  // ----- the yawn test ---------------------------------------------------------------------

  private startTest(): void {
    this.endTest(false);
    // The test starts from the standard thresholds, not from an earlier fit.
    this.detector = new YawnDetector();
    this.testPeaks = [];
    this.testWidths = [];
    this.testHolds = [];
    this.testStartedAt = Date.now();
    this.testYawnStepAt = 0;
    this.talkFrames = 0;
    this.talkFlagged = 0;
    this.test = { step: 'talk', talkLeftMs: TALK_MS, falseCounts: 0, yawns: 0, needed: TEST_YAWNS, lastRefused: null };
    this.reconcile();
  }

  private onTestEvent(e: DetectorEvent, now: number): void {
    const test = this.test;
    if (!test || test.step === 'done') return;
    if (e.kind === 'rejected') {
      this.test = { ...test, lastRefused: e.reason };
      this.cue({ type: 'refused', reason: e.reason });
    } else if (e.kind === 'yawn') {
      if (test.step === 'talk') {
        this.test = { ...test, falseCounts: test.falseCounts + 1 };
      } else {
        const yawns = test.yawns + 1;
        this.testWidths.push(e.width);
        this.test = { ...test, yawns, lastRefused: null };
        this.cue({ type: 'yawn', stage: yawns, needed: test.needed });
        if (yawns >= test.needed) {
          // Wait for the mouth to close so the last yawn's full size is known.
          this.testFinishTimer = setTimeout(() => this.finishTest(now), 8000);
        }
      }
    } else if (e.kind === 'closed' && test.step === 'yawn') {
      this.testPeaks.push(e.peakGape);
      this.testHolds.push(e.totalMs);
      if (test.yawns >= test.needed) this.finishTest(now);
    }
    this.broadcast();
  }

  private finishTest(now: number): void {
    if (this.testFinishTimer) clearTimeout(this.testFinishTimer);
    this.testFinishTimer = null;
    const test = this.test;
    if (!test || test.step === 'done') return;
    const fit = personalise(this.testPeaks, this.testHolds, this.testWidths);
    this.store.patchSettings({ fit, fittedAt: now });
    this.store.setLastCheck({
      at: now,
      talkMs: TALK_MS,
      falseCounts: test.falseCounts,
      yawns: test.yawns,
      yawnStepS: Math.round((now - this.testYawnStepAt) / 1000),
      talkFlagShare: this.talkFrames > 0 ? this.talkFlagged / this.talkFrames : null,
    });
    this.test = { ...test, step: 'done' };
    this.detector = new YawnDetector(fit);
    this.cue({ type: 'done' });
    this.reconcile();
  }

  private endTest(keepResult: boolean): void {
    if (this.testFinishTimer) clearTimeout(this.testFinishTimer);
    this.testFinishTimer = null;
    if (!this.test) return;
    if (!keepResult) this.detector = new YawnDetector(this.store.settings.fit);
    this.test = null;
  }

  // ----- what the windows ask for ----------------------------------------------------------

  private async act(a: Action, from = -1): Promise<void> {
    const now = Date.now();
    switch (a.type) {
      case 'save-settings': {
        const patch: Partial<Settings> = { ...a.patch };
        if (patch.list) patch.list = patch.list.map((x) => x.trim()).filter(Boolean).slice(0, 7);
        this.store.patchSettings(patch);
        if (patch.list && this.night) this.night.ticked = patch.list.map((_, i) => this.night!.ticked[i] ?? false);
        if (patch.openAtLogin !== undefined && process.platform !== 'linux') {
          app.setLoginItemSettings({ openAtLogin: patch.openAtLogin, openAsHidden: true });
        }
        break;
      }
      case 'set-key':
        this.store.setKey(a.key);
        break;
      case 'finish-setup':
        this.store.patchSettings({ ready: true });
        this.endTest(true);
        break;
      case 'test-start':
        this.startTest();
        return;
      case 'test-stop':
        this.endTest(this.test?.step === 'done');
        break;
      case 'test-enough':
        if (this.test?.step === 'yawn' && this.test.yawns > 0) this.finishTest(now);
        return;
      case 'sees':
        if (a.on) this.windows.openSees(() => this.reconcile());
        else this.windows.closeSees();
        break;
      case 'preview':
        if (a.on) this.previewBy.add(from);
        else this.previewBy.delete(from);
        break;
      case 'start-now': {
        // Starting again after tonight's list was done begins a fresh evening.
        if (this.evening.snapshot(now).phase === 'done') this.closeNight(now);
        const length = windowMinutes(this.store.settings.window) * 60_000;
        const d = new Date(now);
        const id = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        this.early = { start: now, end: now + length, nightId: this.night?.id ?? id };
        this.paused = false;
        break;
      }
      case 'pause-tonight':
        this.paused = a.paused;
        if (a.paused) this.early = null;
        this.persistNight();
        break;
      case 'not-yet':
        this.evening.notYet();
        if (this.night) this.night.notYets = this.evening.snapshot(now).notYets;
        this.cue({ type: 'lifted' });
        this.persistNight();
        break;
      case 'tick': {
        if (!this.night || this.evening.snapshot(now).phase !== 'bedtime') break;
        const ticked = this.store.settings.list.map((_, i) => this.night!.ticked[i] ?? false);
        if (a.index >= 0 && a.index < ticked.length) ticked[a.index] = a.done;
        this.night.ticked = ticked;
        if (ticked.every(Boolean)) {
          this.evening.listDone(now);
          this.night.doneAt = now;
          this.goodnight = true;
          this.cue({ type: 'done' });
        }
        this.persistNight();
        break;
      }
      case 'goodnight-seen':
        this.goodnight = false;
        break;
      case 'open-panel':
        this.openPanel(a.route);
        return;
      case 'close-panel':
        this.windows.closePanel();
        return;
      case 'morning-seen':
        this.store.updateNight(a.id, { seen: true });
        break;
      case 'delete-everything':
        await this.sensor.stop();
        this.endTest(false);
        this.night = null;
        this.evening = new Evening();
        this.paused = false;
        this.early = null;
        this.goodnight = false;
        this.store.deleteEverything();
        this.detector = new YawnDetector();
        if (process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: false });
        break;
      case 'moon-drag': {
        const at = this.windows.dragMoon(a.x);
        if (at) this.store.patchSettings({ moonAt: at });
        return;
      }
      case 'moon-hover':
        this.windows.setMoonHover(a.on);
        return;
      case 'open-link':
        if (/^https:\/\//.test(a.url)) void shell.openExternal(a.url);
        return;
      case 'quit':
        this.quit();
        return;
    }
    this.reconcile();
  }

  private openPanel(route?: string): void {
    const win = this.windows.openPanel(() => {
      // Closing the panel ends a test in progress.
      if (this.test) this.endTest(this.test.step === 'done');
      this.reconcile();
    });
    if (route) {
      const send = () => win.webContents.send(CHANNEL.route, route);
      if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
      else send();
    }
  }

  // ----- lid closed, lid open --------------------------------------------------------------

  private sleep(): void {
    if (this.asleep) return;
    this.asleep = true;
    const now = Date.now();
    if (this.night && this.night.bedtimeAt && !this.night.lidClosedAt) {
      // Bedtime was reached and now the lid is closed: that ends the night.
      this.night.lidClosedAt = now;
      this.night.endedAt = now;
      this.goodnight = false;
      this.closeNight(now);
    } else {
      this.persistNight();
    }
    this.store.flush();
    void this.sensor.stop();
    this.windows.closeOverlays();
    this.windows.hideMoon();
    this.windows.closeSees();
  }

  private wake(): void {
    if (!this.asleep) return;
    this.asleep = false;
    this.lastFaceWallAt = 0;
    this.reconcile();
    const hour = new Date().getHours();
    if (this.morning() && hour >= 4 && hour < 15) this.openPanel('morning');
  }

  // ----- tray ------------------------------------------------------------------------------

  private makeTray(): void {
    const file = join(__dirname, '../assets', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png');
    const image = existsSync(file) ? nativeImage.createFromPath(file) : nativeImage.createEmpty();
    if (process.platform === 'darwin') image.setTemplateImage(true);
    this.tray = new Tray(image);
    this.tray.setToolTip('Three Yawns');
    this.tray.on('click', () => this.openPanel());
    this.refreshTray();
  }

  private refreshTray(): void {
    if (!this.tray) return;
    const t = this.tonight();
    const watching = this.sensor.running;
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: 'Open Three Yawns', click: () => this.openPanel() },
      { type: 'separator' },
    ];
    if (this.store.settings.ready) {
      if (t.span && !t.paused && t.phase !== 'done') {
        items.push({ label: 'Stop for tonight', click: () => void this.act({ type: 'pause-tonight', paused: true }) });
      } else if (t.span && t.paused) {
        items.push({ label: 'Carry on tonight', click: () => void this.act({ type: 'pause-tonight', paused: false }) });
      } else if (!t.span) {
        items.push({ label: 'Start my evening now', click: () => void this.act({ type: 'start-now' }) });
      }
      const seesOpen = !!this.windows.sees && !this.windows.sees.isDestroyed();
      items.push(
        { label: watching ? 'Camera is on' : 'Camera is off', enabled: false },
        {
          label: seesOpen ? 'Hide what the camera sees' : 'Show what the camera sees',
          click: () => void this.act({ type: 'sees', on: !seesOpen }),
        },
        { type: 'separator' },
      );
    }
    items.push({ label: 'Quit', click: () => this.quit() });
    this.tray.setContextMenu(Menu.buildFromTemplate(items));
  }

  /**
   * Asked to close from outside (log-out, restart, the Dock, a signal). The SDK's threads
   * must have stopped before the app is torn down, or they call back into a process that is
   * already going and it crashes. Returns true when the caller has to hold the quit: the
   * camera is being released, and the app leaves by itself as soon as that is done.
   */
  quitFromOutside(): boolean {
    if (this.quitting) return !this.sensor.idle;
    if (this.sensor.idle) {
      this.quitting = true;
      this.persistNight();
      this.store.flush();
      return false;
    }
    this.quit();
    return true;
  }

  private quit(): void {
    this.quitting = true;
    this.persistNight();
    this.store.flush();
    const stopped = this.sensor.stop().then(() => true);
    const giveUp = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000));
    void Promise.race([stopped, giveUp]).then(async (clean) => {
      // Developing only: finish the recording's files before leaving.
      await this.windows.recorder?.stop().catch((e: unknown) => console.error('[record]', e));
      if (clean) app.exit(0);
      // The SDK did not answer. Everything is saved; leave without a teardown it could crash in.
      else process.kill(process.pid, 'SIGKILL');
    });
  }

  showPanel(): void {
    if (!this.quitting) this.openPanel();
  }
}

// ----- start-up ------------------------------------------------------------------------------

/**
 * `--self-check=<file>` writes a small report (app version, SDK version, cameras found) to
 * the file and exits without opening anything. It proves that an installed copy can load the
 * SDK's native library, which is how the installers for each system are tested.
 */
function selfCheck(file: string): void {
  let cameras: number | string = 'unknown';
  let sdk = 'missing';
  try {
    // Requiring the SDK loads its native library: this is the part that packaging can break.
    const mod = require('@smartspectra/node-sdk');
    sdk = String(mod.SmartSpectraSDK.version);
    try {
      cameras = mod.SmartSpectraSDK.availableCameras().length;
    } catch (e) {
      cameras = `could not list: ${(e as Error).message}`;
    }
  } catch (e) {
    sdk = `missing: ${(e as Error).message}`;
  }
  const report = { app: app.getVersion(), packaged: app.isPackaged, platform: process.platform, arch: process.arch, sdk, cameras };
  require('node:fs').writeFileSync(file, JSON.stringify(report, null, 2));
  app.exit(sdk.startsWith('missing') ? 1 : 0);
}

const checkArg = process.argv.find((a) => a.startsWith('--self-check='));

if (checkArg) {
  void app.whenReady().then(() => selfCheck(checkArg.slice('--self-check='.length)));
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let controller: Controller | null = null;
  app.on('second-instance', () => controller?.showPanel());
  // This is a tray app: closing the panel leaves it running.
  app.on('window-all-closed', () => {});
  app.on('activate', () => controller?.showPanel());
  app.on('before-quit', (e) => {
    if (controller?.quitFromOutside()) e.preventDefault();
  });

  void app.whenReady().then(() => {
    loadDevEnv();
    // No window ever needs the camera, the microphone or anything else from the browser side:
    // the SDK opens the camera in this process.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    controller = new Controller();
    controller.start();
  });
}
