import { describe, expect, it } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { MODEL_IDS, MODEL_REGISTRY, ROOM_MODEL_FURNITURE } from '../../../../shared/config/model-registry';
import {
    MODEL_VIEWER_KINDS,
    filterModelViewerEntries,
    formatBytes,
    manifestTierBytes,
    modelRowNumbers,
    modelViewerEntries,
    modelViewerKind,
} from './model-viewer';

/**
 * The model viewer's list: every registry id once, by kind, built from the
 * two tables alone. The "no request on open" half is the dialog spec's
 * (no stage, no fetch) and `model-viewer-chunk.spec.ts` (no three.js in
 * the dialog's static imports).
 */
describe('modelViewerEntries', () => {
    const entries = modelViewerEntries();

    it('lists every MODEL_REGISTRY id exactly once', () => {
        expect(entries.map(entry => entry.id).sort()).toEqual([...MODEL_IDS].sort());
        expect(new Set(entries.map(entry => entry.id)).size).toBe(MODEL_IDS.length);
    });

    it('is grouped in kind order, and every kind has rows', () => {
        const order = entries.map(entry => MODEL_VIEWER_KINDS.indexOf(entry.kind));
        expect(order).toEqual([...order].sort((a, b) => a - b));
        for (const kind of MODEL_VIEWER_KINDS) expect(entries.some(entry => entry.kind === kind), kind).toBe(true);
    });

    it('puts each family where its id helper says', () => {
        expect(modelViewerKind('house_tent_mudkip')).toBe('house');
        expect(modelViewerKind('flower_rose_bloom')).toBe('flower');
        expect(modelViewerKind('crop_reviver_bud')).toBe('crop');
        expect(modelViewerKind('pickup_wood')).toBe('pickup');
        expect(modelViewerKind('scenery_boulder')).toBe('scenery');
        expect(modelViewerKind('forest-tree')).toBe('scenery');
        expect(modelViewerKind('sign_crossroads')).toBe('sign');
        expect(modelViewerKind('mission_board')).toBe('sign');
        expect(modelViewerKind('bench')).toBe('furniture-yard');
        expect(modelViewerKind('bookshelf')).toBe('furniture-room');
    });

    it('carries the furniture row for a furniture id, and none otherwise', () => {
        for (const entry of entries) {
            const isFurniture = Object.prototype.hasOwnProperty.call(FURNITURE_REGISTRY, entry.id);
            expect(entry.furniture?.id ?? null, entry.id).toBe(isFurniture ? entry.id : null);
            if (entry.kind === 'furniture-room') expect(ROOM_MODEL_FURNITURE).toContain(entry.id);
            expect(entry.row).toBe(MODEL_REGISTRY[entry.id as keyof typeof MODEL_REGISTRY]);
        }
    });
});

describe('filterModelViewerEntries', () => {
    const entries = modelViewerEntries();

    it('keeps one kind, or all of them', () => {
        const flowers = filterModelViewerEntries(entries, 'flower', '');
        expect(flowers.length).toBeGreaterThan(0);
        expect(flowers.every(entry => entry.kind === 'flower')).toBe(true);
        expect(filterModelViewerEntries(entries, 'all', '')).toHaveLength(entries.length);
    });

    it('matches every word of the query in the id or the name, case folded', () => {
        expect(filterModelViewerEntries(entries, 'all', 'ROSE bloom').map(entry => entry.id)).toEqual(['flower_rose_bloom']);
        const byName = filterModelViewerEntries(entries, 'all', 'bench', entry => entry.furniture?.label ?? '');
        expect(byName.map(entry => entry.id)).toContain('bench');
        expect(filterModelViewerEntries(entries, 'all', 'no-such-model-anywhere')).toEqual([]);
    });
});

describe('the numbers the viewer states', () => {
    it('gives back the size and base a shipped row was written with', () => {
        // `shipped('bench', 1.19, 0.289)`.
        expect(modelRowNumbers(MODEL_REGISTRY.bench)).toEqual({ size: 1.19, base: 0.289, lift: MODEL_REGISTRY.bench.yOffset });
    });

    it('reads a tier size off the manifest, null where it lists none', () => {
        const manifest = { models: { bench: { phone: 1000, desktop: 2048 } } };
        expect(manifestTierBytes(manifest, 'bench', 'desktop')).toBe(2048);
        expect(manifestTierBytes(manifest, 'bench', 'high')).toBeNull();
        expect(manifestTierBytes(null, 'bench', 'phone')).toBeNull();
    });

    it('formats bytes short', () => {
        expect(formatBytes(812)).toBe('812 B');
        expect(formatBytes(14_540)).toBe('14.2 KB');
        expect(formatBytes(1_551_892)).toBe('1.48 MB');
    });
});
