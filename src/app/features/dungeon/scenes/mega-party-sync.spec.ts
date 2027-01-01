// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { dungeonPresenceStatus, ghostLook, type GhostPresence } from './party-presence';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats } from '../lib/turn-system/entity-types';
import { townEntryForme } from '../lib/turn-system/leader-switch';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import type { RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import { strikeSpeciesOf } from '../lib/turn-system/strike-inputs';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { parsePresence } from '../../multiplayer/lib/parse';
import { presenceMegaName } from '../../multiplayer/lib/party-status';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { HELD_FORMES, formeFormVariant } from '../../../shared/lib/pokemon-data';
import { peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { dungeonPresence, FakeNet, type LinkedSession } from '../../../../testing/floor-sync-net.harness';

/**
 * Mega Evolution in a party, end to end between two clients (owner
 * 2026-12-21: "make sure mega evolutions are syncing in multiplayer").
 *
 * Each client is the scene's own code over a stand-in (the
 * `mega-stone-off.spec.ts` way): the real `megaEvolveLeader` and
 * `endMegaIfStoneGone` for its own leader, the real `renderPeerCue`,
 * `reconcileGhosts`, `reconcilePeerMirrors` and `refreshLeaderSwitchLock`
 * for its teammate, a real `FloorSyncService` on the shared fake wire
 * (`FakeNet`), and presence as it travels: `dungeonPresenceStatus` off the
 * leader's body, JSON on the wire, `parsePresence` on arrival. Only the
 * sprite loader and the ghost's Phaser half are stubbed; the ghost is
 * checked by the coat `PartyPresence` would build it in.
 *
 * What a teammate sees of a Mega: the form (the ghost's coat), the stats
 * (the grid mirror the floor host's enemies hit: the four battle stats, HP,
 * types and ability), the name (the party card) and the log line.
 *
 * Who can Mega Evolve on a party floor: each player's leader. A party floor
 * fields no allies (`mayFieldLocalAllies`, one body per player) and a foe
 * is never Mega (`EnemyEntity.megaForme`), so "an ally or an enemy" has no
 * case here; a whole party Mega at once is two leaders, both checked.
 *
 * What this found and fixed (2026-12-21):
 * - The mirror took presence's `mega` as a flag only, keeping the base
 *   species' types and ability until its owner's next strike sent a combat
 *   sheet, so the host's enemies hit a Mega Charizard X as Fire/Flying.
 *   Presence now re-forms it (`setMirrorMega`), and the `megaEvolve` cue
 *   re-forms it before the enemy phase of the round that cue's turn spends
 *   (`megaEvolveMirror`), when presence has not caught up yet.
 * - A teammate's card named the base species; it names the Mega now.
 * - A Mega that ended (its stone came off) said so only on its owner's
 *   screen; every teammate prints the same line now (`PeerMegaWatch`).
 * - Presence is sent at once when a Mega starts or ends, not on the next
 *   100ms tick.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const LATE = 'ccc-late';
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
    { peerId: LATE, pos: { x: 7, y: 5 }, roomIndex: 0 },
];

function charizard(): PmdRosterEntry {
    return {
        id: 'r-charizard', species: 'Charizard', dexNo: 6, level: 30, xp: 500, iq: 40,
        statBoosts: { atk: 3 }, moves: ['Ember', 'Slash'], heldItem: 'charizardite_x', partySlot: 0,
    } as PmdRosterEntry;
}

function blaziken(): PmdRosterEntry {
    return {
        id: 'r-blaziken', species: 'Blaziken', dexNo: 257, level: 36, xp: 900, iq: 20,
        moves: ['Ember', 'Double Kick'], heldItem: 'blazikenite', partySlot: 0,
    } as PmdRosterEntry;
}

function groudon(): PmdRosterEntry {
    return {
        id: 'r-groudon', species: 'Groudon', dexNo: 383, level: 50, xp: 900, iq: 20,
        moves: ['Earthquake', 'Fire Blast'], heldItem: 'red_orb', partySlot: 0,
    } as PmdRosterEntry;
}

function ogerpon(heldItem: string | null): PmdRosterEntry {
    return {
        id: 'r-ogerpon', species: 'Ogerpon', dexNo: 1017, level: 50, xp: 900, iq: 20,
        statBoosts: { maxHp: 7 }, moves: ['Ivy Cudgel', 'Wood Hammer'], heldItem, partySlot: 0,
    } as PmdRosterEntry;
}

interface Leader {
    id: 'player';
    speciesName: string;
    stats: EntityStats;
    moves: string[];
    heldItem: string | null;
    megaForme?: string;
    formeSpecies?: string;
    position: { x: number; y: number };
    direction: 'down';
    statuses: never[];
    updateStatusIndicator: ReturnType<typeof vi.fn>;
}

interface Client {
    id: string;
    name: string;
    wire: LinkedSession;
    sync: FloorSyncService;
    scene: DungeonScene;
    leader: Leader;
    /** The teammates' presence this client has heard, by peer id. */
    heard: Map<string, PeerPresence>;
    /** What the scene handed `PartyPresence.reconcile` last: the ghosts it draws. */
    ghosts: () => readonly GhostPresence[];
    mirror: (peerId: string) => RemotePeerEntity | undefined;
    addMessage: ReturnType<typeof vi.fn>;
    /** Every log line this client printed, as key and params. */
    lines: () => [string, Record<string, unknown>?][];
    floor: number;
    stops: (() => void)[];
}

const clients: Client[] = [];

afterEach(() => {
    for (const client of clients.splice(0)) client.sync.stopFloor();
});

function client(net: FakeNet, id: string, name: string, entry: PmdRosterEntry, at: { x: number; y: number }): Client {
    const { session: wire, sync } = net.client(id);
    wire.presence = SPAWNS.filter(s => s.peerId !== id).map(s => dungeonPresence(s.peerId, 1));
    sync.startFloor(1);
    sync.seedExpectedPeers(SPAWNS);
    // A mask in its hands at the door is on its face from the first tile (doc 109 §11).
    const forme = townEntryForme(entry);
    const leader: Leader = {
        id: 'player',
        speciesName: entry.species,
        stats: createRosterStats(entry, forme),
        ...(forme ? { formeSpecies: forme } : {}),
        moves: [...entry.moves],
        heldItem: entry.heldItem ?? null,
        position: { ...at },
        direction: 'down',
        statuses: [],
        updateStatusIndicator: vi.fn(),
    };
    const heard = new Map<string, PeerPresence>();
    const reconcile = vi.fn();
    const addMessage = vi.fn();
    const peerMirrors = new Map<string, RemotePeerEntity>();
    const state = { floor: 1 };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: leader,
        leaderEntry: entry,
        leaderMega: undefined,
        leaderForme: forme,
        allyRoster: new Map(),
        currentPokemonId: String(entry.dexNo).padStart(4, '0'),
        player: { swapVisual: vi.fn() },
        pokemonLoader: { loadPokemon: vi.fn(async () => ({ getManifest: () => null })) },
        leaderDriver: () => ({}),
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        session: {
            selfId: id,
            isActive: () => true,
            peers: () => [...heard.values()],
            peersOnFloor: (floor: number) => [...heard.values()].filter(p => p.location === 'dungeon' && p.floor === floor),
        },
        floorSync: sync,
        run: {
            sparring: () => null,
            isPit: () => false,
            isSeeded: () => false,
            isDojo: () => false,
        },
        dungeonTurnStore: {
            addMessage,
            floorNumber: () => state.floor,
            setLeaderSwitchLocked: vi.fn(),
        },
        partyPresenceController: { reconcile, ghosts: new Map(), publishSoon: vi.fn() },
        peerMirrors,
        entityGrid: new EntityGrid(),
        playGhostPose: vi.fn(),
        tweens: { add: vi.fn() },
        _cutsceneActive: false,
        bossIntroActive: false,
    }) as DungeonScene;
    const store = { inventory: () => [], addMessage, syncEntities: vi.fn(), setPhase: vi.fn() };
    const own = new EntityGrid();
    own.add(Object.assign(leader, { isPlayer: true }) as never);
    const engine = new TurnEngine(store as never, own, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.onFormeChanged = body => method('redrawBattleForme').call(scene, body);
    Object.assign(scene, { turnEngine: engine });
    sync.onPeerCue = cue => method('renderPeerCue').call(scene, cue);
    const made: Client = {
        id, name, wire, sync, scene, leader, heard, addMessage,
        ghosts: () => (reconcile.mock.lastCall?.[0] as GhostPresence[] | undefined) ?? [],
        mirror: peerId => (scene as unknown as { peerMirrors: Map<string, RemotePeerEntity> }).peerMirrors.get(peerId),
        lines: () => addMessage.mock.calls as [string, Record<string, unknown>?][],
        get floor() { return state.floor; },
        set floor(floor: number) { state.floor = floor; },
        stops: [],
    };
    clients.push(made);
    return made;
}

/** One presence heartbeat from `from` to each of `to`, as it travels: JSON on the wire, `parsePresence` on arrival. */
function publish(from: Client, ...to: Client[]): void {
    const patch = dungeonPresenceStatus(from.leader as never, { dungeonId: 'tiny-woods', floor: from.floor, midStep: false });
    const sent = JSON.parse(JSON.stringify({
        ...patch,
        name: from.name,
        species: from.leader.speciesName,
        badge: '',
        shiny: 0,
    })) as unknown;
    const body = parsePresence(sent);
    expect(body).not.toBeNull();
    for (const peer of to) peer.heard.set(from.id, { ...body!, peerId: from.id, lastSeen: Date.now() } as PeerPresence);
}

/** The scene's presence tick on `on`: ghosts, mirrors, and the Megas that ended. */
function tick(on: Client): void {
    method('reconcileGhosts').call(on.scene);
}

/** The coat `PartyPresence` builds `peerId`'s ghost in on `on`. */
function ghostMega(on: Client, peerId: string): string | undefined {
    const ghost = on.ghosts().find(p => p.peerId === peerId);
    return ghost ? peerSpriteVariant(ghostLook(ghost), 'dungeon').mega : undefined;
}

/** What `on`'s party card calls `peerId`'s leader (`PartySidebarComponent.peerSpecies`). */
function cardName(on: Client, peerId: string): string | undefined {
    const peer = on.heard.get(peerId);
    return peer ? presenceMegaName(peer) ?? peer.species : undefined;
}

function megaLines(on: Client): [string, Record<string, unknown>?][] {
    return on.lines().filter(([key]) => key.startsWith('dungeon.log.combat.mega'));
}

async function megaEvolve(who: Client, net: FakeNet): Promise<void> {
    await method('megaEvolveLeader').call(who.scene);
    net.flush();
}

/** What the engine does on a give: the new item in hand, then the scene's handler. */
function hold(who: Client, itemKey: string | null): void {
    who.leader.heldItem = itemKey;
    (who.scene as unknown as { leaderEntry: PmdRosterEntry }).leaderEntry = {
        ...(who.scene as unknown as { leaderEntry: PmdRosterEntry }).leaderEntry,
        heldItem: itemKey,
    };
    method('followHeldItem').call(who.scene, 'player');
}

/** Two players standing on floor 1, each with the other's ghost and mirror. */
function party(hosts: PmdRosterEntry = charizard()) {
    const net = new FakeNet();
    const host = client(net, HOST, 'Ash', hosts, { x: 5, y: 5 });
    const guest = client(net, GUEST, 'Misty', blaziken(), { x: 6, y: 5 });
    publish(host, guest);
    publish(guest, host);
    tick(host);
    tick(guest);
    return { net, host, guest };
}

describe('a player Mega Evolves: every teammate sees it', () => {
    it('the cue re-forms the mirror before presence arrives, so the round\'s enemy phase hits the Mega', async () => {
        const { net, host, guest } = party();
        expect(guest.mirror(HOST)?.stats.types).toEqual(['Fire', 'Flying']);

        await megaEvolve(host, net);

        // No presence yet: only the ordered cue has arrived.
        const mirror = guest.mirror(HOST)!;
        expect(mirror.megaForme).toBe('Mega-X');
        expect(mirror.stats.types).toEqual(['Fire', 'Dragon']);
        expect(mirror.stats.ability).toBe('Tough Claws');
        expect(mirror.stats.maxHp).toBe(host.leader.stats.maxHp);
        expect(mirror.stats.def).toBeGreaterThan(createEntityStats('Charizard', 30).def);
        expect(megaLines(guest)).toEqual([
            ['dungeon.log.combat.mega-evolved', { name: 'Ash', forme: 'Mega Charizard X' }],
        ]);
        // The owner prints its own line and sent its presence at once.
        expect(megaLines(host)).toEqual([
            ['dungeon.log.combat.mega-evolved', { name: 'Charizard', forme: 'Mega Charizard X' }],
        ]);
        expect((host.scene as unknown as { partyPresenceController: { publishSoon: ReturnType<typeof vi.fn> } })
            .partyPresenceController.publishSoon).toHaveBeenCalled();
    });

    it('presence then brings the form, the owner\'s own numbers and the name', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        publish(host, guest);
        tick(guest);

        expect(ghostMega(guest, HOST)).toBe('Mega-X');
        expect(cardName(guest, HOST)).toBe('Mega Charizard X');
        const mirror = guest.mirror(HOST)!;
        const own = host.leader.stats;
        expect(mirror.stats).toMatchObject({
            hp: own.hp, maxHp: own.maxHp, atk: own.atk, def: own.def, spAtk: own.spAtk, spDef: own.spDef,
            types: own.types, ability: own.ability,
        });
        // The cue's re-form is not applied a second time by presence.
        expect(mirror.stats.speed).toBe(createEntityStats('Charizard-Mega-X', 30).speed);
        expect(megaLines(guest)).toHaveLength(1);
    });

    it('a presence sample alone (the cue lost or late) re-forms the mirror too', async () => {
        const { host, guest } = party();
        // The owner's Mega with no wire for its cue: only presence reaches the teammate.
        await method('megaEvolveLeader').call(host.scene);
        publish(host, guest);
        tick(guest);
        expect(guest.mirror(HOST)?.stats.types).toEqual(['Fire', 'Dragon']);
        expect(guest.mirror(HOST)?.stats.ability).toBe('Tough Claws');
        expect(ghostMega(guest, HOST)).toBe('Mega-X');
    });

    it('a guest\'s Mega reaches the floor host the same way, and the whole party can be Mega at once', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        await megaEvolve(guest, net);
        publish(host, guest);
        publish(guest, host);
        tick(host);
        tick(guest);

        expect(host.mirror(GUEST)?.megaForme).toBe('Mega');
        expect(host.mirror(GUEST)?.stats.types).toEqual(['Fire', 'Fighting']);
        expect(host.mirror(GUEST)?.stats.ability).toBe('Speed Boost');
        expect(ghostMega(host, GUEST)).toBe('Mega');
        expect(cardName(host, GUEST)).toBe('Mega Blaziken');
        expect(megaLines(host)).toContainEqual(['dungeon.log.combat.mega-evolved', { name: 'Misty', forme: 'Mega Blaziken' }]);
        // …and the host's own Mega is untouched on the guest's screen.
        expect(guest.mirror(HOST)?.megaForme).toBe('Mega-X');
        expect(ghostMega(guest, HOST)).toBe('Mega-X');
    });
});

describe('the Mega survives', () => {
    it('a floor change: the next floor\'s fresh mirror and ghost are Mega from the first sample', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        for (const c of [host, guest]) {
            c.floor = 2;
            c.sync.stopFloor();
            c.sync.startFloor(2);
            c.sync.seedExpectedPeers(SPAWNS);
            // A floor build starts a new grid: every mirror is rebuilt.
            Object.assign(c.scene, { entityGrid: new EntityGrid(), peerMirrors: new Map() });
        }
        publish(host, guest);
        tick(guest);
        expect(guest.mirror(HOST)?.stats.types).toEqual(['Fire', 'Dragon']);
        expect(guest.mirror(HOST)?.stats.ability).toBe('Tough Claws');
        expect(ghostMega(guest, HOST)).toBe('Mega-X');
        expect(megaLines(guest).filter(([key]) => key.endsWith('mega-ended'))).toEqual([]);
    });

    it('a leader switch: a party run locks it, so the Mega leader stays the leader', async () => {
        const { net, host } = party();
        await megaEvolve(host, net);
        method('refreshLeaderSwitchLock').call(host.scene);
        const store = (host.scene as unknown as { dungeonTurnStore: { setLeaderSwitchLocked: ReturnType<typeof vi.fn> } })
            .dungeonTurnStore;
        expect(store.setLeaderSwitchLocked).toHaveBeenLastCalledWith(true);
        expect(host.leader.megaForme).toBe('Mega-X');
    });

    it('a dropped link: the teammate goes, comes back Mega, and no Mega-ended line is said', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        publish(host, guest);
        tick(guest);

        net.cut(HOST, GUEST);
        guest.heard.delete(HOST); // the transport reports them gone
        tick(guest);
        expect(guest.mirror(HOST)).toBeUndefined();
        expect(ghostMega(guest, HOST)).toBeUndefined();

        net.heal(HOST, GUEST);
        publish(host, guest);
        tick(guest);
        expect(guest.mirror(HOST)?.stats.types).toEqual(['Fire', 'Dragon']);
        expect(ghostMega(guest, HOST)).toBe('Mega-X');
        expect(cardName(guest, HOST)).toBe('Mega Charizard X');
        expect(megaLines(guest).map(([key]) => key)).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('a late join: a player arriving after the Mega sees it from their first sample', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        const late = client(net, LATE, 'Brock', blaziken(), { x: 7, y: 5 });
        publish(host, late);
        publish(guest, late);
        tick(late);
        expect(late.mirror(HOST)?.megaForme).toBe('Mega-X');
        expect(late.mirror(HOST)?.stats.types).toEqual(['Fire', 'Dragon']);
        expect(ghostMega(late, HOST)).toBe('Mega-X');
        expect(cardName(late, HOST)).toBe('Mega Charizard X');
        expect(ghostMega(late, GUEST)).toBeUndefined();
        expect(megaLines(late)).toEqual([]);
    });
});

describe('the Mega ends for everyone at once', () => {
    it('the stone coming off: the owner\'s body, then every teammate\'s ghost, mirror, card and line in one sample', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        publish(host, guest);
        tick(guest);

        hold(host, 'oran_berry');
        expect(host.leader.megaForme).toBeUndefined();
        expect(megaLines(host).at(-1)).toEqual(['dungeon.log.combat.mega-ended', { name: 'Charizard', forme: 'Mega Charizard X' }]);
        expect((host.scene as unknown as { partyPresenceController: { publishSoon: ReturnType<typeof vi.fn> } })
            .partyPresenceController.publishSoon).toHaveBeenCalledTimes(2);

        publish(host, guest);
        tick(guest);
        const mirror = guest.mirror(HOST)!;
        expect(mirror.megaForme).toBeUndefined();
        expect(mirror.stats.types).toEqual(['Fire', 'Flying']);
        expect(mirror.stats.ability).toBe(createEntityStats('Charizard', 30).ability);
        expect(mirror.stats.atk).toBe(host.leader.stats.atk);
        expect(ghostMega(guest, HOST)).toBeUndefined();
        expect(cardName(guest, HOST)).toBe('Charizard');
        expect(megaLines(guest).at(-1)).toEqual(['dungeon.log.combat.mega-ended', { name: 'Ash', forme: 'Mega Charizard X' }]);

        // Said once: the next sample is the base forme again, not another end.
        publish(host, guest);
        tick(guest);
        expect(megaLines(guest).filter(([key]) => key.endsWith('mega-ended'))).toHaveLength(1);
    });

    it('one Mega ending leaves the other player\'s Mega alone', async () => {
        const { net, host, guest } = party();
        await megaEvolve(host, net);
        await megaEvolve(guest, net);
        hold(guest, null);
        publish(host, guest);
        publish(guest, host);
        tick(host);
        tick(guest);
        expect(host.mirror(GUEST)?.megaForme).toBeUndefined();
        expect(guest.mirror(HOST)?.megaForme).toBe('Mega-X');
        expect(ghostMega(guest, HOST)).toBe('Mega-X');
    });
});

describe('Primal Groudon in a party of two (doc 109 §8)', () => {
    const primalLines = (on: Client) => on.lines().filter(([key]) => key.startsWith('dungeon.log.combat.primal'));
    const ghostForm = (on: Client, peerId: string) =>
        peerSpriteVariant(ghostLook(on.ghosts().find(p => p.peerId === peerId)!), 'dungeon').form;

    /** The same types, ability and HP on both screens. */
    function sameBody(guest: Client, host: Client): void {
        const mirror = guest.mirror(HOST)!;
        const own = host.leader.stats;
        expect(mirror.stats).toMatchObject({ hp: own.hp, maxHp: own.maxHp, types: own.types, ability: own.ability });
        expect(mirror.megaForme).toBe(host.leader.megaForme);
    }

    it('the cue, then presence: Ground and Fire, its art by form number, its name and its own line', async () => {
        const { net, host, guest } = party(groudon());
        await megaEvolve(host, net);
        expect(guest.mirror(HOST)!.stats.types).toEqual(['Ground', 'Fire']);
        expect(guest.mirror(HOST)!.stats.ability).toBe('Desolate Land');
        sameBody(guest, host);
        expect(strikeSpeciesOf(guest.mirror(HOST)!)).toBe('Groudon-Primal');

        publish(host, guest);
        tick(guest);
        sameBody(guest, host);
        expect(ghostForm(guest, HOST)).toBe('0001');
        expect(cardName(guest, HOST)).toBe('Primal Groudon');
        expect(primalLines(host)).toEqual([['dungeon.log.combat.primal-reverted', { name: 'Groudon', forme: 'Primal Groudon' }]]);
        expect(primalLines(guest)).toEqual([['dungeon.log.combat.primal-reverted', { name: 'Ash', forme: 'Primal Groudon' }]]);
        expect(megaLines(guest)).toEqual([]);
    });

    it('a reload (a fresh client) sees it from the first sample', async () => {
        const { net, host } = party(groudon());
        await megaEvolve(host, net);
        const late = client(net, LATE, 'Brock', blaziken(), { x: 7, y: 5 });
        publish(host, late);
        tick(late);
        sameBody(late, host);
        expect(ghostForm(late, HOST)).toBe('0001');
    });

    it('the orb coming off ends it on both screens', async () => {
        const { net, host, guest } = party(groudon());
        await megaEvolve(host, net);
        publish(host, guest);
        tick(guest);
        hold(host, null);
        expect(host.leader.megaForme).toBeUndefined();
        expect(host.leader.stats.types).toEqual(['Ground']);
        publish(host, guest);
        tick(guest);
        sameBody(guest, host);
        expect(ghostForm(guest, HOST)).toBeUndefined();
        expect(strikeSpeciesOf(guest.mirror(HOST)!)).toBe('Groudon');
        expect(primalLines(guest).at(-1)).toEqual(['dungeon.log.combat.primal-ended', { name: 'Ash', forme: 'Primal Groudon' }]);
        // The press after it says why nothing happens, in the orb's words.
        await megaEvolve(host, net);
        expect(primalLines(host).at(-1)?.[0]).toBe('dungeon.log.combat.primal-failed');
    });
});

describe.each(HELD_FORMES.filter(row => row.mask).map(row => [row.itemName, row] as const))('Ogerpon in the %s, in a party of two (doc 109 §11)', (_name, row) => {
    const ghostForm = (on: Client) => peerSpriteVariant(ghostLook(on.ghosts().find(p => p.peerId === HOST)!), 'dungeon').form;
    const beat = (host: Client, ...guests: Client[]): void => {
        publish(host, ...guests);
        for (const guest of guests) tick(guest);
    };
    const maskLines = (on: Client) => on.lines()
        .map(([line]) => line as unknown as { key: string; params?: Record<string, unknown> })
        .filter(line => line.key?.startsWith('dungeon.log.combat.mask'));

    /** The same forme, types, ability and HP on both screens, and the forme's own art. */
    function sameBody(guest: Client, host: Client, forme: string): void {
        const mirror = guest.mirror(HOST)!;
        const own = host.leader.stats;
        const dex = createEntityStats(forme, 50);
        expect(own.types).toEqual(dex.types);
        expect(mirror.stats).toMatchObject({ hp: own.hp, maxHp: own.maxHp, types: own.types, ability: own.ability });
        expect(strikeSpeciesOf(mirror)).toBe(forme);
        expect(ghostForm(guest)).toBe(formeFormVariant(forme) ?? undefined);
    }

    it('put on and taken off on the floor, hurt: the same on both screens, each step said on both', () => {
        const { net, host, guest } = party(ogerpon(null));
        host.leader.stats.hp = 31;
        beat(host, guest);
        sameBody(guest, host, 'Ogerpon');
        hold(host, row.itemId);
        net.flush();
        // The cue alone, before presence: the round's foes already meet the mask.
        expect(guest.mirror(HOST)!.stats).toMatchObject({ hp: 31, types: host.leader.stats.types, ability: host.leader.stats.ability });
        beat(host, guest);
        sameBody(guest, host, row.forme);
        expect(host.leader.stats.hp).toBe(31);
        // Another mask in its place, and the first one again.
        const other = HELD_FORMES.find(held => held.mask && held !== row)!;
        for (const next of [other, row]) {
            hold(host, next.itemId);
            net.flush();
            beat(host, guest);
            sameBody(guest, host, next.forme);
        }
        hold(host, null);
        net.flush();
        beat(host, guest);
        sameBody(guest, host, 'Ogerpon');
        expect(host.leader.stats.hp).toBe(31);
        const said = [row, other, row].map(held => held.itemName);
        for (const on of [host, guest]) {
            expect(maskLines(on).map(line => line.key.split('.').at(-1))).toEqual(['mask-on', 'mask-on', 'mask-on', 'mask-off']);
            expect(maskLines(on).slice(0, 3).map(line => line.params!['item'])).toEqual(said);
        }
        expect(maskLines(guest)[0].params!['name']).toBe('Ash');
    });

    it('a reload on either side: the mask is on from the first sample', () => {
        const { net, host, guest } = party(ogerpon(row.itemId));
        sameBody(guest, host, row.forme);
        // The teammate reloads: a fresh client hears one sample.
        const late = client(net, LATE, 'Brock', blaziken(), { x: 7, y: 5 });
        beat(host, late);
        sameBody(late, host, row.forme);
        // The holder reloads: its body is built again from its roster entry.
        const again = ogerpon(row.itemId);
        host.leader.stats = createRosterStats(again, townEntryForme(again));
        beat(host, guest);
        sameBody(guest, host, row.forme);
        expect(maskLines(guest)).toEqual([]);
    });

    it('a leader switch: locked on a party floor, and the next floor’s other leader carries nothing of the mask', () => {
        const { host, guest } = party(ogerpon(row.itemId));
        method('refreshLeaderSwitchLock').call(host.scene);
        const store = (host.scene as unknown as { dungeonTurnStore: { setLeaderSwitchLocked: ReturnType<typeof vi.fn> } }).dungeonTurnStore;
        expect(store.setLeaderSwitchLocked).toHaveBeenLastCalledWith(true);
        sameBody(guest, host, row.forme);
        const lead = (entry: PmdRosterEntry): void => {
            const forme = townEntryForme(entry);
            Object.assign(host.leader, { speciesName: entry.species, heldItem: entry.heldItem, stats: createRosterStats(entry, forme), formeSpecies: forme });
            beat(host, guest);
        };
        lead(groudon());
        expect(guest.mirror(HOST)!.stats).toMatchObject({ types: ['Ground'], maxHp: host.leader.stats.maxHp, hp: host.leader.stats.hp });
        expect(ghostForm(guest)).toBeUndefined();
        lead(ogerpon(row.itemId));
        sameBody(guest, host, row.forme);
    });
});

describe.each(HELD_FORMES.filter(row => row.crowned).map(row => [row.forme, row] as const))('%s, in a party of two (doc 109 §12)', (_name, row) => {
    const entry = (heldItem: string | null) => ({
        id: 'r-crowned', species: row.species, dexNo: row.species === 'Zacian' ? 888 : 889, level: 50, xp: 900, iq: 20,
        statBoosts: { maxHp: 7 }, moves: ['Iron Head', 'Crunch'], heldItem, partySlot: 0,
    } as PmdRosterEntry);

    it('has the same numbers on both screens as the item comes and goes, and after a reload', () => {
        const { net, host, guest } = party(entry(null));
        const same = (on: Client, forme: string): void => {
            const own = host.leader.stats;
            const mirror = on.mirror(HOST)!;
            const dex = createEntityStats(forme, 50);
            expect(own).toMatchObject({ atk: dex.atk, def: dex.def, spDef: dex.spDef, types: dex.types, ability: dex.ability });
            expect(mirror.stats).toMatchObject({
                hp: own.hp, maxHp: own.maxHp, atk: own.atk, def: own.def, spDef: own.spDef, types: own.types, ability: own.ability,
            });
            expect(strikeSpeciesOf(mirror)).toBe(forme);
            expect(peerSpriteVariant(ghostLook(on.ghosts().find(p => p.peerId === HOST)!), 'dungeon').form).toBe(formeFormVariant(forme) ?? undefined);
        };
        for (const [item, forme] of [[null, row.species], [row.itemId, row.forme], [null, row.species], [row.itemId, row.forme]] as const) {
            hold(host, item);
            net.flush();
            publish(host, guest);
            tick(guest);
            same(guest, forme);
        }
        const late = client(net, LATE, 'Brock', blaziken(), { x: 7, y: 5 });
        publish(host, late);
        tick(late);
        same(late, row.forme);
    });
});
