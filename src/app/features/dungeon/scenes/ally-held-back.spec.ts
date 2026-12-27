import { describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import { STORY_GUESTS } from './story-guests';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import { FloorHost } from '../../multiplayer/lib/floor-host';
import { applyEvent, initialFloorState, seedEscorts, type EscortLiveState } from '../../multiplayer/lib/floor-state';
import type {
    PmdPitPartyMember,
    PmdRosterEntry,
    PmdRunPartyMember,
    PmdRunStoryGuest,
} from '../../../core/services/database/database.service';

/**
 * Nobody leaves the run without a word (player report 2026-12-24: "Tapu
 * Bulu just disappeared between floors with no explanation and nothing on
 * the log either").
 *
 * An ally was put down only on one of the leader's eight neighbors. With
 * none of them free ground, or with a sprite that would not load, it was
 * skipped, and the next floor's carry, read off the bodies on the board, no
 * longer had it. Driven through the real spawners and `captureCarryOver`
 * over a stand-in scene with a real `EntityGrid`.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const FELL_BEHIND = 'dungeon.log.party.fell-behind';
const WENT_HOME = 'dungeon.log.party.went-home';

/** An object nobody looks at: every property it was not given is a call that answers with another. */
function inert(own: Record<string, unknown> = {}): unknown {
    return new Proxy(Object.assign(() => inert(), own), {
        get: (_target, key) => (key in own ? own[key as string] : key === 'then' ? undefined : inert()),
    });
}

/** A loaded sprite manager: ready, no fault, and every other call a no-op. */
function fakeManager() {
    const known: Record<string, unknown> = {
        fault: () => undefined,
        isReady: () => true,
        getSpeciesLabel: () => 'Pikachu',
        getPokemonId: () => '0025',
        getCurrentVariantId: () => '0000',
        getAnimationNames: () => [],
        getRequestedAnimationNames: () => [],
        hasAnimationInManifest: () => false,
    };
    return new Proxy(known, {
        get: (target, key: string) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined),
    });
}

/** `#` wall, `~` water, `.` ground, `L` the leader (or a party's seeded spawn) on ground. */
interface Floor {
    leader: { x: number; y: number };
    tileAt(x: number, y: number): { type: number } | undefined;
}
function floorOf(...rows: string[]): Floor {
    const y = rows.findIndex(row => row.includes('L'));
    const types: Record<string, number> = { '#': 0, '~': 1, '.': 2, L: 2 };
    return {
        leader: { x: rows[y].indexOf('L'), y },
        tileAt: (tx, ty) => (rows[ty]?.[tx] === undefined ? undefined : { type: types[rows[ty][tx]] }),
    };
}

const OPEN = floorOf('.....', '.....', '..L..', '.....', '.....');
/** The stairs tile on a one-tile island: ground across the water is joined to nothing. */
const RINGED = floorOf('.......', '.~~~~~.', '.~~~~~.', '.~~L~~.', '.~~~~~.', '.~~~~~.', '.......');
/** The end of a corridor: one free tile beside the leader. */
const DEAD_END = floorOf('########', '#L.....#', '########');

function member(id: string, partySlot: number, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id, species: 'Pikachu', dexNo: 25, level: 12, xp: 3, moves: ['Thunder Shock'], heldItem: null, partySlot, ...over,
    } as unknown as PmdRosterEntry;
}
const BULU = member('r-bulu', 1, { species: 'Tapu Bulu', dexNo: 787, moves: ['Horn Leech'] });
const PIKA = member('r-pika', 2, { nickname: 'Sparky' });

const escort: Mission = {
    id: 'daily-escort', kind: 'daily', type: 'escort',
    dungeonId: 'not-a-registry-dungeon', targetFloor: 6, client: 'Bidoof',
    difficulty: 1, reward: { money: 100, rp: 10 },
};
const ESCORT = `escort-${escort.id}`;

interface State {
    entityGrid: EntityGrid;
    allyCarry: Map<string, PartyCarry>;
}

/** One client's run. `arrive` stands its leader on a floor, as a build does before its allies walk in. */
function run(opts: { party?: PmdRosterEntry[]; peers?: string[]; selfId?: string; missions?: Mission[] } = {}) {
    const lines: { key: string; params: Record<string, unknown> }[] = [];
    const net = { active: opts.peers !== undefined, peers: opts.peers ?? [], partyRun: (opts.peers ?? []).length > 0 };
    const ledger = { escorts: {} as Record<string, EscortLiveState>, carried: {} as Record<string, EscortLiveState> };
    const sprites = { missing: new Set<string>() };
    const getParty = vi.fn(async () => [member('r-lead', 0), ...(opts.party ?? [BULU, PIKA])]);
    let floor = 1;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        allyRoster: new Map(),
        allyCarry: new Map(),
        activeMissions: (opts.missions ?? []).map(mission => ({ mission, doc: { id: mission.id, status: 'accepted' } })),
        pendingEscortCompletions: [],
        firstClearCap: null,
        leaderEntry: undefined,
        openingFloor: true,
        run: {
            partyRun: () => net.partyRun,
            isPit: () => false, isDojo: () => false, dojoBout: () => null,
            enemyLevelFor: () => 5, sparring: () => null, onBossFloor: () => false,
            dungeon: () => ({ id: STORY_GUESTS[0].dungeonId }),
        },
        session: {
            isActive: () => net.active,
            selfId: opts.selfId ?? 'a-self',
            peers: () => net.peers.map(peerId => ({ peerId })),
        },
        floorSync: {
            escortStates: () => ledger.escorts,
            carriedEscort: (id: string) => ledger.carried[id] ?? null,
        },
        storyDirector: { dueBeat: async () => null },
        saveService: { getParty, setStoryFlag: vi.fn(async () => undefined) },
        appearance: { getLook: async () => ({ ids: [], fit: {} }) },
        dungeonTurnStore: {
            floorNumber: () => floor,
            addMessage: (key: string, params: Record<string, unknown>) => lines.push({ key, params }),
        },
        pokemonLoader: {
            loadPokemon: vi.fn(async (_scene: unknown, _id: string, species: string) =>
                (sprites.missing.has(species) ? undefined : fakeManager())),
        },
        add: { sprite: () => inert({ scene: {}, x: 0, y: 0, active: true, visible: true }) },
        anims: { get: () => undefined, exists: () => false },
        textures: { exists: () => false },
        playStoryGuestSceneSoon: vi.fn(),
    });
    const state = scene as unknown as State;
    const arrive = (on: Floor, floorNumber: number, at = on.leader) => {
        floor = floorNumber;
        const grid = new EntityGrid();
        const leader = {
            id: 'player', speciesName: 'Machop', position: { ...at }, direction: 'down', isAlly: true, isPlayer: true,
            stats: createRosterStats(member('r-lead', 0)), moves: ['Tackle'], statuses: [], heldItem: null,
        } as unknown as DungeonEntity;
        grid.add(leader);
        Object.assign(scene, {
            entityGrid: grid,
            playerAdapter: leader,
            mpSeededSpawn: { ...on.leader },
            bodilessEscorts: [],
            dungeonRenderer: { getDataManager: () => ({ getTileAt: on.tileAt }) },
        });
    };
    return {
        scene, state, lines, net, ledger, sprites, getParty, arrive,
        said: (key: string) => lines.filter(line => line.key === key).map(line => line.params['name']),
        body: (id: string) => state.entityGrid.getAllAllies().find(ally => ally.id === id),
        party: (freshEntry: boolean, sameFloor = false) => call(scene, 'spawnPartyAllies', freshEntry, sameFloor) as Promise<void>,
        escorts: () => call(scene, 'spawnEscortClients', floor) as Promise<void>,
        /** Down the stairs: what is on the board is what the next floor builds from. */
        stairs: (on: Floor, floorNumber: number) => {
            call(scene, 'captureCarryOver');
            arrive(on, floorNumber);
        },
    };
}

const at = (spot: { x: number; y: number } | undefined) => spot && `${spot.x},${spot.y}`;

describe('a partner with no free tile beside the leader', () => {
    it('walks in past the one free tile when two partners arrive in a dead end', async () => {
        const h = run();
        h.arrive(DEAD_END, 1);
        await h.party(true);
        expect(at(h.body(BULU.id)?.position)).toBe('2,1');
        expect(at(h.body(PIKA.id)?.position)).toBe('3,1');
        expect(h.lines).toEqual([]);
    });

    it('waits out a floor whose spawn is ringed by water, says so, and is back on the next with its HP', async () => {
        const h = run();
        h.arrive(OPEN, 1);
        await h.party(true);
        h.body(BULU.id)!.stats.hp = 7;

        h.stairs(RINGED, 2);
        await h.party(false);
        expect(h.state.entityGrid.getAllAllies().filter(ally => ally.id !== 'player')).toEqual([]);
        expect(h.said(FELL_BEHIND)).toEqual(['Tapu Bulu', 'Sparky']);

        h.stairs(OPEN, 3);
        await h.party(false);
        expect(h.body(BULU.id)?.stats.hp).toBe(7);
        expect(h.body(PIKA.id)).toBeDefined();
        expect(h.said(FELL_BEHIND)).toHaveLength(2);
    });

    it('still leaves a partner that fainted out for the rest of the run', async () => {
        const h = run();
        h.arrive(OPEN, 1);
        await h.party(true);
        h.body(BULU.id)!.stats.hp = 0;
        h.stairs(OPEN, 2);
        await h.party(false);
        expect(h.body(BULU.id)).toBeUndefined();
        expect(h.body(PIKA.id)).toBeDefined();
        expect(h.lines).toEqual([]);
    });
});

describe('what an ally holds', () => {
    // Its carried stats hold the item's bonus, and no roster row names the item.
    it('crosses the stairs with a partner, a floor it waited out included, and with an escort client', async () => {
        const h = run({ missions: [escort] });
        h.arrive(OPEN, 1);
        await h.party(true);
        await h.escorts();
        for (const id of [BULU.id, ESCORT]) h.body(id)!.heldItem = 'zinc_band';

        h.stairs(RINGED, 2);
        await h.party(false);
        await h.escorts();
        expect(h.body(BULU.id)).toBeUndefined();

        h.stairs(OPEN, 3);
        await h.party(false);
        await h.escorts();
        expect(h.body(BULU.id)?.heldItem).toBe('zinc_band');
        expect(h.body(ESCORT)?.heldItem).toBe('zinc_band');
        expect(h.body(PIKA.id)?.heldItem).toBeNull();
    });
});

describe('a partner whose sprite does not load', () => {
    it('comes back once it loads, off a later floor as off the first', async () => {
        const h = run();
        h.sprites.missing.add('Tapu Bulu');
        h.arrive(OPEN, 1);
        await h.party(true);
        expect(h.body(BULU.id)).toBeUndefined();
        expect(h.body(PIKA.id)).toBeDefined();
        expect(h.said(FELL_BEHIND)).toEqual(['Tapu Bulu']);

        // It never stood on a floor, so there is no carry, only the promise
        h.stairs(OPEN, 2);
        await h.party(false);
        expect(h.said(FELL_BEHIND)).toEqual(['Tapu Bulu', 'Tapu Bulu']);

        h.sprites.missing.clear();
        h.stairs(OPEN, 3);
        await h.party(false);
        expect(h.body(BULU.id)?.stats.hp).toBe(createRosterStats(BULU).maxHp);
    });

    it('is said once a floor, and a leader switch leaves no old tile behind in its carry', async () => {
        const h = run({ party: [BULU] });
        h.arrive(OPEN, 1);
        await h.party(true);
        h.sprites.missing.add('Tapu Bulu');
        const rebuild = async () => {
            call(h.scene, 'captureCarryOver', { board: true });
            h.arrive(OPEN, 1);
            await h.party(false, true);
        };
        await rebuild();
        await rebuild();
        expect(h.said(FELL_BEHIND)).toEqual(['Tapu Bulu']);
        call(h.scene, 'captureCarryOver');
        expect(h.state.allyCarry.get(BULU.id)).toBeDefined();
        expect(h.state.allyCarry.get(BULU.id)?.board).toBeUndefined();
    });

    it('is in the parked run, vitals and Pit copy alike', async () => {
        const h = run();
        h.arrive(OPEN, 1);
        await h.party(true);
        h.body(BULU.id)!.stats.hp = 7;
        h.sprites.missing.add('Tapu Bulu');
        h.stairs(OPEN, 2);
        await h.party(false);

        const vitals = call(h.scene, 'snapshotPartyVitals') as PmdRunPartyMember[];
        expect(vitals.find(row => row.rosterId === BULU.id)?.hp).toBe(7);
        const copies = call(h.scene, 'snapshotPitParty') as PmdPitPartyMember[];
        expect(copies.find(row => row.rosterId === BULU.id)).toMatchObject({
            species: 'Tapu Bulu', dexNo: 787, level: 12, moves: ['Horn Leech'],
        });
    });
});

describe('the walkers that are not partners', () => {
    it('an escort client waits for the next floor too', async () => {
        const h = run({ missions: [escort] });
        h.sprites.missing.add('Bidoof');
        h.arrive(OPEN, 1);
        await h.escorts();
        expect(h.said(FELL_BEHIND)).toEqual(['Bidoof']);

        h.sprites.missing.clear();
        h.stairs(OPEN, 2);
        await h.escorts();
        expect(h.body(ESCORT)).toBeDefined();
    });

    it('a story guest waits for the next floor, and a park remembers it', async () => {
        const guest = STORY_GUESTS[0];
        const h = run({ party: [] });
        Object.assign(h.scene, { storyDirector: { dueBeat: async (beat: string) => (beat === guest.beat ? { id: beat } : null) } });
        const spawn = (floor: number) => call(h.scene, 'spawnStoryGuest', floor) as Promise<void>;
        h.arrive(OPEN, 1);
        await spawn(1);
        h.body(guest.id)!.stats.hp = 5;

        h.sprites.missing.add(guest.species);
        h.stairs(OPEN, 2);
        await spawn(2);
        expect(h.body(guest.id)).toBeUndefined();
        expect(h.said(FELL_BEHIND)).toEqual([guest.species]);
        const parked = (DungeonScene as unknown as Record<string, Call>)['storyGuestAtPark'](h.scene, guest.dungeonId);
        expect((parked as PmdRunStoryGuest | null)?.hp).toBe(5);

        h.sprites.missing.clear();
        h.stairs(OPEN, 3);
        await spawn(3);
        expect(h.body(guest.id)).toBeDefined();
    });
});

describe('a party of four', () => {
    const PARTY = ['a-host', 'b-guest', 'c-guest', 'd-guest'];
    const client = (selfId: string) =>
        run({ selfId, peers: PARTY.filter(id => id !== selfId), missions: [escort] });

    it('keeps an escort whose tile was taken while its sprite loaded in the shared state, with no figure left behind', async () => {
        const h = client(PARTY[0]);
        h.arrive(OPEN, 1);
        const claim = vi.spyOn(h.state.entityGrid, 'claim').mockReturnValue(false);
        const destroy = vi.spyOn(EnemyEntity.prototype, 'destroy');
        await h.escorts();
        expect(claim).toHaveBeenCalledOnce();
        expect(destroy).toHaveBeenCalledOnce();
        destroy.mockRestore();
        expect(h.body(ESCORT)).toBeUndefined();
        expect(h.scene).toMatchObject({ bodilessEscorts: [{ escortId: ESCORT, species: 'Bidoof' }] });
        expect(h.said(FELL_BEHIND)).toEqual([]);
    });

    it('gives every player and the escort a tile of their own in a dead end, the same on every screen', async () => {
        const boards: string[] = [];
        for (const selfId of PARTY) {
            const h = client(selfId);
            h.arrive(DEAD_END, 1);
            const ring = call(h.scene, 'mpSpawnAssignments', DEAD_END.leader.x, DEAD_END.leader.y) as Map<string, { x: number; y: number }>;
            h.arrive(DEAD_END, 1, ring.get(selfId));
            await h.escorts();
            const tiles = [...PARTY.map(id => at(ring.get(id))), at(h.body(ESCORT)?.position)];
            expect(new Set(tiles).size).toBe(5);
            expect(tiles).not.toContain(undefined);
            boards.push(tiles.join(' '));
        }
        expect(new Set(boards).size).toBe(1);
    });

    it('fields no partner to lose: each player brings only their leader', async () => {
        for (const selfId of PARTY) {
            const h = client(selfId);
            h.arrive(DEAD_END, 1);
            await h.party(true);
            expect(h.getParty).not.toHaveBeenCalled();
            expect(h.lines).toEqual([]);
        }
    });

    it('puts the escort on the nearest other ground when the party fills what is joined to the spawn', async () => {
        const tiny = floorOf('......', '.~~~~~', '.~L.~~', '.~..~~', '.~~~~~');
        const spots = await Promise.all(PARTY.map(async selfId => {
            const h = client(selfId);
            h.arrive(tiny, 1);
            await h.escorts();
            return at(h.body(ESCORT)?.position);
        }));
        expect(spots[0]).toBeDefined();
        expect(new Set(spots).size).toBe(1);
    });

    it("keeps an escort in the shared ledger when one client's sprite fails, and carries it down", async () => {
        const ok = client('b-guest');
        ok.arrive(OPEN, 1);
        await ok.escorts();
        const host = client('a-host');
        host.sprites.missing.add('Bidoof');
        host.arrive(OPEN, 1);
        await host.escorts();
        expect(host.body(ESCORT)).toBeUndefined();

        const theirs = call(ok.scene, 'floorEscortSnapshots') as EscortLiveState[];
        const ours = call(host.scene, 'floorEscortSnapshots') as EscortLiveState[];
        // The same floor on both screens, so no resync either
        expect(ours).toEqual(theirs);

        const seeded = seedEscorts(initialFloorState(1, 'a-host', [escort.id]), ours);
        const carried = applyEvent(seeded, new FloorHost(1).carryEscorts()).carriedEscorts ?? {};
        host.ledger.carried = carried;
        host.sprites.missing.clear();
        host.stairs(OPEN, 2);
        await host.escorts();
        expect(host.body(ESCORT)).toBeDefined();
    });
});

describe('a party opened while out on a solo run', () => {
    it('says where the partners went when teammates arrive, once', async () => {
        const h = run();
        h.arrive(OPEN, 1);
        await h.party(true);
        Object.assign(h.net, { active: true, peers: ['b-guest'], partyRun: true });
        h.stairs(OPEN, 2);
        await h.party(false);
        expect(h.said(WENT_HOME)).toEqual(['Tapu Bulu', 'Sparky']);
        h.stairs(OPEN, 3);
        await h.party(false);
        expect(h.said(WENT_HOME)).toHaveLength(2);
    });

    it('keeps partners and the escort while nobody has joined yet', async () => {
        const h = run({ missions: [escort] });
        h.arrive(OPEN, 1);
        await h.party(true);
        await h.escorts();
        h.net.active = true;
        h.stairs(OPEN, 2);
        await h.party(false);
        await h.escorts();
        expect(h.body(BULU.id)).toBeDefined();
        expect(h.body(ESCORT)).toBeDefined();
        expect(h.said(WENT_HOME)).toEqual([]);
    });

    it('says so for an escort only this screen ever had', async () => {
        const h = run({ missions: [escort] });
        h.arrive(OPEN, 1);
        await h.escorts();
        Object.assign(h.net, { active: true, peers: ['b-guest'], partyRun: true });
        h.stairs(OPEN, 2);
        await h.escorts();
        expect(h.body(ESCORT)).toBeUndefined();
        expect(h.said(WENT_HOME)).toEqual(['Bidoof']);
    });
});
