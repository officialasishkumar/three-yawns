import type { DetectorConfig, RejectReason } from '../core/yawn-detector';
import type { EveningSnapshot } from '../core/evening';
import type { EveningWindow } from '../core/window';
import type { Vote } from '../core/breath';

export interface Settings {
  /** Set-up finished. */
  ready: boolean;
  /** The bedtime list, in the person's own words. */
  list: string[];
  window: EveningWindow;
  /** Warm the screen at the second yawn. */
  warm: boolean;
  sound: boolean;
  /** Thresholds fitted to this person by the yawn test. */
  fit: Partial<DetectorConfig>;
  /** When the yawn test was last passed. */
  fittedAt: number | null;
  /** Where the moon sits, if it was dragged. */
  moonAt: { x: number; y: number } | null;
  openAtLogin: boolean;
}

/** How long the talking step of the yawn test lasts: time to count to ten out loud. */
export const TALK_MS = 12_000;

export const DEFAULT_SETTINGS: Settings = {
  ready: false,
  list: [],
  window: { start: '23:00', end: '00:00' },
  warm: true,
  sound: true,
  fit: {},
  fittedAt: null,
  moonAt: null,
  openAtLogin: false,
};

export interface NightYawn {
  t: number;
  holdMs: number;
  eyes: Vote;
  breath: Vote;
}

/** What is kept about one evening. No pictures, no face points: times and counts only. */
export interface Night {
  /** Local date the evening window started on. */
  id: string;
  startedAt: number;
  endedAt: number | null;
  /** Time the camera was on and could see a face. */
  seenMs: number;
  /** Time the camera was on and could not. Not counted as "no yawns". */
  unseenMs: number;
  yawns: NightYawn[];
  /** Mouth openings that were looked at and not counted, by reason. */
  refused: Partial<Record<RejectReason, number>>;
  bedtimeAt: number | null;
  notYets: number;
  /** Which list lines were ticked. */
  ticked: boolean[];
  doneAt: number | null;
  lidClosedAt: number | null;
  /** The morning card was seen. */
  seen: boolean;
}

export type SensorStatus =
  | 'off'
  | 'starting'
  | 'watching' // camera on, face usable
  | 'cant-see' // camera on, no usable face (hint says why)
  | 'error';

export type Hint =
  | 'no-face'
  | 'two-faces'
  | 'off-centre'
  | 'too-high'
  | 'too-low'
  | 'too-close'
  | 'too-far'
  | 'too-dark'
  | 'too-bright'
  | 'moving'
  | 'turned'
  | 'tuning'
  | 'slow'
  | null;

export type Trouble =
  | 'no-key'
  | 'bad-key'
  | 'no-credit'
  | 'offline'
  | 'no-camera'
  | 'camera-denied'
  | 'sdk-missing'
  | 'failed'
  | null;

export interface SensorState {
  status: SensorStatus;
  hint: Hint;
  trouble: Trouble;
  /** 'camera' or 'clip' (a recorded video played through the SDK; always labelled on screen). */
  source: 'camera' | 'clip';
  /** The chest breathing waveform is arriving. False when the chest is out of the picture. */
  breath: boolean;
}

/** Sent to the moon many times a second while the camera is on. Never stored. */
export interface Live {
  /** Mouth opening, 0 to 1 against what a yawn must reach. */
  open: number;
  /** Chest waveform, scaled to about -1..1 against its recent swing. */
  breath: number;
  /** Eye openness against the resting openness, about 0..1.2 (1 = resting). */
  eyes: number;
  seen: boolean;
  /** A mouth-open candidate is being followed. */
  following: boolean;
}

export type TestStep = 'talk' | 'yawn' | 'done';

export interface YawnTest {
  step: TestStep;
  /** Milliseconds left in the talking step. */
  talkLeftMs: number;
  /** Counted while the person was only talking. Should stay 0. */
  falseCounts: number;
  yawns: number;
  needed: number;
  /** Last thing the detector refused, to show why a try did not count. */
  lastRefused: RejectReason | null;
}

export interface SelfCheck {
  at: number;
  talkMs: number;
  falseCounts: number;
  yawns: number;
  /** Seconds from the start of the yawn step to the last yawn. */
  yawnStepS: number;
  /**
   * Share of the read-aloud step in which the SDK's own talking flag was on (0 to 1), or null
   * if not measured. Reading aloud is talking the whole time, so this shows how far the flag
   * can be trusted on this person, camera and light.
   */
  talkFlagShare: number | null;
}

export interface Tonight extends EveningSnapshot {
  /** The evening window containing now, if any. */
  span: { start: number; end: number; nightId: string } | null;
  /** The next window, when not in one. */
  next: { start: number; end: number } | null;
  /** Paused by the person for tonight. */
  paused: boolean;
  /** The window was started early by hand ("start now"). */
  early: boolean;
  /** The goodnight screen is still up. */
  goodnight: boolean;
  ticked: boolean[];
  lastYawnAt: number | null;
}

export interface AppState {
  settings: Settings;
  hasKey: boolean;
  sensor: SensorState;
  tonight: Tonight;
  test: YawnTest | null;
  lastCheck: SelfCheck | null;
  /** Finished nights, newest first. */
  nights: Night[];
  /** A finished night whose morning card has not been seen. */
  morning: Night | null;
  /** The "what the camera sees" window is open. */
  seesOpen: boolean;
  /** Where the moon's window is (screen pixels), so the bedtime screen can pick it up from there. */
  moon: { x: number; y: number; width: number; height: number };
  platform: 'darwin' | 'win32' | 'linux';
  version: string;
  sdkVersion: string;
}

/** Things a window can ask the main process to do. */
export type Action =
  | { type: 'save-settings'; patch: Partial<Settings> }
  | { type: 'set-key'; key: string }
  | { type: 'finish-setup' }
  | { type: 'test-start' }
  | { type: 'test-stop' }
  /** Finish the yawn test with the yawns seen so far (at least one). */
  | { type: 'test-enough' }
  /** Open or close the small window that shows what the camera sees. */
  | { type: 'sees'; on: boolean }
  | { type: 'preview'; on: boolean }
  | { type: 'not-yet' }
  | { type: 'tick'; index: number; done: boolean }
  | { type: 'pause-tonight'; paused: boolean }
  | { type: 'start-now' }
  | { type: 'goodnight-seen' }
  | { type: 'open-panel'; route?: string }
  | { type: 'close-panel' }
  | { type: 'morning-seen'; id: string }
  | { type: 'delete-everything' }
  /** The moon is being dragged along the top edge: the new left edge of its window, in screen pixels. */
  | { type: 'moon-drag'; x: number }
  /** The pointer is over the moon itself (the rest of its window lets clicks through). */
  | { type: 'moon-hover'; on: boolean }
  | { type: 'open-link'; url: string }
  | { type: 'quit' };

export interface PreviewFrame {
  width: number;
  height: number;
  /** RGBA bytes. */
  data: Uint8Array;
}

export const CHANNEL = {
  state: 'ty:state',
  getState: 'ty:get-state',
  action: 'ty:action',
  live: 'ty:live',
  preview: 'ty:preview',
  cue: 'ty:cue',
  route: 'ty:route',
} as const;

/** One-off moments the windows animate and sound. */
export type Cue =
  | { type: 'yawn'; stage: number; needed: number }
  | { type: 'refused'; reason: RejectReason }
  | { type: 'bedtime' }
  | { type: 'lifted' }
  | { type: 'done' };

export interface Bridge {
  getState(): Promise<AppState>;
  act(action: Action): Promise<void>;
  onState(fn: (s: AppState) => void): () => void;
  onLive(fn: (l: Live) => void): () => void;
  onPreview(fn: (f: PreviewFrame) => void): () => void;
  onCue(fn: (c: Cue) => void): () => void;
  onRoute(fn: (route: string) => void): () => void;
}
