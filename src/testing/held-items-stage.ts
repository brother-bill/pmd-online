import { afterEach, beforeEach, expect, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { DatabaseService, type PmdProfile, type PmdRosterEntry, type PmdRunState } from '../app/core/services/database/database.service';
import { fakeDatabaseService } from '../app/core/services/database/database.testing';
import { ItemGrantService } from '../app/core/services/grant/item-grant.service';
import { RosterIdentityService } from '../app/core/services/save/roster-identity.service';
import { SaveService } from '../app/core/services/save/save.service';
import { SyncService } from '../app/core/services/sync/sync.service';
import { DUNGEON_REGISTRY, type DungeonDef } from '../app/shared/config/dungeon-registry';
import { PIT_ID } from '../app/shared/config/pit-config';
import { AppEvents, EventBus, type EventMap } from '../app/shared/events';
import { PMDAnimationDriver } from '../app/shared/lib/pokemon-sprite/pmd-animation-driver';
import { DungeonStateManager } from '../app/features/dungeon/lib/dungeon-state';
import { carriedItemCounts } from '../app/features/dungeon/lib/floor-gains';
import { pausedPitTeam } from '../app/features/dungeon/lib/progression/run-copy';
import { entrySaveVitals } from '../app/features/dungeon/lib/run-resume/resumed-vitals';
import { DungeonTurnStore } from '../app/features/dungeon/lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../app/features/dungeon/lib/turn-system/entity-grid';
import { createEntityStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../app/features/dungeon/lib/turn-system/entity-types';
import { TurnEngine } from '../app/features/dungeon/lib/turn-system/turn-engine';
import { DungeonRunService } from '../app/features/dungeon/services/dungeon-run.service';
import { HeldItemService } from '../app/features/dungeon/services/held-item/held-item.service';
import { PartySessionService } from '../app/features/multiplayer/services/party-session.service';
import { DistrictScene } from '../app/features/town/scenes/district/district.scene';
import { restoredRunBag } from '../app/features/dungeon/scenes/carry-bag';
import { DungeonScene } from '../app/features/dungeon/scenes/dungeon.scene';

/**
 * A run with items in its team's hands: the stage of
 * `pit-rest-held-items.spec.ts` and `dungeon-held-items.spec.ts`, in the Pit
 * or in an ordinary dungeon. The real turn engine, bus handlers,
 * `SUSPEND_RUN`, `RETURN_TO_HUB`, `quicksaveRun`, save service and team, over a
 * save in memory. Sprites are the stand-in. The spec mocks `phaser` itself.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const PIT_FLOOR = 8;
export const LEADER = 'leader-1';
export const ALLY = 'ally-1';
export const PARTNER = 'ally-2';
export type Hands = Record<string, string | null>;

const teardown: (() => void)[] = [];
/** The stand-in sprites, and every bus handler off after each test. Called by each spec: a module's own hooks reach only the first file that loads it. */
export function useHeldItemsStage(): void {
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
}

const member = (id: string, species: string, dexNo: number, partySlot: number, heldItem: string | null): PmdRosterEntry => ({
    id, species, dexNo, partySlot, heldItem, level: 40, xp: 0, moves: ['Tackle'],
    isBossRecruit: false, recruitedAt: '2026-01-01T00:00:00.000Z',
});

interface HeldItemsStage {
    hands?: Hands;
    bag?: Record<string, number>;
    /** Save & leave's upload is built now. */
    uploading?: () => void;
}

/** The Pit, mid-run, on the arrival of floor 8 with `hands` held and `bag` carried. */
export const pit = (stage: HeldItemsStage = {}) => heldItemsStage(null, stage);
/** The same on the second floor of an ordinary dungeon, whose bodies are the roster's own. */
export const dungeonRun = (stage: HeldItemsStage = {}) => heldItemsStage(DUNGEON_REGISTRY[0], stage);

async function heldItemsStage(dungeon: DungeonDef | null, { hands = {}, bag = {}, uploading }: HeldItemsStage) {
    const FLOOR = dungeon ? 2 : PIT_FLOOR;
    const activityId = dungeon?.id ?? PIT_ID;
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
        if (dungeon) {
            run.startRun(dungeon, 7);
        } else {
            run.startPitRun(7);
            run.pitAdvanceTo(FLOOR);
        }
        store.startDungeon();
        store.setBagCap(28);
        store.resumeRunState(FLOOR, 80, restoredRunBag(
            parked?.inventory ?? Object.entries(bag).map(([itemKey, count]) => ({ itemKey, count })),
        ));
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run, db: fake.service, saveService: save, dungeonTurnStore: store,
            rosterIdentity: TestBed.inject(RosterIdentityService),
            // Nobody joined, so the end of a run has nothing to offer for the register
            registerList: { prepare: async () => false },
            pitResumeParty: parked?.pitParty ?? null,
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            events: { on: () => undefined, once: () => undefined },
            input: { keyboard: undefined },
            onBus: <K extends keyof EventMap>(event: K, fn: (data: EventMap[K]) => void) => {
                if (event === AppEvents.SUSPEND_RUN) leave = fn as unknown as () => Promise<void>;
                if (event === AppEvents.RETURN_TO_HUB) end = fn as unknown as () => Promise<void>;
                EventBus.on(event, fn);
                teardown.push(() => EventBus.off(event, fn));
            },
            session: { isActive: () => false, peers: () => [] },
            auth: { accountVersion: 1 },
            syncService: { pushSuspendedRun: async () => { uploading?.(); return true; }, pushSnapshot: async () => undefined },
            // The end of a run (`RETURN_TO_HUB`), as far as it is not the held items'
            activeMissions: [], missionClientSprites: new Map(), collectPartySummary: () => [], nameText: (key: string) => key,
            progress: { isCleared: () => true }, progression: { recordClear: async () => undefined },
            townRecords: { recordFoodRestock: async () => undefined },
            dialogService: { open: () => ({ closed: of(undefined) }) },
            pickupSfx: { pickedUp: vi.fn() }, redrawFloorItems: vi.fn(),
            pokemonLoader: { loadPokemon: async () => ({}) },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            allyCarry: new Map(), allyRoster: new Map(), missionItemTiles: new Map(),
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(),
            dungeonState: new DungeonStateManager(), entityGrid: new EntityGrid(),
        }) as unknown as {
            playerAdapter: DungeonEntity; leaderEntry: PmdRosterEntry; turnEngine: TurnEngine;
            entityGrid: EntityGrid; dungeonState: DungeonStateManager; allyRoster: Map<string, PmdRosterEntry>;
        };
        let leave: () => Promise<void> = async () => undefined;
        let end: () => Promise<void> = async () => undefined;
        const leader = dungeon
            ? (await save.getLeader())!
            : await (call(scene, 'pitLeaderOf', await row(LEADER) ?? await save.getLeader()) as Promise<PmdRosterEntry>);
        // As `spawnPartyAllies` reads them: the scene's snapshot, once the leader is up.
        const snapshot = (scene as unknown as { pitResumeParty: PmdRunState['pitParty'] | null }).pitResumeParty;
        const team = snapshot ? pausedPitTeam(snapshot, await save.getRoster()) : await save.getParty();
        const allies = dungeon
            ? team.slice(1)
            : await Promise.all(team.slice(1).map(entry => call(scene, 'pitCopyOf', entry) as Promise<PmdRosterEntry>));
        // The entry save, from before the bodies stand (`carryBagIn`)
        if (parked) await call(scene, 'quicksaveRun', entrySaveVitals({ party: parked.party ?? [], rescued: false }, parked.turnsOnFloor));
        scene.leaderEntry = leader;
        scene.playerAdapter = {
            id: 'player', speciesName: leader.species, position: { x: 3, y: 4 }, direction: 'down', heldItem: leader.heldItem,
            stats: { ...createEntityStats(leader.species, leader.level), xp: leader.xp }, moves: [...leader.moves], isPlayer: true, isAlly: false, statuses: [],
        } as unknown as DungeonEntity;
        scene.entityGrid.add(scene.playerAdapter);
        for (const [i, ally] of allies.entries()) await call(scene, 'spawnAllyEntity', ally, { x: 3 + i, y: 5 });
        scene.turnEngine = new TurnEngine(
            store, scene.entityGrid, { getTileAt: () => ({ type: 2 }) } as never, scene.playerAdapter as never, scene.dungeonState,
        );
        call(scene, 'setupEventHandlers');
        (DungeonScene as unknown as Record<string, Call>)['followRosterIds'](scene);
        teardown.push(() => (scene as unknown as { rosterIds?: { unsubscribe(): void } }).rosterIds?.unsubscribe());
        const held = (): Hands => ({
            // By roster id: the register can name a member anew while its body stands
            [scene.leaderEntry.id]: scene.playerAdapter.heldItem ?? null,
            ...Object.fromEntries(scene.entityGrid.getAllAllies().map(ally => [scene.allyRoster.get(ally.id)?.id ?? ally.id, ally.heldItem ?? null])),
        });
        store.markFloorArrival(carriedItemCounts(
            store.inventory(), Object.entries(held()).map(([rosterId, heldItem]) => ({ rosterId, heldItem })),
        ));
        // The floor's own save, on arrival
        const park = () => call(scene, 'quicksaveRun') as Promise<unknown>;
        await park();
        return { scene, held, park, leave: () => leave(), end: () => end() };
    };

    let now = await stand();
    const roster = async (): Promise<Hands> =>
        Object.fromEntries((await save.getRoster()).map(entry => [entry.id, entry.heldItem ?? null]));
    const parkedRun = () => (fake.collections.pmdRunState.rows as unknown as PmdRunState[]).find(state => state.dungeonId === activityId)!;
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
        /** An ally faints: its body leaves the floor, and the run. */
        /** Down at 0 HP and off the board, as the engine's own faint leaves it. */
        faint: (id: string) => {
            const body = now.scene.entityGrid.getAllAllies().find(ally => ally.id === id)!;
            body.stats.hp = 0;
            now.scene.entityGrid.remove(body);
        },
        /** The register's receipt for a member lands: its id is `serverId` from now on. */
        register: (id: string, serverId: string) => save.adoptRegisteredId(id, serverId, '2026-12-26T00:00:00.000Z'),
        /** The body of a member (`player` for the leader) earns what a fight gives it. */
        grow(bodyId: string, to: { level: number; xp: number; moves: string[] }) {
            const body = bodyId === 'player' ? now.scene.playerAdapter : now.scene.entityGrid.getAllAllies().find(ally => ally.id === bodyId)!;
            Object.assign(body.stats, { level: to.level, xp: to.xp });
            body.moves = [...to.moves];
        },
        /** A checkpoint of the run in play: levels, XP and moves home, and the run saved. */
        async bank() {
            await call(now.scene, 'persistLeader');
            await now.park();
        },
        /** The next floor's team, off what this one's carries (`captureCarryOver`, `spawnPartyAllies`). */
        async nextFloor() {
            call(now.scene, 'captureCarryOver');
            Object.assign(now.scene, { freeTileNear: () => ({ x: 9, y: 9 - now.scene.allyRoster.size }) });
            for (const ally of now.scene.entityGrid.getAllAllies()) now.scene.entityGrid.remove(ally);
            await call(now.scene, 'spawnPartyAllies', false);
        },
        entry: (id: string) => row(id),
        /** One joins on this floor and stands with the team, in the third member's place. */
        async recruit(species: string) {
            await save.moveToStorage(PARTNER);
            const entry = await save.addToRoster(species, 5, { moves: ['Tackle'] });
            expect(await call(now.scene, 'placeWildRecruit', entry, { x: 6, y: 6 })).toBe('party');
            return entry.id;
        },
        /** The run is over: the real settlement, up to the way home. */
        async endRun(reason: 'escape' | 'clear' | 'defeat') {
            store.setEndReason(reason);
            await now.end();
        },
        /** Give up, on the expedition board, a run that was left (`HubWorldScene.retireParkedRun`). */
        async giveUp() {
            await now.leave();
            await arriveInTown();
            await save.returnParkedItems(parkedRun(), 'storage');
            await fake.service.clearRunState(activityId);
        },
        /** Every item once no run is parked, by where it is. */
        async home() {
            const count = (rows: readonly { itemId: string; qty: number; lockedQty?: number }[]) =>
                Object.fromEntries(rows.map(stack => [stack.itemId, stack.qty + (stack.lockedQty ?? 0)] as const).filter(([, qty]) => qty > 0));
            expect(parkedRun()).toBeUndefined();
            return { roster: await roster(), bag: count(await save.getBag()), storage: count(await save.getStorage()) };
        },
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

export type HeldItemsRun = Awaited<ReturnType<typeof heldItemsStage>>;

export const EMPTY: Hands = { [LEADER]: null, [ALLY]: null, [PARTNER]: null };
export const holding = (hands: Hands): Hands => ({ ...EMPTY, ...hands });
