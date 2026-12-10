import { describe, expect, it } from 'vitest';
import { RAID_SCHEDULE } from '@singularity/pmd-contracts';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { bossAlwaysShiny, bossForme, bossMayRollShiny } from './boss-variant';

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

describe('bossMayRollShiny (owner 2026-12-10)', () => {
    it('a legendary or mythical story boss never rolls a shiny coat; anyone else does', () => {
        expect(bossMayRollShiny('Groudon')).toBe(false);
        expect(bossMayRollShiny('Articuno')).toBe(false);
        expect(bossMayRollShiny('Darkrai')).toBe(false);
        expect(bossMayRollShiny('Giratina-Origin')).toBe(false);
        expect(bossMayRollShiny('Skarmory')).toBe(true);
        expect(bossMayRollShiny('Gengar')).toBe(true);
    });

    it('every raid legendary is still always shiny: the raid never asks bossMayRollShiny', () => {
        for (const week of RAID_SCHEDULE) expect(bossMayRollShiny(week.boss), week.boss).toBe(false);
        expect(bossAlwaysShiny({ isPit: false, isRaid: true })).toBe(true);
    });
});
