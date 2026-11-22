import { describe, expect, it } from 'vitest';

import enPack from '../../../../../public/i18n/en.json';
import { HOUR_MS } from '../../../shared/lib/garden/garden-growth';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { GardenGrowthStatus } from '../services/garden.service';
import {
    gardenEtaPhrase,
    gardenStatusLine,
    gardenStatusPlant,
    gardenWaterPrompt,
    renderGardenStatus,
    renderGardenPhrase,
} from './garden-status';
import type { GardenStatusPlant } from './garden-status';

/**
 * The inspect line (#4607), rendered through the real English pack so the
 * assertions read as the player does.
 */

const MIN_MS = 60_000;
const NOW = Date.UTC(2026, 10, 22, 12);
const TRUSTED = { trusted: true, nowMs: NOW };
const LAVENDER: GardenStatusPlant = { kind: 'flower', species: 'lavender', colour: 'pink' };
const CROP: GardenStatusPlant = { kind: 'crop', nameKey: 'story.home.furniture.crop_bed_reviver' };

function english(key: string, params?: Record<string, string>): string {
    const found = key.split('.').reduce<unknown>(
        (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
        enPack,
    );
    if (typeof found !== 'string') return key;
    return found.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params?.[name] ?? `{{${name}}}`);
}

function status(over: Partial<GardenGrowthStatus>): GardenGrowthStatus {
    return { stage: 'seed', nextStage: 'sprout', nextAtMs: null, watered: false, ...over };
}

function line(s: GardenGrowthStatus, plant = LAVENDER, clock = TRUSTED): string {
    return renderGardenStatus(gardenStatusLine(s, plant, clock), english);
}

describe('the inspect line', () => {
    it('a dirt mound with 20 hours to go', () => {
        expect(line(status({ stage: 'seed', nextStage: 'sprout', nextAtMs: NOW + 20 * HOUR_MS })))
            .toBe('Pink Lavender. Seed: sprouting in about 20 hours. Not watered today.');
    });

    it('a bud with 40 minutes left is under an hour from bloom', () => {
        expect(line(status({ stage: 'bud', nextStage: 'bloom', nextAtMs: NOW + 40 * MIN_MS, watered: true })))
            .toBe('Pink Lavender. Bud: in bloom in under an hour. Watered today.');
    });

    it('a watered bloom', () => {
        expect(line(status({ stage: 'bloom', nextStage: null, watered: true })))
            .toBe('Pink Lavender. In bloom. Watered today.');
    });

    it('a wilt says what tomorrow holds, dry or watered', () => {
        expect(line(status({ stage: 'wilted', nextStage: null })))
            .toBe('Pink Lavender. Wilting: water it today or it is lost.');
        expect(line(status({ stage: 'wilted', nextStage: null, watered: true })))
            .toBe('Pink Lavender. Wilting, but watered today: it will be back in bloom tomorrow.');
    });

    it('a crop reads ripe where a flower reads in bloom', () => {
        const name = english(CROP.kind === 'crop' ? CROP.nameKey : '');
        expect(line(status({ stage: 'bloom', nextStage: null }), CROP)).toBe(`${name}. Ripe. Not watered today.`);
        expect(line(status({ stage: 'bud', nextStage: 'bloom', nextAtMs: NOW + 9 * HOUR_MS }), CROP))
            .toBe(`${name}. Bud: ripe in about 9 hours. Not watered today.`);
    });

    it('shows no time on an untrusted clock, nor for a bed never planted on a trusted one', () => {
        const waiting = 'Pink Lavender. Sprout: waiting for the server\'s clock to tell how long it has left. Not watered today.';
        expect(line(status({ stage: 'sprout', nextStage: 'bud', nextAtMs: NOW + 3 * HOUR_MS }), LAVENDER, { trusted: false, nowMs: NOW }))
            .toBe(waiting);
        expect(line(status({ stage: 'sprout', nextStage: 'bud', nextAtMs: null }))).toBe(waiting);
    });

    it('a bed past due that nobody has settled yet is "any moment now"', () => {
        expect(line(status({ stage: 'sprout', nextStage: 'bud', nextAtMs: NOW - MIN_MS })))
            .toBe('Pink Lavender. Sprout: a bud any moment now. Not watered today.');
    });

    it('has a row in en.json for every key it uses', () => {
        const all = [
            status({ stage: 'seed', nextAtMs: NOW + HOUR_MS }), status({ stage: 'bloom', nextStage: null }),
            status({ stage: 'wilted', nextStage: null }), status({ stage: 'sprout', nextStage: 'bud' }),
        ];
        for (const s of all) {
            for (const plant of [LAVENDER, CROP]) expect(line(s, plant)).not.toMatch(/story\.|\{\{/);
        }
    });
});

describe('the rounding rule for the time left', () => {
    const eta = (ms: number) => renderGardenPhrase(gardenEtaPhrase(ms), english);

    it('is "any moment now" at or past due', () => {
        expect(eta(0)).toBe('any moment now');
        expect(eta(-5 * MIN_MS)).toBe('any moment now');
        expect(eta(Number.NaN)).toBe('any moment now');
    });

    it('is "under an hour" below 60 minutes, never "about 0 hours"', () => {
        expect(eta(1)).toBe('in under an hour');
        expect(eta(59 * MIN_MS)).toBe('in under an hour');
    });

    it('rounds to the nearest hour above that, the half hour rounding up', () => {
        expect(eta(HOUR_MS)).toBe('in about an hour');
        expect(eta(89 * MIN_MS)).toBe('in about an hour');
        expect(eta(90 * MIN_MS)).toBe('in about 2 hours');
        expect(eta(8 * HOUR_MS + 31 * MIN_MS)).toBe('in about 9 hours');
        expect(eta(20 * HOUR_MS)).toBe('in about 20 hours');
    });
});

describe('the walk-up prompt over a bed', () => {
    const DAY = '2026-11-22';
    const bed = (furnitureId: string, state: object): PlacedItem =>
        ({ furnitureId, instanceId: 'a', layer: 'floor', x: 0, y: 0, rot: 0, state } as PlacedItem);
    const prompt = (item: PlacedItem) => {
        const phrase = gardenWaterPrompt(item, DAY);
        return phrase ? renderGardenPhrase(phrase, english) : null;
    };

    it('adds the stage to the verb', () => {
        expect(prompt(bed('flowers_lavender_2', { genes: '101', stage: 'sprout', birthDay: DAY }))).toBe('Water · Sprout');
        expect(prompt(bed('flowers_lavender_2', { genes: '101', stage: 'bloom', birthDay: DAY, wateredDay: DAY }))).toBe('Watered · In bloom');
        expect(prompt(bed('flowers_lavender_2', { genes: '101', stage: 'wilted', birthDay: DAY }))).toBe('Water (wilting) · Wilting');
    });

    it('reads a crop\'s own water stamp, and its top rung as ripe', () => {
        expect(prompt(bed('crop_bed_reviver', { genes: '000', stage: 'bud', birthDay: DAY, wateredDay: DAY }))).toBe('Watered · Bud');
        expect(prompt(bed('crop_bed_reviver', { genes: '000', stage: 'bloom', birthDay: DAY }))).toBe('Water · Ripe');
    });

    it('is null for anything that is not a bed', () => {
        expect(prompt(bed('sofa_red', {}))).toBeNull();
        expect(gardenStatusPlant(bed('sofa_red', {}), 'x')).toBeNull();
    });

    it('names a flower by the color its genes bloom, and a crop by its row', () => {
        expect(gardenStatusPlant(bed('flowers_lavender_2', { genes: '101', stage: 'seed', birthDay: DAY }), 'x'))
            .toMatchObject({ kind: 'flower', species: 'lavender' });
        expect(gardenStatusPlant(bed('crop_bed_reviver', { genes: '000', stage: 'seed', birthDay: DAY }), 'row'))
            .toEqual({ kind: 'crop', nameKey: 'row' });
    });
});
