import { describe, expect, it } from 'vitest';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { enText } from '../../../../../testing/en-pack';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { getItemDef, MIRROR_RIBBON_ID } from '../../../../shared/config/item-registry';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import { GENDER_REFUSAL_LINES, genderBlocks, genderFact, genderTargets, speciesGenderRefusal } from './gender-use';
import { isTownGiveable, isTownUsable, townUseKind, townUseRows } from './town-item-use';

const entry = (id: string, species: string, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id, species, dexNo: 1, level: 10, xp: 0, moves: ['Tackle'], partySlot: -1, isBossRecruit: false,
    recruitedAt: '2026-12-29T00:00:00.000Z', ...extra,
});
const words = (key: string, params?: Record<string, unknown>) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name]));
const member = (id: string) => ({ rosterId: id, hp: 1, maxHp: 1, pp: [] });

describe('who a Mirror Ribbon can change (doc 111 §4)', () => {
    it('is any species that can be both, and the others say why not', () => {
        for (const both of ['Combee', 'Kirlia', 'Eevee', 'Burmy', 'Salandit']) expect(speciesGenderRefusal(both), both).toBeNull();
        expect(['Shedinja', 'Magnemite', 'Mewtwo', 'Ditto'].map(speciesGenderRefusal)).toEqual(Array(4).fill('no-gender'));
        expect(['Gallade', 'Tauros', 'Latios'].map(speciesGenderRefusal)).toEqual(Array(3).fill('male-only'));
        expect(['Vespiquen', 'Froslass', 'Chansey'].map(speciesGenderRefusal)).toEqual(Array(3).fill('female-only'));
        expect(speciesGenderRefusal('No Such Pokémon')).toBe('no-gender');
    });

    it("is the main series' ratio for every species: §6 of the doc counts 804, 155, 37 and 29", () => {
        const count = { both: 0, 'no-gender': 0, 'female-only': 0, 'male-only': 0 } as Record<string, number>;
        const base = [...pmdGenerations.get(9).species].filter(species => !species.forme && species.num > 0);
        for (const { name } of base) count[speciesGenderRefusal(name) ?? 'both']++;
        expect(count).toEqual({ both: 804, 'no-gender': 155, 'female-only': 37, 'male-only': 29 });
    });

    it('becomes the other gender, and one never recorded may become either', () => {
        expect(genderTargets({ gender: 'M' })).toEqual(['F']);
        expect(genderTargets({ gender: 'F' })).toEqual(['M']);
        expect(genderTargets({})).toEqual(['F', 'M']);
    });

    it('is not one out on a saved run, one still being registered, or one from another game', () => {
        const roster = [
            entry('home', 'Eevee'), entry('out', 'Eevee'), entry('pit', 'Eevee'), entry('sent-home', 'Eevee'), entry('queued', 'Eevee'),
            entry('twitch', 'Eevee', { origin: 'brobot' }), entry('cobble', 'Eevee', { origin: 'minecraft' }),
            entry('shown-as', 'Eevee', { arrivedAs: { id: 'eevee', name: 'Eevee' } }),
        ];
        const runs = [
            { party: [member('out'), member('sent-home')], sentHome: ['sent-home'] },
            { pitParty: [{ rosterId: 'pit' }] as never },
            {},
        ];
        expect(genderBlocks(roster, runs, new Set(['queued']))).toEqual({
            out: 'away', pit: 'away', queued: 'waiting', twitch: 'travelled', cobble: 'travelled', 'shown-as': 'travelled',
        });
    });
});

describe('the picker for a Mirror Ribbon', () => {
    const ribbon = getItemDef(MIRROR_RIBBON_ID)!;

    it('opens from the bag and storage as an item to use, never to give', () => {
        expect(townUseKind(ribbon)).toBe('gender');
        expect(isTownUsable(MIRROR_RIBBON_ID)).toBe(true);
        expect(isTownGiveable(MIRROR_RIBBON_ID)).toBe(false);
    });

    it('lists everyone, with what it does or the reason it does nothing in words', () => {
        const rows = townUseRows(
            ribbon,
            [
                entry('a', 'Combee', { partySlot: 0, gender: 'M' }), entry('b', 'Kirlia', { gender: 'F' }), entry('c', 'Lucario'),
                entry('d', 'Mewtwo'), entry('e', 'Tauros', { gender: 'M' }), entry('f', 'Vespiquen', { gender: 'F' }), entry('g', 'Zubat', { gender: 'M' }),
            ],
            () => 0, {}, 1, undefined, { g: 'away' },
        );
        expect(rows.map(row => [row.species, row.refused, translateLine(row.fact, words)])).toEqual([
            ['Combee', false, 'male, becomes female'],
            ['Kirlia', false, 'female, becomes male'],
            ['Lucario', false, 'its gender was never recorded, so you choose'],
            ['Mewtwo', true, 'its species has no gender'],
            ['Tauros', true, 'its species is always male'],
            ['Vespiquen', true, 'its species is always female'],
            ['Zubat', true, "it's out on a saved run"],
        ]);
    });

    it('gives the species first when two reasons hold: that one never passes', () => {
        expect(genderFact(entry('x', 'Mewtwo'), { x: 'waiting' }).fact).toEqual(GENDER_REFUSAL_LINES['no-gender']);
    });
});
