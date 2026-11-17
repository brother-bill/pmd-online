import { fingerprintFloor } from '../../../../../testing/floor-fingerprint';
import { getDungeonById, getDungeonByIndex } from '../../../../shared/config/dungeon-registry';
import { decodeRescueCode, encodeRescueCode, seedFor } from './rescue-code';
import { gameplayRng, randInt, resetGameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * The whole promise, end to end: a code minted on one client and typed into
 * another puts the second player on the FIRST player's floor (doc 16 tier 3
 * — "a code reproduces byte-identical dungeons for everyone").
 *
 * Two clients are simulated the only way that matters for determinism:
 * client B has done different things first. It ran other floors, burned its
 * gameplay stream, and never saw the run that fell. All it has is twenty
 * letters.
 */
describe('a code entered on a second client reproduces the floor', () => {
    afterEach(() => resetGameplayRng());

    it('lands on the same floor the fallen team fell on', () => {
        // ── client A: a run collapses on floor 4 of Mt. Thunder ──
        const def = getDungeonById('mt-thunder')!;
        const runSeed = 0x13572468;
        const floor = 4;
        const fallen = fingerprintFloor(def.id, floor, runSeed);
        const code = encodeRescueCode({
            kind: 'sos',
            dungeonIndex: def.index,
            floor,
            seed: runSeed,
            species: 25,
        });

        // ── client B: a different session, mid-life ──
        seedGameplayRng(4242);
        for (let i = 0; i < 61; i++) randInt(7);
        fingerprintFloor('tiny-woods', 2, 99);
        for (let i = 0; i < 5; i++) gameplayRng();

        const read = decodeRescueCode(code);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        const there = getDungeonByIndex(read.code.dungeonIndex)!;
        expect(there.id).toBe(def.id);

        const rescuer = fingerprintFloor(there.id, read.code.floor, seedFor(read.code));
        expect(rescuer).toEqual(fallen);
        // Not vacuously equal: a floor with rooms, loot and a way out.
        expect(rescuer.walkable).toBeGreaterThan(50);
        expect(rescuer.stairs).not.toBe('-1,-1');
    });

    it('carries the fallen leader so the rescuer knows who to look for', () => {
        const code = encodeRescueCode({
            kind: 'sos',
            dungeonIndex: 1,
            floor: 2,
            seed: 7,
            species: 448,
        });
        const read = decodeRescueCode(code);
        expect(read.ok && read.code.species).toBe(448);
    });

    it('a code for a different floor is a different floor', () => {
        const def = getDungeonById('mt-thunder')!;
        const a = decodeRescueCode(
            encodeRescueCode({ kind: 'sos', dungeonIndex: def.index, floor: 3, seed: 5 }),
        );
        const b = decodeRescueCode(
            encodeRescueCode({ kind: 'sos', dungeonIndex: def.index, floor: 4, seed: 5 }),
        );
        expect(a.ok && b.ok).toBe(true);
        if (!a.ok || !b.ok) return;
        expect(fingerprintFloor(def.id, a.code.floor, seedFor(a.code))).not.toEqual(
            fingerprintFloor(def.id, b.code.floor, seedFor(b.code)),
        );
    });

    it('round-trips every dungeon in the registry through the dungeon field', () => {
        // The 8-bit dungeon field has to cover the whole 104-dungeon chain,
        // and the index → id mapping has to survive the trip both ways.
        for (let index = 1; ; index++) {
            const dungeon = getDungeonByIndex(index);
            if (!dungeon) break;
            const read = decodeRescueCode(
                encodeRescueCode({ kind: 'sos', dungeonIndex: index, floor: 1, seed: index }),
            );
            expect(read.ok).toBe(true);
            if (!read.ok) return;
            expect(getDungeonByIndex(read.code.dungeonIndex)?.id).toBe(dungeon.id);
        }
    });
});

describe('a mission code gives every save the same run', () => {
    afterEach(() => resetGameplayRng());

    it('generates the same floors, top to bottom, on two different clients', () => {
        // ── the issuer: picks Mt. Thunder, rolls a seed, mints the code ──
        const def = getDungeonById('mt-thunder')!;
        const runSeed = 0x2c0ffee;
        const code = encodeRescueCode({
            kind: 'mission',
            dungeonIndex: def.index,
            floor: 1,
            seed: runSeed,
        });
        seedGameplayRng(1);
        const issuer = [1, 2, 3].map(floor => fingerprintFloor(def.id, floor, runSeed));

        // ── the friend: another save, another session history ──
        seedGameplayRng(90210);
        for (let i = 0; i < 17; i++) randInt(11);
        fingerprintFloor('tiny-woods', 3, 12345);
        for (let i = 0; i < 9; i++) gameplayRng();

        const read = decodeRescueCode(code);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.code.kind).toBe('mission');
        const there = getDungeonByIndex(read.code.dungeonIndex)!;
        expect(there.id).toBe(def.id);
        const friend = [1, 2, 3].map(floor => fingerprintFloor(there.id, floor, seedFor(read.code)));

        expect(friend).toEqual(issuer);
        // Not vacuous: three real, distinct floors.
        expect(new Set(friend.map(f => JSON.stringify(f))).size).toBe(3);
        for (const floor of friend) expect(floor.walkable).toBeGreaterThan(50);
    });

    it('a different seed is a different run', () => {
        const def = getDungeonById('mt-thunder')!;
        const a = encodeRescueCode({ kind: 'mission', dungeonIndex: def.index, floor: 1, seed: 11 });
        const b = encodeRescueCode({ kind: 'mission', dungeonIndex: def.index, floor: 1, seed: 12 });
        const floorOf = (code: string) => {
            const read = decodeRescueCode(code);
            if (!read.ok) throw new Error(read.error);
            return fingerprintFloor(def.id, 1, seedFor(read.code));
        };
        expect(floorOf(a)).not.toEqual(floorOf(b));
    });
});
