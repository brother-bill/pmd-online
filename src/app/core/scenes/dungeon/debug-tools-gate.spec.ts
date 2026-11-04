import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { availablePokemon } from '../../../shared/config/pokemon.config';
import { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';

/**
 * The dungeon's prototype tools stay behind the debug-tools gate (doc 59
 * "Not in scope"; owner 2026-10-12: an admin under `?debug`, decided by
 * `DebugToolsService`, whose own spec holds the who-gets-in matrix): the P
 * species-swap selector, and the onPreload prefetch of the `availablePokemon`
 * list that only it and the free-roam pool use. A production floor neither
 * listens for P nor queues those ten manifests, and the leader still loads —
 * through `PokemonLoaderService` — when the prefetch never ran.
 *
 * The hotkeys are BOUND on the URL half alone (nothing listens for a player)
 * and ask the whole gate at press time, so `?debug` without the grant binds
 * them and opens nothing.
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
function eventScene(gateOpen = true) {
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
        debugTools: { canUseDebugTools: () => gateOpen },
        onBus: vi.fn(),
        run: { isActive: () => true, onBossFloor: () => false, dungeon: () => undefined },
        performFloorAdvance: vi.fn(),
    }) as unknown as DungeonScene;
    // The G key's boss arena goes through the scene's boss floor (boss-floor.ts).
    Object.assign((scene as unknown as { bossFloor: object }).bossFloor, { enterBossFloor: vi.fn() });
    method('setupEventHandlers').call(scene);
    return { listeners, dialogService, scene };
}

describe('the O species swap is behind the debug-tools gate (P is the HUD team fold, doc 69 §6.2)', () => {
    it('without ?debug nothing listens for O, so a press opens nothing', () => {
        withUrl('?seed=4');
        const { listeners, dialogService } = eventScene();
        expect(listeners.has('keydown-O')).toBe(false);
        // P belongs to the HUD now, debug or not: the scene never binds it.
        expect(listeners.has('keydown-P')).toBe(false);
        // The rest of the debug row sits behind the same gate.
        for (const key of ['ESC', 'N', 'G']) expect(listeners.has(`keydown-${key}`)).toBe(false);
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('under ?debug O opens the selector, and never on top of another dialog', () => {
        withUrl('?debug');
        const { listeners, dialogService } = eventScene();
        expect(listeners.has('keydown-P')).toBe(false);
        const press = listeners.get('keydown-O');
        expect(press).toBeDefined();

        dialogService.hasOpenDialogs = () => true;
        press!();
        expect(dialogService.open).not.toHaveBeenCalled();

        dialogService.hasOpenDialogs = () => false;
        press!();
        expect(dialogService.open).toHaveBeenCalledOnce();
    });

    it('under ?debug with the gate shut (no admin grant), no debug key does anything', () => {
        withUrl('?debug');
        const { listeners, dialogService, scene } = eventScene(false);
        for (const key of ['ESC', 'O', 'N', 'G']) {
            const press = listeners.get(`keydown-${key}`);
            expect(press).toBeDefined();
            press!();
        }
        expect(dialogService.open).not.toHaveBeenCalled();
        const priv = scene as unknown as Record<string, ReturnType<typeof vi.fn>>;
        expect(priv['performFloorAdvance']).not.toHaveBeenCalled();
        expect((priv['bossFloor'] as unknown as Record<string, ReturnType<typeof vi.fn>>)['enterBossFloor']).not.toHaveBeenCalled();
    });
});

/** A scene whose sprite cache and loader are real enough to count loads. */
function spriteScene(gateOpen: boolean) {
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
        debugTools: { canUseDebugTools: () => gateOpen },
    }) as unknown as DungeonScene;
    const priv = scene as unknown as Record<string, unknown>;
    const manifestLoads = () =>
        fake.loads.filter(l => l.kind === 'json' && l.key.endsWith('_manifest')).map(l => l.key);
    return { fake, scene, priv, loadPokemon, manifestLoads };
}

describe('the availablePokemon prefetch is behind the debug-tools gate', () => {
    it('gate shut: a floor build queues none of those manifests', () => {
        const { scene, priv, manifestLoads } = spriteScene(false);
        method('resetSpriteCache').call(scene);
        expect(manifestLoads()).toEqual([]);
        expect((priv['pokemonManagers'] as Map<string, unknown>).size).toBe(0);
        expect(priv['ownedManagers']).toEqual([]);
    });

    it('…and the leader still loads, through the loader service', async () => {
        const { scene, priv, loadPokemon } = spriteScene(false);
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

    it('gate open: the list is prefetched, and the leader is drawn from it', async () => {
        const { fake, scene, priv, loadPokemon, manifestLoads } = spriteScene(true);
        // Uncached manifests, so the prefetch has to pass through the loader.
        fake.coldManifest();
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

    it('a non-base coat skips the prefetch even with the gate open', async () => {
        const { scene, loadPokemon } = spriteScene(true);
        method('resetSpriteCache').call(scene);

        await method('loadInitialLeader').call(scene, { shiny: true }, false);

        expect(loadPokemon).toHaveBeenCalledWith(scene, '0004', 'Charmander', {
            shiny: true,
            animations: ['Idle', 'Walk'],
        });
    });
});
