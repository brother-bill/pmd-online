import { afterEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import type { PlayerEntityAdapter } from '../lib/turn-system';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A Meloetta kept in Pirouette in town (the roster's `forme`, schema v14)
 * enters a dungeon in Pirouette: its body (stats, types, ability,
 * `formeSpecies`) and its art (SpriteCollab form 0001), the leader and a
 * party ally alike. The town choice is read once, at a fresh entry
 * (`townEntryForme`, through `entryFormeSpecies`, so a Meloetta that forgot
 * Relic Song enters as Aria); from then on the run's own forme wins, and a
 * Relic Song mid-run sticks across the next floor's rebuild.
 *
 * The leader is driven through the real `onInit` and `initTurnSystem` over
 * a hand-built stand-in scene (the `mega-reentry.spec.ts` way), stopped at
 * the party spawn. The ally runs the real `spawnAllyEntity` (the
 * `mega-stone-off.spec.ts` way).
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function meloetta(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r-meloetta',
        species: 'Meloetta',
        dexNo: 648,
        level: 30,
        xp: 0,
        iq: 0,
        moves: ['Relic Song', 'Round'],
        heldItem: null,
        shiny: false,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

const PIROUETTE = createRosterStats(meloetta(), 'Meloetta-Pirouette');
const ARIA = createRosterStats(meloetta());

/** Thrown at the party spawn to end the build there. */
const STOP = new Error('stop the build at the party spawn');

interface SceneState {
    leaderForme?: string;
    carryOver?: PartyCarry;
    playerAdapter?: PlayerEntityAdapter;
    entityGrid: EntityGrid;
}

function leaderScene(leaderEntry: PmdRosterEntry) {
    const manager = { name: 'manager' };
    // The redraw's load never answers: what is under test is the coat asked for.
    const loadPokemon = vi.fn(() => new Promise<typeof manager>(() => undefined));
    const player = {
        currentGridPosition: { x: 4, y: 4 },
        defaultMoveName: 'Tackle',
        setTerrainPolicy: () => undefined,
        swapVisual: vi.fn(),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        player,
        leaderEntry,
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        megaHintsShown: new Set(),
        allyCarry: new Map<string, PartyCarry>(),
        allyRoster: new Map<string, PmdRosterEntry>(),
        storyGuestHealed: new Set(),
        appearance: { bind: async () => () => undefined },
        session: { updateLocalStatus: vi.fn(), isActive: () => false },
        run: {
            isActive: () => false,
            isDojo: () => false,
            onBossFloor: () => false,
            dungeon: () => undefined,
            dojoBout: () => null,
            consumeResume: () => null,
            // The saved-row guard's reads (`guardSavedRun`): nothing armed, solo
            hasResume: () => false,
            isFollowingParty: () => false,
            resumeSaved: () => undefined,
            consumeJoinFloor: () => null,
            takeRestedBellyBonus: async () => 0,
            takeCafeMeal: async () => null,
        },
        runDungeonName: () => undefined,
        carryBagIn: vi.fn(async () => undefined),
        openAcquisitionRun: vi.fn(),
        settleEntryRecruits: vi.fn(async () => undefined),
        dungeonActionService: {},
        dungeonTurnStore: { floorNumber: () => 1, startDungeon: vi.fn(), addMessage: vi.fn() },
        dungeonState: {},
        pokemonLoader: { loadPokemon },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
        applyHeldBonuses: vi.fn(),
        spawnPartyAllies: vi.fn(async () => { throw STOP; }),
    });
    const state = scene as unknown as SceneState;
    const build = async (freshEntry: boolean): Promise<PlayerEntityAdapter> => {
        await expect(method('initTurnSystem').call(scene, 4, 4, freshEntry)).rejects.toBe(STOP);
        return state.playerAdapter!;
    };
    return {
        scene,
        state,
        manager,
        loadPokemon,
        /** `onCreate`'s draw: the leader's sprite, held in the coat it reads. */
        drawLeader: () => {
            const coat = method('leaderSpriteVariant').call(scene) as SpriteVariant;
            method('holdLeaderSprite').call(scene, manager, coat);
            return coat;
        },
        /** A new visit's run start: `onInit`, then the fresh entry's build. */
        enterRun: () => {
            method('onInit').call(scene);
            return build(true);
        },
        /** The stairs: the carry taken, then `advanceFloor`'s `initTurnSystem(x, y, false)`. */
        nextFloor: () => {
            method('captureCarryOver').call(scene);
            return build(false);
        },
        /** Relic Song on the leader: the engine re-forms the body and hands it to the scene. */
        relicSong: (adapter: PlayerEntityAdapter, forme: string) => {
            const store = { inventory: () => [], addMessage: vi.fn(), syncEntities: vi.fn(), setPhase: vi.fn() };
            const engine = new TurnEngine(store as never, state.entityGrid, { getTileAt: () => null } as never, adapter, {} as never);
            engine.onFormeChanged = body => method('redrawBattleForme').call(scene, body);
            expect(engine.changeForme(adapter as unknown as DungeonEntity, forme)).toBe(true);
        },
    };
}

function expectPirouetteBody(adapter: PlayerEntityAdapter | EnemyEntity): void {
    expect(adapter.formeSpecies).toBe('Meloetta-Pirouette');
    expect(adapter.speciesName).toBe('Meloetta');
    expect(adapter.stats.types).toEqual(['Normal', 'Fighting']);
    expect(adapter.stats.ability).toBe(PIROUETTE.ability);
    expect(adapter.stats.atk).toBe(PIROUETTE.atk);
    expect(adapter.stats.spAtk).toBe(PIROUETTE.spAtk);
}

function expectAriaBody(adapter: PlayerEntityAdapter | EnemyEntity): void {
    expect(adapter.formeSpecies).toBeUndefined();
    expect(adapter.stats.types).toEqual(ARIA.types);
    expect(adapter.stats.ability).toBe(ARIA.ability);
    expect(adapter.stats.atk).toBe(ARIA.atk);
    expect(adapter.stats.spAtk).toBe(ARIA.spAtk);
}

describe('the leader enters a dungeon in the forme chosen in town', () => {
    afterEach(() => vi.restoreAllMocks());

    it('a Pirouette choice: the Pirouette body and art on floor 1', async () => {
        const h = leaderScene(meloetta({ forme: 'Pirouette' }));

        const adapter = await h.enterRun();

        expectPirouetteBody(adapter);
        expect(h.state.leaderForme).toBe('Meloetta-Pirouette');
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ form: '0001' });
    });

    it('a sprite drawn in the base before the body was built is redrawn in Pirouette', async () => {
        const h = leaderScene(meloetta({ forme: 'Pirouette', shiny: true }));
        method('onInit').call(h.scene);
        // Drawn before the fresh entry set the forme (the preload normally sets it first).
        expect(h.drawLeader()).toEqual({ shiny: true });

        await expect(method('initTurnSystem').call(h.scene, 4, 4, true)).rejects.toBe(STOP);

        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0648',
            'Meloetta',
            expect.objectContaining({ shiny: true, form: '0001' }),
        );
    });

    it('an Aria choice, or none: the base body and art', async () => {
        for (const entry of [meloetta({ forme: 'Aria' }), meloetta()]) {
            const h = leaderScene(entry);
            const adapter = await h.enterRun();
            expectAriaBody(adapter);
            expect(h.state.leaderForme).toBeUndefined();
            expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
        }
    });

    it('a Pirouette that forgot Relic Song enters as Aria', async () => {
        const h = leaderScene(meloetta({ forme: 'Pirouette', moves: ['Round', 'Psychic'] }));

        const adapter = await h.enterRun();

        expectAriaBody(adapter);
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
    });

    it('a Relic Song back to Aria mid-run survives the next floor: never back to the town choice', async () => {
        const h = leaderScene(meloetta({ forme: 'Pirouette' }));
        const floor1 = await h.enterRun();
        expectPirouetteBody(floor1);

        h.relicSong(floor1, 'Meloetta');
        expect(h.state.leaderForme).toBeUndefined();

        const floor2 = await h.nextFloor();
        expectAriaBody(floor2);
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
    });

    it('a Relic Song into Pirouette mid-run survives the next floor from an Aria choice', async () => {
        const h = leaderScene(meloetta({ forme: 'Aria' }));
        const floor1 = await h.enterRun();
        expectAriaBody(floor1);

        h.relicSong(floor1, 'Meloetta-Pirouette');

        const floor2 = await h.nextFloor();
        expectPirouetteBody(floor2);
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ form: '0001' });
    });

    it("carries the leader's coat, arrived form and look for its HUD face", async () => {
        const worn = await leaderScene(meloetta({ shiny: true, look: 1, arrivedAs: { id: 'x', name: 'Meloetta-X' } })).enterRun();
        expect(worn.isShiny).toBe(true);
        expect(worn.looks).toEqual({ look: 1, arrivedAs: { id: 'x', name: 'Meloetta-X' } });
        const plain = await leaderScene(meloetta()).enterRun();
        expect(plain.isShiny).toBe(false);
        expect(plain.looks).toBeUndefined();
    });

    it('the next run starts in the town choice again', async () => {
        const h = leaderScene(meloetta({ forme: 'Pirouette' }));
        h.relicSong(await h.enterRun(), 'Meloetta');

        const nextRun = await h.enterRun();

        expectPirouetteBody(nextRun);
    });
});

describe('a party ally enters in the forme chosen in town', () => {
    afterEach(() => vi.restoreAllMocks());

    /** A stand-in scene that runs the real `spawnAllyEntity` (as `mega-stone-off.spec.ts`). */
    function allyScene() {
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const loadPokemon = vi.fn(async () => ({}));
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: new EntityGrid(),
            allyCarry: new Map<string, PartyCarry>(),
            allyRoster: new Map(),
            pokemonLoader: { loadPokemon },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
            session: { isActive: () => false },
            playerAdapter: { id: 'player', stats: createEntityStats('Pikachu', 20), moves: ['Thunder Shock'] },
            dungeonTurnStore: { addMessage: vi.fn() },
        }) as unknown as { entityGrid: EntityGrid; allyCarry: Map<string, PartyCarry> };
        const spawn = async (entry: PmdRosterEntry): Promise<EnemyEntity> => {
            await method('spawnAllyEntity').call(scene, entry, { x: 1, y: 1 });
            return scene.entityGrid.getAllAllies()[0] as EnemyEntity;
        };
        return { scene, loadPokemon, spawn };
    }

    const ally = (overrides: Partial<PmdRosterEntry> = {}) =>
        meloetta({ id: 'r-ally', partySlot: 1, ...overrides });

    it('a Pirouette choice: the Pirouette body and its own coat in Pirouette art', async () => {
        const h = allyScene();

        const body = await h.spawn(ally({ forme: 'Pirouette', shiny: true }));

        expectPirouetteBody(body);
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0648',
            'Meloetta',
            expect.objectContaining({ shiny: true, form: '0001' }),
        );
    });

    it('carries its arrived form and look for its HUD face', async () => {
        const body = await allyScene().spawn(ally({ look: 1, arrivedAs: { id: 'x', name: 'Meloetta-X' } }));
        expect(body.looks).toEqual({ look: 1, arrivedAs: { id: 'x', name: 'Meloetta-X' } });
        expect((await allyScene().spawn(ally())).looks).toBeUndefined();
    });

    it('an Aria choice, or a Pirouette that forgot Relic Song: the base body and art', async () => {
        for (const entry of [ally({ forme: 'Aria' }), ally({ forme: 'Pirouette', moves: ['Round'] })]) {
            const h = allyScene();
            const body = await h.spawn(entry);
            expectAriaBody(body);
            expect(h.loadPokemon).toHaveBeenCalledWith(
                h.scene,
                '0648',
                'Meloetta',
                expect.not.objectContaining({ form: expect.anything() }),
            );
        }
    });

    it('a Relic Song back to Aria mid-run survives the next floor', async () => {
        const h = allyScene();
        const entry = ally({ forme: 'Pirouette' });
        const floor1 = await h.spawn(entry);
        const store = { inventory: () => [], addMessage: vi.fn(), syncEntities: vi.fn(), setPhase: vi.fn() };
        const leader = (h.scene as unknown as { playerAdapter: unknown }).playerAdapter;
        const engine = new TurnEngine(store as never, h.scene.entityGrid, { getTileAt: () => null } as never, leader as never, {} as never);
        expect(engine.changeForme(floor1 as DungeonEntity, 'Meloetta')).toBe(true);

        method('captureCarryOver').call(h.scene);
        h.scene.entityGrid = new EntityGrid();
        h.loadPokemon.mockClear();
        const floor2 = await h.spawn(entry);

        expectAriaBody(floor2);
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0648',
            'Meloetta',
            expect.not.objectContaining({ form: expect.anything() }),
        );
    });
});
