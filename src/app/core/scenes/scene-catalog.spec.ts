import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { Scenes } from '../../shared/enums/scenes';
import { SceneCatalog } from './scene-catalog';
import type { SceneClass } from './scene-catalog';

class Stub {}
const StubScene = Stub as unknown as SceneClass & (new () => Phaser.Scene);

describe('SceneCatalog.prefetch', () => {
    it('asks a lazy source once, however often it is warmed', async () => {
        const load = vi.fn(async () => StubScene);
        const catalog = new SceneCatalog([{ [Scenes.Dungeon]: { load } }]);
        const first = catalog.prefetch(Scenes.Dungeon);
        const again = catalog.prefetch(Scenes.Dungeon);
        expect(again).toBe(first);
        await expect(first).resolves.toBeUndefined();
        await catalog.prefetch(Scenes.Dungeon);
        expect(load).toHaveBeenCalledOnce();
    });

    it('swallows a failed fetch, and does not ask again: the real door retries under its curtain', async () => {
        const load = vi.fn(async (): Promise<SceneClass> => { throw new Error('chunk 503'); });
        const catalog = new SceneCatalog([{ [Scenes.Dungeon]: { load } }]);
        await expect(catalog.prefetch(Scenes.Dungeon)).resolves.toBeUndefined();
        await expect(catalog.prefetch(Scenes.Dungeon)).resolves.toBeUndefined();
        expect(load).toHaveBeenCalledOnce();
        // The door's own resolve still goes to the source, so it can succeed.
        load.mockResolvedValueOnce(StubScene);
        await expect(catalog.resolve(Scenes.Dungeon)).resolves.toBe(StubScene);
    });

    it('swallows a source that throws before it returns a promise', async () => {
        const catalog = new SceneCatalog([{ [Scenes.Dungeon]: { load: () => { throw new Error('no import'); } } }]);
        await expect(catalog.prefetch(Scenes.Dungeon)).resolves.toBeUndefined();
    });

    it('is a no-op for a bundled scene and for a key nothing registered', async () => {
        const catalog = new SceneCatalog([{ [Scenes.HubWorld]: { scene: StubScene } }]);
        await expect(catalog.prefetch(Scenes.HubWorld)).resolves.toBeUndefined();
        await expect(catalog.prefetch(Scenes.Club)).resolves.toBeUndefined();
    });

    it('warms a scene registered later (a spec stubbing a door)', async () => {
        const load = vi.fn(async () => StubScene);
        const catalog = new SceneCatalog();
        catalog.register({ [Scenes.Club]: { load } });
        await catalog.prefetch(Scenes.Club);
        expect(load).toHaveBeenCalledOnce();
    });
});
