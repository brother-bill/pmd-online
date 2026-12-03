import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { REST_STOP_LINES, RestHold, restStopReason, type RestWatch } from './rest-hold';
import { enInstant } from '../../../../../testing/en-pack';

/**
 * Wait held (owner 2026-12-02): the stop rules and the tap/hold bookkeeping,
 * apart from the walker. `dungeon-player-wait.spec.ts` drives the chord
 * through the walker's real frame loop.
 */
const watch = (over: Partial<RestWatch> = {}): RestWatch => ({
    hp: 10,
    maxHp: 20,
    hits: 0,
    statuses: [],
    visibleFoes: [],
    ...over,
});

describe('restStopReason', () => {
    it('lets a quiet turn go on, regen and all', () => {
        expect(restStopReason(watch(), watch({ hp: 11 }))).toBeNull();
    });

    it('stops at full HP, and only HP counts', () => {
        expect(restStopReason(watch({ hp: 19 }), watch({ hp: 20 }))).toBe('full');
    });

    it('stops when the leader is hurt, even when regen healed the hit back', () => {
        expect(restStopReason(watch(), watch({ hp: 7 }))).toBe('hurt');
        expect(restStopReason(watch({ hits: 2 }), watch({ hits: 3 }))).toBe('hurt');
        // A hit that ends at full HP is still a hit.
        expect(restStopReason(watch({ hp: 19 }), watch({ hp: 20, hits: 1 }))).toBe('hurt');
    });

    it('stops when a status lands, not when one wears off', () => {
        expect(restStopReason(watch(), watch({ statuses: ['poison'] }))).toBe('status');
        expect(restStopReason(watch({ statuses: ['sleep'] }), watch())).toBeNull();
    });

    it('stops when a foe comes into view, not for one already in view or leaving it', () => {
        expect(restStopReason(watch({ visibleFoes: ['e1'] }), watch({ visibleFoes: ['e1', 'e2'] }))).toBe('foe');
        expect(restStopReason(watch({ visibleFoes: ['e1'] }), watch({ visibleFoes: ['e1'] }))).toBeNull();
        expect(restStopReason(watch({ visibleFoes: ['e1'] }), watch())).toBeNull();
    });

    it('every stop the player did not ask for has an English line', () => {
        for (const key of Object.values(REST_STOP_LINES)) {
            expect(enInstant(key, { name: 'Pikachu' })).not.toBe(key);
        }
        expect(enInstant(REST_STOP_LINES.full, { name: 'Pikachu' })).toBe('Pikachu feels rested.');
        expect(enInstant(REST_STOP_LINES.foe, { name: 'Pikachu' })).toMatch(/^An enemy appeared!/);
    });
});

describe('RestHold', () => {
    const delay = BALANCE.restHoldRepeatDelayMs;

    it('does nothing until the chord is pressed', () => {
        const rest = new RestHold();
        expect(rest.active).toBe(false);
        expect(rest.frame(0, true, true, () => watch())).toBeNull();
    });

    it('one tap is exactly one wait, however soon the next prompt opens', () => {
        const rest = new RestHold();
        rest.press(0);
        expect(rest.frame(0, true, true, () => watch())).toBe('wait');
        // The next prompt is open on the very next frames, the keys still down.
        expect(rest.frame(16, true, true, () => watch())).toBeNull();
        expect(rest.frame(delay - 1, true, true, () => watch())).toBeNull();
        // Let go: the rest ends, with nothing to say.
        expect(rest.frame(delay + 16, false, true, () => watch())).toBe('released');
        expect(rest.active).toBe(false);
        expect(rest.frame(delay + 32, true, true, () => watch())).toBeNull();
    });

    it('held, it waits on every frame the leader may act, and only those', () => {
        const rest = new RestHold();
        rest.press(0);
        expect(rest.frame(0, true, true, () => watch())).toBe('wait');
        expect(rest.frame(delay, true, true, () => watch({ hp: 11 }))).toBe('wait');
        // The round is resolving (co-op: the party has not caught up yet).
        expect(rest.frame(delay + 16, true, false, () => watch({ hp: 11 }))).toBeNull();
        expect(rest.frame(delay + 32, true, false, () => watch({ hp: 11 }))).toBeNull();
        expect(rest.frame(delay + 48, true, true, () => watch({ hp: 12 }))).toBe('wait');
    });

    it('a press made while the prompt is closed waits for it, and a release before it waits nowhere', () => {
        const rest = new RestHold();
        rest.press(0);
        expect(rest.frame(0, true, false, () => watch())).toBeNull();
        expect(rest.frame(16, true, true, () => watch())).toBe('wait');

        rest.press(1000);
        expect(rest.frame(1000, true, false, () => watch())).toBeNull();
        expect(rest.frame(1016, false, false, () => watch())).toBe('released');
        expect(rest.frame(1032, true, true, () => watch())).toBeNull();
    });

    it.each([
        ['full', watch({ hp: 20 })],
        ['hurt', watch({ hp: 9 })],
        ['status', watch({ statuses: ['paralysis'] })],
        ['foe', watch({ visibleFoes: ['e7'] })],
    ] as const)('ends the hold on %s, and stays ended while the chord is held', (reason, after) => {
        const rest = new RestHold();
        let now = watch();
        rest.press(0);
        expect(rest.frame(0, true, true, () => now)).toBe('wait');
        now = after;
        expect(rest.frame(delay, true, true, () => now)).toBe(reason);
        expect(rest.active).toBe(false);
        expect(rest.frame(delay + 16, true, true, () => now)).toBeNull();
    });

    it('compares each turn with the one before, not with the start', () => {
        const rest = new RestHold();
        let now = watch({ visibleFoes: ['e1'] });
        rest.press(0);
        expect(rest.frame(0, true, true, () => now)).toBe('wait');
        now = watch({ hp: 11, visibleFoes: ['e1'] });
        expect(rest.frame(delay, true, true, () => now)).toBe('wait');
        // e1 wandered off; then comes back. That is an enemy appearing.
        now = watch({ hp: 11 });
        expect(rest.frame(delay + 16, true, true, () => now)).toBe('wait');
        now = watch({ hp: 11, visibleFoes: ['e1'] });
        expect(rest.frame(delay + 32, true, true, () => now)).toBe('foe');
    });

    it('with nothing to watch, a press is one wait and a hold adds none', () => {
        const rest = new RestHold();
        rest.press(0);
        expect(rest.frame(0, true, true)).toBe('wait');
        expect(rest.frame(delay * 2, true, true)).toBeNull();
        expect(rest.active).toBe(false);
    });
});
