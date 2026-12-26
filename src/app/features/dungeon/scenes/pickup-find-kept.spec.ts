import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';

import { dungeonPresence, FakeNet } from '../../../../testing/floor-sync-net.harness';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { EventBus, type EventMap } from '../../../shared/events';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';

/**
 * What an ally's Pickup finds, past the engine: the scene saves it to the
 * ally's held slot, the next floor's body holds it, and a party that refuses
 * the claim takes it out of that hand, not out of the leader's bag.
 *
 * The scene's own bus handlers, carry, ally spawn and claim callbacks, over
 * the real turn engine and floor state. Sprites are the stand-in.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const AT = { x: 4, y: 4 };

const teardown: (() => void)[] = [];
beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const stop of teardown.splice(0)) stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const munchlax = (): PmdRosterEntry => ({
    id: 'ally-1', species: 'Munchlax', dexNo: 446, level: 20, xp: 0, moves: ['Tackle'],
    heldItem: null, partySlot: 1, isBossRecruit: false, recruitedAt: '2026-01-01T00:00:00.000Z',
});

/** A floor with a leader and a Munchlax out of a one-row roster. */
async function floor(over: Record<string, unknown> = {}) {
    const roster = new Map([['ally-1', munchlax()]]);
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    store.startDungeon();
    const leader = {
        id: 'player', speciesName: 'Pikachu', position: { x: 3, y: 4 }, direction: 'down',
        stats: createEntityStats('Pikachu', 20), moves: ['Tackle'], isPlayer: true, isAlly: false, statuses: [],
    } as unknown as DungeonEntity;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        onBus: <K extends keyof EventMap>(event: K, fn: (data: EventMap[K]) => void) => {
            EventBus.on(event, fn);
            teardown.push(() => EventBus.off(event, fn));
        },
        saveService: {
            updateRosterEntry: async (id: string, patch: Partial<PmdRosterEntry>) =>
                void roster.set(id, { ...roster.get(id)!, ...patch }),
        },
        session: { isActive: () => false },
        run: { isDojo: () => false, isSeeded: () => false },
        pickupSfx: { pickedUp: vi.fn() },
        redrawFloorItems: vi.fn(),
        pokemonLoader: { loadPokemon: async () => ({}) },
        appearance: { getLook: async () => ({ ids: [], fit: {} }) },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        allyCarry: new Map(), allyRoster: new Map(), missionItemTiles: new Map(),
        dungeonTurnStore: store,
        playerAdapter: leader,
        ...over,
    }) as unknown as { entityGrid: EntityGrid; dungeonState: DungeonStateManager; turnEngine: TurnEngine };
    const build = async () => {
        scene.dungeonState = new DungeonStateManager();
        scene.entityGrid = new EntityGrid();
        scene.entityGrid.add(leader);
        await call(scene, 'spawnAllyEntity', roster.get('ally-1'), { x: 3, y: 5 });
        scene.turnEngine = new TurnEngine(
            store, scene.entityGrid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, scene.dungeonState,
        );
    };
    await build();
    call(scene, 'setupEventHandlers');
    return {
        scene, store,
        ally: () => scene.entityGrid.getAllAllies()[0],
        saved: () => roster.get('ally-1')!.heldItem,
        pickup: () => (scene.turnEngine as unknown as { applyFloorEntryPickup(): void }).applyFloorEntryPickup(),
        nextFloor: async () => {
            call(scene, 'captureCarryOver');
            await build();
        },
    };
}

describe('the next floor', () => {
    it.each([
        ['a run that saves', false],
        ['a seeded run, whose team are copies nothing writes home', true],
    ])('the find is still held, with its bonus counted once: %s', async (_what, seeded) => {
        const f = await floor({ run: { isDojo: () => false, isSeeded: () => seeded } });
        const { spDef } = f.ally().stats;
        f.scene.dungeonState.setItemAt(AT.x, AT.y, 'zinc_band');
        f.pickup();
        expect(f.saved()).toBe(seeded ? null : 'zinc_band');

        await f.nextFloor();
        expect(f.ally().heldItem).toBe('zinc_band');
        expect(f.ally().stats.spDef).toBe(spDef + 10);
    });
});

describe('a claim the party refuses', () => {
    /** A guest whose Munchlax picks up a Zinc Band at `at`, with one already in the leader's bag. */
    async function guestFloor(at: { x: number; y: number }) {
        vi.useFakeTimers();
        const net = new FakeNet();
        const [host, guest] = [HOST, GUEST].map(id => net.client(id));
        for (const [i, { session, sync }] of [host, guest].entries()) {
            Object.assign(session, { isActive: () => true });
            session.presence = [dungeonPresence(i === 0 ? GUEST : HOST, 1)];
            sync.startFloor(1);
            sync.seedExpectedPeers([HOST, GUEST].map((peerId, x) => ({ peerId, pos: { x: 3 + x, y: 4 }, roomIndex: 0 })));
            teardown.push(() => sync.stopFloor());
        }
        net.flush();
        const f = await floor({ session: guest.session, floorSync: guest.sync });
        guest.sync.onClaimRejected = (...args) => void call(f.scene, 'loseClaim', ...args);
        guest.sync.onClaimOutOfReach = (...args) => void call(f.scene, 'undoPickup', ...args);
        guest.sync.onPeerClaimedItem = tile => void call(f.scene, 'retireClaimedTile', tile.x, tile.y);
        f.store.addToInventory('zinc_band', 1);
        f.scene.dungeonState.setItemAt(at.x, at.y, 'zinc_band');
        return { ...f, net, host: host.sync, spDef: f.ally().stats.spDef };
    }
    function expectHandEmptied(f: Awaited<ReturnType<typeof guestFloor>>) {
        expect(f.ally().heldItem).toBeNull();
        expect(f.ally().stats.spDef).toBe(f.spDef);
        expect(f.saved()).toBeNull();
        expect(f.store.looseCount('zinc_band')).toBe(1);
    }

    it('to a teammate who was first: the hand is emptied, not the bag', async () => {
        const f = await guestFloor(AT);
        f.host.claimItem(AT, 'zinc_band', 1, undefined, { kept: true });
        f.pickup();
        expect(f.ally().heldItem).toBe('zinc_band');
        f.net.flush();
        expectHandEmptied(f);
        expect(f.scene.dungeonState.getItemLocations()).toEqual([]);
    });

    it('on the spot, for a tile already known to be spent', async () => {
        const f = await guestFloor(AT);
        f.host.claimItem(AT, 'zinc_band', 1, undefined, { kept: true });
        f.net.flush();
        f.scene.dungeonState.setItemAt(AT.x, AT.y, 'zinc_band');
        f.pickup();
        expectHandEmptied(f);
    });

    it('for distance: the hand is emptied, and the item lies where it did', async () => {
        const far = { x: 40, y: 40 };
        const f = await guestFloor(far);
        f.pickup();
        f.net.flush();
        expectHandEmptied(f);
        expect(f.scene.dungeonState.getItemLocations()).toMatchObject([{ ...far, itemKey: 'zinc_band' }]);
    });

    it('costs the bag when the leader took the find in before the answer came', async () => {
        const f = await guestFloor(AT);
        f.host.claimItem(AT, 'zinc_band', 1, undefined, { kept: true });
        f.pickup();
        (f.scene.turnEngine as unknown as { takeHeldItem(id: string): void }).takeHeldItem('ally-1');
        expect(f.store.looseCount('zinc_band')).toBe(2);
        f.net.flush();
        expectHandEmptied(f);
    });

    it('nothing changes when the claim is granted', async () => {
        const f = await guestFloor(AT);
        f.pickup();
        f.net.flush();
        expect(f.ally().heldItem).toBe('zinc_band');
        expect(f.saved()).toBe('zinc_band');
        expect(f.store.looseCount('zinc_band')).toBe(1);
    });
});

it('a solo request\'s item is laid as one, so Pickup leaves it for the leader', async () => {
    const mission: Mission = {
        id: 'daily-find-berry', kind: 'daily', type: 'find-item', dungeonId: 'tiny-woods', targetFloor: 1,
        client: 'Bidoof', target: 'oran_berry', difficulty: 1, reward: { money: 100, rp: 10 },
    };
    const f = await floor({
        activeMissions: [{ mission, doc: { id: mission.id, status: 'accepted', progress: {} } }],
        sharedMissionsDone: new Set(), foundMissionItems: new Set(), missionClientTiles: new Map(),
        missionClientSprites: new Map(), floorObjectiveIds: new Set(), deliveryItemsLeftAt: new Map(),
        trans: { instant: (key: string) => key },
        run: {
            isDojo: () => false, isSeeded: () => false, isPit: () => false, isStoryRun: () => false,
            dungeon: () => ({ id: 'tiny-woods', floors: 3 }),
        },
        findFreeMissionTile: () => ({ ...AT }), spawnEscortClients: async () => undefined, spawnStoryGuest: async () => undefined,
    });
    await call(f.scene, 'spawnMissionObjectives');
    f.pickup();
    expect(f.ally().heldItem).toBeNull();
    expect(f.scene.dungeonState.getItemLocations()).toMatchObject([{ ...AT, itemKey: 'oran_berry' }]);
});
