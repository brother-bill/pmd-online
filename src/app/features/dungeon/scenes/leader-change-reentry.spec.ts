import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * A dungeon entered again after a leader change draws the new leader
 * (2026-12-29: Charizard led one run, a plain Gengar the next, and Gengar's
 * body wore Charizard's sprite until it Mega Evolved).
 *
 * Phaser does not await an async preload (`BaseScene.preload`), so `onCreate`
 * starts at `onPreload`'s first await. The scene object is reused across
 * visits: a create that did not wait for the leader read drew whoever the
 * LAST run left in `currentPokemonId` and `leaderEntry`. `matchLeaderCoat`
 * never caught it, because it compares coats and both were plain.
 *
 * So these drive the two phases the way Phaser does, `onPreload` NOT awaited
 * and `onCreate` straight after, over a fake on the prototype (as
 * `story-run-tileset.spec.ts` does). The creation is stopped at the spawn of
 * the leader, past everything that decides its sprite.
 */
const STOP = new Error('stop at the leader spawn');

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

const member = (species: string, dexNo: number, moves: string[], shiny = false): PmdRosterEntry =>
    ({ id: `r${dexNo}`, species, dexNo, level: 30, xp: 0, shiny, moves, heldItem: null, partySlot: 0 }) as unknown as PmdRosterEntry;

const CHARIZARD = member('Charizard', 6, ['Ember']);
const GENGAR = member('Gengar', 94, ['Lick']);
const LUCARIO = member('Lucario', 448, ['Force Palm'], true);

/** The scene as a run led by Charizard left it, the save's leader not read yet. */
function revisitedScene() {
    const saved = deferred<PmdRosterEntry | null>();
    const loadPokemon = vi.fn(async (_scene: unknown, spriteId: string) => ({ spriteId }));
    const unloadAllExcept = vi.fn();
    const buildDungeon = vi.fn(async () => undefined);
    const spawnLeader = vi.fn(() => {
        throw STOP;
    });
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        currentMapName: 'TinyWoods',
        sceneVisit: {},
        leaderEntry: CHARIZARD,
        currentPokemonId: '0006',
        leaderCoatKey: '',
        pokemonManagers: new Map(),
        run: {
            isActive: () => false,
            dungeon: () => undefined,
            floorTileset: () => 'TinyWoods',
            peekResumeFloor: () => null,
            isJoiningInProgress: () => false,
            isPit: () => false,
            isDojo: () => false,
        },
        beginItemManagerVisit: vi.fn(),
        beginFloorEntry: vi.fn(),
        entryRecovery: () => undefined,
        resolveFirstClearCap: async () => null,
        bossFloorController: { beginRun: vi.fn() },
        saveService: { getLeader: () => saved.promise },
        session: {},
        // The preload's own loads, past the leader read, are not the subject.
        itemManager: { preloadItemTextures: vi.fn() },
        particleLoader: { preloadManifest: vi.fn(), initFromCache: vi.fn() },
        sheetLoader: { preloadManifests: vi.fn(), initFromCache: vi.fn() },
        assetService: { getAssetUrl: (path: string) => path },
        load: { image: vi.fn(), spritesheet: vi.fn(), audio: vi.fn() },
        resetSpriteCache: vi.fn(),
        loadVisitTilesets: async () => undefined,
        unstuck: { register: () => () => {} },
        cameras: { main: { setAlpha: vi.fn() } },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        buildDungeon,
        pokemonLoader: { loadPokemon, unloadAllExcept },
        builtFloorSpawn: () => ({ x: 3, y: 4 }),
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        spawnLeader,
    });
    const phases = scene as unknown as {
        onPreload(): Promise<void>;
        onCreate(): Promise<void>;
        currentPokemonId: string;
        leaderManager?: { spriteId: string };
    };
    /** `BaseScene.preload` then `create`, as Phaser runs them on an empty loader queue. */
    const enter = (): Promise<void> => {
        void phases.onPreload();
        return phases.onCreate();
    };
    return { phases, saved, loadPokemon, unloadAllExcept, buildDungeon, spawnLeader, enter };
}

describe('a dungeon entered again after a leader change', () => {
    it.each([
        ['a plain leader after a plain one', GENGAR, '0094', {}],
        ['a shiny leader after a plain one', LUCARIO, '0448', { shiny: true }],
    ])('%s is drawn as itself from the first frame', async (_name, leader, spriteId, coat) => {
        const h = revisitedScene();
        const stopped = expect(h.enter()).rejects.toBe(STOP);
        // The floor is built and create has got as far as it can: the save
        // answers only now, and nobody has been drawn in the meantime.
        await vi.waitFor(() => expect(h.buildDungeon).toHaveBeenCalledOnce());
        await new Promise(resolve => setTimeout(resolve, 0));
        h.saved.resolve(leader);

        await stopped;
        expect(h.loadPokemon).toHaveBeenCalledExactlyOnceWith(
            h.phases,
            spriteId,
            leader.species,
            expect.objectContaining(coat),
        );
        expect(h.phases.leaderManager).toEqual({ spriteId });
        expect(h.phases.currentPokemonId).toBe(spriteId);
        // The entry sweep spares the sheet about to be drawn, not the last run's.
        expect(h.unloadAllExcept).toHaveBeenCalledExactlyOnceWith([spriteId]);
    });

    it('a leader read that fails still ends the wait: the floor gets a leader', async () => {
        const h = revisitedScene();
        const stopped = expect(h.enter()).rejects.toBe(STOP);
        h.saved.reject(new Error('the save did not answer'));

        await stopped;
        expect(h.spawnLeader).toHaveBeenCalledOnce();
    });
});
