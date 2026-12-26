import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { hasLiveHands } from '../../../core/services/save/parked-hands';
import { PIT_ENTRY_LEVEL } from '../../../shared/config/pit-config';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * A paused Pit run comes back with ITS team, whoever leads in town now
 * (player report 2026-12-14: a Frosmoth that led the Pit of 104 Trials came
 * back as a Bulbasaur; owner 2026-12-22: "on resume, the paused team plays
 * exactly as it was; the town team is untouched").
 *
 * Driven through the real `onPreload` (the leader), `spawnPartyAllies` (the
 * partners) and `snapshotPitParty` (what the next quicksave writes), over a
 * roster in memory. Everything else the scene reaches is inert, as in
 * `dungeon-load-recovery.spec.ts`.
 */

/** Every property is another one and every call returns one; never a thenable. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

const method = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

function member(id: string, species: string, dexNo: number, partySlot: number, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id, species, dexNo, partySlot, level: 40, xp: 50_000, moves: ['Tackle'],
        heldItem: null, isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z', ...over,
    };
}

const FROSMOTH: PmdPitPartyMember = {
    rosterId: 'frosmoth', species: 'Frosmoth', dexNo: 873, level: 31, xp: 27_000,
    moves: ['Icy Wind', 'Bug Buzz'], moveLinks: [true], heldItem: 'oran_berry',
};
const NATU: PmdPitPartyMember = {
    rosterId: 'natu', species: 'Natu', dexNo: 177, level: 29, xp: 22_000, moves: ['Peck', 'Night Shade'], heldItem: null,
};

interface Live {
    leaderEntry: PmdRosterEntry;
    currentPokemonId: string;
}

/** The Pit resumed from `pitParty` (null: a fresh run) while the town holds `roster`. */
async function enterPit(roster: PmdRosterEntry[], pitParty: PmdPitPartyMember[] | null, rosterIdentity = new RosterIdentityService()) {
    const before = structuredClone(roster);
    const updateRosterEntry = vi.fn(async () => undefined);
    const setLeader = vi.fn(async () => undefined);
    const spawnAllyEntity = vi.fn(async (_entry: PmdRosterEntry) => true);
    const setRunLeader = vi.fn();
    const settleParkedHands = vi.fn(async () => undefined);
    const rows = () => structuredClone(roster);
    const getLeader = vi.fn(async () => rows().find(row => row.partySlot === 0));
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, {
        sceneVisit: {},
        rosterIdentity,
        run: {
            isPit: () => true, isSeeded: () => false, isDojo: () => false, dojoBout: () => null,
            isActive: () => true, isJoiningInProgress: () => false, partyRun: () => false,
            resumesLiveHands: () => hasLiveHands({ pitParty: pitParty ?? undefined }), peekPitParty: () => pitParty, peekResumeFloor: () => (pitParty ? 8 : undefined), floorTileset: () => 'TinyWoods',
        },
        session: { isActive: () => false, peers: () => [], setRunLeader },
        saveService: {
            getRoster: async () => rows(),
            getLeader,
            settleParkedHands,
            getParty: async () => rows().filter(row => row.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot),
            updateRosterEntry,
            setLeader,
        },
        retryEntryKind: 'fresh',
        chooseVisitTileset: async () => 'TinyWoods',
        resolveFirstClearCap: async () => null,
        beginItemManagerVisit: vi.fn(),
        beginFloorEntry: vi.fn(),
        entryRecovery: vi.fn(),
        entityGrid: new EntityGrid(),
        playerAdapter: { position: { x: 4, y: 4 } },
        allyRoster: new Map(),
        allyCarry: new Map(),
        allySpawnTile: () => ({ x: 5, y: 4 }),
        spawnAllyEntity,
    });
    const scene = new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert),
    });
    await method('onPreload').call(scene);
    await method('spawnPartyAllies').call(scene, true);
    const live = scene as unknown as Live;
    return {
        scene,
        leader: live.leaderEntry,
        sprite: live.currentPokemonId,
        partners: spawnAllyEntity.mock.calls.map(([entry]) => entry),
        setRunLeader,
        settleParkedHands,
        getLeader,
        /** Nothing about the town team was written or changed. */
        expectTownUntouched: () => {
            expect(updateRosterEntry).not.toHaveBeenCalled();
            expect(setLeader).not.toHaveBeenCalled();
            expect(roster).toEqual(before);
        },
    };
}

afterEach(() => vi.restoreAllMocks());

describe('a resumed Pit run plays its paused team', () => {
    it('the Frosmoth that led it leads it again, with a Bulbasaur leading in town', async () => {
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('frosmoth', 'Frosmoth', 873, -1, { shiny: true, nickname: 'Haven', heldItem: 'oran_berry' }),
        ], [FROSMOTH]);

        expect(h.leader).toMatchObject({
            id: 'frosmoth', species: 'Frosmoth', dexNo: 873, level: 31, xp: 27_000,
            moves: ['Icy Wind', 'Bug Buzz'], moveLinks: [true], heldItem: 'oran_berry',
            // What the snapshot does not hold is still its own.
            shiny: true, nickname: 'Haven',
        });
        expect(h.sprite).toBe('0873');
        expect(h.partners).toEqual([]);
        h.expectTownUntouched();
    });

    it('its partners come back from storage, and the town\'s partners stay in town', async () => {
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('squirtle', 'Squirtle', 7, 1),
            member('frosmoth', 'Frosmoth', 873, -1),
            member('natu', 'Natu', 177, -1),
        ], [FROSMOTH, NATU]);

        expect(h.leader.id).toBe('frosmoth');
        expect(h.partners).toHaveLength(1);
        expect(h.partners[0]).toMatchObject({ id: 'natu', species: 'Natu', level: 29, moves: ['Peck', 'Night Shade'] });
        h.expectTownUntouched();
    });

    it('the register named two of them while the resume was armed: both still come, under their new ids', async () => {
        const identity = new RosterIdentityService();
        identity.publishRename({ from: 'frosmoth', to: 'server-1' });
        identity.publishRename({ from: 'natu', to: 'server-2' });
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('server-1', 'Frosmoth', 873, -1, { heldItem: 'power_band' }),
            member('server-2', 'Natu', 177, -1),
        ], [FROSMOTH, NATU], identity);

        // Its slot still speaks for the copy's hand: no copy without a member (`handOwn`)
        expect(h.leader).toMatchObject({ id: 'server-1', species: 'Frosmoth', level: 31, heldItem: 'power_band' });
        expect(h.partners.map(entry => [entry.id, entry.level])).toEqual([['server-2', 29]]);
        h.expectTownUntouched();
    });

    it('a leader and partner who traded places in town keep their places in the run', async () => {
        const h = await enterPit([
            member('natu', 'Natu', 177, 0),
            member('frosmoth', 'Frosmoth', 873, 1),
        ], [FROSMOTH, NATU]);

        expect(h.leader).toMatchObject({ id: 'frosmoth', level: 31 });
        expect(h.partners.map(entry => entry.id)).toEqual(['natu']);
        h.expectTownUntouched();
    });

    it('a member that evolved in town is still what it was in the run', async () => {
        const h = await enterPit([
            member('frosmoth', 'Frosmoth', 873, 0),
            member('natu', 'Xatu', 178, 1),
        ], [FROSMOTH, NATU]);

        expect(h.partners[0]).toMatchObject({ id: 'natu', species: 'Natu', dexNo: 177 });
        h.expectTownUntouched();
    });

    it('a member no longer on the roster is played from the snapshot, never as the town\'s leader', async () => {
        const h = await enterPit([member('bulbasaur', 'Bulbasaur', 1, 0)], [FROSMOTH, NATU]);

        expect(h.leader).toMatchObject({ id: 'frosmoth', species: 'Frosmoth', dexNo: 873, level: 31, moves: FROSMOTH.moves });
        expect(h.partners.map(entry => entry.species)).toEqual(['Natu']);
        h.expectTownUntouched();
    });

    it('it holds what town left it holding, not what the snapshot says', async () => {
        const h = await enterPit([
            member('frosmoth', 'Frosmoth', 873, 0),
            member('natu', 'Natu', 177, 1, { heldItem: 'power_band' }),
        ], [FROSMOTH, NATU]);

        expect([h.leader, ...h.partners].map(entry => entry.heldItem)).toEqual([null, 'power_band']);
        h.expectTownUntouched();
    });

    it('built again from its own row (Try again), the roster goes back to the row first', async () => {
        const h = await enterPit([
            member('frosmoth', 'Frosmoth', 873, 0, { heldItem: 'power_band' }),
        ], [{ ...FROSMOTH, handLive: true }]);

        expect(h.settleParkedHands).toHaveBeenCalledTimes(1);
        expect(h.settleParkedHands.mock.invocationCallOrder[0]).toBeLessThan(h.getLeader.mock.invocationCallOrder[0]);
        expect(h.leader.heldItem).toBe('oran_berry');
    });

    it('the next quicksave writes the same team back, so a second resume holds too', async () => {
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('frosmoth', 'Frosmoth', 873, -1, { heldItem: 'oran_berry' }),
        ], [FROSMOTH]);
        Object.assign(h.scene, {
            playerAdapter: {
                stats: { level: h.leader.level, xp: h.leader.xp }, moves: [...h.leader.moves], heldItem: h.leader.heldItem,
            },
            turnEngine: { getMoveLinks: () => h.leader.moveLinks },
        });
        expect(method('snapshotPitParty').call(h.scene)).toEqual([FROSMOTH]);
    });

    it('tells the party who leads the run, so a teammate sees the Frosmoth too', async () => {
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('frosmoth', 'Frosmoth', 873, -1),
        ], [FROSMOTH]);
        expect(h.setRunLeader).toHaveBeenCalledWith(expect.objectContaining({ species: 'Frosmoth' }));
    });

    it('a fresh Pit run still takes the town\'s team, as level-5 copies', async () => {
        const h = await enterPit([
            member('bulbasaur', 'Bulbasaur', 1, 0),
            member('squirtle', 'Squirtle', 7, 1),
            member('frosmoth', 'Frosmoth', 873, -1),
        ], null);

        expect(h.leader).toMatchObject({ id: 'bulbasaur', species: 'Bulbasaur', level: PIT_ENTRY_LEVEL, xp: 0 });
        expect(h.partners).toHaveLength(1);
        expect(h.partners[0]).toMatchObject({ id: 'squirtle', level: PIT_ENTRY_LEVEL });
        h.expectTownUntouched();
    });
});
