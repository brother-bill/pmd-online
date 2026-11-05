import { describe, expect, it } from 'vitest';

import { MODEL_REGISTRY } from '../../config/model-registry';
import { MODEL_PREVIEW_KEY, previewModelRegistry, storedModelPreview } from './model-preview';

describe('previewModelRegistry (#3519: a staged model seen as shipped, locally)', () => {
    it('is nothing without a list, or with one that names no unshipped row', () => {
        expect(previewModelRegistry(null)).toBeUndefined();
        expect(previewModelRegistry('  ,  ')).toBeUndefined();
        expect(previewModelRegistry('house_house')).toBeUndefined();
        expect(previewModelRegistry('nope_*')).toBeUndefined();
    });

    it('ships the listed rows, exact or by prefix, keeping their size, base and tiers, and leaves the rest as they are', () => {
        const registry = previewModelRegistry('scenery_*, bench')!;
        expect(registry['scenery_boulder']).toEqual({ ...MODEL_REGISTRY.scenery_boulder, status: 'shipped' });
        expect(registry['scenery_torch_post'].status).toBe('shipped');
        expect(registry['bench'].status).toBe('shipped');
        expect(registry['crate']).toBe(MODEL_REGISTRY.crate);
        expect(registry['house_house']).toBe(MODEL_REGISTRY.house_house);
        // The committed registry is never touched.
        expect(MODEL_REGISTRY.scenery_boulder.status).toBe('placeholder');
    });

    it('reads the stored list, and a storage that throws reads as none', () => {
        expect(storedModelPreview(() => ({ getItem: key => (key === MODEL_PREVIEW_KEY ? 'scenery_*' : null) }))).toBe('scenery_*');
        expect(storedModelPreview(() => null)).toBeNull();
        expect(storedModelPreview(() => { throw new Error('private window'); })).toBeNull();
    });
});
