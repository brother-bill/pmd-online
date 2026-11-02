import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { MODEL_IDS, MODEL_REGISTRY, type ModelRow } from './model-registry';

/**
 * A model reaches players only with its credit row: a shipped row must have
 * a `kind: "model"` row at the same path in `manual.json`, which the Credits
 * screen and the wiki's download both read (`docs/asset-attribution.md`).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/asset-attribution/manual.json')))!;

interface ManualRecord {
    readonly assets: readonly { readonly path: string; readonly kind: string }[];
}

const manual = JSON.parse(readFileSync(join(APP_ROOT, 'public/asset-attribution/manual.json'), 'utf8')) as ManualRecord;

/** Every shipped row without a `kind: "model"` credit row at its path. */
function uncredited(registry: Readonly<Record<string, ModelRow>>, record: ManualRecord): string[] {
    const credited = new Set(record.assets.filter(asset => asset.kind === 'model').map(asset => asset.path));
    return Object.entries(registry)
        .filter(([, row]) => row.status === 'shipped' && !credited.has(row.path))
        .map(([id]) => id);
}

describe('MODEL_REGISTRY', () => {
    it('every shipped model has a kind: "model" row in manual.json', () => {
        expect(uncredited(MODEL_REGISTRY, manual)).toEqual([]);
    });

    it('the credit check catches a shipped row with no credit, or one credited under another kind', () => {
        const shipped: ModelRow = { path: 'models/tree.glb', scale: 1, yOffset: 0, status: 'shipped' };
        const registry = { tree: shipped, rock: { ...shipped, path: 'models/rock.glb', status: 'placeholder' as const } };
        expect(uncredited(registry, { assets: [] })).toEqual(['tree']);
        expect(uncredited(registry, { assets: [{ path: 'models/tree.glb', kind: 'art' }] })).toEqual(['tree']);
        expect(uncredited(registry, { assets: [{ path: 'models/tree.glb', kind: 'model' }] })).toEqual([]);
    });

    it('a model row in manual.json names a registry row', () => {
        const paths = new Set(MODEL_IDS.map(id => MODEL_REGISTRY[id].path));
        const strays = manual.assets.filter(asset => asset.kind === 'model' && !paths.has(asset.path));
        expect(strays).toEqual([]);
    });

    it.each(MODEL_IDS)('%s lives at models/<id>.glb with a usable scale and lift', id => {
        const row: ModelRow = MODEL_REGISTRY[id];
        expect(row.path).toBe(`models/${id}.glb`);
        expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(Number.isFinite(row.scale) && row.scale > 0).toBe(true);
        expect(Number.isFinite(row.yOffset)).toBe(true);
        expect(['placeholder', 'shipped']).toContain(row.status);
    });
});
