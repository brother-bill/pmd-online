import { vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { fakePhaserScene } from '../../../../testing/phaser-scene.fake';
import { TestBed } from '@angular/core/testing';
import { PokemonLoaderService } from './pokemon-loader.service';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { installCanvasTextures } from './canvas-textures.fixture';
import type { PokemonManifest } from '../../types/sprite-manifest';
import {
    HUB_NPC_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
} from '../../config/sprite-animation-sets';

/**
 * Animation-set cache keying (hub load-cost ticket): a manager that loaded
 * only a narrow animation set must NEVER be handed to a caller that asked
 * for more — widening an already-loaded manager is a follow-up ticket, so
 * for now differently-scoped requests get separate managers.
 */

function makeManifest(animNames: string[]): PokemonManifest {
    return {
        id: '0352',
        name: 'Kecleon',
        default_variant: '0000',
        variants: {
            '0000': {
                animations: Object.fromEntries(
                    animNames.map(name => [
                        name,
                        {
                            frame_width: 24,
                            frame_height: 24,
                            frame_count: 4,
                            durations: [8, 8, 8, 8],
                            files: {
                                Anim: {
                                    image: `${name}-Anim.png`,
                                    json: `${name}-Anim.json`,
                                },
                            },
                        },
                    ]),
                ),
                metadata: { id: '0000', name: '0000', path: '0000' },
            },
        },
    };
}

function makeFakeScene(manifest: PokemonManifest) {
    const fake = fakePhaserScene(manifest);
    fake.coldManifest();
    const scene = fake.scene;
    const atlas = vi.spyOn(scene.load, 'atlas');
    const loaderEvents = new EventEmitter();
    const events = new EventEmitter();
    Object.assign(scene, { events });
    // Existing callers release the explicit batch barrier through this emitter.
    const emitBatch = loaderEvents.emit.bind(loaderEvents);
    loaderEvents.emit = ((event: string, ...args: unknown[]) => {
        if (event === 'complete') fake.flush();
        return emitBatch(event, ...args);
    }) as typeof loaderEvents.emit;
    const emitError = loaderEvents.emit.bind(loaderEvents);
    loaderEvents.emit = ((event: string, ...args: unknown[]) => {
        if (event === 'loaderror') {
            const file = args[0] instanceof Error ? { key: 'pokemon_0352_manifest', type: 'json' } : args[0];
            for (const listener of resourceErrors) listener(file);
        }
        return emitError(event, ...args);
    }) as typeof loaderEvents.emit;
    const resourceErrors = new Set<(file: unknown) => void>();
    const on = scene.load.on.bind(scene.load);
    const off = scene.load.off.bind(scene.load);
    scene.load.on = ((event: string, cb: (file: unknown) => void) => {
        if (event === 'loaderror') resourceErrors.add(cb);
        return on(event, cb);
    }) as typeof scene.load.on;
    scene.load.off = ((event: string, cb: (file: unknown) => void) => {
        if (event === 'loaderror') resourceErrors.delete(cb);
        return off(event, cb);
    }) as typeof scene.load.off;
    return { scene, atlas, loaderEvents, events };
}

describe('PokemonLoaderService animation-set cache keys', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    it('loads the Substitute doll for a form with no sprite, asked for under its dex number (doc 109)', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const galar = await service.loadPokemon(scene, '0618', 'Stunfisk-Galar', { animations: ['Idle'] });
        const usual = await service.loadPokemon(scene, '0618', 'Stunfisk', { animations: ['Idle'] });
        expect(galar?.getPokemonId()).toBe('0000');
        expect(usual?.getPokemonId()).toBe('0618');
    });

    it('returns the cached manager for the same species and same set', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const first = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const second = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(first).toBeDefined();
        expect(second).toBe(first);
    });

    // Sentry PMD-ONLINE-BF / -BG (2026-12-08): a ghost layer destroyed the
    // manager its load came back with when the peer had moved on, and that
    // manager was the one every other caller of the key in the scene drew
    // with. The sheets went under them, and the cache kept the dead manager.
    it('a caller cannot free a manager it shares: only the cache does, at the scene\'s shutdown', async () => {
        const { scene, events } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const keeper = await service.loadPokemon(scene, '0352', 'Kecleon', { animations: ['Idle', 'Walk'] });
        const ghost = await service.loadPokemon(scene, '0352', 'Kecleon', { animations: ['Idle', 'Walk'] });
        expect(ghost).toBe(keeper);
        expect(scene.textures.exists('Idle_Anim_0352_0000')).toBe(true);

        ghost!.destroy();

        expect(scene.textures.exists('Idle_Anim_0352_0000')).toBe(true);
        expect(keeper!.fault()).toBeUndefined();
        expect(await service.loadPokemon(scene, '0352', 'Kecleon', { animations: ['Idle', 'Walk'] })).toBe(keeper);

        events.emit('shutdown');

        expect(scene.textures.exists('Idle_Anim_0352_0000')).toBe(false);
        expect(keeper!.fault()).toBe('destroyed-manager');
    });

    it('does not hand a narrow manager to a request without a set', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const narrow = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const queuedForNarrow = atlas.mock.calls.length;

        const wide = await service.loadPokemon(scene, '0352', 'Kecleon');

        expect(wide).toBeDefined();
        expect(wide).not.toBe(narrow);
        // The wide request triggered its own full load rather than reusing
        // the narrow manager's partial one
        const wideUrls = atlas.mock.calls
            .slice(queuedForNarrow)
            .flatMap(call => call.slice(1) as string[]);
        expect(wideUrls.some(url => url.includes('QuickStrike'))).toBe(true);
    });

    it('treats differently-ordered but equal sets as the same cache entry', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const a = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Walk', 'Idle'],
        });
        const b = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(b).toBe(a);
    });

    /**
     * The cache key includes the SET, so a standing-NPC narrowing only pays
     * off if every standing caller names the same one. Three Kecleon behind
     * one counter that asked three different ways would be three managers,
     * three AnimData.xml fetches and no saving — the exact way this change
     * could look done and not be.
     */
    it('serves every standing keeper of a species from one manager', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));

        const shop = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: HUB_STATION_ANIMATIONS,
        });
        const queued = atlas.mock.calls.length;
        const wares = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: HUB_STATION_ANIMATIONS,
        });

        expect(wares).toBe(shop);
        expect(atlas.mock.calls.length).toBe(queued);
    });

    it('a walking body of that species is a second manager that adds Walk', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const keeper = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: HUB_STATION_ANIMATIONS,
        });
        const afterKeeper = atlas.mock.calls.length;

        const ghost = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: HUB_NPC_ANIMATIONS,
        });

        expect(ghost).not.toBe(keeper);
        // Phaser skips the Idle atlas it already holds by key, so the ghost
        // costs the one group the keeper deliberately did not take.
        const fresh = atlas.mock.calls.slice(afterKeeper).map(call => String(call[0]));
        expect(fresh.some(key => key.startsWith('Walk_'))).toBe(true);
    });
});

/**
 * Scene-boundary eviction. Narrowing only pays off if the narrowed
 * managers are also let go — a species can hold several cache entries at
 * once (a shiny, a mega, one per animation set), and they all have to go
 * together or the sweep leaves a sprite half-evicted.
 */
describe('PokemonLoaderService eviction', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    /** Every entry a species holds, narrow + shiny + wide. */
    async function loadThreeWays(scene: Phaser.Scene, id: string): Promise<unknown[]> {
        return [
            await service.loadPokemon(scene, id, 'Kecleon', { animations: ['Idle', 'Walk'] }),
            await service.loadPokemon(scene, id, 'Kecleon', { shiny: true }),
            await service.loadPokemon(scene, id, 'Kecleon'),
        ];
    }

    it('drops every variant and every animation set of an evicted species', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const managers = await loadThreeWays(scene, '0352');
        const destroys = managers.map(m => vi.spyOn(m as { destroy(): void }, 'destroy'));

        service.unloadAllExcept(['0025']);

        for (const destroy of destroys) expect(destroy).toHaveBeenCalled();
    });

    it('keeps the party across the boundary, unpadded ids included', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const kept = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const destroy = vi.spyOn(kept as unknown as { destroy(): void }, 'destroy');

        // '352' is what a caller holding a raw dex number passes.
        service.unloadAllExcept(['352']);

        expect(destroy).not.toHaveBeenCalled();
        const again = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(again).toBe(kept);
    });

    /** Phaser's systems as the holder rule reads them (R73). */
    function systemsOf(scene: Phaser.Scene, state: 'staying' | 'leaving' | 'stopped' | 'entering') {
        Object.assign(scene, {
            sys: {
                isActive: () => state !== 'stopped',
                isTransitioning: () => state === 'leaving' || state === 'entering',
                settings: { isTransition: state === 'entering' },
            },
        });
    }

    it.each(['staying', 'entering', 'leaving'] as const)(
        'leaves every sheet of a scene that still draws them (%s), the caller\'s own included (R73)', async state => {
            // The square's keepers stayed active and visible with their
            // atlas removed, and its click cursor threw in getBounds.
            const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
            systemsOf(scene, state);
            const managers = await loadThreeWays(scene, '0352');
            const destroys = managers.map(m => vi.spyOn(m as { destroy(): void }, 'destroy'));

            service.unloadAllExcept(['0025']);

            for (const destroy of destroys) expect(destroy).not.toHaveBeenCalled();
            expect(await service.loadPokemon(scene, '0352', 'Kecleon')).toBe(managers[2]);
        },
    );

    it('sweeps a scene that no longer draws them (stopped)', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        systemsOf(scene, 'stopped');
        const manager = await service.loadPokemon(scene, '0352', 'Kecleon');
        const destroy = vi.spyOn(manager as unknown as { destroy(): void }, 'destroy');

        service.unloadAllExcept([]);

        expect(destroy).toHaveBeenCalled();
        expect(service.getLoadedPokemon('352')).toBeUndefined();
    });

    it('leaves a LEAVING scene\'s sheets to its own shutdown (PMD-ONLINE-J)', async () => {
        // Phaser still steps the scene it is leaving until the transition
        // stops it: the next scene's entry sweep freed a teammate's dressed
        // ghost's sheets under it, and its accessory rig threw every frame.
        const { scene, events } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        systemsOf(scene, 'leaving');
        const manager = await service.loadPokemon(scene, '0004', 'Charmander');
        const destroy = vi.spyOn(manager as unknown as { destroy(): void }, 'destroy');

        service.unloadAllExcept(['0001']);
        expect(destroy).not.toHaveBeenCalled();

        events.emit('shutdown');
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(service.getLoadedPokemon('4')).toBeUndefined();
    });

    it('a second scene asking for the same key leaves the first one\'s manager to its own shutdown', async () => {
        const live = makeFakeScene(makeManifest(['Idle']));
        const next = makeFakeScene(makeManifest(['Idle']));
        systemsOf(live.scene, 'staying');
        const first = await service.loadPokemon(live.scene, '352', 'Kecleon');
        const destroy = vi.spyOn(first as unknown as { destroy(): void }, 'destroy');

        const second = await service.loadPokemon(next.scene, '352', 'Kecleon');

        expect(second).not.toBe(first);
        expect(destroy).not.toHaveBeenCalled();
        expect(service.getLoadedPokemon('352')?.manager).toBe(second);
        // Its own shutdown frees it, and leaves the second scene's entry alone.
        live.events.emit('shutdown');
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(service.getLoadedPokemon('352')?.manager).toBe(second);
    });

    it('unloadPokemon takes the whole species, not just the default entry', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const managers = await loadThreeWays(scene, '0352');
        const destroys = managers.map(m => vi.spyOn(m as { destroy(): void }, 'destroy'));

        service.unloadPokemon('0352');

        for (const destroy of destroys) expect(destroy).toHaveBeenCalled();
    });
});

/**
 * Coats (owner report 2026-09-30). The variant table is Charizard's on the
 * live CDN, plain Mega_X flagged `is_shiny` and all: a loader that trusted
 * the flags — or read camelCase ones that never existed — never switched.
 */
describe('PokemonLoaderService stretches: a dungeon run frees the floors it left (PMD-ONLINE-HA)', () => {
    let service: PokemonLoaderService;
    const NARROW = { animations: ['Idle', 'Walk'] };
    const sheet = 'Walk_Anim_0352_0000';

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    /** A running scene that draws `keys`. */
    function floorOf(...keys: string[]) {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const list = keys.map(key => ({ texture: { key } }));
        Object.assign(scene, { sys: { isActive: () => true, settings: { status: 5 }, displayList: { list } } });
        return scene;
    }

    it('frees a species the new floor never asked for, though its scene still runs', async () => {
        const scene = floorOf();
        await service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        expect(scene.textures.exists(sheet)).toBe(true);

        service.beginStretch();
        expect(service.sweepStretch(scene, new Set())).toBe(1);

        expect(scene.textures.exists(sheet)).toBe(false);
    });

    it('keeps one the new floor asked for again, and hands back the same manager', async () => {
        const scene = floorOf();
        const manager = await service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        service.beginStretch();
        expect(await service.loadPokemon(scene, '0352', 'Kecleon', NARROW)).toBe(manager);

        expect(service.sweepStretch(scene, new Set())).toBe(0);
        expect(scene.textures.exists(sheet)).toBe(true);
    });

    it('keeps one a body is drawn with, one the scene holds, and another scene\'s', async () => {
        const drawing = floorOf(sheet);
        await service.loadPokemon(drawing, '0352', 'Kecleon', NARROW);
        service.beginStretch();
        expect(service.sweepStretch(drawing, new Set())).toBe(0);

        const holding = floorOf();
        const held = await service.loadPokemon(holding, '0352', 'Kecleon');
        service.beginStretch();
        expect(service.sweepStretch(holding, new Set([held!]))).toBe(0);
        expect(service.sweepStretch(floorOf(), new Set())).toBe(0);
    });

    it('leaves a load still on its way to whoever is waiting for it', async () => {
        const scene = floorOf();
        const pending = service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        service.beginStretch();
        expect(service.sweepStretch(scene, new Set())).toBe(0);
        expect(await pending).toBeDefined();
    });

    // The square kept the sheets of everybody who had ever stood in it.
    it('frees a sheet once everybody who asked for it has given it back, and not before', async () => {
        const scene = floorOf();
        const first = await service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        const second = await service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        expect(second).toBe(first);

        service.giveBack(first!);
        await Promise.resolve();
        expect(scene.textures.exists(sheet)).toBe(true);

        service.giveBack(second!);
        // Not under the caller: it may still be inside its sprite's DESTROY event.
        expect(scene.textures.exists(sheet)).toBe(true);
        await Promise.resolve();
        expect(scene.textures.exists(sheet)).toBe(false);
        // The next to ask loads it again.
        expect(await service.loadPokemon(scene, '0352', 'Kecleon', NARROW)).not.toBe(first);
    });

    it('keeps a sheet asked for again in the same step, and forgets a manager it no longer has', async () => {
        const scene = floorOf();
        const manager = await service.loadPokemon(scene, '0352', 'Kecleon', NARROW);
        service.giveBack(manager!);
        expect(await service.loadPokemon(scene, '0352', 'Kecleon', NARROW)).toBe(manager);
        await Promise.resolve();
        expect(scene.textures.exists(sheet)).toBe(true);

        service.unloadPokemon('0352');
        expect(() => service.giveBack(manager!)).not.toThrow();
    });
});

describe('PokemonLoaderService coats', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    function charizard(): PokemonManifest {
        const base = makeManifest(['Idle', 'Walk']).variants['0000'];
        const variant = (id: string, name: string, flags: object = {}) => ({
            animations: base.animations,
            metadata: { id, name, path: id.replace(/\//g, '_'), ...flags },
        });
        return {
            id: '0006',
            name: 'Charizard',
            default_variant: '0000',
            variants: {
                '0000': variant('0000', '0000'),
                '0000/0001': variant('0000/0001', 'Shiny', { is_shiny: true }),
                '0001': variant('0001', 'Mega_X', { is_shiny: true, is_mega: true }),
                '0001/0001': variant('0001/0001', 'Mega_X_Shiny', { is_shiny: true, is_mega: true }),
            },
        };
    }

    /** The variant folders a load fetched atlases from. */
    const folders = (atlas: ReturnType<typeof vi.fn>, from = 0) =>
        new Set(
            atlas.mock.calls
                .slice(from)
                .map(call => String(call[1]).match(/sprites\/0006\/([^/]+)\//)?.[1]),
        );

    it.each([
        [{}, '0000'],
        [{ shiny: true }, '0000_0001'],
        [{ mega: 'Mega-X' }, '0001'],
        [{ shiny: true, mega: 'Mega-X' }, '0001_0001'],
    ])('%o loads only the %s folder', async (coat, folder) => {
        const { scene, atlas } = makeFakeScene(charizard());
        const manager = await service.loadPokemon(scene, '0006', 'Charizard', {
            ...coat,
            animations: ['Idle'],
        });
        expect(manager?.getCurrentVariant()?.path).toBe(folder);
        // Picked before the first atlas load, not switched to after it: a
        // shiny never pays for the normal coat's atlases too.
        expect(folders(atlas)).toEqual(new Set([folder]));
    });

    it('gives every coat of a species its own manager', async () => {
        const { scene } = makeFakeScene(charizard());
        const coats = [{}, { shiny: true }, { mega: 'Mega-X' }, { shiny: true, mega: 'Mega-X' }];
        const managers = [];
        for (const coat of coats) {
            managers.push(await service.loadPokemon(scene, '0006', 'Charizard', { ...coat, animations: ['Idle'] }));
        }
        expect(new Set(managers).size).toBe(coats.length);
        // …and the same coat again is the cached one.
        expect(
            await service.loadPokemon(scene, '0006', 'Charizard', { shiny: true, animations: ['Idle'] }),
        ).toBe(managers[1]);
    });

    it('draws a form the manifest has, and the base art for one it lacks (a boss forme, owner R82)', async () => {
        const manifest = charizard();
        const base = manifest.variants['0000'];
        manifest.variants['0002'] = { animations: base.animations, metadata: { id: '0002', name: 'Form_2', path: '0002' } } as typeof base;
        const { scene, atlas } = makeFakeScene(manifest);
        const formed = await service.loadPokemon(scene, '0006', 'Charizard', { form: '0002', animations: ['Idle'] });
        expect(formed?.getCurrentVariantId()).toBe('0002');
        expect(folders(atlas)).toEqual(new Set(['0002']));
        // A form under its own cache key: the base coat is a second manager.
        const plain = await service.loadPokemon(scene, '0006', 'Charizard', { animations: ['Idle'] });
        expect(plain).not.toBe(formed);
        expect(plain?.getCurrentVariantId()).toBe('0000');
        const missing = await service.loadPokemon(scene, '0006', 'Charizard', { form: '0003', animations: ['Idle'] });
        expect(missing?.getCurrentVariantId()).toBe('0000');
    });

    it('a forme species asks for its own form when the caller names none (a wild Wormadam-Sandy)', async () => {
        const manifest = makeManifest(['Idle']);
        const base = manifest.variants['0000'];
        const variant = (id: string, name: string) =>
            ({ animations: base.animations, metadata: { id, name, path: id.replace(/\//g, '_') } }) as typeof base;
        Object.assign(manifest, { id: '0413', name: 'Wormadam' });
        manifest.variants['0001'] = variant('0001', 'Sand');
        manifest.variants['0001/0001'] = variant('0001/0001', 'Sand_Shiny');
        const { scene } = makeFakeScene(manifest);

        // The spawner passes only the shiny flag: the name carries the forme.
        const sandy = await service.loadPokemon(scene, '0413', 'Wormadam-Sandy', { animations: ['Idle'] });
        expect(sandy?.getCurrentVariantId()).toBe('0001');
        const shiny = await service.loadPokemon(scene, '0413', 'Wormadam-Sandy', { shiny: true, animations: ['Idle'] });
        expect(shiny?.getCurrentVariantId()).toBe('0001/0001');
        const plant = await service.loadPokemon(scene, '0413', 'Wormadam', { animations: ['Idle'] });
        expect(plant?.getCurrentVariantId()).toBe('0000');
        // A form the caller names wins over the name's.
        const named = await service.loadPokemon(scene, '0413', 'Wormadam-Sandy', { form: '0000', animations: ['Idle'] });
        expect(named?.getCurrentVariantId()).toBe('0000');
    });

    it('gives every Spinda seed its own manager, and the same seed the cached one', async () => {
        const manifest = makeManifest(['Idle']);
        Object.assign(manifest, { id: '0327', name: 'Spinda' });
        const { scene } = makeFakeScene(manifest);
        installCanvasTextures(scene);
        const first = await service.loadPokemon(scene, '0327', 'Spinda', { spots: 1, animations: ['Idle'] });
        const second = await service.loadPokemon(scene, '0327', 'Spinda', { spots: 2, animations: ['Idle'] });
        const plain = await service.loadPokemon(scene, '0327', 'Spinda', { animations: ['Idle'] });
        expect(new Set([first, second, plain]).size).toBe(3);
        expect(first?.getAnimTextureKey('Idle')).toBe('Idle_Anim_0327_0000:spots:1');
        expect(second?.getAnimTextureKey('Idle')).toBe('Idle_Anim_0327_0000:spots:2');
        expect(plain?.getAnimTextureKey('Idle')).toBe('Idle_Anim_0327_0000');
        expect(await service.loadPokemon(scene, '0327', 'Spinda', { spots: 1, animations: ['Idle'] })).toBe(first);
    });

    it('a species with no shiny art loads the base coat, without an error', async () => {
        const { scene } = makeFakeScene(makeManifest(['Idle']));
        const manager = await service.loadPokemon(scene, '0352', 'Kecleon', { shiny: true });
        expect(manager).toBeDefined();
        expect(manager?.getCurrentVariant()?.id).toBe('0000');
    });
});


describe('PokemonLoaderService request lifecycle', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    afterEach(() => { vi.restoreAllMocks(); });

    it('deduplicates concurrent requests, including reordered animation sets', async () => {
        const { scene, loaderEvents } = makeFakeScene(makeManifest(['Idle', 'Walk']));
        vi.spyOn(scene.load, 'start').mockImplementation(() => scene.load);
        const first = service.loadPokemon(scene, '352', 'Kecleon', { animations: ['Walk', 'Idle'] });
        const second = service.loadPokemon(scene, '0352', 'Kecleon', { animations: ['Idle', 'Walk'] });
        expect(second).toBe(first);
        expect(scene.load.start).toHaveBeenCalledTimes(1);
        vi.mocked(scene.load.start).mockRestore();
        loaderEvents.emit('complete');
        expect(await first).toBeDefined();
        expect(await second).toBe(await first);
        expect(loaderEvents.listenerCount('loaderror')).toBe(0);
    });

    it.each(['species', 'sweep', 'shutdown', 'destroy'])(
        'cancels a manifest load on %s without waiting for the loader', async reason => {
            const { scene, loaderEvents, events } = makeFakeScene(makeManifest(['Idle']));
            vi.spyOn(scene.load, 'start').mockImplementation(() => scene.load);
            const initialize = vi.spyOn(PokemonSpriteManager.prototype, 'initialize');
            const destroy = vi.spyOn(PokemonSpriteManager.prototype, 'destroy');
            const pending = service.loadPokemon(scene, '352', 'Kecleon');
            expect(service.getLoadedPokemon('352')?.manager).toBeDefined();
            if (reason === 'species') service.unloadPokemon('352');
            else if (reason === 'sweep') service.unloadAllExcept([]);
            else events.emit(reason);
            expect(await pending).toBeUndefined();
            loaderEvents.emit('complete');
            expect(initialize).not.toHaveBeenCalled();
            expect(destroy).toHaveBeenCalledTimes(1);
            expect(service.getLoadedPokemon('352')).toBeUndefined();
            expect(loaderEvents.listenerCount('complete')).toBe(0);
            expect(loaderEvents.listenerCount('loaderror')).toBe(0);
            expect(events.listenerCount('shutdown')).toBe(0);
            expect(events.listenerCount('destroy')).toBe(0);
        },
    );

    it.each([false, true])('ignores late initialization (reject=%s) after replacement', async rejects => {
        const { scene } = makeFakeScene(makeManifest(['Idle']));
        let finish!: () => void;
        let entered!: () => void;
        const started = new Promise<void>(resolve => { entered = resolve; });
        vi.spyOn(PokemonSpriteManager.prototype, 'initialize').mockImplementationOnce(() => {
            entered();
            return new Promise<void>((resolve, reject) => {
                finish = () => { if (rejects) reject(new Error('late failure')); else resolve(); };
            });
        });
        const stale = service.loadPokemon(scene, '352', 'Kecleon');
        await started;
        const oldManager = service.getLoadedPokemon('352')?.manager;
        service.unloadPokemon('352');
        expect(await stale).toBeUndefined();
        expect(oldManager?.fault()).toBe('destroyed-manager');
        const replacement = await service.loadPokemon(scene, '352', 'Kecleon');
        finish();
        await Promise.resolve();
        expect(service.getLoadedPokemon('352')?.manager).toBe(replacement);
        expect(service.getLoadedPokemon('352')?.loadState).toBe('loaded');
    });

    it('recreates a cached manager for a different scene and detaches the old scene', async () => {
        const old = makeFakeScene(makeManifest(['Idle']));
        const next = makeFakeScene(makeManifest(['Idle']));
        const first = await service.loadPokemon(old.scene, '352', 'Kecleon');
        service.unloadAllExcept(['352']);
        const second = await service.loadPokemon(next.scene, '352', 'Kecleon');
        expect(second).toBeDefined();
        expect(second).not.toBe(first);
        expect(first?.fault()).toBe('destroyed-manager');
        expect(next.atlas).toHaveBeenCalled();
        old.events.emit('shutdown');
        expect(await service.loadPokemon(next.scene, '352', 'Kecleon')).toBe(second);
    });

    it('cancels an old scene request when a new scene requests the same key', async () => {
        const old = makeFakeScene(makeManifest(['Idle']));
        const next = makeFakeScene(makeManifest(['Idle']));
        vi.spyOn(old.scene.load, 'start').mockImplementation(() => old.scene.load);
        const first = service.loadPokemon(old.scene, '352', 'Kecleon');
        const second = await service.loadPokemon(next.scene, '352', 'Kecleon');
        expect(await first).toBeUndefined();
        old.loaderEvents.emit('complete');
        expect(service.getLoadedPokemon('352')?.manager).toBe(second);
    });

    it('releases a failed manager and permits a retry', async () => {
        const { scene, loaderEvents, events } = makeFakeScene(makeManifest(['Idle']));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const start = vi.spyOn(scene.load, 'start').mockImplementation(() => scene.load);
        const pending = service.loadPokemon(scene, '352', 'Kecleon');
        const manager = service.getLoadedPokemon('352')?.manager;
        loaderEvents.emit('loaderror', new Error('manifest failed'));
        expect(await pending).toBeUndefined();
        expect(manager?.fault()).toBe('destroyed-manager');
        expect(service.getLoadedPokemon('352')?.loadState).toBe('error');
        expect(loaderEvents.listenerCount('complete')).toBe(0);
        expect(events.listenerCount('shutdown')).toBe(0);
        start.mockRestore();
        expect(await service.loadPokemon(scene, '352', 'Kecleon')).toBeDefined();
    });
});


describe('service ownership diagnostics with deferred real manager work', () => {
    afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

    it('cancels during a variant pass, settles publicly and excludes late stale publication', async () => {
        TestBed.configureTestingModule({});
        const service = TestBed.inject(PokemonLoaderService);
        const { scene, loaderEvents } = makeFakeScene(makeManifest(['Idle']));
        Object.assign(scene, { debugLifecycleVisit: 7 });
        vi.spyOn(scene.load, 'start').mockImplementation(() => scene.load);
        const first = service.loadPokemon(scene, '352', 'Kecleon');
        loaderEvents.emit('complete');
        await vi.waitFor(() => expect(service.debugLoadSnapshots(scene)[0].phase).toBe('variant wait'));
        const before = service.debugLoadSnapshots(scene)[0];
        const stale = service.getLoadedPokemon('352')!.manager!;
        expect(before).toMatchObject({ visit: 7, phase: 'variant wait', manager: { visit: 7, outstanding: [{ id: 2, phase: 'variant' }] } });
        service.unloadPokemon('352');
        await expect(first).resolves.toBeUndefined();
        Object.assign(scene, { debugLifecycleVisit: 8 });
        const second = service.loadPokemon(scene, '352', 'Kecleon');
        loaderEvents.emit('complete'); // stale variant plus replacement manifest
        // The replacement can reuse the stale pass's physically published atlases.
        loaderEvents.emit('complete'); // any remaining replacement resources
        const live = await second;
        expect(service.getLoadedPokemon('352')?.manager).toBe(live);
        expect(stale.debugLoadSnapshot()).toMatchObject({ destroyed: true, visit: 7, outstanding: [] });
        expect(service.debugLoadSnapshots(scene)[0]).toMatchObject({ visit: 8, phase: 'settled' });
        service.unloadPokemon('352');
    });

    it('ignores an unrelated loaderror while awaiting its own manifest', async () => {
        TestBed.configureTestingModule({});
        const service = TestBed.inject(PokemonLoaderService);
        // The fake's own loader, not makeFakeScene's emitter: Phaser hands a
        // file's loaderror to EVERY loader listener, `once` included, so the
        // unrelated failure has to travel that way to prove the manifest wait
        // filters by file rather than by how it subscribed.
        const fake = fakePhaserScene(makeManifest(['Idle']));
        fake.coldManifest();
        fake.deferLoads(true);
        fake.failLoads('unrelated-town-image');
        const scene = fake.scene;
        const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
        scene.load.image('unrelated-town-image', 'town.png');
        const pending = service.loadPokemon(scene, '352', 'Kecleon');
        expect(service.debugLoadSnapshots(scene)[0]).toMatchObject({ phase: 'manifest wait', manager: { manifestKey: 'pokemon_0352_manifest' } });
        // One batch: the town image fails first, then the manifest publishes.
        fake.flush();
        await vi.waitFor(() => expect(service.debugLoadSnapshots(scene)[0].phase).toBe('variant wait'));
        fake.flush();
        expect(await pending).toBeDefined();
        expect(service.debugLoadSnapshots(scene)[0]).toMatchObject({ state: 'loaded', phase: 'settled' });
        expect(failure).not.toHaveBeenCalled();
        service.unloadPokemon('352');
    });
});
