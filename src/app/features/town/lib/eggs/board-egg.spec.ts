import { describe, expect, it } from 'vitest';
import { BOARD_DEEP_FLOORS_FROM_DAY, EGG_BOARD_CHANCE, boardEgg, generateDailyBoard, type Mission } from '@singularity/pmd-contracts';
import { DUNGEON_SPAWN_TABLES } from '../../../dungeon/config/dungeon-spawn-tables.generated';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isLegendarySpecies, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import {
    canHatchFromEgg,
    eggCandidates,
    eggGenderFor,
    eggGrantId,
    eggSpeciesFor,
    noticeEgg,
    type EggNotice,
    type EggSpawnTables,
} from './board-egg';

/**
 * Doc 91 §3: an Egg is a daily notice's "???" reward, its species drawn from
 * the base forms on the notice's floor, its gender from that floor's parity.
 */

const notice = (id: string, over: Partial<EggNotice> = {}): EggNotice => ({
    id,
    kind: 'daily',
    dungeonId: 'test-woods',
    targetFloor: 3,
    ...over,
});

const TABLES: EggSpawnTables = {
    'test-woods': [
        { species: 'Pikachu', weight: 10 },
        { species: 'Raichu', weight: 1 },
        { species: 'Golbat', weight: 10, floors: [1, 3] },
        { species: 'Geodude', weight: 10, floors: [4, 5] },
        { species: 'Kecleon', weight: 1 },
        { species: 'Mew', weight: 1 },
    ],
    'only-kecleon': [{ species: 'Kecleon', weight: 1 }],
};

/** Notice ids `boardEgg` picks, from real-looking daily ids. */
const EGG_IDS = Array.from({ length: 4000 }, (_, i) => `daily-2026-12-${i}`).filter(id => boardEgg({ id, kind: 'daily' }));

describe('the board egg (doc 91 §3)', () => {
    it("mirrors pmd-contracts' chance in BALANCE, which never decides it", () => {
        expect(BALANCE.eggs.boardChance).toBe(EGG_BOARD_CHANCE);
    });

    it('keeps the base forms of the floor, without repeats, and leaves the floor bands out', () => {
        // Pikachu and Raichu both walk back to Pichu; Golbat to Zubat; Geodude
        // spawns only on floors 4 and 5.
        expect(eggCandidates({ dungeonId: 'test-woods', targetFloor: 3 }, TABLES)).toEqual(['Pichu', 'Zubat']);
        expect(eggCandidates({ dungeonId: 'test-woods', targetFloor: 4 }, TABLES)).toEqual(['Geodude', 'Pichu']);
    });

    it('never offers a legendary, a mythical or Kecleon', () => {
        expect(canHatchFromEgg('Mew')).toBe(false);
        expect(canHatchFromEgg('Mewtwo')).toBe(false);
        expect(canHatchFromEgg('Kecleon')).toBe(false);
        expect(eggCandidates({ dungeonId: 'only-kecleon', targetFloor: 1 }, TABLES)).toEqual([]);
    });

    it('takes a species newer than EoS only with an egg move it can hatch with (the owner)', () => {
        // Fomantis has egg moves in the owner's list; Klink (Dex 599) has none.
        expect(canHatchFromEgg('Fomantis')).toBe(true);
        expect(canHatchFromEgg('Klink')).toBe(false);
        // An EoS species hatches with its level-1 moves when it has no egg moves.
        expect(canHatchFromEgg('Magikarp')).toBe(true);
        expect(canHatchFromEgg('Ditto')).toBe(true);
        expect(canHatchFromEgg('NotAPokemon')).toBe(false);
    });

    it('draws one candidate uniformly from the notice id, the same every time', () => {
        const counts = new Map<string, number>();
        for (let i = 0; i < 4000; i++) {
            const species = eggSpeciesFor(notice(`n-${i}`), TABLES);
            expect(species === 'Pichu' || species === 'Zubat', String(species)).toBe(true);
            counts.set(species!, (counts.get(species!) ?? 0) + 1);
            expect(eggSpeciesFor(notice(`n-${i}`), TABLES)).toBe(species);
        }
        expect(counts.get('Pichu')! / 4000).toBeCloseTo(0.5, 1);
    });

    it("does not move when the table's order does", () => {
        const reversed: EggSpawnTables = { 'test-woods': [...TABLES['test-woods']].reverse() };
        for (let i = 0; i < 200; i++) {
            expect(eggSpeciesFor(notice(`n-${i}`), reversed)).toBe(eggSpeciesFor(notice(`n-${i}`), TABLES));
        }
    });

    it('gives a male on an odd floor and a female on an even one, where the species has both', () => {
        expect(eggGenderFor('Pichu', 1)).toBe('M');
        expect(eggGenderFor('Pichu', 2)).toBe('F');
        expect(eggGenderFor('Pichu', 5)).toBe('M');
        // One gender kept; genderless is null.
        expect(eggGenderFor('Happiny', 3)).toBe('F');
        expect(eggGenderFor('Tyrogue', 4)).toBe('M');
        expect(eggGenderFor('Magnemite', 3)).toBeNull();
    });

    it('is an Egg only where boardEgg picks the notice and the floor has a candidate', () => {
        expect(EGG_IDS.length).toBeGreaterThan(0);
        const id = EGG_IDS[0];
        expect(noticeEgg(notice(id), TABLES)).toEqual({
            id: eggGrantId(id),
            species: eggSpeciesFor(notice(id), TABLES),
            gender: eggGenderFor(eggSpeciesFor(notice(id), TABLES)!, 3),
            floor: 3,
        });
        expect(eggGrantId(id)).toBe(`mission:${id}:egg`);
        // No candidate, no Egg.
        expect(noticeEgg(notice(id, { dungeonId: 'only-kecleon' }), TABLES)).toBeNull();
        // Daily notices only.
        expect(noticeEgg(notice(id, { kind: 'story' }), TABLES)).toBeNull();
        expect(noticeEgg(notice(id, { kind: 'player-rescue' }), TABLES)).toBeNull();
        // A notice boardEgg passes over carries none.
        const plain = Array.from({ length: 50 }, (_, i) => `plain-${i}`).find(n => !boardEgg({ id: n, kind: 'daily' }))!;
        expect(noticeEgg(notice(plain), TABLES)).toBeNull();
    });

    it('finds an Egg on real boards over the real spawn tables, only ever a hatchable base form', () => {
        const missions: Mission[] = [];
        for (let d = 0; d < 120; d++) {
            const date = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
            missions.push(...generateDailyBoard(date));
        }
        const eggs = missions.map(m => noticeEgg(m, DUNGEON_SPAWN_TABLES)).filter(egg => egg !== null);
        expect(eggs.length).toBeGreaterThan(0);
        const gen = pmdGenerations.get(9);
        for (const egg of eggs) {
            const dex = gen.species.get(egg.species);
            expect(dex, egg.species).toBeTruthy();
            expect(dex!.prevo, `${egg.species} is not a base form`).toBeFalsy();
            expect(isLegendarySpecies(egg.species), egg.species).toBe(false);
            expect(egg.species).not.toBe('Kecleon');
        }
    });

    it('names an Egg on every Egg notice of a year of deep boards, from its own floor', () => {
        const start = Date.parse(BOARD_DEEP_FLOORS_FROM_DAY);
        const notices = Array.from({ length: 365 }, (_, d) => generateDailyBoard(new Date(start + d * 86_400_000).toISOString().slice(0, 10)))
            .flat()
            .filter(m => boardEgg(m));
        expect(notices.some(m => m.targetFloor > 40)).toBe(true);
        const empty = notices.filter(m => noticeEgg(m, DUNGEON_SPAWN_TABLES) === null).map(m => `${m.dungeonId} B${m.targetFloor}F`);
        expect(empty).toEqual([]);
    });
});
