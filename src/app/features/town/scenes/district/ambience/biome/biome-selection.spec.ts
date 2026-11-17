import { describe, expect, it } from 'vitest';
import { ZONE_REGISTRY } from '../../../../../../shared/config/zones/zone-registry';
import type { ZoneTag } from '../../../../../../shared/config/zones/zone-contract';
import { BIOME_GROUPS, selectBiome } from './biome-selection';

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
        [['Volcanoes'], 'volcano'], [['Sky'], 'sky'],
    ] as const)('maps group family %s to %s', (groups, effect) => {
        for (const group of groups) expect(selectBiome({ ...row, group })?.effect).toBe(effect);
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
