/** The few sentences the app says, in one place. */
import type { RejectReason } from '../../core/yawn-detector';
import type { AppState, Hint, Night, Trouble } from '../../shared/types';

export const TROUBLE: Record<Exclude<Trouble, null>, { head: string; note: string }> = {
  'no-key': { head: 'I need a key to see.', note: 'a free key from Presage lets me use the camera' },
  'bad-key': { head: "That key didn't work.", note: 'check it and paste it again' },
  'no-credit': { head: 'The key has run out of hours.', note: 'Presage tops it up each month' },
  offline: { head: "I can't reach Presage.", note: 'the key is checked online, the pictures never are' },
  'no-camera': { head: "I can't find a camera.", note: 'is something else using it?' },
  'camera-denied': { head: 'The camera is blocked.', note: 'allow Three Yawns under Privacy, Camera' },
  'sdk-missing': { head: 'A part of me is missing.', note: 'installing again should fix it' },
  failed: { head: 'Something went wrong.', note: "I'll try again in a moment" },
};

export const HINT: Record<Exclude<Hint, null>, string> = {
  'no-face': "I can't see you",
  'two-faces': 'I see two faces',
  'off-centre': "you're out of frame",
  'too-high': 'tilt the screen up a little',
  'too-low': 'tilt the screen down a little',
  'too-close': 'a little further back',
  'too-far': 'a little closer',
  'too-dark': "it's too dark to see",
  'too-bright': "it's too bright to see",
  moving: 'hold still a moment',
  turned: "you're turned away",
  tuning: 'getting ready',
  slow: 'the camera is running slowly',
};

/** Why a mouth opening was not counted, said kindly. */
export const REFUSED: Record<RejectReason, string> = {
  'too-short': 'that one was too quick',
  'too-shallow': 'a bit wider than that',
  'too-wide': 'that looked like a laugh',
  wobbly: 'that looked like talking',
  'no-second-sign': 'hold it a little longer',
  'too-long': 'that was longer than a yawn',
  lost: 'I lost sight of you',
};

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return 'under a minute';
  return m === 1 ? '1 minute' : `${m} minutes`;
}

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** One night in two short lines. */
export function nightLines(n: Night): { head: string; note: string | null } {
  const y = n.yawns.length;
  if (y === 0) return { head: 'No yawns.', note: null };
  if (!n.bedtimeAt) {
    return { head: `${COUNT[y] ?? y} yawn${y === 1 ? '' : 's'}.`, note: 'never three inside twenty minutes' };
  }
  const three = n.yawns.filter((x) => x.t <= n.bedtimeAt!).slice(-3);
  const head = `3 yawns in ${minutes(n.bedtimeAt - three[0]!.t)}.`;
  if (n.lidClosedAt) return { head, note: `Lid closed ${minutes(n.lidClosedAt - n.bedtimeAt)} after the third.` };
  if (n.doneAt) return { head, note: `List done ${minutes(n.doneAt - n.bedtimeAt)} after the third.` };
  return { head, note: 'The list was left for later.' };
}

/** Mouth movements that were looked at and not counted. */
export function refusedCount(n: Night): number {
  return Object.values(n.refused).reduce((a, b) => a + (b ?? 0), 0);
}

export function trouble(state: AppState): Exclude<Trouble, null> | null {
  if (!state.hasKey) return 'no-key';
  return state.sensor.status === 'error' ? (state.sensor.trouble ?? 'failed') : null;
}
