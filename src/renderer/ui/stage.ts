/**
 * Development only. Lets a window run in an ordinary browser with a chosen state, so the
 * screens can be designed, looked at and photographed without a camera. Nothing here is
 * part of a production build, and nothing here is ever shown as if it were a real reading.
 *
 *   panel.html?stage=home            pick a named state
 *   window.__stage({ ... })          merge anything into the state
 *   window.__live({ open: 0.8 })     send one camera-like update
 *   window.__cue({ type: 'yawn', stage: 1, needed: 3 })
 */
import { DEFAULT_SETTINGS, type Action, type AppState, type Bridge, type Cue, type Live, type Night, type PreviewFrame } from '../../shared/types';

const MIN = 60_000;

function night(id: string, daysAgo: number, yawnMins: number[], lidAfterMin: number | null, seen = true): Night {
  const start = new Date();
  start.setDate(start.getDate() - daysAgo);
  start.setHours(23, 0, 0, 0);
  const t0 = start.getTime();
  const yawns = yawnMins.map((m) => ({ t: t0 + m * MIN, holdMs: 2400, eyes: 'yes' as const, breath: 'unknown' as const }));
  const bedtimeAt = yawns.length >= 3 ? yawns[2]!.t : null;
  return {
    id,
    startedAt: t0,
    endedAt: t0 + 60 * MIN,
    seenMs: 41 * MIN,
    unseenMs: 4 * MIN,
    yawns,
    refused: { 'too-short': 3, wobbly: 5 },
    bedtimeAt,
    notYets: 0,
    ticked: bedtimeAt ? [true, true, true] : [],
    doneAt: bedtimeAt ? bedtimeAt + 2 * MIN : null,
    lidClosedAt: bedtimeAt && lidAfterMin !== null ? bedtimeAt + lidAfterMin * MIN : null,
    seen,
  };
}

function base(): AppState {
  const now = Date.now();
  return {
    settings: { ...DEFAULT_SETTINGS, ready: true, list: ['moisturiser', 'magnesium', 'glass of water'], fittedAt: now - 86_400_000 },
    hasKey: true,
    sensor: { status: 'watching', hint: null, trouble: null, source: 'camera', breath: true },
    tonight: {
      phase: 'watching',
      stage: 0,
      needed: 3,
      yawns: [],
      bedtimeAt: null,
      notYets: 0,
      doneAt: null,
      wanesAt: null,
      span: { start: now - 20 * MIN, end: now + 40 * MIN, nightId: 'tonight' },
      next: null,
      paused: false,
      early: false,
      goodnight: false,
      ticked: [false, false, false],
      lastYawnAt: null,
    },
    test: null,
    lastCheck: { at: now - 86_400_000, talkMs: 15_000, falseCounts: 0, yawns: 3, yawnStepS: 74, talkFlagShare: 0.62 },
    nights: [
      night('n1', 1, [29, 36, 40], 4),
      night('n2', 2, [18, 44], null),
      night('n3', 3, [12, 20, 25], 9),
      night('n4', 4, [], null),
      night('n5', 5, [33, 41, 47], 3),
      night('n6', 6, [8, 30, 39], 21),
      night('n7', 7, [51], null),
    ],
    morning: null,
    seesOpen: false,
    moon: { x: Math.max(0, window.innerWidth - 230), y: 0, width: 190, height: 300 },
    platform: 'darwin',
    version: '0.1.0',
    sdkVersion: '3.5.0',
  };
}

function withYawns(s: AppState, n: number): AppState {
  const now = Date.now();
  const yawns = [now - 11 * MIN, now - 4 * MIN, now].slice(0, n);
  return { ...s, tonight: { ...s.tonight, stage: Math.min(n, 3), yawns, lastYawnAt: yawns[yawns.length - 1] ?? null } };
}

const STAGES: Record<string, (s: AppState) => AppState> = {
  '0': (s) => s,
  '1': (s) => withYawns(s, 1),
  '2': (s) => withYawns(s, 2),
  '3': (s) => withYawns(s, 3),
  'cant-see': (s) => ({ ...withYawns(s, 1), sensor: { ...s.sensor, status: 'cant-see', hint: 'too-dark' } }),
  warm: (s) => withYawns(s, 2),
  bedtime: (s) => {
    const t = withYawns(s, 3);
    return { ...t, tonight: { ...t.tonight, phase: 'bedtime', bedtimeAt: Date.now() } };
  },
  done: (s) => {
    const t = withYawns(s, 3);
    return { ...t, tonight: { ...t.tonight, phase: 'done', goodnight: true, ticked: [true, true, true], doneAt: Date.now() } };
  },
  home: (s) => withYawns(s, 1),
  'home-early': (s) => ({
    ...s,
    sensor: { ...s.sensor, status: 'off' },
    tonight: { ...s.tonight, span: null, next: { start: Date.now() + 5 * 60 * MIN, end: Date.now() + 6 * 60 * MIN } },
  }),
  'home-paused': (s) => ({ ...s, sensor: { ...s.sensor, status: 'off' }, tonight: { ...s.tonight, paused: true } }),
  'home-nokey': (s) => ({ ...s, hasKey: false, sensor: { ...s.sensor, status: 'off' } }),
  setup: (s) => ({
    ...s,
    hasKey: false,
    sensor: { ...s.sensor, status: 'off' },
    settings: { ...DEFAULT_SETTINGS },
    nights: [],
    lastCheck: null,
    tonight: { ...s.tonight, span: null },
  }),
  'setup-filled': (s) => ({
    ...STAGES.setup!(s),
    hasKey: true,
    settings: { ...DEFAULT_SETTINGS, list: ['moisturiser', 'magnesium', 'glass of water'] },
  }),
  'test-talk': (s) => ({
    ...STAGES.setup!(s),
    hasKey: true,
    settings: { ...DEFAULT_SETTINGS, list: ['moisturiser', 'magnesium', 'glass of water'] },
    sensor: { ...s.sensor, status: 'watching' },
    test: { step: 'talk', talkLeftMs: 9000, falseCounts: 0, yawns: 0, needed: 3, lastRefused: null },
  }),
  'test-yawn': (s) => ({
    ...STAGES['test-talk']!(s),
    test: { step: 'yawn', talkLeftMs: 0, falseCounts: 0, yawns: 1, needed: 3, lastRefused: 'too-short' },
  }),
  'test-done': (s) => ({
    ...STAGES['test-talk']!(s),
    test: { step: 'done', talkLeftMs: 0, falseCounts: 0, yawns: 3, needed: 3, lastRefused: null },
  }),
  morning: (s) => {
    const n = night('n0', 1, [29, 36, 40], 4, false);
    return { ...s, sensor: { ...s.sensor, status: 'off' }, morning: n, nights: [n, ...s.nights.slice(1)], tonight: { ...s.tonight, span: null } };
  },
};

export function stageBridge(): Bridge {
  const params = new URLSearchParams(location.search);
  const name = params.get('stage') ?? '0';
  let state = (STAGES[name] ?? STAGES['0']!)(base());
  const stateFns = new Set<(s: AppState) => void>();
  const liveFns = new Set<(l: Live) => void>();
  const cueFns = new Set<(c: Cue) => void>();
  const routeFns = new Set<(r: string) => void>();
  const previewFns = new Set<(f: PreviewFrame) => void>();

  const set = (next: AppState) => {
    state = next;
    for (const fn of stateFns) fn(state);
  };

  const hooks = window as unknown as Record<string, unknown>;
  hooks.__stage = (patch: Partial<AppState> | string) =>
    set(typeof patch === 'string' ? (STAGES[patch] ?? STAGES['0']!)(base()) : { ...state, ...patch });
  hooks.__state = () => state;
  hooks.__live = (l: Partial<Live>) => {
    const full: Live = { open: 0, breath: 0, eyes: 1, seen: true, following: false, ...l };
    for (const fn of liveFns) fn(full);
  };
  hooks.__cue = (c: Cue) => {
    for (const fn of cueFns) fn(c);
  };
  hooks.__route = (r: string) => {
    for (const fn of routeFns) fn(r);
  };

  const act = async (a: Action): Promise<void> => {
    const t = state.tonight;
    switch (a.type) {
      case 'save-settings':
        set({ ...state, settings: { ...state.settings, ...a.patch } });
        break;
      case 'set-key':
        set({ ...state, hasKey: a.key.trim().length > 0 });
        break;
      case 'finish-setup':
        set({ ...state, settings: { ...state.settings, ready: true }, test: null });
        break;
      case 'tick': {
        const ticked = state.settings.list.map((_, i) => (i === a.index ? a.done : (t.ticked[i] ?? false)));
        const all = ticked.every(Boolean);
        set({ ...state, tonight: { ...t, ticked, phase: all ? 'done' : t.phase, goodnight: all, doneAt: all ? Date.now() : null } });
        if (all) for (const fn of cueFns) fn({ type: 'done' });
        break;
      }
      case 'not-yet':
        set({ ...state, tonight: { ...t, phase: 'not-yet', notYets: t.notYets + 1 } });
        for (const fn of cueFns) fn({ type: 'lifted' });
        break;
      case 'goodnight-seen':
        set({ ...state, tonight: { ...t, goodnight: false } });
        break;
      case 'pause-tonight':
        set({ ...state, tonight: { ...t, paused: a.paused } });
        break;
      case 'morning-seen':
        set({ ...state, morning: null });
        break;
      case 'delete-everything':
        set(STAGES.setup!(base()));
        break;
      default:
        break;
    }
  };

  return {
    getState: async () => state,
    act,
    onState: (fn) => (stateFns.add(fn), () => stateFns.delete(fn)),
    onLive: (fn) => (liveFns.add(fn), () => liveFns.delete(fn)),
    onPreview: (fn) => (previewFns.add(fn), () => previewFns.delete(fn)),
    onCue: (fn) => (cueFns.add(fn), () => cueFns.delete(fn)),
    onRoute: (fn) => (routeFns.add(fn), () => routeFns.delete(fn)),
  };
}
