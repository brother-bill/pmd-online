import { gameCivilMinutes } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    EVOLUTION_HOURS,
    evolutionHourAt,
    evolutionHourAtMinute,
    evolutionHourSpan,
    evolutionHourWindow,
} from './evolution-hours';

/** A New York civil minute of the day, `hh:mm`. */
const at = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
};

const keyframe = (phase: string): number => BALANCE.lighting.keyframes.find(row => row.phase === phase)!.minute;

describe('evolution hours: the game clock windows (owner 2026-12-14, Rockruff)', () => {
    it('reads each window off the lighting keyframes, never its own hours', () => {
        expect(evolutionHourWindow('day')).toEqual({ start: keyframe('dawn'), end: keyframe('dusk') });
        expect(evolutionHourWindow('dusk')).toEqual({ start: keyframe('dusk'), end: keyframe('night') });
        expect(evolutionHourWindow('night')).toEqual({ start: keyframe('night'), end: keyframe('dawn') });
        // Today's sky: 05:00, 19:00, 21:00.
        expect([keyframe('dawn'), keyframe('dusk'), keyframe('night')]).toEqual([at('05:00'), at('19:00'), at('21:00')]);
    });

    it.each([
        // Each band, and both of its edges: the first minute in, the last minute in.
        ['05:00', 'day'],
        ['12:00', 'day'],
        ['18:59', 'day'],
        ['19:00', 'dusk'],
        ['20:00', 'dusk'],
        ['20:59', 'dusk'],
        ['21:00', 'night'],
        ['00:00', 'night'],
        ['04:59', 'night'],
    ] as const)('%s New York time is %s', (hhmm, hour) => {
        expect(evolutionHourAtMinute(at(hhmm))).toBe(hour);
    });

    it('covers every minute of the day exactly once', () => {
        const counts = { day: 0, dusk: 0, night: 0 };
        for (let minute = 0; minute < 24 * 60; minute++) counts[evolutionHourAtMinute(minute)]++;
        expect(counts).toEqual({
            day: keyframe('dusk') - keyframe('dawn'),
            dusk: keyframe('night') - keyframe('dusk'),
            night: 24 * 60 - keyframe('night') + keyframe('dawn'),
        });
        expect(EVOLUTION_HOURS).toEqual(['day', 'dusk', 'night']);
    });

    it('reads an instant on the New York wall clock, in winter and in summer', () => {
        // December is EST (UTC-5): 00:00Z is 19:00 the evening before.
        expect(evolutionHourAt(new Date('2026-12-15T00:00:00Z'))).toBe('dusk');
        expect(evolutionHourAt(new Date('2026-12-14T23:59:00Z'))).toBe('day');
        expect(evolutionHourAt(new Date('2026-12-15T02:00:00Z'))).toBe('night');
        expect(evolutionHourAt(new Date('2026-12-15T09:59:00Z'))).toBe('night');
        expect(evolutionHourAt(new Date('2026-12-15T10:00:00Z'))).toBe('day');
        // July is EDT (UTC-4): the same wall-clock edges an hour earlier in UTC.
        expect(evolutionHourAt(new Date('2026-07-15T23:00:00Z'))).toBe('dusk');
        expect(evolutionHourAt(new Date('2026-07-16T01:00:00Z'))).toBe('night');
        expect(evolutionHourAt(new Date('2026-07-16T09:00:00Z'))).toBe('day');
    });

    describe('evolutionHourSpan: the stretch a player is told about', () => {
        const morning = new Date('2026-12-14T15:00:00Z'); // 10:00 EST

        it('is the open stretch for the window the clock is in', () => {
            expect(evolutionHourSpan('day', morning)).toEqual({
                start: new Date('2026-12-14T10:00:00Z'),
                end: new Date('2026-12-15T00:00:00Z'),
            });
        });

        it('is the next stretch for a window that is shut', () => {
            expect(evolutionHourSpan('dusk', morning)).toEqual({
                start: new Date('2026-12-15T00:00:00Z'),
                end: new Date('2026-12-15T02:00:00Z'),
            });
            expect(evolutionHourSpan('night', morning)).toEqual({
                start: new Date('2026-12-15T02:00:00Z'),
                end: new Date('2026-12-15T10:00:00Z'),
            });
        });

        it('opens on its first minute and is shut on its last', () => {
            const dusk = new Date('2026-12-15T00:00:00Z');
            expect(evolutionHourSpan('dusk', dusk).start).toEqual(dusk);
            // At 19:00 the day window is shut, and its next stretch is tomorrow's.
            expect(evolutionHourSpan('day', dusk).start).toEqual(new Date('2026-12-15T10:00:00Z'));
        });

        it('wraps midnight for the night, and finds it from after midnight too', () => {
            const late = new Date('2026-12-15T06:00:00Z'); // 01:00 EST
            expect(evolutionHourSpan('night', late)).toEqual({
                start: new Date('2026-12-15T02:00:00Z'),
                end: new Date('2026-12-15T10:00:00Z'),
            });
        });

        it('keeps the wall clock across a clock change (1 November 2026, EDT to EST)', () => {
            const noon = new Date('2026-10-31T16:00:00Z'); // 12:00 EDT
            const night = evolutionHourSpan('night', noon);
            expect(night.start).toEqual(new Date('2026-11-01T01:00:00Z')); // 21:00 EDT
            expect(night.end).toEqual(new Date('2026-11-01T10:00:00Z')); // 05:00 EST
            expect(gameCivilMinutes(night.start)).toBe(at('21:00'));
            expect(gameCivilMinutes(night.end)).toBe(at('05:00'));
        });
    });
});
