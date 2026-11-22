import { describe, expect, it } from 'vitest';
import type { ZoneTag } from '../../config/zones/zone-contract';
import { ZONE_TAGS } from '../../config/zones/zone-contract';
import { ZONE_REGISTRY } from '../../config/zones/zone-registry';
import { ZONE_MOODS } from './zone-ambience-contract';
import type { ZoneAmbienceBiome } from './zone-ambience-contract';
import { zoneMoodFor } from './zone-mood';

const row = (...tags: ZoneTag[]) => ({ tags });

describe('zoneMoodFor', () => {
    it.each<[ZoneTag, string]>([
        ['sea', 'underwater'], ['volcano', 'volcanic'], ['cave', 'underground'], ['ice', 'alpine'],
        ['mountain', 'alpine'], ['sky', 'alpine'], ['desert', 'arid'], ['badlands', 'arid'],
        ['swamp', 'eerie'], ['ruins', 'eerie'], ['beach', 'coastal'], ['island', 'coastal'],
        ['forest', 'forest'], ['plains', 'temperate'], ['pond', 'temperate'], ['lake', 'temperate'],
        ['river', 'temperate'], ['camp', 'temperate'],
    ])('reads the %s habitat tag as %s', (tag, mood) => expect(zoneMoodFor(row(tag))).toBe(mood));

    it.each<ZoneTag>(['arena', 'day', 'evening', 'night', 'intro-candidate'])('lets the non-habitat %s tag fall through to temperate', tag => {
        expect(zoneMoodFor(row(tag))).toBe('temperate');
    });

    it('decides a row with several tags by habitat priority, not tag order', () => {
        expect(zoneMoodFor(row('arena', 'cave'))).toBe('underground');
        expect(zoneMoodFor(row('cave', 'arena'))).toBe('underground');
        expect(zoneMoodFor(row('mountain', 'ice'))).toBe('alpine');
        expect(zoneMoodFor(row('camp', 'beach', 'day'))).toBe('coastal');
        expect(zoneMoodFor(row('forest', 'sea'))).toBe('underwater');
    });

    it('gives an untagged row temperate', () => expect(zoneMoodFor(row())).toBe('temperate'));

    it('prefers the sidecar mood, then its biome override, then the tags', () => {
        expect(zoneMoodFor(row('volcano'), { mood: 'eerie', biome: 'forest' })).toBe('eerie');
        expect(zoneMoodFor(row('arena'), { biome: 'volcano' })).toBe('volcanic');
        expect(zoneMoodFor(row('cave'), { biome: false })).toBe('underground');
        expect(zoneMoodFor(row('cave'), null)).toBe('underground');
        expect(zoneMoodFor(row('cave'), {})).toBe('underground');
    });

    it.each<[ZoneAmbienceBiome, string]>([
        ['forest', 'forest'], ['ice', 'alpine'], ['desert', 'arid'], ['swamp', 'eerie'], ['volcano', 'volcanic'],
        ['cave', 'underground'], ['plains', 'temperate'], ['beach', 'coastal'], ['sky', 'alpine'], ['relic', 'eerie'],
    ])('reads the %s biome override as %s', (biome, mood) => expect(zoneMoodFor(row(), { biome })).toBe(mood));

    it('names a known mood for every registry row and every tag alone', () => {
        for (const entry of ZONE_REGISTRY) expect(ZONE_MOODS).toContain(zoneMoodFor(entry));
        for (const tag of ZONE_TAGS) expect(ZONE_MOODS).toContain(zoneMoodFor(row(tag)));
    });
});
