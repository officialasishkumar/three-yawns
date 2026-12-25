/**
 * The evening window: the only time of day the camera may be on.
 * Times are local "HH:MM" strings; the window may cross midnight.
 */

export interface EveningWindow {
  start: string;
  end: string;
}

export interface WindowSpan {
  /** Epoch ms. */
  start: number;
  end: number;
  /** Local date the window started on, "YYYY-MM-DD". Names the night. */
  nightId: string;
}

export function parseHm(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function windowMinutes(w: EveningWindow): number {
  const s = parseHm(w.start);
  const e = parseHm(w.end);
  if (s === null || e === null) return 0;
  const d = e - s;
  return d > 0 ? d : d + 24 * 60;
}

function localDateId(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function spanStartingOn(day: Date, w: EveningWindow): WindowSpan | null {
  const s = parseHm(w.start);
  const len = windowMinutes(w);
  if (s === null || len === 0) return null;
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(s / 60), s % 60, 0, 0);
  // Built from the start time plus a length, so a clock change inside the window cannot flip it.
  return { start: start.getTime(), end: start.getTime() + len * 60_000, nightId: localDateId(start) };
}

/** The window that contains `now`, if any. */
export function currentSpan(now: number, w: EveningWindow): WindowSpan | null {
  const d = new Date(now);
  for (const offset of [0, -1]) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
    const span = spanStartingOn(day, w);
    if (span && now >= span.start && now < span.end) return span;
  }
  return null;
}

/** The next window that starts after `now`. */
export function nextSpan(now: number, w: EveningWindow): WindowSpan | null {
  const d = new Date(now);
  for (const offset of [0, 1, 2]) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
    const span = spanStartingOn(day, w);
    if (span && span.start > now) return span;
  }
  return null;
}

/** Camera hours a month this window can use at most, if it ran to the end every night. */
export function monthlyHours(w: EveningWindow): number {
  return (windowMinutes(w) * 30) / 60;
}
