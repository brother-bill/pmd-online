import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { availablePokemon } from '../../../shared/config/pokemon.config';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';

/**
 * The dungeon's developer tools stay behind the one developer gate (owner
 * 2026-10-12, one flag since 2026-11-14: `?dev` or its alias `?debug`, AND a
 * dev build or an admin, decided by `DebugToolsService`, whose own spec holds
 * the who-gets-in matrix): the ESC generator, the N/G floor skips, the
 * sprite viewer on V, and the onPreload prefetch of the `availablePokemon` list
 * that only the picker and the free-roam pool use. A production floor
 * neither listens for those keys nor queues those ten manifests, and the
 * leader still loads — through `PokemonLoaderService` — when the prefetch
 * never ran.
 *
 * The hotkeys are BOUND on the URL half, or the open gate (the dev server's
 * build needs no flag); nothing listens for a player
 * and each press asks its Dev tools switch (`isOn`: the stored switch AND the
 * whole gate) at press time, so the flag without the grant, or without the
 * switch, binds them and does nothing. The same actions are hub buttons
 * (`devAction`), which need the gate and no switch.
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
function eventScene(gateOpen = true, switches: readonly string[] = ['generatorKey', 'floorSkipKeys']) {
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
        debugTools: {
            canUseDevTools: () => gateOpen,
            isOn: (id: string) => gateOpen && switches.includes(id),
        },
        onBus: vi.fn(),
        run: { isActive: () => true, onBossFloor: () => false, dungeon: () => undefined },
        performFloorAdvance: vi.fn(),
    }) as unknown as DungeonScene;
    // The G key's boss arena goes through the scene's boss floor (boss-floor.ts).
    Object.assign((scene as unknown as { bossFloor: object }).bossFloor, { enterBossFloor: vi.fn() });
    method('setupEventHandlers').call(scene);
    const priv = scene as unknown as Record<string, ReturnType<typeof vi.fn>>;
    const advanced = () => priv['performFloorAdvance'];
    const bossed = () => (priv['bossFloor'] as unknown as Record<string, ReturnType<typeof vi.fn>>)['enterBossFloor'];
    return { listeners, dialogService, scene, advanced, bossed };
}

describe('the dungeon hotkeys are behind the developer gate and their switches', () => {
    it('a player without the flag: nothing listens for a debug key, so a press does nothing', () => {
        withUrl('?seed=4');
        const { listeners, dialogService } = eventScene(false);
        // P belongs to the HUD, and O to the offset overlay (dungeon-player).
        for (const key of ['ESC', 'N', 'G', 'V', 'O', 'P']) expect(listeners.has(`keydown-${key}`)).toBe(false);
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it.each(['?dev', '?debug'])('%s binds the same keys (the alias is the flag)', flag => {
        withUrl(flag);
        const { listeners } = eventScene();
        expect([...listeners.keys()].filter(k => /^keydown-(ESC|N|G|V|O|P)$/.test(k)).sort()).toEqual([
            'keydown-ESC',
            'keydown-G',
            'keydown-N',
            'keydown-V',
        ]);
    });

    it('the dev server (gate open with no flag) binds them too', () => {
        withUrl('');
        const { listeners } = eventScene(true);
        for (const key of ['ESC', 'N', 'G', 'V']) expect(listeners.has(`keydown-${key}`), key).toBe(true);
    });

    it('V opens the sprite viewer behind the gate, with no switch, and never over another dialog', async () => {
        withUrl('?dev');
        const { listeners, dialogService } = eventScene(true, []);
        dialogService.hasOpenDialogs = () => true;
        listeners.get('keydown-V')!();
        await Promise.resolve();
        expect(dialogService.open).not.toHaveBeenCalled();
        dialogService.hasOpenDialogs = () => false;
        listeners.get('keydown-V')!();
        await vi.waitFor(() => expect(dialogService.open).toHaveBeenCalledOnce());
    });

    it('with the switches on, ESC opens the generator (never over another dialog) and N / G skip', () => {
        withUrl('?dev');
        const { listeners, dialogService, advanced, bossed } = eventScene();
        dialogService.hasOpenDialogs = () => true;
        listeners.get('keydown-ESC')!();
        expect(dialogService.open).not.toHaveBeenCalled();
        dialogService.hasOpenDialogs = () => false;
        listeners.get('keydown-ESC')!();
        expect(dialogService.open).toHaveBeenCalledOnce();
        listeners.get('keydown-N')!();
        expect(advanced()).toHaveBeenCalledOnce();
        listeners.get('keydown-G')!();
        expect(bossed()).toHaveBeenCalledOnce();
    });

    it('a held key is one press: the repeats skip no more floors, and do not reopen what ESC closed', async () => {
        withUrl('?dev');
        const { listeners, dialogService, advanced, bossed } = eventScene();
        for (const key of ['ESC', 'N', 'G', 'V']) listeners.get(`keydown-${key}`)!({ repeat: true });
        await Promise.resolve();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(advanced()).not.toHaveBeenCalled();
        expect(bossed()).not.toHaveBeenCalled();
    });

    it('the flag with the switches off (the default): no debug key does anything', () => {
        withUrl('?dev');
        const { listeners, dialogService, advanced, bossed } = eventScene(true, []);
        for (const key of ['ESC', 'N', 'G']) listeners.get(`keydown-${key}`)!();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(advanced()).not.toHaveBeenCalled();
        expect(bossed()).not.toHaveBeenCalled();
    });

    it('a player: the flag with the gate shut (no admin grant) does nothing, switches or not', () => {
        withUrl('?debug');
        const { listeners, dialogService, scene, advanced, bossed } = eventScene(false);
        for (const key of ['ESC', 'N', 'G', 'V']) listeners.get(`keydown-${key}`)!();
        expect(scene.devAction('spriteViewer')).toBe('gate');
        expect(scene.devAction('nextFloor')).toBe('gate');
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(advanced()).not.toHaveBeenCalled();
        expect(bossed()).not.toHaveBeenCalled();
    });

    it('the hub buttons act behind the gate with no switch on', () => {
        withUrl('?dev');
        const { scene, dialogService, advanced } = eventScene(true, []);
        expect(scene.devAction('generator')).toBeNull();
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(scene.devAction('nextFloor')).toBeNull();
        expect(advanced()).toHaveBeenCalledOnce();
    });
});

/** A scene for `devAction('defeatAll')`: the run, the party and the engine it reads. */
function defeatScene(opts: {
    gateOpen?: boolean;
    replaying?: boolean;
    runActive?: boolean;
    noEngine?: boolean;
    party?: 'solo' | 'host' | 'guest';
    phase?: string;
    promptOpen?: boolean;
    targets?: number;
    /** The Dev tools switches that are on. */
    switches?: readonly string[];
} = {}) {
    const engine = {
        getPhase: () => opts.phase ?? 'player',
        playerPromptOpen: () => opts.promptOpen ?? true,
        debugDefeatTargets: () => Array.from({ length: opts.targets ?? 2 }, (_, i) => ({ id: `enemy-${i}` })),
        debugDefeatAllEnemies: vi.fn(async () => opts.targets ?? 2),
    };
    const party = opts.party ?? 'solo';
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        debugTools: {
            canUseDevTools: () => opts.gateOpen ?? true,
            isOn: (id: string) => (opts.gateOpen ?? true) && (opts.switches ?? []).includes(id),
        },
        parkedSave: { replaying: () => opts.replaying ?? false },
        run: { isActive: () => opts.runActive ?? true },
        turnEngine: opts.noEngine ? undefined : engine,
        session: { isActive: () => party !== 'solo' },
        floorSync: { isHosting: () => party === 'host' },
        crashReports: { reportRejection: () => vi.fn() },
    }) as unknown as DungeonScene;
    const bossFloor = (scene as unknown as { bossFloor: { pendingFormeChange(): Promise<void> | null } }).bossFloor;
    return { scene, engine, bossFloor };
}

describe("Dev tools → Dungeon → Defeat every enemy on this floor (R79)", () => {
    it('solo, on the leader\'s prompt: fells the floor through the engine', () => {
        const { scene, engine } = defeatScene();
        expect(scene.devAction('defeatAll')).toBeNull();
        expect(engine.debugDefeatAllEnemies).toHaveBeenCalledOnce();
    });

    it('fells the whole fight: the engine is told to wait for whatever the boss floor stands up next (a phased boss\'s forme)', async () => {
        const { scene, engine, bossFloor } = defeatScene();
        const change = Promise.resolve();
        vi.spyOn(bossFloor, 'pendingFormeChange').mockReturnValue(change);
        const lines: boolean[] = [];
        engine.debugDefeatAllEnemies.mockImplementation(async (opts?: { next?: () => Promise<void> | null }) => {
            lines.push((bossFloor as unknown as { formeLinesMuted: boolean }).formeLinesMuted);
            expect(opts?.next?.()).toBe(change);
            return 2;
        });
        expect(scene.devAction('defeatAll')).toBeNull();
        await vi.waitFor(() => expect(lines).toEqual([true]));
        // The mute lasts the press, no longer.
        await vi.waitFor(() => expect((bossFloor as unknown as { formeLinesMuted: boolean }).formeLinesMuted).toBe(false));
    });

    it('with the Boss phase scenes switch on, the formes that rise on the way say their lines', async () => {
        const { scene, engine, bossFloor } = defeatScene({ switches: ['bossPhaseScenes'] });
        const lines: boolean[] = [];
        engine.debugDefeatAllEnemies.mockImplementation(async () => {
            lines.push((bossFloor as unknown as { formeLinesMuted: boolean }).formeLinesMuted);
            return 2;
        });
        expect(scene.devAction('defeatAll')).toBeNull();
        await vi.waitFor(() => expect(lines).toEqual([false]));
    });

    it('a party\'s floor host may press it: the host owns the enemies', () => {
        const { scene, engine } = defeatScene({ party: 'host' });
        expect(scene.devAction('defeatAll')).toBeNull();
        expect(engine.debugDefeatAllEnemies).toHaveBeenCalledOnce();
    });

    it('a scene ledger replay presses it with the gate shut, and only it', () => {
        const { scene, engine } = defeatScene({ gateOpen: false, replaying: true });
        expect(scene.devAction('defeatAll')).toBeNull();
        expect(engine.debugDefeatAllEnemies).toHaveBeenCalledOnce();
        expect(scene.devAction('nextFloor')).toBe('gate');
    });

    it('a party guest is refused, and told why', () => {
        const { scene, engine } = defeatScene({ party: 'guest' });
        expect(scene.devAction('defeatAll')).toBe('party-guest');
        expect(engine.debugDefeatAllEnemies).not.toHaveBeenCalled();
    });

    it.each([
        ['the gate shut', { gateOpen: false }, 'gate'],
        ['no run', { runActive: false }, 'no-run'],
        ['no engine yet (the floor is still building)', { noEngine: true }, 'no-run'],
        ['an enemy turn', { phase: 'enemy' }, 'not-your-turn'],
        ['the leader mid-action (no prompt open)', { promptOpen: false }, 'not-your-turn'],
        ['an empty floor, or an engine stopped by a cleared boss room', { targets: 0 }, 'no-enemies'],
    ] as const)('refuses with %s', (_name, opts, refusal) => {
        const { scene, engine } = defeatScene(opts);
        expect(scene.devAction('defeatAll')).toBe(refusal);
        expect(engine.debugDefeatAllEnemies).not.toHaveBeenCalled();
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
        debugTools: { canUseDevTools: () => gateOpen, isOn: () => false },
    }) as unknown as DungeonScene;
    const priv = scene as unknown as Record<string, unknown>;
    const manifestLoads = () =>
        fake.loads.filter(l => l.kind === 'json' && l.key.endsWith('_manifest')).map(l => l.key);
    return { fake, scene, priv, loadPokemon, manifestLoads };
}

describe('the availablePokemon prefetch is behind the developer gate', () => {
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
