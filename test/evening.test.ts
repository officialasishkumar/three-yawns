import { describe, expect, it } from 'vitest';
import { Evening } from '../src/core/evening';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 26, 18, 10); // any fixed instant

describe('Evening', () => {
  it('fills the moon by thirds and brings bedtime at the third yawn', () => {
    const e = new Evening();
    expect(e.snapshot(T0).stage).toBe(0);
    expect(e.yawn(T0)).toBe(false);
    expect(e.snapshot(T0).stage).toBe(1);
    expect(e.yawn(T0 + 4 * MIN)).toBe(false);
    expect(e.snapshot(T0 + 4 * MIN)).toMatchObject({ stage: 2, phase: 'watching' });
    expect(e.yawn(T0 + 11 * MIN)).toBe(true);
    expect(e.snapshot(T0 + 11 * MIN)).toMatchObject({ stage: 3, phase: 'bedtime', bedtimeAt: T0 + 11 * MIN });
  });

  it('only counts yawns from the last twenty minutes, so the moon wanes', () => {
    const e = new Evening();
    e.yawn(T0);
    e.yawn(T0 + 5 * MIN);
    expect(e.snapshot(T0 + 5 * MIN).wanesAt).toBe(T0 + 20 * MIN);
    expect(e.snapshot(T0 + 21 * MIN).stage).toBe(1);
    expect(e.snapshot(T0 + 26 * MIN).stage).toBe(0);
    // A third yawn after the first has dropped out is only the second that counts.
    expect(e.yawn(T0 + 22 * MIN)).toBe(false);
    expect(e.snapshot(T0 + 22 * MIN)).toMatchObject({ stage: 2, phase: 'watching' });
    expect(e.snapshot(T0 + 22 * MIN).yawns).toHaveLength(3);
  });

  it('"not yet" lifts the dim and the next yawn brings it back', () => {
    const e = new Evening();
    e.yawn(T0);
    e.yawn(T0 + MIN);
    e.yawn(T0 + 2 * MIN);
    e.notYet();
    expect(e.snapshot(T0 + 3 * MIN)).toMatchObject({ phase: 'not-yet', stage: 3, notYets: 1 });
    // Even an hour later, one yawn is enough.
    expect(e.yawn(T0 + 62 * MIN)).toBe(true);
    expect(e.snapshot(T0 + 62 * MIN)).toMatchObject({ phase: 'bedtime', bedtimeAt: T0 + 2 * MIN });
  });

  it('ends the night when the list is done and ignores later yawns', () => {
    const e = new Evening();
    e.yawn(T0);
    e.yawn(T0 + MIN);
    e.yawn(T0 + 2 * MIN);
    e.listDone(T0 + 5 * MIN);
    expect(e.snapshot(T0 + 6 * MIN)).toMatchObject({ phase: 'done', doneAt: T0 + 5 * MIN });
    expect(e.yawn(T0 + 7 * MIN)).toBe(false);
    expect(e.snapshot(T0 + 7 * MIN).yawns).toHaveLength(3);
  });

  it('restores a night that was interrupted', () => {
    const e = new Evening();
    e.yawn(T0);
    e.yawn(T0 + MIN);
    const again = new Evening({}, e.snapshot(T0 + MIN));
    expect(again.yawn(T0 + 2 * MIN)).toBe(true);
  });

  it('can be set to a different count and window', () => {
    const e = new Evening({ needed: 2, windowMs: 5 * MIN });
    e.yawn(T0);
    expect(e.yawn(T0 + 6 * MIN)).toBe(false);
    expect(e.yawn(T0 + 7 * MIN)).toBe(true);
  });
});
