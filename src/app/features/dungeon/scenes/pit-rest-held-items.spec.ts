import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { DatabaseService, type PmdProfile, type PmdRosterEntry, type PmdRunState } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { PIT_ID } from '../../../shared/config/pit-config';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { DungeonStateManager } from '../lib/dungeon-state';
import { carriedItemCounts } from '../lib/floor-gains';
import { pausedPitTeam } from '../lib/progression/run-copy';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { HeldItemService } from '../services/held-item/held-item.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { DistrictScene } from '../../town/scenes/district/district.scene';
import { restoredRunBag } from './carry-bag';
import { DungeonScene } from './dungeon.scene';

/**
 * Save & leave in the Pit, and the items in the team's hands. A Pit body is a
 * copy, but its held item is real: Give, Take and Pickup write the roster
 * member's slot as they happen, so the parked copy and the roster member have
 * to name the same item when the run is left. What was gained on the floor
 * stays behind (`floor-gains.ts`), out of both.
 *
 * And back again: Chansey gives, takes and swaps on the roster member while
 * the run is parked, and a reload leaves a roster ahead of the parked bag.
 * Whichever way the run is left, every item is in one place when it resumes.
 *
 * The real turn engine, bus handlers, `SUSPEND_RUN`, `quicksaveRun`, save
 * service and resumed copies, over a save in memory. Sprites are the stand-in.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const FLOOR = 8;
const LEADER = 'leader-1';
const ALLY = 'ally-1';
const PARTNER = 'ally-2';
type Hands = Record<string, string | null>;

const teardown: (() => void)[] = [];
beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const stop of teardown.splice(0)) stop();
    vi.restoreAllMocks();
});

const member = (id: string, species: string, dexNo: number, partySlot: number, heldItem: string | null): PmdRosterEntry => ({
    id, species, dexNo, partySlot, heldItem, level: 40, xp: 0, moves: ['Tackle'],
    isBossRecruit: false, recruitedAt: '2026-01-01T00:00:00.000Z',
});

/** The Pit, mid-run, on the arrival of floor 8 with `hands` held and `bag` carried. */
async function pit({ hands = {}, bag = {} }: { hands?: Hands; bag?: Record<string, number> } = {}) {
    const fake = fakeDatabaseService({
        roster: [
            { ...member(LEADER, 'Pikachu', 25, 0, hands[LEADER] ?? null) },
            { ...member(ALLY, 'Munchlax', 446, 1, hands[ALLY] ?? null) },
            { ...member(PARTNER, 'Eevee', 133, 2, hands[PARTNER] ?? null) },
        ],
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: fake.service },
        { provide: SyncService, useValue: { markDirty: () => undefined } },
        { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
        { provide: PartySessionService, useValue: { reannounceIdentity: async () => undefined } },
    ] });
    const save = TestBed.inject(SaveService);
    const run = TestBed.inject(DungeonRunService);
    const store = TestBed.inject(DungeonTurnStore);
    const row = async (id: string) => (await save.getRoster()).find(entry => entry.id === id)!;

    /** Stand the team on the floor: fresh copies, or a parked row's. */
    const stand = async (parked?: PmdRunState) => {
        run.startPitRun(7);
        run.pitAdvanceTo(FLOOR);
        store.startDungeon();
        store.setBagCap(28);
        store.resumeRunState(FLOOR, 80, restoredRunBag(
            parked?.inventory ?? Object.entries(bag).map(([itemKey, count]) => ({ itemKey, count })),
        ));
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run, db: fake.service, saveService: save, dungeonTurnStore: store,
            pitResumeParty: parked?.pitParty ?? null,
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            events: { on: () => undefined, once: () => undefined },
            input: { keyboard: undefined },
            onBus: <K extends keyof EventMap>(event: K, fn: (data: EventMap[K]) => void) => {
                if (event === AppEvents.SUSPEND_RUN) leave = fn as unknown as () => Promise<void>;
                EventBus.on(event, fn);
                teardown.push(() => EventBus.off(event, fn));
            },
            session: { isActive: () => false },
            syncService: { pushSuspendedRun: async () => true },
            pickupSfx: { pickedUp: vi.fn() }, redrawFloorItems: vi.fn(),
            pokemonLoader: { loadPokemon: async () => ({}) },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            allyCarry: new Map(), allyRoster: new Map(), missionItemTiles: new Map(),
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(),
            dungeonState: new DungeonStateManager(), entityGrid: new EntityGrid(),
        }) as unknown as {
            playerAdapter: DungeonEntity; leaderEntry: PmdRosterEntry; turnEngine: TurnEngine;
            entityGrid: EntityGrid; dungeonState: DungeonStateManager;
        };
        let leave: () => Promise<void> = async () => undefined;
        const leader = await (call(scene, 'pitLeaderOf', await row(LEADER)) as Promise<PmdRosterEntry>);
        // As `spawnPartyAllies` reads them: the scene's snapshot, once the leader is up.
        const snapshot = (scene as unknown as { pitResumeParty: PmdRunState['pitParty'] | null }).pitResumeParty;
        const team = snapshot ? pausedPitTeam(snapshot, await save.getRoster()) : await save.getRoster();
        const allies = await Promise.all(team.slice(1).map(entry => call(scene, 'pitCopyOf', entry) as Promise<PmdRosterEntry>));
        // The entry save, from before the bodies stand (`carryBagIn`)
        if (parked) await call(scene, 'quicksaveRun', { party: [], turnsOnFloor: 0, storyGuest: null });
        scene.leaderEntry = leader;
        scene.playerAdapter = {
            id: 'player', speciesName: leader.species, position: { x: 3, y: 4 }, direction: 'down', heldItem: leader.heldItem,
            stats: createEntityStats(leader.species, leader.level), moves: [...leader.moves], isPlayer: true, isAlly: false, statuses: [],
        } as unknown as DungeonEntity;
        scene.entityGrid.add(scene.playerAdapter);
        for (const [i, ally] of allies.entries()) await call(scene, 'spawnAllyEntity', ally, { x: 3 + i, y: 5 });
        scene.turnEngine = new TurnEngine(
            store, scene.entityGrid, { getTileAt: () => ({ type: 2 }) } as never, scene.playerAdapter as never, scene.dungeonState,
        );
        call(scene, 'setupEventHandlers');
        const held = (): Hands => ({
            [LEADER]: scene.playerAdapter.heldItem ?? null,
            ...Object.fromEntries(scene.entityGrid.getAllAllies().map(ally => [ally.id, ally.heldItem ?? null])),
        });
        store.markFloorArrival(carriedItemCounts(
            store.inventory(), Object.entries(held()).map(([rosterId, heldItem]) => ({ rosterId, heldItem })),
        ));
        // The floor's own save, on arrival
        const park = () => call(scene, 'quicksaveRun') as Promise<unknown>;
        await park();
        return { scene, held, park, leave: () => leave() };
    };

    let now = await stand();
    const roster = async (): Promise<Hands> =>
        Object.fromEntries((await save.getRoster()).map(entry => [entry.id, entry.heldItem ?? null]));
    const parkedRun = () => (fake.collections.pmdRunState.rows as unknown as PmdRunState[]).find(state => state.dungeonId === PIT_ID)!;
    /** Into town, by the way every town map is entered. */
    const arriveInTown = async () => {
        for (const stop of teardown.splice(0)) stop();
        const district = { save, crashReports: { reportRejection: () => (error: unknown) => { throw error; } } };
        await (DistrictScene.prototype as unknown as Record<string, Call>)['settleParkedHandsAtEntry'].call(district);
    };
    const resume = async () => {
        now = await stand(structuredClone(parkedRun()));
    };
    const engine = () => now.scene.turnEngine as unknown as {
        giveHeldItem(itemKey: string, targetId: string): void;
        takeHeldItem(targetId: string): void;
        applyFloorEntryPickup(): void;
    };
    const carried = () => Object.fromEntries(store.inventory().map(stack => [stack.itemKey, stack.count]));
    return {
        save,
        find: (itemKey: string, count = 1) => store.addToInventory(itemKey, count),
        give: (itemKey: string, to: string) => engine().giveHeldItem(itemKey, to),
        take: (from: string) => engine().takeHeldItem(from),
        pickup: (itemKey: string) => {
            now.scene.dungeonState.setItemAt(4, 4, itemKey);
            engine().applyFloorEntryPickup();
        },
        /** Take the stairs: what the team carries is this floor's arrival. */
        async arrive() {
            store.markFloorArrival(carriedItemCounts(
                store.inventory(), Object.entries(now.held()).map(([rosterId, heldItem]) => ({ rosterId, heldItem })),
            ));
            await now.park();
        },
        held: () => now.held(),
        /**
         * Save & leave, then resume. Every hand has to agree, on the roster
         * and on the resumed team, so each held item is in one place.
         */
        async leaveAndResume(between: () => Promise<unknown> = async () => undefined) {
            await now.leave();
            const atHome = await roster();
            await arriveInTown();
            await between();
            await resume();
            return { hands: now.held(), atHome, bag: carried() };
        },
        /** The page reloads mid-floor, nothing saved since the last park; then town, then the run again. */
        async reloadAndResume(between: () => Promise<unknown> = async () => undefined) {
            await arriveInTown();
            const atHome = await roster();
            await between();
            await resume();
            return { hands: now.held(), atHome, bag: carried() };
        },
        /** Chansey's Give and Take. */
        town: TestBed.inject(HeldItemService),
        roster: async (id: string) => (await row(id)).heldItem ?? null,
        /** Every item there is, by where it is. A resumed copy's hand and its member's slot are one place, so they have to agree. */
        async everything() {
            expect(await roster()).toEqual(now.held());
            const count = (rows: readonly { itemId: string; qty: number }[]) =>
                Object.fromEntries(rows.filter(stack => stack.qty > 0).map(stack => [stack.itemId, stack.qty]));
            return { hands: now.held(), run: carried(), home: count(await save.getBag()), storage: count(await save.getStorage()) };
        },
        parkedRun,
        arriveInTown,
        profile: () => fake.collections.pmdProfile.rows[0] as unknown as PmdProfile,
        fake,
    };
}

type Pit = Awaited<ReturnType<typeof pit>>;

const EMPTY: Hands = { [LEADER]: null, [ALLY]: null, [PARTNER]: null };
const holding = (hands: Hands): Hands => ({ ...EMPTY, ...hands });

describe('an item gained on the floor stays behind, out of the copy and the roster', () => {
    it.each([['an ally', ALLY, ALLY], ['the leader', 'player', LEADER]])('found and given to %s', async (_who, target, id) => {
        const run = await pit();
        run.find('zinc_band');
        run.give('zinc_band', target);
        expect(run.held()[id]).toBe('zinc_band');
        expect(await run.roster(id)).toBe('zinc_band');
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });

    it('found by an ally\'s Pickup', async () => {
        const run = await pit();
        run.pickup('zinc_band');
        expect(run.held()[ALLY]).toBe('zinc_band');
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });

    it('one given off a stack that was all found here', async () => {
        const run = await pit();
        run.find('iron_thorn', 5);
        run.give('iron_thorn', ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });
});

describe('what the team arrived with is kept, once, where it was last seen', () => {
    it('given out of the bag', async () => {
        const run = await pit({ bag: { zinc_band: 1 } });
        run.give('zinc_band', ALLY);
        const hands = holding({ [ALLY]: 'zinc_band' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });

    it('taken into the bag', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        run.take(ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: { zinc_band: 1 } });
    });

    it('swapped off the ally for a find: the old item is in the bag, the find is gone', async () => {
        const run = await pit({ hands: { [ALLY]: 'power_band' } });
        run.find('zinc_band');
        run.give('zinc_band', ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: { power_band: 1 } });
    });

    it('one of a stack, given while more of its kind were found', async () => {
        const run = await pit({ bag: { iron_thorn: 3 } });
        run.find('iron_thorn', 2);
        run.give('iron_thorn', ALLY);
        const hands = holding({ [ALLY]: 'iron_thorn' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: { iron_thorn: 2 } });
    });

    it('a find carried down the stairs, then left from the next floor', async () => {
        const run = await pit();
        run.pickup('zinc_band');
        await run.arrive();
        const hands = holding({ [ALLY]: 'zinc_band' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });

    it('an item held from the start and never touched', async () => {
        const hands = holding({ [LEADER]: 'power_band', [ALLY]: 'zinc_band' });
        const run = await pit({ hands });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });
});

describe('a held item changed in town while the run is parked', () => {
    it('taken: it is in the town bag, and the resumed copy\'s hand is empty', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });

        run.give('power_band', ALLY);
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'power_band' }), run: {}, home: { zinc_band: 1 }, storage: {},
        });
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('given: the copy holds it, and a Take puts that one in the run\'s bag', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await run.save.addToBag('zinc_band', 1);
        await run.leaveAndResume(() => run.town.give(ALLY, 'zinc_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'zinc_band' }), run: { power_band: 1 }, home: {}, storage: {} });

        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1, zinc_band: 1 }, home: {}, storage: {} });
        run.give('power_band', ALLY);
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'power_band' }), run: { zinc_band: 1 }, home: {}, storage: {} });
    });

    it('swapped: the copy holds the new one, and a Give swaps that one out', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { iron_thorn: 1 } });
        await run.save.addToBag('power_band', 1);
        await run.leaveAndResume(() => run.town.give(ALLY, 'power_band'));
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'power_band' }), run: { iron_thorn: 1 }, home: { zinc_band: 1 }, storage: {},
        });

        run.give('iron_thorn', ALLY);
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'iron_thorn' }), run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {},
        });
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { iron_thorn: 1, power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('on the leader', async () => {
        const run = await pit({ hands: { [LEADER]: 'zinc_band' } });
        await run.save.addToBag('power_band', 1);
        await run.leaveAndResume(() => run.town.give(LEADER, 'power_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [LEADER]: 'power_band' }), run: {}, home: { zinc_band: 1 }, storage: {} });
    });

    it('left and changed a second time', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        await run.leaveAndResume(() => run.town.give(PARTNER, 'zinc_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [PARTNER]: 'zinc_band' }), run: {}, home: {}, storage: {} });
    });

    it('released: its item went to storage, and the copy that plays on holds none', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        const { hands } = await run.leaveAndResume(() => run.save.releaseFromRoster([ALLY]));
        expect(hands).toEqual(EMPTY);
        expect((await run.save.getStorage()).map(stack => [stack.itemId, stack.qty])).toEqual([['zinc_band', 1]]);
    });

    it('what a released member\'s copy was given in the run is still in its hand at the next resume', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.save.releaseFromRoster([ALLY]));
        run.give('power_band', ALLY);
        const { hands, bag } = await run.leaveAndResume();
        expect({ hands, bag }).toEqual({ hands: holding({ [ALLY]: 'power_band' }), bag: {} });
    });
});

describe('a reload without Save & leave goes back to the parked bag, and the roster with it', () => {
    it.each([
        ['given', {}, { zinc_band: 1 }, (run: Pit) => run.give('zinc_band', ALLY)],
        ['taken', { [ALLY]: 'zinc_band' }, {}, (run: Pit) => run.take(ALLY)],
        ['swapped', { [ALLY]: 'zinc_band' }, { power_band: 1 }, (run: Pit) => run.give('power_band', ALLY)],
        ['found and given', {}, {}, (run: Pit) => { run.find('zinc_band'); run.give('zinc_band', ALLY); }],
        ['found by Pickup', {}, {}, (run: Pit) => run.pickup('zinc_band')],
    ] as const)('%s on the floor', async (_what, hands, bag, act) => {
        const run = await pit({ hands, bag });
        act(run);
        const back = await run.reloadAndResume();
        expect(back).toEqual({ hands: holding(hands), atHome: holding(hands), bag });
        expect(await run.everything()).toEqual({ hands: holding(hands), run: bag, home: {}, storage: {} });
    });

    it('then taken in town: one copy, in the town bag', async () => {
        const run = await pit({ bag: { power_band: 1 }, hands: { [ALLY]: 'zinc_band' } });
        run.give('power_band', ALLY);
        await run.reloadAndResume(() => run.town.take(ALLY));
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
        run.give('power_band', ALLY);
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('then given in town, and town entered again before the resume', async () => {
        const run = await pit({ bag: { zinc_band: 1 } });
        await run.save.addToBag('power_band', 1);
        run.give('zinc_band', ALLY);
        await run.reloadAndResume(async () => {
            await run.town.give(ALLY, 'power_band');
            await run.arriveInTown();
        });
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'power_band' }), run: { zinc_band: 1 }, home: {}, storage: {} });
    });

    it('reloaded again in the resumed run', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        run.give('power_band', ALLY);
        await run.reloadAndResume();
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });
});
