import { describe, expect, it } from 'vitest';
import type { ZoneTag } from '../../config/zones/zone-contract';
import { ZONE_TAGS } from '../../config/zones/zone-contract';
import { ZONE_REGISTRY } from '../../config/zones/zone-registry';
import { ZONE_MOODS } from './zone-ambience-contract';
import type { ZoneAmbienceBiome } from './zone-ambience-contract';
import type { ZoneMood } from './zone-ambience-contract';
import { zoneGradeOfPhase, zoneMoodAmbientAt, zoneMoodFor, zoneMoodGrade } from './zone-mood';
import { BALANCE } from '../../config/balance.config';
import { LIGHTING_PHASES, lightingSpanAtMinute, mixTint } from '../lighting/lighting-clock';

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

/** Rec. 709 luma of a multiply colour, 0..1 (as `lightLuma` reads the map). */
function luma(colour: number): number {
    const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255].map(c => c / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** HSV saturation, 0..1: 0 is a gray. */
function saturation(colour: number): number {
    const channels = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
    const max = Math.max(...channels);
    return max === 0 ? 0 : (max - Math.min(...channels)) / max;
}
const channels = (colour: number) => ({ r: (colour >> 16) & 255, g: (colour >> 8) & 255, b: colour & 255 });

/** The moods with no sky over them: they follow the town's hour, muted (`BALANCE.zoneNight`). */
const MUTED: readonly ZoneMood[] = ['underground', 'underwater'];
const OPEN_SKY = ZONE_MOODS.filter(mood => !MUTED.includes(mood));

describe('zone mood grades (BALANCE.zoneNight)', () => {
    it('has all four grades for every mood, and day is the painting as painted', () => {
        expect(Object.keys(BALANCE.zoneNight.moods).sort()).toEqual([...ZONE_MOODS].sort());
        for (const mood of ZONE_MOODS) expect(zoneMoodGrade(mood).day, mood).toBe(0xffffff);
    });

    it.each(OPEN_SKY)('reads %s night as night: dark, hue-led, well below dusk', mood => {
        const { dawn, dusk, night } = zoneMoodGrade(mood);
        expect(luma(night)).toBeGreaterThanOrEqual(0.12);
        expect(luma(night)).toBeLessThanOrEqual(0.32);
        expect(saturation(night)).toBeGreaterThanOrEqual(0.4);
        expect(luma(night)).toBeLessThanOrEqual(0.6 * luma(dusk));
        expect(luma(dusk)).toBeGreaterThanOrEqual(0.5);
        expect(luma(dusk)).toBeLessThanOrEqual(0.85);
        // Dawn is the blue hour: lighter than night, still far from day.
        expect(luma(dawn)).toBeGreaterThan(luma(night));
        expect(luma(dawn)).toBeLessThan(0.6);
    });

    it.each(MUTED)('follows the sky muted underground and underwater: %s', mood => {
        const { dawn, dusk, night } = zoneMoodGrade(mood);
        expect(luma(night)).toBeGreaterThanOrEqual(0.35);
        expect(luma(night)).toBeLessThanOrEqual(0.6);
        expect(luma(night)).toBeLessThan(luma(dusk));
        expect(luma(dawn)).toBeGreaterThan(luma(night));
        for (const open of OPEN_SKY) expect(luma(night), open).toBeGreaterThan(luma(zoneMoodGrade(open).night));
        // Muted, but still a hue rather than a gray.
        expect(saturation(night)).toBeGreaterThanOrEqual(0.2);
    });

    it('is moonlit blue on temperate ground and red-black in a volcano', () => {
        const temperate = channels(zoneMoodGrade('temperate').night);
        expect(temperate.b).toBeGreaterThan(temperate.g);
        expect(temperate.b).toBeGreaterThan(temperate.r * 1.5);
        const volcanic = channels(zoneMoodGrade('volcanic').night);
        expect(volcanic.r).toBeGreaterThan(volcanic.g * 1.5);
        expect(volcanic.r).toBeGreaterThan(volcanic.b * 1.5);
    });

    it('names a grade for every town keyframe', () => {
        for (const phase of LIGHTING_PHASES) expect(['dawn', 'day', 'dusk', 'night']).toContain(zoneGradeOfPhase(phase));
    });
});

describe('zoneMoodAmbientAt', () => {
    const keyframe = (phase: string) => BALANCE.lighting.keyframes.find(frame => frame.phase === phase)!.minute;

    it.each(ZONE_MOODS)('lands each keyframe on its grade exactly: %s', mood => {
        const grade = zoneMoodGrade(mood);
        expect(zoneMoodAmbientAt(mood, keyframe('dawn'))).toBe(grade.dawn);
        expect(zoneMoodAmbientAt(mood, keyframe('day'))).toBe(grade.day);
        expect(zoneMoodAmbientAt(mood, keyframe('dusk'))).toBe(grade.dusk);
        expect(zoneMoodAmbientAt(mood, keyframe('night'))).toBe(grade.night);
        expect(zoneMoodAmbientAt(mood, 12 * 60)).toBe(0xffffff);
    });

    it('eases on the town sky\'s own span, so a zone never runs ahead of it', () => {
        const grade = zoneMoodGrade('volcanic');
        for (let minute = 0; minute < 24 * 60; minute += 7.5) {
            const { from, to, mix } = lightingSpanAtMinute(minute);
            const frames = BALANCE.lighting.keyframes;
            const expected = mixTint(grade[zoneGradeOfPhase(frames[from].phase)], grade[zoneGradeOfPhase(frames[to].phase)], mix);
            expect(zoneMoodAmbientAt('volcanic', minute), `minute ${minute}`).toBe(expected);
        }
        // Halfway from dusk to night is between them, not at either.
        const half = (keyframe('dusk') + keyframe('night')) / 2;
        expect(luma(zoneMoodAmbientAt('volcanic', half))).toBeLessThan(luma(grade.dusk));
        expect(luma(zoneMoodAmbientAt('volcanic', half))).toBeGreaterThan(luma(grade.night));
        // The town's own evening (16:00) is still day in a zone.
        expect(zoneMoodAmbientAt('volcanic', keyframe('evening'))).toBe(0xffffff);
    });

    it('is cyclic, and the day grade for "Always daytime" or a non-finite minute', () => {
        expect(zoneMoodAmbientAt('temperate', 23 * 60 + 24 * 60)).toBe(zoneMoodAmbientAt('temperate', 23 * 60));
        expect(zoneMoodAmbientAt('temperate', -60)).toBe(zoneMoodAmbientAt('temperate', 23 * 60));
        expect(zoneMoodAmbientAt('temperate', 23 * 60, { alwaysDaytime: true })).toBe(0xffffff);
        expect(zoneMoodAmbientAt('temperate', Number.NaN)).toBe(0xffffff);
    });
});
