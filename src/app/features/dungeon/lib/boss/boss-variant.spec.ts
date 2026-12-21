import { describe, expect, it } from 'vitest';
import { RAID_SCHEDULE } from '@singularity/pmd-contracts';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { BALANCE } from '../../../../shared/config/balance.config';
import { floorContentsSeed, freshContentsSalt } from '../floor-contents';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { bossAlwaysShiny, bossForme, storyBossShiny, storyBossShinyChance } from './boss-variant';

/**
 * What a boss spawns as, stated once for the boss floor and the Set Out gate
 * (owner 2026-11-04: "the Arceus raid doesn't specify which type of arceus").
 */
describe('bossForme', () => {
    it('base Arceus is the Normal type, which is the type its stats fight with', () => {
        expect(bossForme('Arceus')).toEqual({ kind: 'type', type: 'Normal' });
        // The boss floor builds Arceus from this name: its types are Normal.
        expect(getPMDSpecies('Arceus')?.types).toEqual(['Normal']);
    });

    it('names a forme the dex names, and only when the species has others', () => {
        expect(bossForme('Giratina')).toEqual({ kind: 'forme', forme: 'Altered' });
        // "Normal" here is a forme, not a type: Deoxys's others are Attack, Defense, Speed.
        expect(bossForme('Deoxys')).toEqual({ kind: 'forme', forme: 'Normal' });
        expect(bossForme('Shaymin')).toEqual({ kind: 'forme', forme: 'Land' });
        expect(bossForme('Giratina-Origin')).toEqual({ kind: 'forme', forme: 'Origin' });
        // A default with no name of its own, or no other formes: nothing to say.
        expect(bossForme('Kyurem')).toBeNull();
        expect(bossForme('Dialga')).toBeNull();
        expect(bossForme('Manaphy')).toBeNull();
        expect(bossForme('Not A Pokemon')).toBeNull();
    });

    it('the raid rotation: Arceus by type, Giratina and Deoxys by forme, the rest plain', () => {
        const named = RAID_SCHEDULE.map(week => [week.boss, bossForme(week.boss)] as const).filter(([, forme]) => forme);
        expect(named).toEqual([
            ['Giratina', { kind: 'forme', forme: 'Altered' }],
            ['Deoxys', { kind: 'forme', forme: 'Normal' }],
            ['Arceus', { kind: 'type', type: 'Normal' }],
        ]);
    });
});

describe('bossAlwaysShiny', () => {
    it('the raid and the Pit always field a shiny; a story boss rolls at the floor', () => {
        expect(bossAlwaysShiny({ isPit: false, isRaid: true })).toBe(true);
        expect(bossAlwaysShiny({ isPit: true, isRaid: false })).toBe(true);
        expect(bossAlwaysShiny({ isPit: false, isRaid: false })).toBe(false);
    });
});

describe('storyBossShinyChance (owner 2026-12-12)', () => {
    it('a legendary or mythical story boss rolls the legendary odds; anyone else the boss odds', () => {
        for (const species of ['Groudon', 'Articuno', 'Darkrai', 'Giratina-Origin']) {
            expect(storyBossShinyChance(species), species).toBe(BALANCE.legendaryShinyChance);
        }
        expect(storyBossShinyChance('Skarmory')).toBe(BALANCE.shinyBossChance);
        expect(storyBossShinyChance('Gengar')).toBe(BALANCE.shinyBossChance);
        expect(BALANCE.legendaryShinyChance).toBe(1 / 1024);
        expect(BALANCE.shinyBossChance).toBe(1 / 256);
    });

    it('every raid boss is a legendary, and the raid still never rolls: it is always shiny', () => {
        for (const week of RAID_SCHEDULE) expect(storyBossShinyChance(week.boss), week.boss).toBe(BALANCE.legendaryShinyChance);
        expect(bossAlwaysShiny({ isPit: false, isRaid: true })).toBe(true);
    });
});

/**
 * A story boss's coat comes off the run's CONTENTS seed (owner 2026-12-10,
 * epic #84): players read seeds for a shiny and shared the codes, so the
 * run seed alone must not name the coat.
 */
describe('storyBossShiny', () => {
    const runSeed = 4242;
    const floor = 8;
    const odds = 0.5;

    it('on a run with no salt it is the old run-seed hash, bit for bit', () => {
        for (let i = 0; i < 4; i++) {
            const old = (floorSeedFrom(runSeed, floor ^ ((i + 1) << 16)) >>> 8) / 0x1000000 < odds;
            expect(storyBossShiny(floorContentsSeed(runSeed, null), floor, i, odds)).toBe(old);
        }
    });

    it('one shared run seed under different salts gives coats that differ, so a code promises none', () => {
        const salts = Array.from({ length: 64 }, (_, n) => freshContentsSalt(() => (n * 7919 + 13) / 0x7fffffff % 1));
        const coats = salts.map(salt => storyBossShiny(floorContentsSeed(runSeed, salt), floor, 0, odds));
        expect(coats).toContain(true);
        expect(coats).toContain(false);
    });

    it('is the same on every screen holding the same salt (a party), and pure', () => {
        const salt = 0x2b1d;
        const seed = floorContentsSeed(runSeed, salt);
        expect(storyBossShiny(seed, floor, 0, odds)).toBe(storyBossShiny(floorContentsSeed(runSeed, salt), floor, 0, odds));
    });

    it('rolls at the boss odds by default, and never at zero odds', () => {
        let shiny = 0;
        for (let seed = 1; seed <= 4000; seed++) if (storyBossShiny(seed, 3, 0)) shiny++;
        expect(shiny).toBeGreaterThan(0);
        expect(shiny).toBeLessThan(4000 * 0.05);
        expect(storyBossShiny(runSeed, floor, 0, 0)).toBe(false);
    });
});
