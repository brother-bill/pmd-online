import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { LeaderSwitchHost } from '../lib/turn-system/leader-switch';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * Links survive every leader switch (Discord 12-08/12-09, after #5792
 * shipped: "swapping the leader unlinked moves too"; "link the main
 * Pokémon's moves, swap to a partner, swap back, and the link is gone").
 *
 * #5792's specs held the pieces (the carry re-key, the engine's per-member
 * flags); these hold the whole switch, every way a player can swap in a
 * dungeon: the leader's chain into the partner role, a partner's chain into
 * the lead, the swap back, a third member, the stairs after a switch, and
 * the run's roster write after a switch and after the swap back.
 *
 * Driven through the scene's real build: the switch host's capture and
 * re-key and its roster promotion, then the real `initTurnSystem` up to the
 * point its fresh `TurnEngine` holds every member's links, with the real
 * `spawnPartyAllies` / `spawnAllyEntity` in between, and a real engine
 * read by the next capture. Only the sprite driver and the services around
 * the board are stubbed.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function rosterEntry(over: Partial<PmdRosterEntry>): PmdRosterEntry {
    return { xp: 0, heldItem: null, ...over } as PmdRosterEntry;
}

const TILES: Record<string, GridPosition> = {
    'roster-turtwig': { x: 5, y: 5 },
    'roster-axew': { x: 9, y: 3 },
    'roster-eevee': { x: 2, y: 8 },
};

const STOP = new Error('stop once the engine holds the links');

function walker(at: GridPosition) {
    const body = {
        currentGridPosition: { ...at },
        direction: 'down' as Direction8,
        defaultMoveName: 'Tackle',
        setTerrainPolicy: vi.fn(),
        setAsleep: vi.fn(),
        face(d: Direction8) {
            body.direction = d;
        },
    };
    return body;
}

/** A party whose roster the switch's `setLeader` really reorders. */
function party(withThird = false) {
    const roster: PmdRosterEntry[] = [
        rosterEntry({
            id: 'roster-turtwig', species: 'Turtwig', dexNo: 387, level: 10,
            moves: ['Tackle', 'Absorb', 'Leer'], partySlot: 0,
        }),
        rosterEntry({
            id: 'roster-axew', species: 'Axew', dexNo: 610, level: 10,
            moves: ['Scratch', 'Leer', 'Dragon Rage'], partySlot: 1,
        }),
    ];
    if (withThird) {
        roster.push(rosterEntry({
            id: 'roster-eevee', species: 'Eevee', dexNo: 133, level: 10,
            moves: ['Tackle', 'Sand Attack', 'Quick Attack'], partySlot: 2,
        }));
    }
    return roster;
}

function makeScene(roster: PmdRosterEntry[]) {
    let spawned = 0;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        leaderEntry: roster.find(m => m.partySlot === 0),
        allyCarry: new Map(),
        allyRoster: new Map(),
        session: { isActive: () => false, updateLocalStatus: vi.fn() },
        tweens: { killTweensOf: vi.fn() },
        pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
        appearance: { getLook: async () => ({ ids: [], fit: {} }), bind: async () => () => undefined },
        // No hatched Egg binds an item (the bag hook, doc 88 §3).
        carriedEgg: { itemBindings: async () => [] },
        mayFieldLocalAllies: () => true,
        // A different free tile for each body that walks in beside the leader
        findAdjacentFreeTile: vi.fn((at: GridPosition) => ({ x: at.x + 1, y: at.y + (spawned++) })),
        firstClearCap: null,
        currentPokemonId: '0387',
        leaderMega: undefined,
        dungeonActionService: {},
        dungeonTurnStore: { floorNumber: () => 1 },
        dungeonState: { getTileStateAt: () => undefined },
        dungeonGenerationResult: { generationSteps: [{ dungeon_data: { list_tiles: [] } }] },
        dungeonRenderer: { getDataManager: () => ({}) },
        saveService: {
            getParty: async () => roster.filter(m => m.partySlot >= 0).map(m => ({ ...m })),
            setLeader: async (id: string) => {
                const target = roster.find(m => m.id === id)!;
                const old = roster.find(m => m.partySlot === 0)!;
                old.partySlot = target.partySlot;
                target.partySlot = 0;
            },
            getLeader: async () => ({ ...roster.find(m => m.partySlot === 0)! }),
            // The run's roster write (`persistLeader`), applied to the rows
            updateRosterEntry: vi.fn(async (id: string, patch: Partial<PmdRosterEntry>) => {
                Object.assign(roster.find(m => m.id === id)!, patch);
            }),
        },
        run: {
            isActive: () => false,
            onBossFloor: () => false,
            dungeon: () => undefined,
            dojoBout: () => null,
            isPit: () => false,
            isDojo: () => false,
            enemyLevelFor: () => 5,
            // The first thing after the links are seeded: the rest of the
            // floor is not under test
            restedBellyBonus: () => {
                throw STOP;
            },
        },
    });
    return scene as Record<string, unknown>;
}

/**
 * The real floor build up to its engine's links: the leader from its carry
 * (or roster), the party from `spawnPartyAllies`, a fresh `TurnEngine`.
 */
async function build(scene: Record<string, unknown>, at: GridPosition, sameFloor: boolean): Promise<TurnEngine> {
    scene['player'] = walker(at);
    await expect(method('initTurnSystem').call(scene, at.x, at.y, false, sameFloor)).rejects.toBe(STOP);
    return scene['turnEngine'] as TurnEngine;
}

/** The first floor: every party member walks in (`allyCarry` seeded as a floor advance leaves it). */
async function firstFloor(scene: Record<string, unknown>, roster: PmdRosterEntry[]): Promise<TurnEngine> {
    const allyCarry = scene['allyCarry'] as Map<string, unknown>;
    for (const member of roster.filter(m => m.partySlot > 0)) {
        allyCarry.set(member.id, { stats: createRosterStats(member), moves: [...member.moves] });
    }
    return build(scene, TILES[roster.find(m => m.partySlot === 0)!.id], false);
}

/** `advanceFloor`: the stairs capture the party (no board) and build the next floor. */
async function takeStairs(scene: Record<string, unknown>): Promise<TurnEngine> {
    method('captureCarryOver').call(scene);
    scene['turnEngine'] = undefined;
    scene['playerAdapter'] = undefined;
    scene['entityGrid'] = undefined;
    return build(scene, { x: 4, y: 4 }, false);
}

/**
 * `switchDungeonLeader`'s steps, through the scene's own host, with
 * `rebuildLeaderSprite`'s teardown and rebuild of the board.
 */
async function switchTo(scene: Record<string, unknown>, allyId: string): Promise<TurnEngine> {
    const host = method('leaderSwitchHost').call(scene) as LeaderSwitchHost;
    const tile = TILES[allyId];
    host.captureParty();
    expect(host.repointCarry(allyId)).toBe(true);
    Object.assign(scene, { session: { ...(scene['session'] as object), reannounceIdentity: async () => undefined } });
    await host.promoteInRoster(allyId);
    // `rebuildLeaderSprite`'s `cleanupTurnSystem`: the old board goes
    scene['turnEngine'] = undefined;
    scene['playerAdapter'] = undefined;
    scene['entityGrid'] = undefined;
    return build(scene, tile, true);
}

describe('linked moves survive every leader switch (Discord 12-08 / 12-09)', () => {
    beforeEach(() => {
        const sprite = { setPosition: vi.fn() };
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
            sprite, shadow: sprite,
        } as unknown as ReturnType<PMDAnimationDriver['initSprites']>);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setAsleep').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation(() => []);
    });
    afterEach(() => vi.restoreAllMocks());

    it("the leader's links go with it to the partner role and come back on the swap back", async () => {
        const roster = party();
        const scene = makeScene(roster);
        let engine = await firstFloor(scene, roster);
        engine.setMoveLinks('player', [true, false]);
        expect(engine.getMoveLinks()).toEqual([true, false]);

        engine = await switchTo(scene, 'roster-axew');
        expect(engine.getMoveLinks('roster-turtwig')).toEqual([true, false]);
        expect(engine.getMoveLinks()).toEqual([false, false]);

        engine = await switchTo(scene, 'roster-turtwig');
        expect(engine.getMoveLinks()).toEqual([true, false]);
        expect(engine.getMoveLinks('roster-axew')).toEqual([false, false]);
    });

    it("a partner's links lead with it and go back with it", async () => {
        const roster = party();
        const scene = makeScene(roster);
        let engine = await firstFloor(scene, roster);
        engine.setMoveLinks('roster-axew', [false, true]);

        engine = await switchTo(scene, 'roster-axew');
        expect(engine.getMoveLinks()).toEqual([false, true]);

        engine = await switchTo(scene, 'roster-turtwig');
        expect(engine.getMoveLinks('roster-axew')).toEqual([false, true]);
    });

    it('both members keep their own chains through a switch, a second switch and a switch back', async () => {
        const roster = party(true);
        const scene = makeScene(roster);
        let engine = await firstFloor(scene, roster);
        engine.setMoveLinks('player', [true, true]);
        engine.setMoveLinks('roster-axew', [true, false]);
        engine.setMoveLinks('roster-eevee', [false, true]);

        engine = await switchTo(scene, 'roster-axew');
        engine = await switchTo(scene, 'roster-eevee');
        expect(engine.getMoveLinks()).toEqual([false, true]);
        expect(engine.getMoveLinks('roster-turtwig')).toEqual([true, true]);
        expect(engine.getMoveLinks('roster-axew')).toEqual([true, false]);

        engine = await switchTo(scene, 'roster-turtwig');
        expect(engine.getMoveLinks()).toEqual([true, true]);
        expect(engine.getMoveLinks('roster-axew')).toEqual([true, false]);
        expect(engine.getMoveLinks('roster-eevee')).toEqual([false, true]);
    });

    it('the links each member stood with ride the stairs after a switch', async () => {
        const roster = party();
        const scene = makeScene(roster);
        let engine = await firstFloor(scene, roster);
        engine.setMoveLinks('player', [true, false]);
        engine.setMoveLinks('roster-axew', [false, true]);

        await switchTo(scene, 'roster-axew');
        engine = await takeStairs(scene);
        expect(engine.getMoveLinks()).toEqual([false, true]);
        expect(engine.getMoveLinks('roster-turtwig')).toEqual([true, false]);
    });

    it("the run's roster write after a switch and a switch back puts each chain on its own row", async () => {
        const roster = party();
        const scene = makeScene(roster);
        const engine = await firstFloor(scene, roster);
        engine.setMoveLinks('player', [true, false]);
        engine.setMoveLinks('roster-axew', [false, true]);

        await switchTo(scene, 'roster-axew');
        // Written while the partner leads: each row gets its own Pokémon's chain
        await method('persistLeader').call(scene);
        expect(roster.find(m => m.id === 'roster-axew')?.moveLinks).toEqual([false, true]);
        expect(roster.find(m => m.id === 'roster-turtwig')?.moveLinks).toEqual([true, false]);

        await switchTo(scene, 'roster-turtwig');
        await method('persistLeader').call(scene);
        expect(roster.find(m => m.id === 'roster-turtwig')?.moveLinks).toEqual([true, false]);
        expect(roster.find(m => m.id === 'roster-axew')?.moveLinks).toEqual([false, true]);
    });
});
