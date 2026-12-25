import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_SEGMENT_FLOORS, isPitBossFloor, pitDungeonLevel, pitFloorInBand, pitSegmentDef, pitSegmentSlot } from '../../../shared/config/pit-config';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { bossHpMultiplier } from '../../multiplayer/lib/run-entrants';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { isReplicatedEnemyId } from './turn-system/entity-types';
import {
    isPitMiniBossId,
    pitMiniBossAsks,
    pitMiniBossHpScale,
    pitMiniBossId,
    pitMiniBossItems,
    pitMiniBossShiny,
    pitMiniBossSpecies,
} from './pit-mini-boss';

/** Who guards the Pit's stairs, how tough it is and what it gives (doc 103 §2, §3). */

/** The species of `floor`'s wild Pokémon, as `DungeonRunService.buildEnemyPool` names them with no rest floor near. */
function poolOf(floor: number): string[] {
    const def = pitSegmentDef(floor);
    const slot = pitSegmentSlot(1, floor, { ...BALANCE.pitRest, enabled: false }, { ...BALANCE.pitMiniBoss, enabled: true });
    return DUNGEON_SPAWN_TABLES[def.id]
        .filter(entry => pitFloorInBand(floor, entry.floors, def.floors, slot) && getPMDSpriteInfo(entry.species).spriteId !== '0000')
        .map(entry => entry.species);
}

const SEEDS = Array.from({ length: 60 }, (_, i) => Math.imul(i + 1, 0x9e3779b1));
const WHOLE_CYCLE = Array.from({ length: (DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS) / 10 }, (_, i) => (i + 1) * 10)
    .filter(floor => !isPitBossFloor(floor));

describe('who the mini boss is', () => {
    it.each([
        [10, ['Deerling', 'Dwebble', 'Litleo']],
        [20, ['Archen', 'Gligar', 'Yanma']],
        [30, ['Elgyem', 'Espurr', 'Misdreavus']],
        [40, ['Growlithe', 'Kabuto', 'Lileep']],
        [60, ['Drifloon', 'Larvesta', 'Porygon']],
        [120, ['Ninjask', 'Rhydon', 'Tyranitar']],
        [130, ['Crobat', 'Metagross', 'Salamence']],
    ])('floor %i: one of its three strongest, each of them on some run (doc 103 §2.2)', (floor, strongest) => {
        const met = new Set(SEEDS.map(seed => pitMiniBossSpecies(seed, floor, poolOf(floor))));
        expect([...met].sort()).toEqual(strongest);
    });

    it('guards every tenth floor of the whole cycle, and is never a legendary', () => {
        for (const floor of WHOLE_CYCLE) {
            const pool = poolOf(floor);
            for (const seed of SEEDS.slice(0, 5)) {
                const species = pitMiniBossSpecies(seed, floor, pool);
                expect(species, `floor ${floor}`).not.toBeNull();
                expect(pool).toContain(species);
                expect(isLegendarySpecies(species!), `floor ${floor}: ${species}`).toBe(false);
            }
        }
    });

    it('is the same whatever order a client lists the pool in, or how often a species is in it', () => {
        const pool = poolOf(130);
        for (const seed of SEEDS.slice(0, 20)) {
            const species = pitMiniBossSpecies(seed, 130, pool);
            expect(pitMiniBossSpecies(seed, 130, [...pool].reverse())).toBe(species);
            expect(pitMiniBossSpecies(seed, 130, [...pool, ...pool])).toBe(species);
        }
    });

    it('is nobody on a floor with none to give', () => {
        expect(pitMiniBossSpecies(1, 10, [])).toBeNull();
        expect(pitMiniBossSpecies(1, 10, ['Mewtwo', 'Lugia'])).toBeNull();
    });
});

it('has an id every screen replicates, told apart from a trial\'s and a story\'s', () => {
    expect(isReplicatedEnemyId(pitMiniBossId(10))).toBe(true);
    expect(isPitMiniBossId(pitMiniBossId(130))).toBe(true);
    for (const id of ['boss-0', 'boss-story-corsola-bound', 'enemy-10', 'outlaw-10']) expect(isPitMiniBossId(id)).toBe(false);
});

it('is half as tough as a trial for a team of two, and grows with every partner or teammate (doc 103 §3)', () => {
    expect([0, 1, 2, 3].map(pitMiniBossHpScale)).toEqual([1.5, 2, 2.5, 3]);
    const trial = (extraMembers: number) => bossHpMultiplier({ extraMembers, isSwarm: false, isRaid: false });
    expect(pitMiniBossHpScale(0)).toBe(trial(0) / 2);
    for (let extra = 1; extra < BALANCE.partyMaxPlayers; extra++) expect(pitMiniBossHpScale(extra)).toBeLessThan(trial(extra) / 2);
});

describe('what it gives', () => {
    it('is something on every floor and every run, never a Reviver Seed', () => {
        for (const floor of WHOLE_CYCLE) {
            for (const seed of SEEDS.slice(0, 20)) {
                const items = pitMiniBossItems({ runSeed: seed, coatSalt: 7 }, floor, pitDungeonLevel(floor));
                expect(items.length).toBeGreaterThan(0);
                for (const { itemId, qty } of items) {
                    expect(qty).toBeGreaterThan(0);
                    expect(itemId).not.toBe('reviver_seed');
                }
            }
        }
    });

    it('adds a draw for each one more, and two of one item are one stack', () => {
        let stacked = 0;
        for (const seed of SEEDS) {
            const drawn = (rolls: number) => pitMiniBossItems({ runSeed: seed, coatSalt: 7 }, 120, pitDungeonLevel(120), rolls);
            const count = (rolls: number) => drawn(rolls).reduce((sum, { qty }) => sum + qty, 0);
            expect(drawn(0)).toEqual([]);
            expect(count(2)).toBeGreaterThan(count(1));
            expect(drawn(2)[0].itemId).toBe(drawn(1)[0].itemId);
            expect(new Set(drawn(4).map(({ itemId }) => itemId)).size).toBe(drawn(4).length);
            if (drawn(2).length === 1) stacked++;
        }
        expect(stacked).toBeGreaterThan(0);
    });

    it('is the same after a reload of the floor, and not always the same on another run of the seed', () => {
        const item = (coatSalt: number) => JSON.stringify(pitMiniBossItems({ runSeed: 11, coatSalt }, 40, pitDungeonLevel(40)));
        expect(item(5)).toBe(item(5));
        expect(new Set(Array.from({ length: 30 }, (_, salt) => item(salt + 1))).size).toBeGreaterThan(1);
    });
});

describe('whether it asks to join, and its coat (doc 103 §2.3)', () => {
    const visits = Array.from({ length: 20_000 }, (_, i) => ({ runSeed: Math.imul(i + 1, 0x9e3779b1) >>> 0, coatSalt: i * 7919 }));
    const share = (holds: (visit: (typeof visits)[number]) => boolean) => visits.filter(holds).length / visits.length;

    it('asks one time in five, and up to 40% with rank and a held item', () => {
        expect(share(visit => pitMiniBossAsks(visit, 10, {}))).toBeCloseTo(0.2, 1);
        expect(share(visit => pitMiniBossAsks(visit, 10, { rankBonus: 0.05, itemBonus: 0.1 }))).toBeCloseTo(0.35, 1);
        expect(share(visit => pitMiniBossAsks(visit, 10, { rankBonus: 1, itemBonus: 1 }))).toBeCloseTo(0.4, 1);
    });

    it('is shiny as often as a wild Pokémon, and a shiny one always asks', () => {
        const floors = WHOLE_CYCLE.slice(0, 16);
        const shinies = floors.flatMap(floor => visits.filter(visit => pitMiniBossShiny(visit, floor)).map(visit => ({ visit, floor })));
        const odds = shinies.length / (floors.length * visits.length) / BALANCE.shinySpawnChance;
        expect(odds).toBeGreaterThan(0.75);
        expect(odds).toBeLessThan(1.25);
        expect(shinies.every(({ visit, floor }) => pitMiniBossAsks(visit, floor, {}))).toBe(true);
    });

    it('rolls each floor on its own, and again on another run of a seed played before', () => {
        const answers = (at: (i: number) => boolean) => new Set(Array.from({ length: 60 }, (_, i) => at(i))).size;
        expect(answers(i => pitMiniBossAsks({ runSeed: 11, coatSalt: 5 }, WHOLE_CYCLE[i], {}))).toBe(2);
        expect(answers(coatSalt => pitMiniBossAsks({ runSeed: 11, coatSalt }, 10, {}))).toBe(2);
    });
});
