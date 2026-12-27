import { describe, expect, it } from 'vitest';

import { GRAPHICS } from '../../config/graphics.config';
import type { ModelRow } from '../../config/model-registry';
import { MODEL_TIER_ORDER, modelFileCandidates, modelTierFallbacks, parseModelManifest } from './model-tiers';

/**
 * Which tiered GLB a view fetches (#3531): its preset's tier, else the next
 * one down, as the CDN's manifest lists them.
 */

const TIERED: ModelRow = { path: 'models/house_house.glb', scale: 1, yOffset: 0, status: 'shipped', tiered: true };
const SINGLE: ModelRow = { path: 'models/bench.glb', scale: 1, yOffset: 0, status: 'shipped' };

describe('model tiers', () => {
    it('are the presets\' tiers, smallest first, and each preset names one', () => {
        expect(MODEL_TIER_ORDER).toEqual(['phone', 'desktop', 'high']);
        for (const preset of Object.values(GRAPHICS.presets)) expect(MODEL_TIER_ORDER).toContain(preset.modelTier);
        expect(Object.keys(GRAPHICS.tiers).sort()).toEqual([...MODEL_TIER_ORDER].sort());
    });

    it('fall back down, never up', () => {
        expect(modelTierFallbacks('high')).toEqual(['high', 'desktop', 'phone']);
        expect(modelTierFallbacks('desktop')).toEqual(['desktop', 'phone']);
        expect(modelTierFallbacks('phone')).toEqual(['phone']);
    });
});

describe('parseModelManifest', () => {
    it('reads each model\'s tiers and their byte sizes', () => {
        expect(parseModelManifest({ version: 1, models: { house_house: { phone: 152004, desktop: 512331, high: 1480212 } } }))
            .toEqual({ models: { house_house: { phone: 152004, desktop: 512331, high: 1480212 } } });
    });

    it('drops what it cannot trust: a bad size, an unknown tier, an empty entry', () => {
        expect(parseModelManifest({
            version: 1,
            models: { a: { phone: -1, desktop: 1.5, high: '9', ultra: 10 }, b: { phone: 10 }, c: 'nope' },
        })).toEqual({ models: { b: { phone: 10 } } });
    });

    it('is null for anything that is not a version 1 manifest', () => {
        expect(parseModelManifest(null)).toBeNull();
        expect(parseModelManifest({ version: 2, models: {} })).toBeNull();
        expect(parseModelManifest({ version: 1, models: [] })).toBeNull();
        expect(parseModelManifest([])).toBeNull();
    });
});

describe('modelFileCandidates', () => {
    it('an untiered row is its one file, whatever the tier, HEAD-checked', () => {
        expect(modelFileCandidates('bench', SINGLE, 'high', null)).toEqual([{ path: 'models/bench.glb', tier: null, bytes: null }]);
    });

    it('a row that names its tiers has those, whatever the manifest says of its id', () => {
        const row = { ...TIERED, tiers: ['phone', 'desktop'] as const };
        const manifest = { models: { house_house: { high: 300 } } };
        for (const listed of [null, manifest]) {
            expect(modelFileCandidates('house_house', row, 'high', listed).map(({ tier }) => tier)).toEqual(['desktop', 'phone']);
            expect(modelFileCandidates('house_house', row, 'phone', listed).map(({ tier }) => tier)).toEqual(['phone']);
        }
    });

    it('with no manifest, tries the tier and each below it, HEAD-checked', () => {
        expect(modelFileCandidates('house_house', TIERED, 'high', null)).toEqual([
            { path: 'models/house_house.high.glb', tier: 'high', bytes: null },
            { path: 'models/house_house.desktop.glb', tier: 'desktop', bytes: null },
            { path: 'models/house_house.phone.glb', tier: 'phone', bytes: null },
        ]);
    });

    it('with the model in the manifest, only the tiers it lists, with their sizes', () => {
        const manifest = { models: { house_house: { phone: 100, desktop: 400 } } };
        expect(modelFileCandidates('house_house', TIERED, 'high', manifest)).toEqual([
            { path: 'models/house_house.desktop.glb', tier: 'desktop', bytes: 400 },
            { path: 'models/house_house.phone.glb', tier: 'phone', bytes: 100 },
        ]);
        // A phone on a model with no phone tier asks for nothing bigger.
        expect(modelFileCandidates('house_house', TIERED, 'phone', { models: { house_house: { desktop: 400 } } })).toEqual([]);
    });

    it('a model the manifest does not mention is tried as if there were none', () => {
        expect(modelFileCandidates('house_house', TIERED, 'desktop', { models: {} }).map(c => c.path))
            .toEqual(['models/house_house.desktop.glb', 'models/house_house.phone.glb']);
    });
});
