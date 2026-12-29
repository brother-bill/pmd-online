import { vi } from 'vitest';
import { fakePhaserScene, makeAnimDataXml, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { hasLiveAnimationFrames } from './animation-lifetime';
import type { Scene } from 'phaser';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import type { PokemonManifest } from '../../types/sprite-manifest';
import { HUB_STATION_ANIMATIONS } from '../../config/sprite-animation-sets';

/**
 * Animation-set scoping (hub load-cost ticket): a scoped loadVariant must
 * queue ONLY the named animations plus AnimData.xml, and an unscoped one
 * must keep queueing everything — the unscoped case is the regression
 * guard for every caller that hasn't opted in yet (dungeon, cutscenes,
 * peer ghosts, which may play arbitrary script-driven animations).
 */

const ANIM_NAMES = ['Walk', 'Idle', 'Attack', 'Swing', 'QuickStrike'];

function makeManifest(names: readonly string[] = ANIM_NAMES): PokemonManifest {
    const animations = Object.fromEntries(
        names.map(name => [
            name,
            {
                frame_width: 24,
                frame_height: 24,
                frame_count: 4,
                durations: [8, 8, 8, 8],
                files: {
                    Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` },
                    Shadow: { image: `${name}-Shadow.png`, json: `${name}-Shadow.json` },
                    offset_data: `${name}-Offsets.json`,
                },
            },
        ]),
    );
    const variant = (id: string) => ({
        // Own map per variant: a spec that deletes one variant's animation
        // must not silently delete the other's too.
        animations: { ...animations },
        metadata: {
            id,
            name: id === '0000' ? 'Normal' : 'Purple',
            is_shiny: false,
            is_female: false,
            is_mega: false,
            is_gigantamax: false,
            is_altcolor: id !== '0000',
            path: id,
        },
    });
    return {
        id: '0352',
        name: 'Kecleon',
        default_variant: '0000',
        variants: { '0000': variant('0000'), '0001': variant('0001') },
    };
}

interface FakeScene {
    scene: Scene;
    atlas: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
    xml: ReturnType<typeof vi.fn>;
}

function makeFakeScene(manifest: PokemonManifest): FakeScene {
    const fake = fakePhaserScene(manifest);
    const scene = fake.scene;
    const atlas = vi.spyOn(scene.load, 'atlas');
    const json = vi.spyOn(scene.load, 'json');
    const xml = vi.spyOn(scene.load, 'xml');
    return { scene, atlas, json, xml };
}

/** Animation names extracted from the queued atlas keys (`<name>_Anim_<id>_<variant>`). */
function queuedAnimAtlases(atlas: ReturnType<typeof vi.fn>, variantId: string): string[] {
    return atlas.mock.calls
        .map(call => String(call[0]))
        .filter(key => key.includes(`_Anim_0352_${variantId}`))
        .map(key => key.split('_Anim_')[0]);
}

interface DeferredFakeScene {
    scene: Scene;
    finishLoad: () => void;
    textureKeys: Set<string>;
    failFile: (key: string, type: string) => void;
    errorListeners: () => number;
}

/**
 * Like `makeFakeScene`, but `load.start()` does not resolve `complete`
 * synchronously — the caller triggers it via `finishLoad()`, so a test can
 * call `destroy()` on the manager while a load is still in flight, the way
 * a real Phaser download outlives a scene teardown.
 */
function makeDeferredFakeScene(manifest: PokemonManifest): DeferredFakeScene {
    const fake = fakePhaserScene(manifest);
    fake.deferLoads(true);
    const scene = fake.scene;
    vi.spyOn(scene.anims, 'create');
    const textureKeys = new Set<string>();
    const exists = scene.textures.exists.bind(scene.textures);
    const remove = scene.textures.remove.bind(scene.textures);
    scene.textures.exists = key => textureKeys.has(key) || exists(key);
    scene.textures.remove = key => { if (typeof key === 'string') textureKeys.delete(key); return remove(key); };
    const errors = new Set<(file: { key: string; type: string }) => void>();
    const on = scene.load.on.bind(scene.load);
    const off = scene.load.off.bind(scene.load);
    scene.load.on = ((event: string, cb: (file: { key: string; type: string }) => void) => {
        if (event === 'loaderror') errors.add(cb);
        return on(event, cb);
    }) as typeof scene.load.on;
    scene.load.off = ((event: string, cb: (file: { key: string; type: string }) => void) => {
        if (event === 'loaderror') errors.delete(cb);
        return off(event, cb);
    }) as typeof scene.load.off;
    return {
        scene, textureKeys,
        failFile: (key, type) => { for (const cb of [...errors]) cb({ key, type }); },
        errorListeners: () => errors.size,
        finishLoad: () => {
            fake.flush();
            for (const key of fake.liveTextureKeys()) textureKeys.add(key);
        },
    };
}

describe('PokemonSpriteManager animation-set scoping', () => {
    it('unscoped loadVariant queues every manifest animation (regression guard)', async () => {
        const { scene, atlas, json, xml } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000').sort()).toEqual([...ANIM_NAMES].sort());
        // Per animation: Anim atlas + Shadow atlas + offsets JSON
        expect(atlas).toHaveBeenCalledTimes(ANIM_NAMES.length * 2);
        expect(json).toHaveBeenCalledTimes(ANIM_NAMES.length);
        expect(xml).toHaveBeenCalledTimes(1);
    });

    it('a constructor-scoped manager queues only the named animations plus AnimData.xml', async () => {
        const { scene, atlas, json, xml } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Idle', 'Walk'],
        });
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000').sort()).toEqual(['Idle', 'Walk']);
        expect(atlas).toHaveBeenCalledTimes(4); // 2 anims × (Anim + Shadow)
        expect(json).toHaveBeenCalledTimes(2); // offsets for the 2 anims only
        // AnimData.xml still loads — parseAnimationData resolves CopyOf from it
        expect(xml).toHaveBeenCalledTimes(1);
        expect(xml.mock.calls[0][1]).toContain('AnimData.xml');
        const allUrls = atlas.mock.calls.flatMap(call => call.slice(1));
        expect(allUrls.some((url: string) => url.includes('QuickStrike'))).toBe(false);
    });

    it('per-call opts.animations narrows a single loadVariant on an unscoped manager', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize();
        atlas.mockClear();

        await manager.loadVariant('0001', { animations: ['Walk'] });

        expect(queuedAnimAtlases(atlas, '0001')).toEqual(['Walk']);
        expect(atlas).toHaveBeenCalledTimes(2); // Walk Anim + Walk Shadow
    });

    it('the constructor set also scopes switchVariant (hub npcVariant path)', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Idle', 'Walk'],
        });
        await manager.initialize();
        atlas.mockClear();

        await manager.switchVariant('0001');

        expect(queuedAnimAtlases(atlas, '0001').sort()).toEqual(['Idle', 'Walk']);
        expect(atlas).toHaveBeenCalledTimes(4);
    });
});

/**
 * A set names what a ROLE plays; a manifest says what a SPECIES has. When
 * the two disagree, `scopedNames` substitutes rather than dropping —
 * otherwise `HUB_STATION_ANIMATIONS` (one name) against a dump with no
 * `Idle` would resolve to no atlas at all, which is a sprite with no
 * texture. The old way to be safe here was to put 'Walk' in every set that
 * had 'Idle' in it, so every standing keeper in town fetched an
 * eight-direction Walk atlas on the chance it was the one that needed it.
 */
describe('PokemonSpriteManager set substitution (ANIMATION_FALLBACKS)', () => {
    it('loads Idle alone on a variant that has one', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: HUB_STATION_ANIMATIONS,
        });
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Idle']);
        expect(atlas).toHaveBeenCalledTimes(2); // Idle's Anim + Shadow, nothing else
    });

    it('loads Walk INSTEAD on a variant with no Idle — one group either way', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Attack']));
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: HUB_STATION_ANIMATIONS,
        });
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Walk']);
        expect(atlas).toHaveBeenCalledTimes(2);
    });

    it('does not double up when the set already carries its own fallback', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Attack']));
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Idle', 'Walk'],
        });
        await manager.initialize();

        // 'Idle' resolves to 'Walk', which is already in the set: one group.
        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Walk']);
        expect(atlas).toHaveBeenCalledTimes(2);
    });

    it('substitutes for the switched variant, not for the one it left', async () => {
        const manifest = makeManifest();
        // The alt palette is an Idle-less dump; the default coat has both.
        delete manifest.variants['0001'].animations['Idle'];
        const { scene, atlas } = makeFakeScene(manifest);
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: HUB_STATION_ANIMATIONS,
        });
        await manager.initialize();
        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Idle']);
        atlas.mockClear();

        await manager.switchVariant('0001');

        expect(queuedAnimAtlases(atlas, '0001')).toEqual(['Walk']);
    });

    it('still drops a name with no fallback the variant has', async () => {
        const { scene, atlas, xml } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Hurt'],
        });
        await manager.initialize();

        expect(atlas).not.toHaveBeenCalled();
        expect(xml).toHaveBeenCalledTimes(1); // AnimData.xml always loads
    });
});

/**
 * A look (an altcolor, `SpriteVariant.look`) with a partial animation set
 * (owner 2026-12-19: "expect partial animation sets"): each animation the alt
 * has no sheet for is drawn from the coat it would wear without the look,
 * keyed and loaded as that coat's, and nothing else changes.
 */
describe('PokemonSpriteManager borrowed animations (a look)', () => {
    function altWithout(...missing: string[]): PokemonManifest {
        const manifest = makeManifest();
        for (const name of missing) delete manifest.variants['0001'].animations[name];
        return manifest;
    }

    it("loads an animation the alt lacks from the base coat's folder, under the base coat's keys", async () => {
        const { scene, atlas, xml } = makeFakeScene(altWithout('Attack'));
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize({ look: '0001' });

        expect(manager.getCurrentVariantId()).toBe('0001');
        expect(queuedAnimAtlases(atlas, '0001').sort()).toEqual(['Idle', 'QuickStrike', 'Swing', 'Walk']);
        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Attack']);
        const attack = atlas.mock.calls.find(call => call[0] === 'Attack_Anim_0352_0000');
        expect(attack?.[1]).toBe('sprites/0352/0000/Attack-Anim.png');
        // Both AnimData.xml: the borrowed animation's timing is the base coat's.
        expect(xml.mock.calls.map(call => call[1]).sort()).toEqual([
            'sprites/0352/0000/AnimData.xml',
            'sprites/0352/0001/AnimData.xml',
        ]);
    });

    it('draws it as the alt variant: listed, loaded and keyed to the borrowed sheet', async () => {
        const { scene } = makeFakeScene(altWithout('Attack'));
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize({ look: '0001' });

        expect(manager.hasAnimationInManifest('Attack')).toBe(true);
        expect(manager.hasAnimationLoaded('Attack')).toBe(true);
        expect(manager.getAnimationNames()).toContain('Attack');
        expect(manager.getBorrowedAnimationNames()).toEqual(['Attack']);
        expect(manager.getAnimTextureKey('Attack')).toBe('Attack_Anim_0352_0000');
        expect(manager.getAnimTextureKey('Walk')).toBe('Walk_Anim_0352_0001');
        expect(manager.getFrameSize('Attack')).toEqual([24, 24]);
        expect(scene.anims.exists(manager.getAnimationKey('Attack', 'down'))).toBe(true);
    });

    it('a scoped load borrows only what the set asks for', async () => {
        const { scene, atlas } = makeFakeScene(altWithout('Idle'));
        const manager = new PokemonSpriteManager(scene, '0352', { animations: HUB_STATION_ANIMATIONS });
        await manager.initialize({ look: '0001' });

        // The base coat's Idle, not the alt's Walk standing in for it.
        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Idle']);
        expect(queuedAnimAtlases(atlas, '0001')).toEqual([]);
    });

    it('widens on demand from the base coat too', async () => {
        const { scene, atlas } = makeFakeScene(altWithout('Swing'));
        const manager = new PokemonSpriteManager(scene, '0352', { animations: ['Walk'] });
        await manager.initialize({ look: '0001' });
        atlas.mockClear();

        await manager.loadAnimations(['Swing']);

        expect(queuedAnimAtlases(atlas, '0000')).toEqual(['Swing']);
        expect(manager.hasAnimationLoaded('Swing')).toBe(true);
    });

    it('borrows nothing for a variant that is not a look', async () => {
        const { scene, atlas } = makeFakeScene(altWithout('Attack'));
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize({ variantId: '0001' });

        expect(queuedAnimAtlases(atlas, '0000')).toEqual([]);
        expect(manager.hasAnimationInManifest('Attack')).toBe(false);
        expect(manager.getBorrowedAnimationNames()).toEqual([]);
    });
});

/**
 * The Substitute doll plays what a sprite lacks (owner 2026-12-29, doc 109
 * §3.1): Sirfetch'd has Idle and Walk and no Attack, Hurt or Sleep.
 */
describe('PokemonSpriteManager animations the Substitute doll plays', () => {
    const sirfetchd = () => makeSpriteManifest(['Walk', 'Idle', 'Swing'], { id: '0865', variants: ['0000', '0000/0001'] });
    const doll = () => makeSpriteManifest(['Walk', 'Idle', 'Attack', 'Hurt', 'Sleep', 'Eat'], { id: '0000', variants: ['0000', '0001'] });

    function stage(withDoll = true) {
        const fake = fakePhaserScene(sirfetchd());
        if (withDoll) fake.seedJson('pokemon_0000_manifest', doll());
        else fake.seedJson('pokemon_0000_manifest', { ...doll(), variants: {} });
        // The fake serves one AnimData.xml for all; the doll's names its own animations.
        vi.spyOn(fake.scene.cache.xml, 'get').mockImplementation(key =>
            makeAnimDataXml(String(key).endsWith('_substitute') ? ['Walk', 'Idle', 'Attack', 'Hurt', 'Sleep', 'Eat'] : ['Walk', 'Idle', 'Swing']));
        return { fake, atlas: vi.spyOn(fake.scene.load, 'atlas') };
    }

    it('plays Attack, Hurt and Sleep off the doll, and its own for the rest', async () => {
        const { fake, atlas } = stage();
        const manager = new PokemonSpriteManager(fake.scene, '0865');
        await manager.initialize({ shiny: true });

        expect(manager.getCurrentVariantId()).toBe('0000/0001');
        expect(manager.getBorrowedAnimationNames().sort()).toEqual(['Attack', 'Hurt', 'Sleep']);
        const attack = atlas.mock.calls.find(call => String(call[0]).startsWith('Attack_Anim'));
        expect(attack?.[1]).toBe('sprites/0000/0001/Attack-Anim.png');
        expect(manager.getAnimTextureKey('Walk')).toBe('Walk_Anim_0865_0000/0001');
        for (const name of ['Attack', 'Hurt', 'Sleep']) expect(fake.scene.anims.exists(manager.getAnimationKey(name, 'down')), name).toBe(true);
        // Only what it lacks: the doll's Eat would have it change bodies over a meal.
        expect(manager.hasAnimationInManifest('Eat')).toBe(false);
        // The doll's coat is no coat of this species.
        expect(manager.getAvailableVariants().map(v => v.id)).toEqual(['0000', '0000/0001']);
    });

    it('leaves the cached manifest alone, which every manager of the species reads', async () => {
        const { fake } = stage();
        await new PokemonSpriteManager(fake.scene, '0865').initialize();
        expect(Object.keys((fake.scene.cache.json.get('pokemon_0865_manifest') as PokemonManifest).variants)).toEqual(['0000', '0000/0001']);
    });

    it('stands as it did when the doll does not arrive', async () => {
        const { fake } = stage(false);
        const manager = new PokemonSpriteManager(fake.scene, '0865');
        await manager.initialize();
        expect(manager.isReady()).toBe(true);
        expect(manager.hasAnimationInManifest('Attack')).toBe(false);
    });

    it('asks nothing of the doll for any other sprite', async () => {
        const { scene, atlas, json } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize();
        expect(json.mock.calls.flat().join()).not.toContain('0000/manifest');
        expect(atlas.mock.calls.flat().join()).not.toContain('sprites/0000/');
        expect(manager.hasAnimationInManifest('Attack')).toBe(false);
    });
});

/**
 * Atlas-ownership audit: `destroy()` releases everything this manager
 * currently holds, but Phaser's loader is shared by the scene and cannot be
 * pulled back once a file is queued — a load this manager started can still
 * land after `destroy()` already zeroed its keys out of the refcount map.
 * Left unhandled, `createAnimations()` would `hold()` those late atlases
 * fresh with no future `destroy()` call left to release them, pinning them
 * in the texture manager for the life of the game.
 */
describe('PokemonSpriteManager destroy vs. in-flight loads', () => {
    it('releases atlases from a load that completes after destroy()', async () => {
        const manifest = makeManifest();
        const { scene, finishLoad, textureKeys } = makeDeferredFakeScene(manifest);
        const manager = new PokemonSpriteManager(scene, '0352');

        const initPromise = manager.initialize();
        finishLoad();
        await initPromise;
        expect(textureKeys.has('Walk_Anim_0352_0000')).toBe(true);

        const switchPromise = manager.switchVariant('0001');
        manager.destroy();
        // The in-flight download Phaser already committed to still lands...
        finishLoad();
        await switchPromise;

        // ...but nobody holds it, so it must not be left in the texture
        // manager as an unowned atlas.
        expect(textureKeys.has('Walk_Anim_0352_0001')).toBe(false);
        expect(textureKeys.has('Walk_Shadow_0352_0001')).toBe(false);
    });

    it('leaves a late atlas alone if another live manager claimed the same key first', async () => {
        const manifest = makeManifest();
        const { scene, finishLoad, textureKeys } = makeDeferredFakeScene(manifest);
        const doomed = new PokemonSpriteManager(scene, '0352');
        const survivor = new PokemonSpriteManager(scene, '0352');

        const doomedInit = doomed.initialize();
        finishLoad();
        await doomedInit;
        const survivorInit = survivor.initialize();
        finishLoad();
        await survivorInit;

        const switchPromise = doomed.switchVariant('0001');
        // survivor also starts loading the same variant/keys before doomed's
        // load resolves, so it holds the key by the time doomed's callback runs.
        const survivorSwitch = survivor.switchVariant('0001');
        doomed.destroy();
        finishLoad();
        await Promise.all([switchPromise, survivorSwitch]);

        expect(textureKeys.has('Walk_Anim_0352_0001')).toBe(true);

        survivor.destroy();
        expect(textureKeys.has('Walk_Anim_0352_0001')).toBe(false);
    });

    it('does not resurrect queued-animation bookkeeping once destroyed', async () => {
        const manifest = makeManifest();
        const { scene, finishLoad } = makeDeferredFakeScene(manifest);
        const manager = new PokemonSpriteManager(scene, '0352');

        const initPromise = manager.initialize();
        finishLoad();
        await initPromise;

        const switchPromise = manager.switchVariant('0001');
        manager.destroy();
        finishLoad();
        await switchPromise;

        // `destroy()` cleared `queuedAnimations`, and the late-arriving
        // completion callback must not repopulate it for a manager that no
        // longer owns anything.
        expect(manager.getRequestedAnimationNames('0001')).toEqual([]);
    });
});


describe('PokemonSpriteManager room re-entry', () => {
    it('keeps both Kecleon coats warm until a late load hands them to the next room', async () => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], {
            id: '0352', variants: ['0000', '0001'],
        }));
        const departing = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        await departing.initialize();
        await departing.switchVariant('0001');
        fake.deferLoads(true);
        const late = departing.loadAnimations(['Walk']);
        departing.destroy(); // next scene's unloadAllExcept sweep

        // Re-entry can claim the completed coats without fetching them again,
        // even though the old scene's Walk has not finished yet.
        expect(fake.liveTextureKeys()).toContain('Idle_Anim_0352_0000');
        expect(fake.liveTextureKeys()).toContain('Idle_Anim_0352_0001');
        const before = fake.loads.length;
        const green = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        const purple = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        const entering = [green.initialize(), purple.initialize(), purple.loadVariant('0001')];
        fake.flush();
        await Promise.all([late, ...entering]);
        expect(fake.loads.slice(before).filter(call => call.kind === 'atlas')).toEqual([]);
        for (const manager of [green, purple]) {
            expect(manager.hasAnimationLoaded('Idle')).toBe(true);
            expect(hasLiveAnimationFrames(fake.scene.anims.get(manager.getAnimationKey('Idle', 'down')))).toBe(true);
        }
        green.destroy();
        expect(purple.hasAnimationLoaded('Idle')).toBe(true);
        purple.destroy();
        expect(fake.liveTextureKeys()).toEqual([]);
    });

    it('retries an evicted atlas and replaces animations pointing at freed frames', async () => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle'], { id: '0352' }));
        const manager = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        await manager.initialize();
        const key = manager.getAnimationKey('Idle', 'down');
        const stale = fake.scene.anims.get(key);
        const frame = stale!.frames[0].frame as unknown as { data: object | null; source: object | null };
        frame.data = null;
        frame.source = null;
        fake.scene.textures.remove(manager._getAnimAtlasKey('Idle'));
        expect(manager.hasAnimationLoaded('Idle')).toBe(false);
        await manager.loadAnimations(['Idle']);
        expect(manager.hasAnimationLoaded('Idle')).toBe(true);
        expect(fake.scene.anims.get(key)).not.toBe(stale);
        expect(hasLiveAnimationFrames(fake.scene.anims.get(key))).toBe(true);
        manager.destroy();
    });

    it.each(['shutdown', 'destroy'])('settles an evicted load on scene %s without waiting for complete', async event => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { id: '0352' }));
        const manager = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        await manager.initialize();
        fake.deferLoads(true);
        const pending = manager.loadAnimations(['Walk']);
        manager.destroy();
        fake.fireSceneEvent(event);
        await pending;
        expect(fake.liveTextureKeys()).toEqual([]);
        expect(fake.liveAnimKeys()).toEqual([]);
        expect(manager.isReady()).toBe(false);
    });

    it.each(['shutdown', 'destroy'])('rejects a live manager interrupted by scene %s instead of reporting it ready', async event => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle'], { id: '0352' }));
        fake.deferLoads(true);
        const manager = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        const pending = manager.initialize();
        const rejected = expect(pending).rejects.toThrow('Sprite load interrupted');
        fake.fireSceneEvent(event);
        await rejected;
        expect(manager.isReady()).toBe(false);
        manager.destroy();
        expect(fake.liveCacheKeys()).toEqual([]);
    });

    it('does not cache a failed atlas as loaded', async () => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle'], { id: '0352' }));
        const manager = new PokemonSpriteManager(fake.scene, '0352', { animations: ['Idle'] });
        const key = manager._getAnimAtlasKey('Idle');
        fake.failLoads(key);
        await expect(manager.initialize()).rejects.toThrow('Sprite resource failed');
        expect(manager.hasAnimationLoaded('Idle')).toBe(false);
        const before = fake.loads.length;
        await expect(manager.loadAnimations(['Idle'])).rejects.toThrow('Sprite resource failed');
        expect(fake.loads.slice(before).some(call => call.key === key)).toBe(true);
        manager.destroy();
    });
});


it('snapshots overlapping manager passes and shared keys without merging ownership across scene visits', async () => {
    const f = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    f.deferLoads(true);
    Object.assign(f.scene, { debugLifecycleVisit: 3 });
    const first = new PokemonSpriteManager(f.scene, '25', { animations: ['Idle'] });
    const second = new PokemonSpriteManager(f.scene, '25', { animations: ['Idle'] });
    first.preloadManifest();
    second.preloadManifest();
    expect(first.debugLoadSnapshot().manifestKey).toBe(second.debugLoadSnapshot().manifestKey);
    const one = first.initialize();
    const two = second.initialize();
    expect(first.debugLoadSnapshot()).toMatchObject({ visit: 3, outstanding: [{ id: 1, phase: 'variant' }] });
    expect(first.debugLoadSnapshot().manager).not.toBe(second.debugLoadSnapshot().manager);
    const snapshot = first.debugLoadSnapshot();
    snapshot.outstanding.length = 0;
    expect(first.debugLoadSnapshot().outstanding).toHaveLength(1);
    f.flush();
    await Promise.all([one, two]);
    const upgrade = first.loadAnimations(['Walk']);
    expect(first.debugLoadSnapshot().outstanding).toEqual([{ id: 2, phase: 'animations', variant: '0000' }]);
    first.destroy();
    expect(first.debugLoadSnapshot().destroyed).toBe(true);
    f.flush();
    await upgrade;
    expect(first.debugLoadSnapshot().outstanding).toEqual([]);
    Object.assign(f.scene, { debugLifecycleVisit: 4 });
    const reentered = new PokemonSpriteManager(f.scene, '25');
    expect(reentered.debugLoadSnapshot().visit).toBe(4);
    expect(second.debugLoadSnapshot().visit).toBe(3);
    const otherScene = fakePhaserScene(makeSpriteManifest(['Idle']));
    const independent = new PokemonSpriteManager(otherScene.scene, '25');
    expect(independent.debugLoadSnapshot().manager).toBe(1);
    second.destroy(); reentered.destroy(); independent.destroy();
});


describe('PokemonSpriteManager reported resource failure ownership', () => {
    it('rejects owned XML failure before publication and removes its listener exactly once', async () => {
        const f = makeDeferredFakeScene(makeManifest(['Idle']));
        const manager = new PokemonSpriteManager(f.scene, '0352', { animations: ['Idle'] });
        const changed = vi.fn();
        manager.onVariantChange(changed);
        const pending = manager.initialize();
        const rejected = expect(pending).rejects.toThrow('xml:animData_0352_0000');
        expect(f.errorListeners()).toBe(4);
        f.failFile('animData_0352_0000', 'xml');
        f.failFile('animData_0352_0000', 'xml');
        f.finishLoad();
        await rejected;
        expect(manager.isReady()).toBe(false);
        expect(changed).not.toHaveBeenCalled();
        expect(f.scene.anims.create).not.toHaveBeenCalled();
        expect(f.errorListeners()).toBe(0);
        f.failFile('animData_0352_0000', 'xml');
        f.finishLoad();
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
        manager.destroy();
    });

    it('preserves optional offsets and ignores a matching key with an unrelated file type', async () => {
        const f = makeDeferredFakeScene(makeManifest(['Idle']));
        const manager = new PokemonSpriteManager(f.scene, '0352', { animations: ['Idle'] });
        const pending = manager.initialize();
        f.failFile('Idle_Offsets_0352_0000', 'json');
        f.failFile('Idle_Anim_0352_0000', 'xml');
        f.finishLoad();
        await pending;
        expect(manager.isReady()).toBe(true);
        expect(f.errorListeners()).toBe(0);
        manager.destroy();
    });
});

describe('a sheet wider than the GPU takes', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    /**
     * Phaser's side of the fold: every sheet is one 4-frame row 96px wide,
     * and `limit` is the texture limit. A folded copy goes back in the game's
     * textures under its own key.
     */
    function gpu(limit: number, foldable = true) {
        const fake = fakePhaserScene(makeSpriteManifest(['Special2']));
        const folded = new Map<string, { source: HTMLCanvasElement; frames: Record<string, { frame: { x: number; y: number } }> }>();
        const { exists, get } = fake.scene.textures;
        const add = vi.fn((key: string, source: HTMLCanvasElement, data: { frames: Record<string, { frame: { x: number; y: number } }> }) => {
            // The unusable one goes before its copy is made, or Phaser refuses the key.
            expect(exists(key)).toBe(false);
            folded.set(key, { source, frames: data.frames });
            return {};
        });
        Object.assign(fake.scene, { renderer: { getMaxTextureSize: () => limit } });
        Object.assign(fake.scene.textures, {
            exists: (key: string) => folded.has(key) || exists(key),
            get: (key: string) => ({
                ...get(key),
                has: (name: string) => folded.has(key) ? name in folded.get(key)!.frames : /_000_\d{3}\.png$/.test(name),
                getSourceImage: () => folded.get(key)?.source ?? { width: 96, height: 24 },
                getFrameNames: () => [0, 1, 2, 3].map(i => `Special2-${key.includes('_Shadow_') ? 'Shadow' : 'Anim'}_000_00${i}.png`),
                get: (name: string) => ({ cutX: 24 * Number(name.slice(-5, -4)), cutY: 0, cutWidth: 24, cutHeight: 24, customData: { trimmed: false } }),
            }),
            addAtlasJSONHash: add,
        });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(foldable ? { drawImage: vi.fn() } as never : null);
        return { ...fake, add, folded };
    }

    it('folds the body once, before its animations, with the same frame names, and never the shadow, which is not drawn', async () => {
        const { scene, add, folded, createdAnims } = gpu(48);
        const manager = new PokemonSpriteManager(scene, '0025');
        await manager.initialize();
        expect([...folded.keys()]).toEqual(['Special2_Anim_0025_0000']);
        const body = folded.get('Special2_Anim_0025_0000')!;
        expect([body.source.width, body.source.height]).toEqual([48, 48]);
        expect(body.frames['Special2-Anim_000_003.png']).toEqual({ trimmed: false, frame: { x: 24, y: 24, w: 24, h: 24 } });
        expect(createdAnims).toEqual(['0025_0000_Special2_down', '0025_0000_Special2_shadow_down']);
        // A second body of the species takes the folded sheet as it is.
        await new PokemonSpriteManager(scene, '0025').initialize();
        expect(add).toHaveBeenCalledTimes(1);
    });

    it('leaves a sheet the GPU takes alone', async () => {
        const { scene, add, createdAnims } = gpu(4096);
        await new PokemonSpriteManager(scene, '0025').initialize();
        expect(add).not.toHaveBeenCalled();
        expect(createdAnims).toHaveLength(2);
    });

    it('makes no animation of a sheet it could not fold, so no black square is ever played', async () => {
        const { scene, createdAnims } = gpu(48, false);
        await new PokemonSpriteManager(scene, '0025').initialize();
        expect(createdAnims).toEqual([]);
    });
});

describe("the Shadow sheets' pictures", () => {
    it('go as each sheet lands, once, whoever else shares it; the bodies keep theirs', async () => {
        const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
        const freed: string[] = [];
        const { get } = fake.scene.textures;
        const sources = new Map<string, { image: unknown; updateSource(image: unknown): void }>();
        const sourceOf = (key: string) => {
            if (!sources.has(key)) {
                const source = { image: {} as unknown, updateSource: (image: unknown) => { source.image = image; freed.push(key); } };
                sources.set(key, source);
            }
            return sources.get(key)!;
        };
        fake.scene.textures.get = ((key: string) => ({ ...get(key), source: [sourceOf(key)], getFrameNames: () => [] })) as never;

        fake.deferLoads(true);
        const managers = [new PokemonSpriteManager(fake.scene, '0025'), new PokemonSpriteManager(fake.scene, '0025')];
        const loads = managers.map(manager => manager.initialize());
        await Promise.resolve();
        expect(freed).toEqual([]);
        fake.flush();
        await Promise.all(loads);
        expect(freed).toEqual(['Idle_Shadow_0025_0000', 'Walk_Shadow_0025_0000']);

        // The atlas is still there to play, and nothing asks for it again.
        expect(fake.liveTextureKeys()).toContain('Walk_Shadow_0025_0000');
        expect(managers[0].hasAnimationLoaded('Walk')).toBe(true);
        const asked = fake.loads.length;
        await new PokemonSpriteManager(fake.scene, '0025').initialize();
        expect(fake.loads.length).toBe(asked);
        expect(freed).toHaveLength(2);
    });
});
