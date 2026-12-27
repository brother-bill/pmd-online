import { describe, expect, it } from 'vitest';
import { ALLY_PICKUP_GENERATOR, allyPickupPlays, isKeptForLeader, type AllyPickupRun } from './ally-pickup';

/** What a run keeps for the leader when an ally with Item Gatherer steps on it. */
const AT = { x: 10, y: 10 };
const run = (over: Partial<AllyPickupRun> = {}): AllyPickupRun => ({ seeded: false, jobs: [], party: null, ...over });
const kept = (over: Partial<AllyPickupRun> = {}, itemKey = 'oran_berry') =>
    isKeptForLeader(AT, itemKey, run(over), ALLY_PICKUP_GENERATOR);

describe('ally pickup on a seeded run', () => {
    it('starts with its generator, so no week changes under its players', () => {
        // 22's days are being played: every build on it plays them alike.
        expect(allyPickupPlays(true, 22)).toBe(false);
        expect(allyPickupPlays(true, ALLY_PICKUP_GENERATOR - 1)).toBe(false);
        expect(allyPickupPlays(true, ALLY_PICKUP_GENERATOR)).toBe(true);
        expect(isKeptForLeader(AT, 'oran_berry', run({ seeded: true }), 22)).toBe(true);
    });

    it('is on at once everywhere else', () => {
        expect(allyPickupPlays(false, 22)).toBe(true);
        expect(isKeptForLeader(AT, 'oran_berry', run(), 22)).toBe(false);
    });
});

describe('what a run keeps for its leader', () => {
    it('any copy of what an open job asks for, until the job is done', () => {
        for (const type of ['find-item', 'deliver-item'] as const) {
            const mission = { type, target: 'oran_berry' };
            expect(kept({ jobs: [{ mission, done: false }] }), type).toBe(true);
            expect(kept({ jobs: [{ mission, done: false }] }, 'apple_red'), type).toBe(false);
            expect(kept({ jobs: [{ mission, done: true }] }), type).toBe(false);
        }
        expect(kept({ jobs: [{ mission: { type: 'rescue', target: 'oran_berry' }, done: false }] })).toBe(false);
    });

    it('in a party, what the floor host would refuse: out of reach, or a downed leader’s', () => {
        const party = { leaderAt: { x: 0, y: 10 }, leaderDown: false, reach: 10 };
        expect(kept({ party })).toBe(false);
        expect(kept({ party: { ...party, reach: 9 } })).toBe(true);
        expect(kept({ party: { ...party, reach: Infinity } })).toBe(false);
        expect(kept({ party: { ...party, leaderDown: true } })).toBe(true);
    });
});
