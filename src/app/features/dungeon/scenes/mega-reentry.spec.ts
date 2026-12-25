import { afterEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { PlayerEntityAdapter } from '../lib/turn-system';
import { combatSheetOf } from '../lib/turn-system/combat-sheet';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { megaFormeByName } from '../../../shared/lib/pokemon-data';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * The Mega sprite and the Mega body come from ONE forme (player report
 * 2026-12-04, Discord: "the Mega form on re-entry is only the sprite").
 *
 * The scene object is reused across visits, and `onCreate` drew the leader
 * in `leaderSpriteVariant()` before `initTurnSystem` ran the fresh-entry
 * reset of the Mega flag. A run that had Mega Evolved left the flag up, so
 * the next run (a re-entry, or a parked run resumed) drew the Mega sprite
 * over a body built in its base forme: base stats, types and ability, and
 * no `megaForme` on the combat sheet. A floor change could split them the
 * other way: the body's forme was re-derived from the roster entry, which
 * lags the live body (Rayquaza's Dragon Ascent learned this run), while the
 * Mega sprite was held across the stairs.
 *
 * Now `leaderMega` is the one forme: `resolveLeaderMega` builds the body
 * from it, `leaderSpriteVariant` draws the coat from it, `onInit` (a scene
 * start, before `onCreate`) clears it, and a floor build redraws a held
 * sprite whose coat disagrees with the body it just built
 * (`matchLeaderCoat`).
 *
 * Driven through the real `onInit` and `initTurnSystem` over a hand-built
 * stand-in scene (the `turn-system-build-superseded.spec.ts` way), with the
 * real `PlayerEntityAdapter`. The build is stopped at the party spawn, past
 * everything that decides the leader's forme.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

function charizard(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r1',
        species: 'Charizard',
        dexNo: 6,
        level: 30,
        xp: 0,
        shiny: true,
        moves: ['Ember', 'Slash'],
        heldItem: 'charizardite_x',
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

const MEGA_X = megaFormeByName('Charizard', 'Mega-X')!;
const RAYQUAZA_MEGA = megaFormeByName('Rayquaza', 'Mega')!;

/** Thrown at the party spawn to end the build there. */
const STOP = new Error('stop the build at the party spawn');

interface SceneState {
    leaderMega?: MegaForme;
    leaderCoatKey?: string;
    playerAdapter?: PlayerEntityAdapter;
}

function makeScene(leaderEntry: PmdRosterEntry, state: Partial<SceneState> = {}) {
    const manager = { name: 'manager' };
    const load = deferred<typeof manager>();
    const loadPokemon = vi.fn(() => load.promise);
    const swapVisual = vi.fn();
    let built: PlayerEntityAdapter | undefined;
    const player = {
        currentGridPosition: { x: 4, y: 4 },
        defaultMoveName: 'Tackle',
        setTerrainPolicy: () => undefined,
        swapVisual,
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        player,
        leaderEntry,
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        megaHintsShown: new Set(),
        appearance: { bind: async () => () => undefined },
        session: { updateLocalStatus: vi.fn(), isActive: () => false },
        run: { isActive: () => false, onBossFloor: () => false, dungeon: () => undefined, dojoBout: () => null },
        dungeonActionService: {},
        dungeonTurnStore: { floorNumber: () => 2 },
        dungeonState: {},
        pokemonLoader: { loadPokemon },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
        applyHeldBonuses: vi.fn(),
        // The build stops here: the leader's forme is decided by now, and
        // the floor past it is not what is under test.
        spawnPartyAllies: vi.fn(async () => {
            built = (scene as SceneState).playerAdapter;
            throw STOP;
        }),
        ...state,
    });
    const s = scene as SceneState;
    return {
        scene,
        state: s,
        manager,
        load,
        loadPokemon,
        swapVisual,
        /** `onCreate`'s draw: the leader's sprite, held in the coat it reads. */
        drawLeader: () => {
            const coat = method('leaderSpriteVariant').call(scene) as SpriteVariant;
            method('holdLeaderSprite').call(scene, manager, coat);
            return coat;
        },
        /** A floor build (`advanceFloor`'s `initTurnSystem(x, y, false)`), up to its leader. */
        buildFloor: async () => {
            await expect(method('initTurnSystem').call(scene, 4, 4, false)).rejects.toBe(STOP);
            expect(s.playerAdapter).toBe(built);
            return built!;
        },
    };
}

describe('the Mega sprite and the Mega body read one forme', () => {
    afterEach(() => vi.restoreAllMocks());

    it('re-entering a dungeon: the last run\'s Mega is gone before the leader is drawn', () => {
        // The scene as the last run left it: Mega Evolved, the Mega sprite held.
        const h = makeScene(charizard(), { leaderMega: MEGA_X });
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ shiny: true, mega: 'Mega-X' });
        expect(method('resolveLeaderMega').call(h.scene)).toBe(MEGA_X);

        // A new visit: Phaser runs `init` (`onInit`) before `create` (`onCreate`).
        method('onInit').call(h.scene);

        expect(h.state.leaderMega).toBeUndefined();
        expect(h.drawLeader()).toEqual({ shiny: true });
        expect(method('resolveLeaderMega').call(h.scene)).toBeUndefined();
    });

    it('a resumed parked run starts un-evolved in both: base sprite, base stats, types and ability', async () => {
        const h = makeScene(charizard(), { leaderMega: MEGA_X });
        method('onInit').call(h.scene);
        h.drawLeader();

        const adapter = await h.buildFloor();

        const base = createEntityStats('Charizard', 30);
        expect(adapter.megaForme).toBeUndefined();
        expect(adapter.stats.types).toEqual(['Fire', 'Flying']);
        expect(adapter.stats.ability).toBe(base.ability);
        expect(adapter.stats.atk).toBe(base.atk);
        expect(combatSheetOf(adapter).megaForme).toBeUndefined();
        // The sprite drawn is already the base coat: nothing to redraw.
        expect(h.loadPokemon).not.toHaveBeenCalled();
    });

    it('a floor change keeps the Mega in both: Mega stats, types and ability, and the Mega sprite in hand', async () => {
        const h = makeScene(charizard(), { leaderMega: MEGA_X });
        h.drawLeader();

        const adapter = await h.buildFloor();

        const mega = createEntityStats('Charizard-Mega-X', 30);
        expect(adapter.megaForme).toBe('Mega-X');
        expect(adapter.stats.types).toEqual(MEGA_X.types);
        expect(adapter.stats.ability).toBe(MEGA_X.ability);
        expect(adapter.stats.atk).toBe(mega.atk);
        expect(combatSheetOf(adapter).megaForme).toBe('Mega-X');
        expect(h.loadPokemon).not.toHaveBeenCalled();
    });

    it('a floor change with a roster entry that lags the body: the stored forme still builds the Mega', async () => {
        // Dragon Ascent was learned this run, so the roster entry does not
        // know it yet: re-deriving the forme from it came back empty, and
        // the floor's body was base Rayquaza under the Mega sprite.
        const h = makeScene(
            charizard({ species: 'Rayquaza', dexNo: 384, shiny: false, heldItem: null, moves: ['Outrage'] }),
            { leaderMega: RAYQUAZA_MEGA },
        );
        expect(h.drawLeader()).toEqual({ mega: 'Mega' });

        const adapter = await h.buildFloor();

        expect(adapter.megaForme).toBe('Mega');
        expect(adapter.stats.ability).toBe(RAYQUAZA_MEGA.ability);
        expect(combatSheetOf(adapter).megaForme).toBe('Mega');
        expect(h.loadPokemon).not.toHaveBeenCalled();
    });

    it('a sprite held from before the body was built, in another coat, is redrawn in the body\'s', async () => {
        vi.spyOn(PlayerEntityAdapter.prototype, 'updateStatusIndicator').mockImplementation(() => undefined);
        // A dungeon switch keeps the sprite and builds a fresh-entry body,
        // which ends the Mega: the sprite in hand is the Mega's.
        const h = makeScene(charizard(), { leaderMega: MEGA_X });
        h.drawLeader();
        h.state.leaderMega = undefined;

        const adapter = await h.buildFloor();
        expect(adapter.megaForme).toBeUndefined();
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0006',
            'Charizard',
            expect.objectContaining({ shiny: true }),
        );
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0006',
            'Charizard',
            expect.not.objectContaining({ mega: expect.anything() }),
        );
        h.load.resolve(h.manager);

        await vi.waitFor(() => expect(h.swapVisual).toHaveBeenCalledOnce());
        expect(h.state.leaderCoatKey).toBe(':shiny');
    });

    it('a forme left from another species never reaches the body or the sprite', () => {
        // A leader switch clears it; this is the guard behind that.
        const h = makeScene(charizard({ species: 'Venusaur', dexNo: 3, heldItem: 'venusaurite' }), {
            leaderMega: MEGA_X,
        });
        expect(method('resolveLeaderMega').call(h.scene)).toBeUndefined();
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ shiny: true });
    });

    it('a roster spelling that differs in case still matches its own forme', () => {
        const h = makeScene(charizard({ species: 'charizard' }), { leaderMega: MEGA_X });
        expect(method('resolveLeaderMega').call(h.scene)).toBe(MEGA_X);
    });
});
