import { describe, expect, it } from 'vitest';
import BG_MANIFEST from '../../../../../../testing/fixtures/bg-manifest.json';
import { ZONE_REGISTRY } from '../../../../../shared/config/zones/zone-registry';
import type { ZoneTag } from '../../../../../shared/config/zones/zone-contract';
import { BIOME_GROUPS, BIOME_SLUGS, EMISSIVE_MOTES, NOCTURNAL_MOTES, selectBiome } from './biome-selection';

const row = { source: 'rescue-team' as const, slug: 'test', tags: [] as ZoneTag[] };
describe('biome selection', () => {
    it('enumerates every existing Rescue Team group and selects its declared effect', () => {
        const groups = [...new Set(ZONE_REGISTRY.filter(row => row.source === 'rescue-team').map(row => row.group))];
        for (const group of groups) expect(Object.prototype.hasOwnProperty.call(BIOME_GROUPS, group!)).toBe(true);
        for (const [group, effect] of Object.entries(BIOME_GROUPS)) {
            expect(selectBiome({ ...row, group })?.effect ?? null).toBe(effect);
        }
    });
    it.each([
        ['forest', 'forest'], ['volcano', 'volcano'], ['ice', 'ice'], ['desert', 'desert'],
        ['cave', 'cave'], ['ruins', 'relic'], ['sea', 'sea'], ['sky', 'sky'],
        ['plains', 'plains'], ['pond', 'plains'], ['swamp', 'swamp'], ['beach', 'beach'],
    ] as const)('falls back to future source tag %s', (tag, effect) => {
        expect(selectBiome({ ...row, source: 'explorers', group: 'source-album', tags: [tag] })?.effect).toBe(effect);
        expect(selectBiome({ ...row, tags: [tag] })?.effect).toBe(effect);
    });
    it.each([
        [['Western Forest', 'Eastern Forest', 'Jungle'], 'forest'],
        [['Plains', 'South Plains', 'Ponds', 'Eastern Ponds'], 'plains'],
        [['Southern Sea', 'Northern Sea'], 'sea'], [['Relics', 'Ruins'], 'relic'],
        [['Caves'], 'cave'], [['Glacier'], 'ice'], [['Desert'], 'desert'],
        [['Volcanoes'], 'volcano'], [['Sky'], 'sky'], [['Badlands'], 'badlands'],
        [['Eastern Lakes', 'Northern Lakes', 'River'], 'plains'], [['Mountain Range'], 'mountain'],
        [['Marsh'], 'swamp'], [['Beach'], 'beach'],
        [['Northern Isles', 'Southern Isles', 'Western Isles', 'Southwest Isles'], 'isle'],
    ] as const)('maps group family %s to %s', (groups, effect) => {
        for (const group of groups) expect(selectBiome({ ...row, group })?.effect).toBe(effect);
    });
    it('gives every Rescue Team group but the boss arenas an effect that draws something', () => {
        for (const [group, effect] of Object.entries(BIOME_GROUPS)) {
            if (group === 'Boss arenas') { expect(effect).toBeNull(); continue; }
            const selected = selectBiome({ ...row, group })!;
            expect(selected.sheets.length + (selected.motes ? 1 : 0), group).toBeGreaterThan(0);
        }
    });
    it('draws every registry zone of a group with its effect, from real sheets, unless its slug is the exception', () => {
        const sheets = new Set(BG_MANIFEST.sheets.map(sheet => sheet.key));
        for (const zone of ZONE_REGISTRY.filter(candidate => candidate.source === 'rescue-team')) {
            const selected = selectBiome(zone);
            const expected = Object.prototype.hasOwnProperty.call(BIOME_SLUGS, zone.slug) ? BIOME_SLUGS[zone.slug] : BIOME_GROUPS[zone.group!];
            expect(selected?.effect ?? null, zone.slug).toBe(expected);
            for (const sheet of selected?.sheets ?? []) expect(sheets.has(sheet), sheet).toBe(true);
        }
    });
    it('names the new groups\' effects and the Ice Floe Beach exception', () => {
        expect(selectBiome({ ...row, group: 'Badlands' })).toEqual({ effect: 'badlands', sheets: [], motes: 'sand' });
        expect(selectBiome({ ...row, group: 'Beach' })).toEqual({ effect: 'beach', sheets: [], motes: 'sand' });
        expect(selectBiome({ ...row, group: 'Mountain Range' })).toEqual({ effect: 'mountain', sheets: ['Clouds_Overhead.1'] });
        expect(selectBiome({ ...row, group: 'Southern Isles' })).toEqual({ effect: 'isle', sheets: ['Petal_Blizzard.1'], motes: 'fireflies' });
        expect(selectBiome({ ...row, group: 'Marsh' })?.motes).toBe('fireflies');
        expect(selectBiome({ ...row, slug: 'ice-floe-beach', group: 'Beach' })).toMatchObject({ effect: 'ice', sheets: ['Snow.16'] });
        // The slug exception never revives an omitted group.
        expect(selectBiome({ ...row, slug: 'ice-floe-beach', group: 'Boss arenas' })).toBeNull();
        expect(EMISSIVE_MOTES).toEqual(['embers', 'fireflies']);
        expect(NOCTURNAL_MOTES).toEqual(['fireflies']);
    });
    it('keeps every boss-arena sidecar selection exactly as it shipped', () => {
        const boss = { ...row, group: 'Boss arenas' };
        expect(selectBiome(boss, 'volcano')).toEqual({ effect: 'volcano', sheets: ['Heat_Wave.1'], motes: 'embers' });
        expect(selectBiome(boss, 'sky')).toEqual({ effect: 'sky', sheets: ['Clouds_Overhead.1'] });
        expect(selectBiome(boss, 'cave')).toEqual({ effect: 'cave', sheets: [], motes: 'dust' });
        expect(selectBiome(boss, 'relic')).toEqual({ effect: 'relic', sheets: [], motes: 'sparkles' });
        for (const zone of ZONE_REGISTRY.filter(candidate => candidate.group === 'Boss arenas')) expect(selectBiome(zone)).toBeNull();
    });
    it('accepts sky and relic overrides without changing default boss inference', () => {
        const boss = { ...row, group: 'Boss arenas' };
        expect(selectBiome(boss)).toBeNull();
        expect(selectBiome(boss, 'sky')?.sheets).toEqual(['Clouds_Overhead.1']);
        expect(selectBiome(boss, 'relic')?.motes).toBe('sparkles');
    });
    it('keeps group authority, ignores unknowns and honours sidecars first', () => {
        expect(selectBiome({ ...row, group: 'Caves', tags: ['forest'] })?.motes).toBe('dust');
        expect(selectBiome({ ...row, group: 'new-group', tags: ['forest'] })).toBeNull();
        expect(selectBiome({ ...row, tags: ['camp'] })).toBeNull();
        expect(selectBiome({ ...row, group: 'toString' })).toBeNull();
        expect(selectBiome({ ...row, group: 'Caves' }, false)).toBeNull();
        expect(selectBiome({ ...row, group: 'Caves' }, 'forest')?.sheets).toEqual(['Leaf_Storm.1', 'Petal_Blizzard.1']);
    });
    it('explicitly pulses the Southern Sea glowing cave without overriding a sidecar', () => {
        const glowing = { ...row, slug: 'seafloor-cave-glowing', group: 'Southern Sea' };
        expect(selectBiome(glowing)).toMatchObject({ motes: 'bubbles', surface: 'pulse' });
        expect(selectBiome({ ...glowing, slug: 'seafloor-cave' })?.surface).toBe('caustics');
        expect(selectBiome(glowing, 'cave')).toMatchObject({ motes: 'dust' });
        expect(selectBiome(glowing, false)).toBeNull();
    });
});
