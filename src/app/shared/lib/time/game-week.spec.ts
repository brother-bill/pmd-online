import { describe, expect, it } from 'vitest';
import { gameWeekKey } from '@singularity/pmd-contracts';
import { nextGameWeekRollover } from './game-week';

const at = (iso: string) => new Date(iso);

describe('nextGameWeekRollover', () => {
    it('is the next Monday 02:00 New York, from anywhere in the week', () => {
        // 2026-W45 runs from Monday 2026-11-02 07:00Z (02:00 EST) to Monday 2026-11-09 07:00Z.
        for (const iso of ['2026-11-02T07:00:00Z', '2026-11-05T15:30:00Z', '2026-11-08T23:00:00Z', '2026-11-09T06:59:59Z']) {
            expect(nextGameWeekRollover(at(iso)).toISOString(), iso).toBe('2026-11-09T07:00:00.000Z');
        }
        expect(gameWeekKey(at('2026-11-09T06:59:59Z'))).toBe('2026-W45');
        expect(gameWeekKey(at('2026-11-09T07:00:00Z'))).toBe('2026-W46');
    });

    it('lands on 02:00 EDT (06:00Z) in summer', () => {
        expect(nextGameWeekRollover(at('2026-10-08T12:00:00Z')).toISOString()).toBe('2026-10-12T06:00:00.000Z');
    });

    it('crosses the fall-back Sunday exactly', () => {
        // The week of Monday 2026-10-26 holds Sunday 2026-11-01, when New York falls back.
        expect(nextGameWeekRollover(at('2026-10-28T12:00:00Z')).toISOString()).toBe('2026-11-02T07:00:00.000Z');
    });

    it('crosses the ISO week-year at New Year', () => {
        // Friday 2027-01-01 is in 2026-W53; 2027-W01 starts Monday 2027-01-04 07:00Z.
        expect(nextGameWeekRollover(at('2027-01-01T12:00:00Z')).toISOString()).toBe('2027-01-04T07:00:00.000Z');
    });
});
