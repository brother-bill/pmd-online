import {
    fingerprintDigest,
    fingerprintFloor,
    fingerprintHash,
} from '../../../../../testing/floor-fingerprint';
import { GENERATOR_VERSION } from './generator-version';
import { gameplayRng, randInt, resetGameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';

/**
 * The generator is PURE, and it is VERSIONED (doc 16 tier 3, the
 * prerequisite for shareable rescue codes).
 *
 * Pure: `(dungeon, floor, seed)` is the whole input. Nothing a client did
 * before — another floor, another dungeon, a burnt rng stream, a previous
 * generation in the same process — may reach the floor it builds, because
 * the two clients a code has to agree across never did the same things
 * beforehand. The rescuer walks in off the hub with a fresh stream; the
 * fallen team got there through five floors of their own run.
 *
 * Versioned: when the floor a triple produces changes, GENERATOR_VERSION
 * changes with it, so a code minted before the change is refused by name
 * instead of dropping a rescuer onto a floor that no longer holds the team
 * they came for. `PINNED` below is what gives that rule teeth — it is a
 * tripwire, not a specification of the right floor: if it goes red, the
 * floors moved, and the fix is to re-pin AND bump, in one commit.
 */

/** Fixed floors across the DL range — small, medium and full layouts. */
const CASES = [
    { dungeonId: 'tiny-woods', floor: 3, seed: 123456789 },
    { dungeonId: 'surrounded-sea', floor: 1, seed: -42 },
    { dungeonId: 'sky-tower', floor: 5, seed: 0x5eed1234 },
    // Added with v21: a DL 21 floor that had a Monster House until v22 (36
    // tiles at 46-51, 22-27) and a DL 9 floor, the two bands v21 moved and none of the three
    // above covered.
    { dungeonId: 'sky-tower', floor: 3, seed: 26 },
    { dungeonId: 'lightning-field', floor: 2, seed: 20261219 },
    // Added with v22, which took the house from the Sky Tower floor above: a
    // house under the 5% rule, and one on Explorers of Sky's 40% floor.
    { dungeonId: 'sky-tower', floor: 3, seed: 32 },
    { dungeonId: 'spacial-rift', floor: 23, seed: 10 },
    // And, for v22's loot: a late (DL 61) and a deep (DL 79) floor, whose loot
    // bands and signature items none of the floors above draws from.
    { dungeonId: 'solar-cave', floor: 5, seed: 20261223 },
    { dungeonId: 'howling-forest', floor: 10, seed: 20261223 },
] as const;

/**
 * `fingerprintHash` per case, and the generator version that produced them.
 *
 * Re-pin with the numbers the failure prints. Both halves move together or
 * the assertions below stay red on purpose.
 */
const PINNED_GENERATOR_VERSION = 23;
const PINNED: Record<string, number> = {
    // v2 (#220 merged): the Key and the deposit boxes joined FLOOR_LOOT_POOL,
    // so floor item draws remapped. Tiny Woods' draws stayed inside their
    // runs and its hash did not move — which is worth leaving here, because
    // "one of three unchanged" is what a loot-pool shift looks like and a
    // layout change would have moved all three.
    // v3 (#210 merged): the Grudge Trap joined the trap table, so every
    // trap-TYPE draw remapped — all three moved, and `fingerprintDigest`
    // showed only the trap names changing: same tiles, items, stairs, spawns
    // and rng stream.
    // v4 (G4d): the Blinker Seed, the Eyedrop Seed and the Invisify Orb
    // joined FLOOR_LOOT_POOL with `floorLoot: true` — the v2 shape exactly,
    // three rows further along. All three floors moved this time.
    // v5 (the Link Box, owner 2026-09-22): one more `floorLoot: true` row at
    // weight 2, so the pool grew by two entries and the item draws remapped
    // again — and back to the v2 picture, where only Sky Tower's draws crossed
    // a run boundary.
    // v6 (owner 2026-11-04): the Reviver Seed's loot weight halved, spelled
    // by doubling every other row (pool 240 → 477), so the item draws
    // remapped once more. Only `items` moved in the fingerprints: Tiny Woods
    // and Sky Tower; Surrounded Sea's draws stayed inside their runs.
    // v7 (player report 2026-12-03): a Warp, Gust or Random Trap on the only
    // way to the stairs is moved off it. None of the three pinned floors has
    // one, so no hash moved; the version did, for the floors that do.
    // v8 (owner 2026-12-04): traps and Monster Houses scale with dungeon
    // level (BALANCE.floorHazardsByDL). Tiny Woods (DL 3, no traps, no
    // houses) and Surrounded Sea (DL 12, trap density 3, 15% houses) moved;
    // Sky Tower (DL 21) keeps the old 5 and 20, and its hash did not.
    // v9 (owner 2026-12-04): a seeded 15% of floors lays one extra Wonder
    // Tile (`layBonusWonderTile`). None of the three pinned floors rolls one,
    // so no hash moved; the version did, for the floors that do. The
    // fingerprint does lay it: floor-dressing.spec.ts finds a seed that rolls
    // one and holds the fingerprint's traps to it.
    // v10: buried items exist (`buryItems`, rolled from BURIED_LOOT_TABLE on
    // their own stream) and the fingerprint carries them; the density went
    // 10 → `BALANCE.buriedItemDensity` (3). All three moved, and only in the
    // new `buried` field: each hash with that field left out is v9's.
    // v11 (owner 2026-12-04): a Poké pile is 6 × DL with a small climb per
    // floor, no flat base (`moneyPileCenter`). Only the `poke_money` counts
    // moved, floor piles and buried ones alike; the tiles, item identities,
    // traps and both rng streams are identical. Surrounded Sea's B1F lays no
    // pile, buried or not, so its hash did not move.
    // v12: the Tunnel Wand joined BURIED_LOOT_TABLE (weight 2, total 200 →
    // 202), so buried rolls remapped. Only the `buried` field moved: one
    // Gummi at Tiny Woods, a Sitrus Berry turned TM Dig and a Gummi at Sky
    // Tower. Surrounded Sea's B1F buries nothing, so its hash did not move.
    // v13 (#5821): the four vitamins and the Pretty Box joined
    // FLOOR_LOOT_POOL (477 → 487 entries), so floor item draws remapped.
    // Only `items` moved: Surrounded Sea and Sky Tower; Tiny Woods' draws
    // stayed inside their runs.
    // v14 (owner 2026-12-06): the Huge Apple and the Stamina Band joined
    // FLOOR_LOOT_POOL (pool 487 → 491) and the Golden Apple
    // BURIED_LOOT_TABLE (202 → 203). On top of v13's pool, Surrounded Sea's
    // item draws remapped (its hash moved); the other two stayed in their runs.
    // v15 (owner 2026-12-09, docs/audit/wild-move-variance.md): wild
    // Pokémon roll Explorers of Sky's random moveset, each on its own stream
    // off the floor seed and its id (`wild-moveset.ts`), and the fingerprint
    // carries those rolls (`wildMovesets`). All three moved, and only in that
    // new field: every hash with it left out is v14's.
    // v16 (owner 2026-12-09, docs/audit/loot-pool-sources.md §8): floor
    // items draw money → treasure share → floorLootPool(key), one more
    // gameplay draw an item tile, from the theme × band pools. All three
    // moved, in `items` and the gameplay `stream` only: Tiny Woods (Orchard,
    // beginner), Surrounded Sea (Shore, beginner, an EoS namesake with
    // signature rows) and Sky Tower (Highland, middle).
    // v17 (doc 87 §9.2.4): the layout salt sits BEFORE the floor (a public
    // seed becomes a layout seed on the server), so no floor built from a
    // layout seed moved and no hash below did. The version moved alone, for
    // what a public seed names: generator-version.layout-salt.spec.ts.
    // v18 (never shipped: owner 2026-12-17, it went out inside v19). Its
    // notes stand as measured when it was the newest version.
    // v18 (Discord 2026-12-11): the profile's `fixed_room_id` went 1 → 0, so
    // the generator counts its floors as normal ones. Monster Houses build
    // at last, and its own stairs check runs before it gives a floor back.
    // Tiny Woods (DL 3, no houses) passed that check on its first layout and
    // did not move. Surrounded Sea failed it and built another layout, so
    // every field moved. Sky Tower B5F rolled a Monster House, and with it
    // every field moved too.
    // v18 also carries #6785 (wild movesets roll over each species' modern
    // level-up list instead of the Explorers table). The fingerprint's probe
    // moveset is a fixed list, so that half moved no hash below.
    // v19 (#6643): a floor a LOOKALIKE_LOOT row covers takes a lookalike
    // step after the treasure draw, one more gameplay draw an item tile.
    // Surrounded Sea B1F has ten lookalikes on its rows and moved, in
    // `items` and the gameplay `stream` only (no lookalike landed on it:
    // the later draws shifted). Tiny Woods and Sky Tower have no rows, and
    // neither hash moved. The Y-Ray Specs' deep stall is no part of the
    // fingerprint.
    // v20, two changes in one version. The buried half (player report
    // 2026-12-10): `buryItems` buries only in a wall `canBreakWall` passes,
    // still spending the draws of a flagged wall it passes over. Surrounded
    // Sea B1F moved, in `buried` alone: its Sitrus Berry in the border
    // (55,12) is gone, its other two are 19's. The Monster House half
    // (owner, Discord 2026-12-19): the chances from DL 9 went 10/15/20 →
    // 8/10/12. The roll is drawn whatever the chance, so only a floor whose
    // roll fell between the new and the old chance moved. Sky Tower B5F
    // (DL 21) was one: it no longer builds its house, and every field moved.
    // Tiny Woods (no houses at DL 3, nothing buried in such rock) did not.
    'tiny-woods@3#123456789': 490588333,
    'surrounded-sea@1#-42': 2777848458,
    'sky-tower@5#1592594996': 3529741435,
    // v21 (player report 2026-12-19: six traps in one small room). A Monster
    // House lays at most `houseTrapMax` traps (2 from DL 15, 1 at DL 12-14,
    // none below), and DL 9-11's trap density went 1 → 2 (one trap a floor,
    // owner on #5508). None of the three floors above moved: Tiny Woods lays
    // no traps, Surrounded Sea B1F and Sky Tower B5F build no house. So two
    // floors that do were added. Sky Tower B3F seed 26 has a house that laid
    // four traps on v20 (47,25 48,27 50,25 51,22) and lays two (its hash was
    // 2053463254 on v20). Lightning Field B2F (DL 9) laid no trap on v20 and
    // lays one, a Chestnut Trap at 21,5.
    // v22 (owner 2026-12-22): a Kecleon Shop on 10% of floors, 20 before, and
    // Explorers of Sky's own Monster House chances, 5% elsewhere. Tiny Woods
    // lost its shop, Surrounded Sea B1F (0% now) skips the house draw, which
    // is not spent at 0, and Sky Tower B3F seed 26 lost its house, so each
    // moved from that step on. The other two stand on the same side of both
    // rolls. Two floors with a house were added: seed 32 laid 4 traps with no
    // cap and lays 2, and Spacial Rift's last floor laid 6 and lays 2.
    // v22's loot half (owner 2026-12-23): the Heal Seed's weight 5 → 3, band
    // multipliers for late and deep, and signature items for 30 late
    // dungeons. Compared field by field with the shop and house half alone,
    // only `items` moved, one or two picks a floor: Tiny Woods' Heal Seed is
    // a Warp Seed, Sky Tower B3F seed 26's Sitrus Berry an Oran Berry.
    // Surrounded Sea, Sky Tower B5F and Lightning Field's draws stayed inside
    // their runs. Solar Cave and Howling Forest were added for it.
    'sky-tower@3#26': 4234824124,
    'lightning-field@2#20261219': 2140115401,
    'sky-tower@3#32': 2751270228,
    'spacial-rift@23#10': 1906987541,
    'solar-cave@5#20261223': 3094954605,
    'howling-forest@10#20261223': 60554140,
};

const keyFor = (c: (typeof CASES)[number]) => `${c.dungeonId}@${c.floor}#${c.seed}`;

describe('floor generation is a pure function of (dungeon, floor, seed)', () => {
    afterEach(() => resetGameplayRng());

    it('builds the same floor twice in a row', () => {
        for (const c of CASES) {
            const first = fingerprintFloor(c.dungeonId, c.floor, c.seed);
            const second = fingerprintFloor(c.dungeonId, c.floor, c.seed);
            expect(second).toEqual(first);
            // Sanity: a real floor, not an empty grid two empty grids agree on
            expect(first.walkable).toBeGreaterThan(50);
            expect(first.stairs).not.toBe('-1,-1');
        }
    });

    it('is unaffected by whatever the client did first', () => {
        const target = CASES[0];
        const clean = fingerprintFloor(target.dungeonId, target.floor, target.seed);

        // A rescuer arrives mid-session: other floors generated, a burnt
        // gameplay stream, a different dungeon's props in the last call.
        seedGameplayRng(999);
        for (let i = 0; i < 97; i++) randInt(100);
        fingerprintFloor('sky-tower', 2, 777);
        fingerprintFloor('tiny-woods', 1, target.seed);
        resetGameplayRng();
        for (let i = 0; i < 13; i++) gameplayRng();

        expect(fingerprintFloor(target.dungeonId, target.floor, target.seed)).toEqual(clean);
    });

    it('gives different floors to different seeds, dungeons and floor numbers', () => {
        const base = CASES[0];
        const digests = new Set(
            [
                fingerprintFloor(base.dungeonId, base.floor, base.seed),
                fingerprintFloor(base.dungeonId, base.floor, base.seed + 1),
                fingerprintFloor(base.dungeonId, base.floor + 1, base.seed),
                fingerprintFloor('frosty-forest', base.floor, base.seed),
            ].map(fingerprintDigest),
        );
        expect(digests.size).toBe(4);
    });

    it('covers the things a shared floor is made of', () => {
        // If a field here stops being populated the fingerprint quietly
        // stops guarding it, which is the failure mode a tripwire cannot
        // report on itself.
        const print = fingerprintFloor('sky-tower', 5, 0x5eed1234);
        expect(print.items.length).toBeGreaterThan(0);
        expect(print.buried.length).toBeGreaterThan(0);
        expect(print.spawnTiles.length).toBeGreaterThan(0);
        expect(print.stairTiles.length).toBeGreaterThan(0);
        expect(print.stream.split(',')).toHaveLength(32);
        // One probe moveset per opening body, and not one roll for them all.
        const movesets = print.wildMovesets.split('|');
        expect(movesets.every(m => m.length === 4)).toBe(true);
        expect(new Set(movesets).size).toBeGreaterThan(1);
    });

    it('names a dungeon that is not in the registry', () => {
        expect(() => fingerprintFloor('no-such-place', 1, 1)).toThrow(/no dungeon/);
    });
});

describe('GENERATOR_VERSION travels with the floors', () => {
    it('is pinned to the floors below', () => {
        expect(GENERATOR_VERSION).toBe(PINNED_GENERATOR_VERSION);
    });

    it('still builds the exact floors this version promises', () => {
        const built: Record<string, number> = {};
        for (const c of CASES) {
            built[keyFor(c)] = fingerprintHash(fingerprintFloor(c.dungeonId, c.floor, c.seed));
        }
        // A red line here means floors moved. Re-pin these literals AND bump
        // GENERATOR_VERSION (+ PINNED_GENERATOR_VERSION) together — see
        // generator-version.ts. `fingerprintDigest` prints what actually
        // changed when you need to know which part moved.
        expect(built).toEqual(PINNED);
    });

    it('describes floors the registry actually has', () => {
        for (const c of CASES) {
            const def = getDungeonById(c.dungeonId);
            expect(def).toBeDefined();
            expect(c.floor).toBeLessThanOrEqual(def!.floors);
        }
    });
});
