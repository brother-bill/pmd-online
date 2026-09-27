import { describe, expect, it, vi } from 'vitest';

import type { PmdSpriteSheet } from '../../shared/lib/three/pmd-sprite-sheets';
import { Cafe3dScene, resolveCafe3dSpriteId } from './cafe-3d-scene';

type SheetLoad = (dexId: string, animations: readonly string[], opts: { shiny: boolean }) => Promise<PmdSpriteSheet>;

interface SceneHarness {
    sheetLoads: Map<string, Promise<PmdSpriteSheet>>;
    failedSheets: Map<string, Error>;
    sprites: { load: SheetLoad };
    loadSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet>;
    loadActorSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet>;
}

function harness(load: SheetLoad): SceneHarness {
    const scene = Object.create(Cafe3dScene.prototype) as SceneHarness;
    scene.sheetLoads = new Map();
    scene.failedSheets = new Map();
    scene.sprites = { load };
    return scene;
}

describe('Café 3D sprite loading', () => {
    it('resolves customer names and preserves already-resolved dex ids', () => {
        expect(resolveCafe3dSpriteId('Chespin')).toBe('0650');
        expect(resolveCafe3dSpriteId('0025')).toBe('0025');
    });

    it('fetches a failed sheet once and caches the placeholder fallback', async () => {
        const failure = new Error('404');
        const load = vi.fn<SheetLoad>(() => Promise.reject(failure));
        const scene = harness(load);
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const first = scene.loadSheet('Chespin', ['Idle'], false);
        const second = scene.loadSheet('0650', ['Idle'], false);

        await expect(first).rejects.toBe(failure);
        await expect(second).rejects.toBe(failure);
        expect(load).toHaveBeenCalledTimes(1);
        expect(errorLog).toHaveBeenCalledTimes(1);

        errorLog.mockRestore();
    });

    it('uses the shared 0000 Substitute sheet when an actor sheet fails', async () => {
        const placeholder = { dexId: '0000', variantId: 'normal', animations: new Map() } as PmdSpriteSheet;
        const loadSheet = vi
            .fn<SceneHarness['loadSheet']>(id => (id === '0650' ? Promise.reject(new Error('404')) : Promise.resolve(placeholder)));
        const scene = harness(() => Promise.resolve(placeholder));
        scene.loadSheet = loadSheet;

        await expect(scene.loadActorSheet('Chespin', ['Idle'], false)).resolves.toBe(placeholder);
        expect(loadSheet).toHaveBeenNthCalledWith(1, '0650', ['Idle'], false);
        expect(loadSheet).toHaveBeenNthCalledWith(2, '0000', ['Idle'], false);
    });
});
