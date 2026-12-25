/**
 * One evening's rules.
 *
 *   yawn 1 inside the window  → the moon is a third full
 *   yawn 2                    → two thirds, the screen warms
 *   yawn 3                    → bedtime: the screen dims and the list appears
 *
 * Only yawns from the last twenty minutes count, so the moon wanes again if they stop.
 * "Not yet" lifts the dim; the next yawn brings it back. Ticking the whole list ends the night.
 */

export type Phase = 'watching' | 'bedtime' | 'not-yet' | 'done';

export interface EveningRules {
  /** Yawns older than this no longer count towards bedtime. */
  windowMs: number;
  /** Yawns needed inside the window. */
  needed: number;
}

export const DEFAULT_RULES: EveningRules = { windowMs: 20 * 60_000, needed: 3 };

export interface EveningSnapshot {
  phase: Phase;
  /** Yawns that count right now, capped at `needed`. Drives the moon. */
  stage: number;
  needed: number;
  /** Every yawn tonight, oldest first (ms since epoch). */
  yawns: number[];
  /** When the list was first shown tonight. */
  bedtimeAt: number | null;
  /** How many times "not yet" was chosen. */
  notYets: number;
  /** When the whole list was ticked. */
  doneAt: number | null;
  /** When the oldest counting yawn drops out of the window, if any counts. */
  wanesAt: number | null;
}

export class Evening {
  readonly rules: EveningRules;
  private phase: Phase = 'watching';
  private yawns: number[] = [];
  private bedtimeAt: number | null = null;
  private notYets = 0;
  private doneAt: number | null = null;

  constructor(rules: Partial<EveningRules> = {}, restore?: Partial<EveningSnapshot>) {
    this.rules = { ...DEFAULT_RULES, ...rules };
    if (restore) {
      this.phase = restore.phase ?? 'watching';
      this.yawns = [...(restore.yawns ?? [])];
      this.bedtimeAt = restore.bedtimeAt ?? null;
      this.notYets = restore.notYets ?? 0;
      this.doneAt = restore.doneAt ?? null;
    }
  }

  private counting(now: number): number[] {
    return this.yawns.filter((t) => t > now - this.rules.windowMs && t <= now);
  }

  snapshot(now: number): EveningSnapshot {
    const counting = this.counting(now);
    const held = this.phase !== 'watching';
    return {
      phase: this.phase,
      // Once bedtime has been reached the moon stays full for the rest of the night.
      stage: held ? this.rules.needed : Math.min(counting.length, this.rules.needed),
      needed: this.rules.needed,
      yawns: [...this.yawns],
      bedtimeAt: this.bedtimeAt,
      notYets: this.notYets,
      doneAt: this.doneAt,
      wanesAt: !held && counting.length > 0 ? counting[0]! + this.rules.windowMs : null,
    };
  }

  /** A yawn was counted at `t`. Returns true when this yawn brings bedtime. */
  yawn(t: number): boolean {
    if (this.phase === 'done') return false;
    this.yawns.push(t);
    if (this.phase === 'bedtime') return false;
    if (this.phase === 'not-yet' || this.counting(t).length >= this.rules.needed) {
      this.phase = 'bedtime';
      this.bedtimeAt ??= t;
      return true;
    }
    return false;
  }

  /** "Not yet": lift the dim. The next yawn brings it back. */
  notYet(): void {
    if (this.phase !== 'bedtime') return;
    this.phase = 'not-yet';
    this.notYets++;
  }

  /** The whole list is ticked. */
  listDone(t: number): void {
    if (this.phase !== 'bedtime') return;
    this.phase = 'done';
    this.doneAt = t;
  }
}
