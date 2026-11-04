import { describe, expect, it } from 'vitest';
import { STORY_DUSK_MINUTE, duskKey, isEveningAt, isNightAt } from './story-dusk';

/** New York wall-clock instants, written as UTC with the zone's offset that day. */
const ny = (iso: string, offsetHours: 4 | 5): Date => new Date(new Date(`${iso}Z`).getTime() + offsetHours * 3_600_000);

describe('the story evening (doc 70 §15.3)', () => {
    it('starts at the lighting cycle dusk, 19:00', () => {
        expect(STORY_DUSK_MINUTE).toBe(19 * 60);
    });

    it('is the date of the last dusk that has begun', () => {
        // 3 Nov 2026: New York is on EST (UTC-5).
        expect(duskKey(ny('2026-11-03T12:00:00', 5))).toBe('2026-11-02');
        expect(duskKey(ny('2026-11-03T18:59:00', 5))).toBe('2026-11-02');
        expect(duskKey(ny('2026-11-03T19:00:00', 5))).toBe('2026-11-03');
        expect(duskKey(ny('2026-11-03T23:30:00', 5))).toBe('2026-11-03');
        // After midnight, before the game day's 02:00 start, and after it: still that evening.
        expect(duskKey(ny('2026-11-04T01:30:00', 5))).toBe('2026-11-03');
        expect(duskKey(ny('2026-11-04T03:00:00', 5))).toBe('2026-11-03');
        expect(duskKey(ny('2026-11-04T18:00:00', 5))).toBe('2026-11-03');
        expect(duskKey(ny('2026-11-04T19:05:00', 5))).toBe('2026-11-04');
    });

    it('holds across a clock change (DST ended 1 Nov 2026; began 8 Mar 2026)', () => {
        // The evening of 31 Oct (EDT) runs through the fall-back night into 1 Nov (EST).
        expect(duskKey(ny('2026-10-31T19:30:00', 4))).toBe('2026-10-31');
        expect(duskKey(ny('2026-11-01T12:00:00', 5))).toBe('2026-10-31');
        expect(duskKey(ny('2026-11-01T19:00:00', 5))).toBe('2026-11-01');
        // Spring forward: 7 Mar is EST, 8 Mar EDT.
        expect(duskKey(ny('2026-03-07T20:00:00', 5))).toBe('2026-03-07');
        expect(duskKey(ny('2026-03-08T18:59:00', 4))).toBe('2026-03-07');
        expect(duskKey(ny('2026-03-08T19:00:00', 4))).toBe('2026-03-08');
    });

    it('tells evening and night apart for staging', () => {
        expect(isEveningAt(ny('2026-11-03T19:30:00', 5))).toBe(true);
        expect(isEveningAt(ny('2026-11-03T12:00:00', 5))).toBe(false);
        expect(isNightAt(ny('2026-11-03T19:30:00', 5))).toBe(false);
        expect(isNightAt(ny('2026-11-03T21:30:00', 5))).toBe(true);
        expect(isNightAt(ny('2026-11-04T04:00:00', 5))).toBe(true);
        expect(isNightAt(ny('2026-11-04T06:00:00', 5))).toBe(false);
    });
});
