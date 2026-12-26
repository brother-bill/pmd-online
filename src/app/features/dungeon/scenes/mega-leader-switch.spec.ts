import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats } from '../lib/turn-system/entity-types';
import type { LeaderSwitchHost } from '../lib/turn-system/leader-switch';
import type { PlayerEntityAdapter } from '../lib/turn-system/player-entity-adapter';
import { combatSheetOf } from '../lib/turn-system/combat-sheet';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { megaFormeByName } from '../../../shared/lib/pokemon-data';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A Mega stays on its member for the whole expedition (owner, 2026-12-20,
 * replacing 2026-12-04's "only the leader is ever Mega"). Player report
 * (slpkid, #bugs, 2026-12-10, #7063): a Mega Blaziken leader went back to
 * its base form when the player switched the lead to its partner Croconaw.
 *
 * The Mega Evolve ACTION stays the leader's, so the whole party is Mega by
 * Mega Evolving each member while it leads. Taking a member's stone off
 * ends its Mega, leader or ally; a new expedition starts everyone base.
 *
 * Driven through the scene's own pieces over a hand-built stand-in (the
 * `leader-switch-board.spec.ts` way): the real `megaEvolveLeader`, the
 * switch host's capture, re-key and roster promotion, the leader half of the
 * real `initTurnSystem` (stopped once the leader is built), the real
 * `spawnPartyAllies` / `spawnAllyEntity` with a real `EntityGrid` and
 * `EnemyEntity`, and the real `endMegaIfStoneGone`. Only the sprite driver
 * is stubbed.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function rosterEntry(over: Partial<PmdRosterEntry>): PmdRosterEntry {
    return { xp: 0, level: 30, heldItem: null, partySlot: 1, ...over } as PmdRosterEntry;
}

const BLAZIKEN = rosterEntry({
    id: 'roster-blaziken', species: 'Blaziken', dexNo: 257, moves: ['Ember', 'Double Kick'],
    heldItem: 'blazikenite', partySlot: 0,
});
const CROCONAW = rosterEntry({
    id: 'roster-croconaw', species: 'Croconaw', dexNo: 159, moves: ['Water Gun'],
});
const CHARIZARD = rosterEntry({
    id: 'roster-charizard', species: 'Charizard', dexNo: 6, moves: ['Ember'], heldItem: 'charizardite_x',
});

const MEGA_BLAZIKEN = megaFormeByName('Blaziken', 'Mega')!;
const MEGA_CHARIZARD_X = megaFormeByName('Charizard', 'Mega-X')!;

const SPECIES_STATS = ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const;

/** Thrown at the party spawn to end the leader's build there. */
const STOP = new Error('stop after the leader');

type Scene = Record<string, unknown> & {
    leaderMega?: MegaForme;
    leaderEntry: PmdRosterEntry;
    playerAdapter: PlayerEntityAdapter;
    entityGrid: EntityGrid;
};

/** The leader's walker: stands on `at`, turns when told to, swaps its art. */
function walker(at: GridPosition) {
    const body = {
        currentGridPosition: { ...at },
        direction: 'down' as Direction8,
        defaultMoveName: 'Tackle',
        setTerrainPolicy: vi.fn(),
        setAsleep: vi.fn(),
        swapVisual: vi.fn(),
        face(d: Direction8) {
            body.direction = d;
        },
    };
    return body;
}

/**
 * A two- or three-member party at the start of an expedition. The roster is
 * the save's: `setLeader` moves slot 0, as the real one does.
 */
function makeParty(leader: PmdRosterEntry, ...partners: PmdRosterEntry[]) {
    const roster = new Map<string, PmdRosterEntry>(
        [leader, ...partners].map((m, i) => [m.id, { ...m, partySlot: i }]),
    );
    const leaderOf = (): PmdRosterEntry => [...roster.values()].find(m => m.partySlot === 0)!;
    const loadPokemon = vi.fn(async () => ({}));
    const addMessage = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        leaderEntry: leaderOf(),
        currentPokemonId: String(leader.dexNo).padStart(4, '0'),
        leaderMega: undefined,
        leaderForme: undefined,
        allyCarry: new Map(),
        allyRoster: new Map(),
        storyGuestHealed: new Set(),
        megaHintsShown: new Set(),
        turnEngine: { getPpSnapshot: () => [20], getMoveLinks: () => undefined },
        session: {
            isActive: () => false,
            updateLocalStatus: vi.fn(),
            reannounceIdentity: vi.fn(async () => undefined),
        },
        tweens: { killTweensOf: vi.fn() },
        pokemonLoader: { loadPokemon },
        appearance: { getLook: async () => ({ ids: [], fit: {} }), bind: async () => () => undefined },
        mayFieldLocalAllies: () => true,
        findAdjacentFreeTile: vi.fn((at: GridPosition) => ({ x: at.x + 1, y: at.y })),
        firstClearCap: null,
        saveService: {
            setLeader: vi.fn(async (id: string) => {
                const old = leaderOf();
                const promoted = roster.get(id)!;
                roster.set(old.id, { ...old, partySlot: promoted.partySlot });
                roster.set(id, { ...promoted, partySlot: 0 });
            }),
            getLeader: vi.fn(async () => leaderOf()),
            getParty: vi.fn(async () => [...roster.values()]),
        },
        dungeonActionService: {},
        dungeonTurnStore: {
            floorNumber: () => 2,
            addMessage,
            startDungeon: vi.fn(),
        },
        dungeonState: { getTileStateAt: () => undefined },
        run: {
            isActive: () => false,
            onBossFloor: () => false,
            dungeon: () => undefined,
            dojoBout: () => null,
            isPit: () => false,
            isDojo: () => false,
            isSeeded: () => false,
            consumeResume: () => null,
            consumeJoinFloor: () => null,
            takeRestedBellyBonus: async () => 0,
            takeCafeMeal: async () => null,
        },
        // The fresh entry's other chores: not what is under test.
        newEggWalk: () => undefined,
        guardSavedRun: async () => null,
        runDungeonName: () => 'Test Woods',
        carryBagIn: async () => undefined,
        openAcquisitionRun: () => undefined,
        settleEntryRecruits: async () => undefined,
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
    }) as unknown as Scene;
    return { scene, roster, loadPokemon, addMessage };
}

type Party = ReturnType<typeof makeParty>;

/**
 * The leader half of the real `initTurnSystem` (`freshEntry` for a new
 * expedition, else a floor build: the stairs or a switch), stopped at the
 * party spawn, which `spawnAllies` then runs for real.
 */
async function buildLeader(scene: Scene, at: GridPosition, freshEntry = false): Promise<PlayerEntityAdapter> {
    scene['currentPokemonId'] = String(scene.leaderEntry.dexNo).padStart(4, '0');
    Object.assign(scene, {
        player: walker(at),
        spawnPartyAllies: vi.fn(async () => {
            throw STOP;
        }),
    });
    await expect(method('initTurnSystem').call(scene, at.x, at.y, freshEntry)).rejects.toBe(STOP);
    delete scene['spawnPartyAllies'];
    return scene.playerAdapter;
}

/** The real ally spawn, on a fresh floor grid with the leader already on it. */
async function spawnAllies(scene: Scene, freshEntry = false): Promise<EnemyEntity[]> {
    const grid = new EntityGrid();
    grid.add(scene.playerAdapter as unknown as DungeonEntity);
    scene.entityGrid = grid;
    await method('spawnPartyAllies').call(scene, freshEntry);
    return grid.getAllAllies() as EnemyEntity[];
}

/** A new expedition: the leader, then the party, both from the roster. */
async function startExpedition(party: Party) {
    const leader = await buildLeader(party.scene, { x: 5, y: 5 }, true);
    const allies = await spawnAllies(party.scene, true);
    return { leader, allies };
}

/** A leader switch, step by step as `switchDungeonLeader` runs it, then the rebuild. */
async function switchTo(party: Party, allyId: string) {
    const scene = party.scene;
    const at = { ...(scene.entityGrid.getById(allyId) as DungeonEntity).position };
    const host = method('leaderSwitchHost').call(scene) as LeaderSwitchHost;
    host.captureParty();
    expect(host.repointCarry(allyId)).toBe(true);
    await host.promoteInRoster(allyId);
    const leader = await buildLeader(scene, at);
    const allies = await spawnAllies(scene);
    return { leader, allies };
}

/** The stairs: a floor advance captures with no board, then rebuilds. */
async function takeStairs(party: Party) {
    method('captureCarryOver').call(party.scene);
    const leader = await buildLeader(party.scene, { x: 2, y: 2 });
    const allies = await spawnAllies(party.scene);
    return { leader, allies };
}

async function megaEvolve(party: Party): Promise<void> {
    await method('megaEvolveLeader').call(party.scene);
}

function leaderCoat(party: Party): SpriteVariant {
    return method('leaderSpriteVariant').call(party.scene) as SpriteVariant;
}

function speciesShare(stats: EntityStats) {
    return Object.fromEntries(SPECIES_STATS.map(k => [k, stats[k]]));
}

/** The coat the last load for `dexNo` asked for. */
function lastCoatFor(party: Party, dexNo: number): Record<string, unknown> {
    const id = String(dexNo).padStart(4, '0');
    const calls = party.loadPokemon.mock.calls as unknown as [unknown, string, string, Record<string, unknown>][];
    const call = calls.filter(c => c[1] === id).at(-1);
    if (!call) throw new Error(`no sprite load for ${id}`);
    return call[3];
}

describe('a Mega stays on its member through a leader switch (owner, 2026-12-20)', () => {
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

    it('a fresh expedition starts everyone base, holding their stones or not', async () => {
        const party = makeParty(BLAZIKEN, CHARIZARD);
        // As the last expedition left the scene: both Mega, carried.
        Object.assign(party.scene, { leaderMega: MEGA_BLAZIKEN });
        (party.scene['allyCarry'] as Map<string, unknown>).set(CHARIZARD.id, {
            stats: createEntityStats(MEGA_CHARIZARD_X.megaSpecies, 30),
            moves: ['Ember'],
            megaForme: 'Mega-X',
        });

        const { leader, allies } = await startExpedition(party);

        expect(leader.megaForme).toBeUndefined();
        expect(party.scene.leaderMega).toBeUndefined();
        expect(leaderCoat(party)).toEqual({});
        expect(allies).toHaveLength(1);
        expect(allies[0].megaForme).toBeUndefined();
        expect(allies[0].stats.types).toEqual(['Fire', 'Flying']);
        expect(lastCoatFor(party, 6)['mega']).toBeUndefined();
    });

    it('Mega leader → partner → back: the Mega stays on Blaziken, as an ally and as the leader again', async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        await startExpedition(party);
        await megaEvolve(party);
        const megaStats = structuredClone(party.scene.playerAdapter.stats);
        expect(party.scene.playerAdapter.megaForme).toBe('Mega');
        expect(megaStats.ability).toBe(MEGA_BLAZIKEN.ability);

        // Croconaw takes the lead: it is not Mega, and Blaziken still is.
        const first = await switchTo(party, CROCONAW.id);
        expect(first.leader.speciesName).toBe('Croconaw');
        expect(first.leader.megaForme).toBeUndefined();
        expect(party.scene.leaderMega).toBeUndefined();
        expect(leaderCoat(party)).toEqual({});
        expect(first.allies).toHaveLength(1);
        const blazikenAlly = first.allies[0];
        expect(blazikenAlly.id).toBe(BLAZIKEN.id);
        expect(blazikenAlly.megaForme).toBe('Mega');
        expect(speciesShare(blazikenAlly.stats)).toEqual(speciesShare(megaStats));
        expect(blazikenAlly.stats.types).toEqual(MEGA_BLAZIKEN.types);
        expect(blazikenAlly.stats.ability).toBe(MEGA_BLAZIKEN.ability);
        expect(lastCoatFor(party, 257)).toEqual(expect.objectContaining({ mega: 'Mega' }));
        expect(combatSheetOf(blazikenAlly).megaForme).toBe('Mega');

        // Back to Blaziken: it leads as the Mega it still is.
        const second = await switchTo(party, BLAZIKEN.id);
        expect(second.leader.speciesName).toBe('Blaziken');
        expect(second.leader.megaForme).toBe('Mega');
        expect(party.scene.leaderMega).toBe(MEGA_BLAZIKEN);
        expect(speciesShare(second.leader.stats)).toEqual(speciesShare(megaStats));
        expect(second.leader.stats.ability).toBe(MEGA_BLAZIKEN.ability);
        expect(leaderCoat(party)).toEqual({ mega: 'Mega' });
        expect(second.allies[0].id).toBe(CROCONAW.id);
        expect(second.allies[0].megaForme).toBeUndefined();
    });

    it('a Mega leading again does not Mega Evolve twice', async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        await startExpedition(party);
        await megaEvolve(party);
        await switchTo(party, CROCONAW.id);
        const { leader } = await switchTo(party, BLAZIKEN.id);
        const stats = structuredClone(leader.stats);
        party.addMessage.mockClear();

        await megaEvolve(party);

        expect(leader.stats).toEqual(stats);
        expect(party.addMessage).not.toHaveBeenCalled();
    });

    it('the whole party Mega at once: each Mega Evolves while it leads, and both stay Mega', async () => {
        const party = makeParty(BLAZIKEN, CHARIZARD);
        await startExpedition(party);
        await megaEvolve(party);

        const atCharizard = await switchTo(party, CHARIZARD.id);
        // Holding its stone is not being Mega: it has to Mega Evolve itself.
        expect(atCharizard.leader.megaForme).toBeUndefined();
        await megaEvolve(party);
        expect(party.scene.playerAdapter.megaForme).toBe('Mega-X');
        expect(party.scene.playerAdapter.stats.types).toEqual(MEGA_CHARIZARD_X.types);
        expect(atCharizard.allies[0].megaForme).toBe('Mega');

        const atBlaziken = await switchTo(party, BLAZIKEN.id);
        expect(atBlaziken.leader.megaForme).toBe('Mega');
        expect(leaderCoat(party)).toEqual({ mega: 'Mega' });
        const charizardAlly = atBlaziken.allies[0];
        expect(charizardAlly.megaForme).toBe('Mega-X');
        expect(charizardAlly.stats.types).toEqual(MEGA_CHARIZARD_X.types);
        expect(charizardAlly.stats.ability).toBe(MEGA_CHARIZARD_X.ability);
        expect(lastCoatFor(party, 6)).toEqual(expect.objectContaining({ mega: 'Mega-X' }));
    });

    it('a Mega partner stays Mega across a floor advance, its stat stages reset as ever', async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        await startExpedition(party);
        await megaEvolve(party);
        const { allies } = await switchTo(party, CROCONAW.id);
        const megaStats = structuredClone(allies[0].stats);
        allies[0].stats.statStages = { ...allies[0].stats.statStages, atk: allies[0].stats.statStages.atk + 2 };

        const next = await takeStairs(party);

        expect(next.leader.megaForme).toBeUndefined();
        expect(next.allies).toHaveLength(1);
        const blazikenAlly = next.allies[0];
        expect(blazikenAlly.megaForme).toBe('Mega');
        expect(speciesShare(blazikenAlly.stats)).toEqual(speciesShare(megaStats));
        expect(blazikenAlly.stats.ability).toBe(MEGA_BLAZIKEN.ability);
        expect(blazikenAlly.stats.statStages.atk).toBe(megaStats.statStages.atk);
        expect(lastCoatFor(party, 257)).toEqual(expect.objectContaining({ mega: 'Mega' }));
    });

    it("a Mega partner's stone taken off ends its Mega at once; it Mega Evolves again once it leads with the stone", async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        const start = await startExpedition(party);
        const baseStats = structuredClone(start.leader.stats);
        await megaEvolve(party);
        const { allies } = await switchTo(party, CROCONAW.id);
        const blazikenAlly = allies[0];
        party.addMessage.mockClear();
        party.loadPokemon.mockClear();

        // The take: the engine empties the slot, then the scene's handler.
        blazikenAlly.heldItem = null;
        method('endMegaIfStoneGone').call(party.scene, BLAZIKEN.id);

        expect(blazikenAlly.megaForme).toBeUndefined();
        expect(speciesShare(blazikenAlly.stats)).toEqual(speciesShare(baseStats));
        expect(blazikenAlly.stats.ability).toBe(baseStats.ability);
        expect(party.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-ended', {
            name: 'Blaziken',
            forme: MEGA_BLAZIKEN.displayName,
        });
        await vi.waitFor(() => expect(party.loadPokemon).toHaveBeenCalled());
        expect(lastCoatFor(party, 257)['mega']).toBeUndefined();

        // Its next floor and its next lead are base too…
        const back = await switchTo(party, BLAZIKEN.id);
        expect(back.leader.megaForme).toBeUndefined();
        expect(party.scene.leaderMega).toBeUndefined();

        // …until it holds its stone again and Mega Evolves as the leader.
        back.leader.heldItem = 'blazikenite';
        await megaEvolve(party);
        expect(back.leader.megaForme).toBe('Mega');
        expect(back.leader.stats.ability).toBe(MEGA_BLAZIKEN.ability);
    });

    it("a Mega partner's stone swapped for another item ends its Mega too", async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        await startExpedition(party);
        await megaEvolve(party);
        const { allies } = await switchTo(party, CROCONAW.id);
        const blazikenAlly = allies[0];
        expect(blazikenAlly.megaForme).toBe('Mega');

        blazikenAlly.heldItem = 'charizardite_x';
        method('endMegaIfStoneGone').call(party.scene, BLAZIKEN.id);

        expect(blazikenAlly.megaForme).toBeUndefined();
        expect(blazikenAlly.stats.ability).toBe(createEntityStats('Blaziken', 30).ability);
    });

    it('a Mega partner whose held item event leaves its stone in hand changes nothing', async () => {
        const party = makeParty(BLAZIKEN, CROCONAW);
        await startExpedition(party);
        await megaEvolve(party);
        const { allies } = await switchTo(party, CROCONAW.id);
        const blazikenAlly = allies[0];
        const stats = structuredClone(blazikenAlly.stats);
        party.addMessage.mockClear();

        method('endMegaIfStoneGone').call(party.scene, BLAZIKEN.id);

        expect(blazikenAlly.megaForme).toBe('Mega');
        expect(blazikenAlly.stats).toEqual(stats);
        expect(party.addMessage).not.toHaveBeenCalled();
    });
});
