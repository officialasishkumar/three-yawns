import { describe, expect, it } from 'vitest';
import { currentSpan, monthlyHours, nextSpan, parseHm, windowMinutes } from '../src/core/window';

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('the evening window', () => {
  const w = { start: '23:00', end: '00:30' };

  it('reads times and lengths, across midnight too', () => {
    expect(parseHm('23:05')).toBe(23 * 60 + 5);
    expect(parseHm('7:00')).toBe(420);
    expect(parseHm('24:00')).toBeNull();
    expect(parseHm('late')).toBeNull();
    expect(windowMinutes(w)).toBe(90);
    expect(windowMinutes({ start: '21:00', end: '22:15' })).toBe(75);
    expect(monthlyHours({ start: '23:00', end: '00:00' })).toBe(30);
  });

  it('knows when now is inside the window, before and after midnight', () => {
    expect(currentSpan(at(2026, 12, 26, 22, 59), w)).toBeNull();
    const before = currentSpan(at(2026, 12, 26, 23, 10), w)!;
    expect(before.nightId).toBe('2026-12-26');
    const after = currentSpan(at(2026, 12, 27, 0, 20), w)!;
    // After midnight it is still the night that began the day before.
    expect(after.nightId).toBe('2026-12-26');
    expect(after.start).toBe(before.start);
    expect(after.end - after.start).toBe(90 * 60_000);
    expect(currentSpan(at(2026, 12, 27, 0, 30), w)).toBeNull();
  });

  it('finds the next window', () => {
    expect(nextSpan(at(2026, 12, 26, 12), w)!.start).toBe(at(2026, 12, 26, 23));
    expect(nextSpan(at(2026, 12, 26, 23, 30), w)!.start).toBe(at(2026, 12, 27, 23));
  });

  it('gives no window for times it cannot read', () => {
    expect(currentSpan(Date.now(), { start: 'x', end: 'y' })).toBeNull();
    expect(nextSpan(Date.now(), { start: 'x', end: 'y' })).toBeNull();
  });
});
