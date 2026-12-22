import { readFileSync } from 'node:fs';
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import { getPMDSpecies } from '../pokemon-data/pmd-species-adapter';
import { EXCLUSIVE_MARK_KEYS, exclusiveItemMark, exclusiveMarkWords } from './exclusive-item-mark';

describe('whom an exclusive item is for (owner 2026-12-22)', () => {
    it('is the first stage for an item that helps a line, whichever stage it is named for', () => {
        for (const id of ['bulba_claw', 'ivy_claw', 'venus_claw']) {
            expect(exclusiveItemMark(id), id).toEqual({ kind: 'species', species: 'Bulbasaur', line: true });
        }
        // The Impact Torc's list skips Nidorina, the stage between.
        expect(exclusiveItemMark('impact_torc')).toEqual({ kind: 'species', species: 'Nidoran-F', line: true });
        expect(exclusiveItemMark('mothim_bow')).toEqual({ kind: 'species', species: 'Burmy', line: true });
    });

    it('is the species itself for an item that helps one, Unown’s 28 letters being one', () => {
        expect(exclusiveItemMark('prism_ruff')).toEqual({ kind: 'species', species: 'Eevee', line: false });
        expect(exclusiveItemMark('cryptic_sash')).toEqual({ kind: 'species', species: 'Unown', line: false });
    });

    it('is the type for a type item, and nothing for any other item', () => {
        expect(exclusiveItemMark('grass_silk')).toEqual({ kind: 'type', type: 'Grass' });
        expect(exclusiveItemMark('oran_berry')).toBeNull();
    });

    it('answers for every exclusive item, with a species the dex knows', () => {
        const unknown = [...EXCLUSIVE_ITEMS_BY_ID.keys()].filter(id => {
            const mark = exclusiveItemMark(id);
            return !mark || (mark.kind === 'species' && !getPMDSpecies(mark.species));
        });
        expect(unknown).toEqual([]);
    });

    it('says it in words in all three packs', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(`public/i18n/${lang}.json`, 'utf8')) as unknown;
            const t = (key: string, params?: Record<string, string>) => {
                const row = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], pack);
                expect(typeof row, `${lang} ${key}`).toBe('string');
                return String(row).replace(/\{\{(\w+)\}\}/g, (_, name: string) => params?.[name] ?? '');
            };
            for (const key of Object.values(EXCLUSIVE_MARK_KEYS)) t(key);
            const words = ['ivy_claw', 'prism_ruff', 'grass_silk'].map(id => exclusiveMarkWords(exclusiveItemMark(id)!, t));
            if (lang === 'en') expect(words).toEqual(['for the Bulbasaur line', 'for Eevee', 'for Grass types']);
            expect(words[0]).toContain('Bulbasaur');
        }
    });
});
