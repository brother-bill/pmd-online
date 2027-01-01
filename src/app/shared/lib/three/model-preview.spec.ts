import { describe, expect, it } from 'vitest';

import { MODEL_REGISTRY, type ModelRow } from '../../config/model-registry';
import { MODEL_PREVIEW_KEY, previewModelRegistry, storedModelPreview } from './model-preview';

describe('previewModelRegistry (#3519: a staged model seen as shipped, locally)', () => {
    it('is nothing without a list, or with one that names no unshipped row', () => {
        expect(previewModelRegistry(null)).toBeUndefined();
        expect(previewModelRegistry('  ,  ')).toBeUndefined();
        expect(previewModelRegistry('house_house')).toBeUndefined();
        expect(previewModelRegistry('nope_*')).toBeUndefined();
    });

    it('ships the listed rows, exact or by prefix, keeping their size, base and tiers, and leaves the rest as they are', () => {
        // A staged batch before its upload: two tiered landscape slots, a single-file prop, a shipped house.
        const base: Record<string, ModelRow> = {
            scenery_boulder: { path: 'models/scenery_boulder.glb', scale: 1.7, yOffset: 0.568, status: 'placeholder', tiered: true },
            scenery_torch_post: { path: 'models/scenery_torch_post.glb', scale: 1.5, yOffset: 0.75, status: 'placeholder', tiered: true },
            lantern_stone: { ...MODEL_REGISTRY.lantern_stone, status: 'placeholder' },
            pot: MODEL_REGISTRY.pot,
            house_house: MODEL_REGISTRY.house_house,
        };
        const registry = previewModelRegistry('scenery_*, lantern_stone', base)!;
        expect(registry['scenery_boulder']).toEqual({ ...base['scenery_boulder'], status: 'shipped' });
        expect(registry['scenery_torch_post'].status).toBe('shipped');
        expect(registry['lantern_stone'].status).toBe('shipped');
        expect(registry['pot']).toBe(MODEL_REGISTRY.pot);
        expect(registry['house_house']).toBe(MODEL_REGISTRY.house_house);
        // The registry it was given is never touched.
        expect(base['scenery_boulder'].status).toBe('placeholder');
        expect(base['lantern_stone'].status).toBe('placeholder');
    });

    it('reads the stored list, and a storage that throws reads as none', () => {
        expect(storedModelPreview(() => ({ getItem: key => (key === MODEL_PREVIEW_KEY ? 'scenery_*' : null) }))).toBe('scenery_*');
        expect(storedModelPreview(() => null)).toBeNull();
        expect(storedModelPreview(() => { throw new Error('private window'); })).toBeNull();
    });
});
