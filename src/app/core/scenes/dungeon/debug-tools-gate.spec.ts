import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { availablePokemon } from '../../../shared/config/pokemon.config';
import { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';

/**
 * The dungeon's prototype tools stay behind `?debug` (doc 59 "Not in
 * scope"): the P species-swap selector, and the onPreload prefetch of the
 * `availablePokemon` list that only it and the free-roam pool use. A
 * production floor neither listens for P nor queues those ten manifests,
 * and the leader still loads — through `PokemonLoaderService` — when the
 * prefetch never ran.
 *
 * The scene is the prototype over a fake, as `trap-draw.spec.ts` does.
 */

type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function withUrl(search: string): void {
    window.history.replaceState(null, '', `/${search}`);
}

afterEach(() => withUrl(''));

/** The scene's keyboard, recording which `keydown-*` events got a listener. */
function eventScene() {
    const listeners = new Map<string, Call>();
    const dialogService = { hasOpenDialogs: () => false, open: vi.fn() };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        input: {
            keyboard: {
                on: (event: string, fn: Call) => listeners.set(event, fn),
                off: vi.fn(),
            },
        },
        dialogService,
        onBus: vi.fn(),
    }) as unknown as DungeonScene;
    method('setupEventHandlers').call(scene);
    return { listeners, dialogService };
}

describe('the P species swap is ?debug only', () => {
    it('without ?debug nothing listens for P, so a press opens nothing', () => {
        withUrl('?seed=4');
        const { listeners, dialogService } = eventScene();
        expect(listeners.has('keydown-P')).toBe(false);
        // The rest of the debug row sits behind the same gate.
        for (const key of ['ESC', 'N', 'G']) expect(listeners.has(`keydown-${key}`)).toBe(false);
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('under ?debug P opens the selector, and never on top of another dialog', () => {
        withUrl('?debug');
        const { listeners, dialogService } = eventScene();
        const press = listeners.get('keydown-P');
        expect(press).toBeDefined();

        dialogService.hasOpenDialogs = () => true;
        press!();
        expect(dialogService.open).not.toHaveBeenCalled();

        dialogService.hasOpenDialogs = () => false;
        press!();
        expect(dialogService.open).toHaveBeenCalledOnce();
    });
});

/** A scene whose sprite cache and loader are real enough to count loads. */
function spriteScene() {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    const loadPokemon = vi.fn(async (onScene: object, id: string) => {
        const manager = new PokemonSpriteManager(onScene as never, id);
        return manager;
    });
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        load: fake.scene.load,
        cache: fake.scene.cache,
        anims: fake.scene.anims,
        textures: fake.scene.textures,
        events: fake.scene.events,
        assetService: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` },
        pokemonLoader: { loadPokemon },
        pokemonManagers: new Map(),
        ownedManagers: [],
        currentPokemonId: '0004',
        leaderEntry: undefined,
        leaderAnimations: () => ['Idle', 'Walk'],
    }) as unknown as DungeonScene;
    const priv = scene as unknown as Record<string, unknown>;
    const manifestLoads = () =>
        fake.loads.filter(l => l.kind === 'json' && l.key.endsWith('_manifest')).map(l => l.key);
    return { fake, scene, priv, loadPokemon, manifestLoads };
}

describe('the availablePokemon prefetch is ?debug only', () => {
    it('without ?debug a floor build queues none of those manifests', () => {
        withUrl('');
        const { scene, priv, manifestLoads } = spriteScene();
        method('resetSpriteCache').call(scene);
        expect(manifestLoads()).toEqual([]);
        expect((priv['pokemonManagers'] as Map<string, unknown>).size).toBe(0);
        expect(priv['ownedManagers']).toEqual([]);
    });

    it('…and the leader still loads, through the loader service', async () => {
        withUrl('');
        const { scene, priv, loadPokemon } = spriteScene();
        method('resetSpriteCache').call(scene);

        const leader = await method('loadInitialLeader').call(scene, {}, true);

        expect(loadPokemon).toHaveBeenCalledOnce();
        expect(loadPokemon).toHaveBeenCalledWith(scene, '0004', 'Charmander', {
            animations: ['Idle', 'Walk'],
        });
        expect(leader).toBeInstanceOf(PokemonSpriteManager);
        // Cached as the base coat, so a later leader swap finds it.
        expect((priv['pokemonManagers'] as Map<string, unknown>).get('0004')).toBe(leader);
    });

    it('under ?debug the list is prefetched, and the leader is drawn from it', async () => {
        withUrl('?debug');
        const { scene, priv, loadPokemon, manifestLoads } = spriteScene();
        method('resetSpriteCache').call(scene);
        expect(manifestLoads()).toEqual(availablePokemon.map(p => `pokemon_${p.id}_manifest`));

        const managers = priv['pokemonManagers'] as Map<string, PokemonSpriteManager>;
        const prefetched = managers.get('0004')!;
        const initialize = vi.spyOn(prefetched, 'initialize').mockResolvedValue(undefined as never);
        const widen = vi.spyOn(prefetched, 'loadAnimations').mockResolvedValue(undefined as never);

        const leader = await method('loadInitialLeader').call(scene, {}, true);

        expect(leader).toBe(prefetched);
        expect(initialize).toHaveBeenCalledOnce();
        expect(widen).toHaveBeenCalledWith(['Idle', 'Walk']);
        expect(loadPokemon).not.toHaveBeenCalled();
    });

    it('a non-base coat skips the prefetch even under ?debug', async () => {
        withUrl('?debug');
        const { scene, loadPokemon } = spriteScene();
        method('resetSpriteCache').call(scene);

        await method('loadInitialLeader').call(scene, { shiny: true }, false);

        expect(loadPokemon).toHaveBeenCalledWith(scene, '0004', 'Charmander', {
            shiny: true,
            animations: ['Idle', 'Walk'],
        });
    });
});
