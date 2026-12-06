import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    shouldFollowEscape,
    StrandedDownWatch,
    teammateStillStanding,
} from './coop-downed-exit';

/**
 * Discord report 2026-12-04: the leader used an Escape Orb after a teammate
 * fell, and the teammate stayed in the dungeon for good. A downed player
 * leaves with an escaper, and leaves as a defeat when nobody is left
 * standing to revive them (doc 10 §5).
 */
describe('teammateStillStanding', () => {
    it('counts a teammate on their feet in the dungeon', () => {
        expect(teammateStillStanding([{ hp: 12, location: 'dungeon' }])).toBe(true);
    });

    it('reads an absent location as a dungeon floor (an older peer)', () => {
        expect(teammateStillStanding([{ hp: 12 }])).toBe(true);
    });

    it('does not count a fallen teammate, or one already back in town', () => {
        // The escaper's own presence once the orb took them home: whole
        // again (`applyTownVitals`), and not in the dungeon.
        expect(
            teammateStillStanding([
                { hp: 0, location: 'dungeon' },
                { hp: 40, location: 'hub' },
            ]),
        ).toBe(false);
        expect(teammateStillStanding([])).toBe(false);
    });
});

describe('shouldFollowEscape', () => {
    const self = { downed: true, runOpen: true, floor: 3, dungeon: 'tiny-woods' };
    const escape = { floor: 3, dungeon: 'tiny-woods' };

    it('carries a downed teammate on the escaper\'s floor out', () => {
        expect(shouldFollowEscape(escape, self)).toBe(true);
    });

    it('never pulls a standing teammate out of their own run', () => {
        expect(shouldFollowEscape(escape, { ...self, downed: false })).toBe(false);
    });

    it('ignores an escape from another floor or another dungeon', () => {
        expect(shouldFollowEscape({ ...escape, floor: 2 }, self)).toBe(false);
        expect(shouldFollowEscape({ ...escape, dungeon: 'thunderwave-cave' }, self)).toBe(false);
    });

    it('does nothing once the run already ended here', () => {
        expect(shouldFollowEscape(escape, { ...self, runOpen: false })).toBe(false);
    });
});

describe('StrandedDownWatch', () => {
    const grace = BALANCE.coopStrandedGraceMs;

    it('ends the run once, after the grace, when nobody is left standing', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, false)).toBe(false);
        expect(watch.observe(grace - 1, true, false)).toBe(false);
        expect(watch.observe(grace, true, false)).toBe(true);
        expect(watch.observe(grace + 500, true, false)).toBe(false);
    });

    it('never fires while a teammate still stands', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, true)).toBe(false);
        expect(watch.observe(grace * 10, true, true)).toBe(false);
    });

    it('starts the clock over when a teammate turns up again (one late heartbeat)', () => {
        const watch = new StrandedDownWatch();
        watch.observe(0, true, false);
        watch.observe(grace - 1, true, true);
        expect(watch.observe(grace, true, false)).toBe(false);
        expect(watch.observe(grace * 2 - 1, true, false)).toBe(false);
        expect(watch.observe(grace * 2, true, false)).toBe(true);
    });

    it('never fires for a player on their feet, and a revive starts it over', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, false, false)).toBe(false);
        expect(watch.observe(grace * 10, false, false)).toBe(false);
        watch.observe(0, true, false);
        watch.observe(grace - 1, false, false);
        expect(watch.observe(grace, true, false)).toBe(false);
    });

    it('reset clears a pending strand (a new floor, the scene leaving)', () => {
        const watch = new StrandedDownWatch(100);
        watch.observe(0, true, false);
        watch.reset();
        expect(watch.observe(100, true, false)).toBe(false);
        expect(watch.observe(200, true, false)).toBe(true);
    });
});
