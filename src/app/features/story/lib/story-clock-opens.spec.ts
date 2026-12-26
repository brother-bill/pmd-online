import { gameDayKey } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { clockAllows, type StoryBeatDef, type StoryClockGate, type StorySnapshot } from './campaign';
import { ACT4_WALK_CLOCK } from './campaigns/act4.campaign';
import { LONG_WALK_CLOCK } from './campaigns/act3.campaign';
import { clockOpensAt } from './story-clock-opens';
import { duskKey } from './story-dusk';

/** Does the game's own rule let the beat in at this instant? */
function allowed(clock: StoryClockGate, playedOn: string, at: Date): boolean {
    const beat = { id: 'x', clock, home: { kind: 'hub' } } as StoryBeatDef;
    const reading = { today: gameDayKey(at), dusk: duskKey(at), source: 'server', playedOn: { [clock.after]: playedOn } };
    return clockAllows(beat, { clock: reading } as unknown as StorySnapshot);
}

describe('when a story clock opens, as an instant', () => {
    it('the Long Walk: 19:00 New York on the day after the evening the refusal played in', () => {
        expect(clockOpensAt(LONG_WALK_CLOCK, '2026-12-24')).toEqual(new Date('2026-12-26T00:00:00Z')); // EST
        expect(clockOpensAt(LONG_WALK_CLOCK, '2026-07-03')).toEqual(new Date('2026-07-04T23:00:00Z')); // EDT
    });

    it('a game-day wait: 02:00 New York on the next day', () => {
        expect(clockOpensAt(ACT4_WALK_CLOCK, '2026-12-24')).toEqual(new Date('2026-12-25T07:00:00Z'));
        expect(clockOpensAt(ACT4_WALK_CLOCK, '2026-07-03')).toEqual(new Date('2026-07-04T06:00:00Z'));
    });

    // Around both New York clock changes of 2026 (8 Mar, 1 Nov), a year's end and plain days.
    it.each(['2026-03-06', '2026-03-07', '2026-03-08', '2026-07-03', '2026-10-30', '2026-10-31', '2026-11-01', '2026-12-31'])(
        'is the very instant `clockAllows` turns true (%s)',
        playedOn => {
            for (const clock of [LONG_WALK_CLOCK, ACT4_WALK_CLOCK]) {
                const at = clockOpensAt(clock, playedOn)!;
                expect(allowed(clock, playedOn, at), clock.kind).toBe(true);
                expect(allowed(clock, playedOn, new Date(at.getTime() - 1)), clock.kind).toBe(false);
            }
        },
    );

    it('a stored day that is no day has no time', () => {
        expect(clockOpensAt(LONG_WALK_CLOCK, 'soon')).toBeNull();
        expect(clockOpensAt(LONG_WALK_CLOCK, '')).toBeNull();
    });
});
