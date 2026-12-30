import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The turn engine's Give emits on EventBus, which wraps a Phaser emitter, so
// the package comes from the ONE shared factory (`take-held-item.spec.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { DungeonScene } from './dungeon.scene';
import { applyCollapseItemLoss } from './expedition-settlement';
import { carryBagIntoRun } from './carry-bag';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityAction } from '../lib/turn-system/entity-types';
import { FloorHost } from '../../multiplayer/lib/floor-host';
import { applyEvent, floorItemAt, initialFloorState, upsertPeer } from '../../multiplayer/lib/floor-state';
import type { FloorEvent } from '../../multiplayer/lib/protocol';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import {
    addStacked,
    collapseStacks,
    rowsFit,
    slotsUsed,
    splitIntoStacks,
} from '../../../shared/lib/items/item-stacking';
import { bagRoomFor } from '../../../shared/lib/items/storage-quantity';
import {
    balanceStorage,
    homeStorageCap,
    matchesStorageKind,
    planPoolDeposit,
    storageCost,
    storagePoolFor,
} from '../../../shared/lib/items/storage-pools';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRosterEntry, type PmdRunState } from '../../../core/services/database/database.service';
import { SosPostDialogComponent } from '../ui/dialog/sos-post-dialog/sos-post-dialog.component';
import {
    pmdBagSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * The item lifecycle, claim by claim (#5448, area 1: "a lot of outdated
 * comments that are not correct", owner 2026-12-03).
 *
 * Each `it` checks ONE written claim about how items move: into and out of
 * the bag, across stack and slot caps, into storage, onto and off a holder,
 * through a collapse, an SOS freeze, a quicksave, a leader switch's floor
 * rebuild and a shared floor's ledger. The title names where the claim is
 * written; the body asserts what the code ACTUALLY does. Where the two
 * disagree the title says so:
 *
 * - "STALE TEXT": the code is right and the words were corrected in the same
 *   change (or, for `balance.config.ts` and `wiki.content.ts`, listed for the
 *   tickets that own those files).
 * - "DEFECT": the code is wrong and a ticket is filed. The test pins today's
 *   wrong behavior so the fix has to change it on purpose; whoever fixes it
 *   turns the assertion round.
 *
 * Private scene methods are driven through `DungeonScene.prototype[...]`
 * over a hand-built stand-in (`rescue-posting.spec.ts`, `roster-coat.spec.ts`).
 */

type Call = (...args: unknown[]) => unknown;
const sceneMethod = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function runStore(): InstanceType<typeof DungeonTurnStore> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    return store;
}

// ─── A save over in-memory RxDB (the `collapse-settlement.spec.ts` harness) ───

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

async function saveHarness() {
    opened = await createRxDatabase({
        name: `lifecycle_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    // The harness has no home row; the pools' own arithmetic is pinned below.
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64, materials: 64, exclusive: 64 });
    await save.updateProfile({ money: 100, rankPoints: 0, storyFlags: {} });
    return { db, save };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

// ─── Stacks ───

describe('stacks and slots', () => {
    // The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
    useBagLimits(false);

    it('BALANCE.itemStackCap doc: a stackable fills a slot to 99 and the 100th opens a new slot', () => {
        expect(BALANCE.itemStackCap).toBe(99);
        const full = addStacked([], 'oran_berry', 99, 16).stacks;
        expect(full).toEqual([{ itemKey: 'oran_berry', count: 99 }]);
        const next = addStacked(full, 'oran_berry', 1, 16).stacks;
        expect(next).toEqual([
            { itemKey: 'oran_berry', count: 99 },
            { itemKey: 'oran_berry', count: 1 },
        ]);
        expect(slotsUsed(next)).toBe(2);
    });

    it('BALANCE.itemStackCap doc and wiki "The bag": held items, TMs, tools and furniture never stack', () => {
        const stacking = Object.values(ITEM_REGISTRY).filter(
            item => ['held', 'tm', 'tool', 'furniture'].includes(item.category) && item.stackable === true,
        );
        expect(stacking.map(item => item.id)).toEqual([]);
    });

    it('doc 30 §1.4 table (STALE TEXT, fixed): the registry has 13 orbs and 265 TMs, not "orbs (8)" and "TMs (10)"', () => {
        const count = (category: string) => Object.values(ITEM_REGISTRY).filter(item => item.category === category).length;
        // 13: the twelve orbs and the Tunnel Wand, filed with them (used from the bag, spent on use).
        expect(count('orb')).toBe(13);
        // 265: doc 06 section 3.10's 129 and section 3.11's 136 Scarlet and Violet discs.
        expect(count('tm')).toBe(265);
    });

    it('item-stacking.ts addStacked: a sticky stack is never topped up by a pickup', () => {
        const { stacks, added } = addStacked([{ itemKey: 'oran_berry', count: 5, sticky: true }], 'oran_berry', 3, 16);
        expect(added).toBe(3);
        expect(stacks).toEqual([
            { itemKey: 'oran_berry', count: 5, sticky: true },
            { itemKey: 'oran_berry', count: 3 },
        ]);
    });

    it('storage-quantity.ts bagRoomFor: every qty up to its answer fits under rowsFit, and one more does not', () => {
        const rows = [
            { itemId: 'oran_berry', qty: 120, stickyQty: 0 },
            { itemId: 'power_band', qty: 1, stickyQty: 0 },
        ];
        const room = bagRoomFor(rows, 'oran_berry', 4);
        // 120 Orans are 99 + 21 (two slots), the band one: 78 fit in the
        // partial stack and 99 more in the fourth slot.
        expect(room).toBe(78 + 99);
        expect(rowsFit(rows, 'oran_berry', room, 4)).toBe(true);
        expect(rowsFit(rows, 'oran_berry', room + 1, 4)).toBe(false);
    });

    it('item-stacking.ts header: the slot layout is derived from the saved row, sticky copies first', () => {
        expect(splitIntoStacks('oran_berry', 120, 21)).toEqual([
            { itemKey: 'oran_berry', count: 21, sticky: true },
            { itemKey: 'oran_berry', count: 99 },
        ]);
        expect(collapseStacks(splitIntoStacks('oran_berry', 120, 21))).toEqual([
            { itemId: 'oran_berry', qty: 120, stickyQty: 21 },
        ]);
    });
});

// ─── The run bag (dungeon-turn.store.ts) ───

describe('the run bag', () => {
    // The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
    useBagLimits(false);

    it('doc 57 §3 (STALE TEXT, fixed: it pointed at line 519) / dungeon-turn.store.ts addToInventory: addStacked under the rank slots, all-or-nothing', () => {
        const store = runStore();
        store.setBagCap(1);
        store.resumeRunState(1, 100, [{ itemKey: 'oran_berry', count: 98 }]);
        // Two would need a second slot for the 100th
        expect(store.addToInventory('oran_berry', 2)).toBe(false);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 98 }]);
        expect(store.addToInventory('oran_berry', 1)).toBe(true);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 99 }]);
    });

    it('dungeon-turn.store.ts removeFromInventory: skips sticky piles and returns what it took', () => {
        const store = runStore();
        store.resumeRunState(1, 100, [
            { itemKey: 'reviver_seed', count: 1, sticky: true },
            { itemKey: 'reviver_seed', count: 1 },
        ]);
        expect(store.removeFromInventory('reviver_seed', 2)).toBe(1);
        expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1, sticky: true }]);
    });

    it('dungeon-turn.store.ts dropRandomItem: one copy off a clean pile, never a sticky one', () => {
        const store = runStore();
        store.resumeRunState(1, 100, [
            { itemKey: 'reviver_seed', count: 1, sticky: true },
            { itemKey: 'oran_berry', count: 3 },
        ]);
        expect(store.dropRandomItem()).toBe('oran_berry');
        expect(store.inventory()).toEqual([
            { itemKey: 'reviver_seed', count: 1, sticky: true },
            { itemKey: 'oran_berry', count: 2 },
        ]);
    });

    it('dungeon-turn.store.ts makeInventorySlotSticky (STALE TEXT, fixed): sticking a slot never changes the slots used', () => {
        // The comment said the split "can push the bag one slot over its
        // cap". Nothing splits: the whole slot turns sticky in place. The
        // room a trap costs comes later, when a pickup cannot top it up.
        const store = runStore();
        store.setBagCap(2);
        store.resumeRunState(1, 100, [
            { itemKey: 'oran_berry', count: 99 },
            { itemKey: 'oran_berry', count: 21 },
        ]);
        expect(store.makeInventorySlotSticky(1)).toBe('oran_berry');
        expect(slotsUsed(store.inventory())).toBe(2);
        expect(store.inventory()[1]).toEqual({ itemKey: 'oran_berry', count: 21, sticky: true });
    });

    it('dungeon-turn.store.ts addInventoryStack: a sticky stack takes its own slot and is refused past the cap', () => {
        const store = runStore();
        store.setBagCap(1);
        expect(store.addInventoryStack('oran_berry', 3, true)).toBe(true);
        expect(store.addInventoryStack('oran_berry', 3, true)).toBe(false);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 3, sticky: true }]);
    });

    it('dungeon-turn.store.ts cleanseStickyItems (STALE TEXT, fixed): a cleansed pile re-merges, but 40 + 60 is 100, so 99 and 1', () => {
        const store = runStore();
        store.resumeRunState(1, 100, [
            { itemKey: 'oran_berry', count: 40, sticky: true },
            { itemKey: 'oran_berry', count: 60 },
        ]);
        expect(store.cleanseStickyItems()).toBe(1);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 99 }, { itemKey: 'oran_berry', count: 1 }]);

        store.resumeRunState(1, 100, [
            { itemKey: 'oran_berry', count: 40, sticky: true },
            { itemKey: 'oran_berry', count: 50 },
        ]);
        store.cleanseStickyItems();
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 90 }]);
    });

    it('carry-bag.ts carryBagIntoRun: what landed leaves the home bag, stuck copies included and still stuck', async () => {
        const store = runStore();
        store.setBagCap(2);
        const removed: [string, number, unknown][] = [];
        await carryBagIntoRun(
            {
                getBag: async () => [
                    { itemId: 'oran_berry', qty: 120, stickyQty: 21 },
                    { itemId: 'power_band', qty: 1, stickyQty: 0 },
                ],
                removeFromBag: async (itemId, qty, opts) => { removed.push([itemId, qty, opts]); return true; },
            },
            store,
            true,
        );
        // Two slots: the stuck 21 and the clean 99. The band did not fit and stays home.
        expect(store.inventory()).toEqual([
            { itemKey: 'oran_berry', count: 21, sticky: true },
            { itemKey: 'oran_berry', count: 99 },
        ]);
        expect(removed).toEqual([['oran_berry', 120, { includeSticky: true }]]);
    });
});

// ─── Rank caps and storage (rank.config.ts, storage-pools.ts, doc 57) ───

describe('rank caps and the storage limits', () => {
    it('doc 04 table and wiki "The bag": the bag runs 28 slots at Normal to 56 at Guildmaster', () => {
        expect(RANK_TIERS.map(tier => tier.bagSlots)).toEqual([28, 32, 36, 40, 42, 44, 46, 48, 52, 56]);
    });

    it('doc 57 §2: Kangaskhan runs 200 spaces at Normal to 1,000 at Guildmaster, counted as the bag counts (2026-12-27)', () => {
        expect(RANK_TIERS.map(tier => tier.storageCap)).toEqual([200, 250, 300, 350, 400, 500, 600, 700, 850, 1000]);
    });

    it('doc 57 §2: home storage is [500, 500, 1000, 2000, 2000] stacks, and no home reads the campsite', () => {
        expect(BALANCE.homeStorageStacksByTier).toEqual([500, 500, 1000, 2000, 2000]);
        expect(homeStorageCap(undefined)).toBe(500);
        expect(homeStorageCap(-1)).toBe(500);
    });

    it('doc 57 §1: every limit costs a stack of up to 99 as one and each copy of an item that does not stack as one', () => {
        expect(storageCost('gravelerock', 22)).toBe(1);
        expect(storageCost('gravelerock', 100)).toBe(2);
        expect(storageCost('oran_berry', 22)).toBe(1);
        expect(storageCost('power_band', 3)).toBe(3);
        // A vitamin stacks in storage alone (owner 2026-12-27)
        expect(storageCost('iron', 3)).toBe(1);
        expect(storageCost('wood', 100)).toBe(2);
    });

    it('doc 57 §1, §7: deposit boxes count toward Kangaskhan, furniture and tools toward home, materials toward their shelf', () => {
        expect(storagePoolFor('box_nifty')).toBe('kangaskhan');
        expect(storagePoolFor('needle')).toBe('home');
        expect(storagePoolFor('wood')).toBe('materials');
        expect(storagePoolFor('power_band')).toBe('kangaskhan');
    });

    it('doc 57 §4 (STALE TEXT, fixed): the storage dialog has no copy of BASE_CATEGORIES left, its "Base & garden" view is the home limits\' rows', () => {
        for (const id of Object.keys(ITEM_REGISTRY)) {
            expect(matchesStorageKind(id, 'base'), id).toBe(['home', 'materials'].includes(storagePoolFor(id)));
        }
    });

    it('doc 57 §5 / storage-pools.ts balanceStorage: every row keeps qty + lockedQty, and a second run changes nothing', () => {
        const rows = [
            { itemId: 'power_band', qty: 70, lockedQty: 0 },
            { itemId: 'tm_dig', qty: 10, lockedQty: 5 },
        ];
        const once = balanceStorage(rows, { kangaskhan: 64, home: 500, materials: 500, exclusive: 500 });
        expect(once.map(r => r.qty + r.lockedQty)).toEqual([70, 15]);
        expect(once.reduce((n, r) => n + r.qty, 0)).toBe(64);
        expect(balanceStorage(once, { kangaskhan: 64, home: 500, materials: 500, exclusive: 500 })).toEqual(once);
    });

    it('doc 30 §1.4 "undepositable" / storage-pools.ts planPoolDeposit: stuck copies never leave the bag', () => {
        const plan = planPoolDeposit([{ itemId: 'oran_berry', qty: 5, stickyQty: 2 }], [], { kangaskhan: 64, home: 500, materials: 500, exclusive: 500 });
        expect(plan.moves).toEqual([{ itemId: 'oran_berry', qty: 3 }]);
        expect(plan.sticky).toBe(2);
    });
});

// ─── The town bag (save.service.ts) ───

describe('the town bag', () => {
    // The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
    useBagLimits(false);

    it('save.service.ts addToBag: enforceCap refuses past the rank slots, a reward grant goes over them', async () => {
        const { save } = await saveHarness();
        expect(await save.getBagCap()).toBe(RANK_TIERS[0].bagSlots);
        const tms = Object.values(ITEM_REGISTRY).filter(item => item.category === 'tm' && !item.stackable);
        const full = tms.slice(0, RANK_TIERS[0].bagSlots);
        expect(full).toHaveLength(RANK_TIERS[0].bagSlots);
        for (const tm of full) await save.addToBag(tm.id, 1);
        expect(await save.addToBag('power_band', 1, { enforceCap: true })).toBe(false);
        expect(await save.addToBag('power_band', 1)).toBe(true);
        expect((await save.getBag()).find(row => row.itemId === 'power_band')?.qty).toBe(1);
    });

    it('save.service.ts removeFromBag / doc 30 §1.4 "unsellable": stuck copies are not spendable', async () => {
        const { save } = await saveHarness();
        await save.addToBag('oran_berry', 3);
        await save.markBagSticky('oran_berry', 3);
        expect(await save.removeFromBag('oran_berry', 1)).toBe(false);
        // The one caller that MOVES the bag (into a run) takes stuck copies too
        expect(await save.removeFromBag('oran_berry', 1, { includeSticky: true })).toBe(true);
        expect(await save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 2, stickyQty: 2 }]);
    });
});

// ─── Held items: give, take, and the two bonus writers ───

/** A Give/Take driven through the real run loop (`take-held-item.spec.ts`). */
function heldFixture(actions: EntityAction[], allyHeld: string | null, bagCap: number) {
    const store = runStore();
    store.setBagCap(bagCap);
    const player = {
        id: 'player', speciesName: 'Charmander', pokemonId: '0004',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Charmander', 10), moves: ['Scratch'],
        isPlayer: true, isAlly: false, heldItem: null as string | null, heldItemSticky: false,
        statuses: [], setConfusionRedirect: vi.fn(), executeAction: () => Promise.resolve(),
        tickIdleWait: () => false, lockInput: vi.fn(),
        waitForAction: (): Promise<EntityAction> => {
            const next = actions.shift();
            if (!next) {
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            }
            return Promise.resolve(next);
        },
    };
    const ally = {
        id: 'ally-1', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 5, y: 5 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: ['Thunder Shock'],
        isPlayer: false, isAlly: true, heldItem: allyHeld, heldItemSticky: false,
        statuses: [], waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(), destroy: () => undefined,
    };
    const grid = new EntityGrid();
    grid.add(ally as unknown as DungeonEntity);
    const engine: TurnEngine = new TurnEngine(
        store, grid, { getTileAt: () => null } as never, player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, store, ally };
}

describe('held items', () => {
    it('turn-engine.ts giveHeldItem "net slot change is zero" holds for a non-stackable given from a full bag', async () => {
        const { engine, store, ally } = heldFixture(
            [{ type: 'giveItem', itemKey: 'special_band', targetId: 'ally-1' } as EntityAction],
            'power_band',
            1,
        );
        store.resumeRunState(1, 100, [{ itemKey: 'special_band', count: 1 }]);
        const atk = ally.stats.atk;
        await engine.run();
        expect(ally.heldItem).toBe('special_band');
        expect(store.inventory()).toEqual([{ itemKey: 'power_band', count: 1 }]);
        // The swap's delta: the band's +10 Attack came off with it
        expect(ally.stats.atk).toBe(atk - 10);
    });

    it('turn-engine.ts giveHeldItem (FIXED 2026-12-19): giving one of a stack in a full bag is refused, and nothing is lost', async () => {
        // One Oran Berry of five frees no slot, so the returned Power Band
        // would have nowhere to go. It used to be destroyed (Discord,
        // 2026-12-13); the give is now refused before anything moves
        // (`DungeonTurnStore.hasRoomForSwap`), the way Take refuses.
        const { engine, store, ally } = heldFixture(
            [{ type: 'giveItem', itemKey: 'oran_berry', targetId: 'ally-1' } as EntityAction],
            'power_band',
            2,
        );
        store.resumeRunState(1, 100, [
            { itemKey: 'oran_berry', count: 5 },
            { itemKey: 'apple_red', count: 1 },
        ]);
        const atk = ally.stats.atk;
        await engine.run();
        expect(ally.heldItem).toBe('power_band');
        expect(ally.stats.atk).toBe(atk);
        expect(store.inventory()).toEqual([
            { itemKey: 'oran_berry', count: 5 },
            { itemKey: 'apple_red', count: 1 },
        ]);
        expect(store.messages().map(line => line.key)).toContain('dungeon.log.item.give-bag-full');
    });

    it('turn-engine.ts takeHeldItem: refused before anything moves when the bag has no room', async () => {
        const { engine, store, ally } = heldFixture([{ type: 'takeItem', targetId: 'ally-1' } as EntityAction], 'power_band', 1);
        store.resumeRunState(1, 100, [{ itemKey: 'apple_red', count: 1 }]);
        const atk = ally.stats.atk;
        await engine.run();
        expect(ally.heldItem).toBe('power_band');
        expect(ally.stats.atk).toBe(atk);
        expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
    });

    /** A stand-in scene that can run the real `spawnAllyEntity` and `captureCarryOver`. */
    function allyScene() {
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        return Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: new EntityGrid(),
            allyCarry: new Map(),
            allyRoster: new Map(),
            pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
            session: { isActive: () => false },
            playerAdapter: { stats: createEntityStats('Charmander', 10), moves: ['Scratch'] },
            turnEngine: undefined,
        }) as unknown as { entityGrid: EntityGrid; allyCarry: Map<string, unknown> };
    }

    const bandAlly = {
        id: 'ally-1', species: 'Pikachu', dexNo: 25, level: 20, xp: 0,
        moves: ['Thunder Shock'], heldItem: 'power_band', partySlot: 1,
    } as unknown as PmdRosterEntry;

    it('dungeon.scene.ts applyHeldBonuses: a fresh entry adds the held band once', async () => {
        const scene = allyScene();
        await sceneMethod('spawnAllyEntity').call(scene, bandAlly, { x: 1, y: 1 });
        const base = createRosterStats(bandAlly).atk;
        expect(scene.entityGrid.getAllAllies()[0].stats.atk).toBe(base + 10);
    });

    it('dungeon.scene.ts applyHeldBonuses vs carried stats (FIXED 2026-12-04): an ally counts its band once across floor rebuilds and leader switches', async () => {
        // The leader's carried stats REPLACE the freshly bonused ones, so it
        // counts once. An ally's carried stats already hold the bonus, and
        // `applyHeldBonuses` used to add it on top: +10 more per floor and
        // per leader switch (which rebuilds the old leader as an ally the
        // same way). A carried ally now takes its stats as they were.
        const scene = allyScene();
        await sceneMethod('spawnAllyEntity').call(scene, bandAlly, { x: 1, y: 1 });
        const base = createRosterStats(bandAlly).atk;
        // Two rebuilds: the stairs, then the stairs again (a switch is the
        // same spawn with a board carry, `same-floor-rebuild.spec.ts`)
        for (let rebuild = 0; rebuild < 2; rebuild++) {
            sceneMethod('captureCarryOver').call(scene);
            expect(scene.allyCarry.has('ally-1')).toBe(true);
            scene.entityGrid = new EntityGrid();
            await sceneMethod('spawnAllyEntity').call(scene, bandAlly, { x: 1, y: 1 });
            expect(scene.entityGrid.getAllAllies()[0].stats.atk).toBe(base + 10);
        }
    });
});

// ─── Collapse ───

describe('collapse', () => {
    it('expedition-settlement.ts applyCollapseItemLoss: half of each row, rounded down, stickiness kept', () => {
        expect(BALANCE.collapseItemLossPct).toBe(0.5);
        const { inventory, lostQty } = applyCollapseItemLoss([
            { itemId: 'oran_berry', qty: 7, stickyQty: 4 },
            { itemId: 'reviver_seed', qty: 1, stickyQty: 0 },
        ]);
        expect(inventory).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 2 }]);
        expect(lostQty).toBe(5);
    });

    it('doc 30 §1.3.4 (STALE TEXT, fixed): a faint puts a deposit box through the same cut as the bag, so a lone box is lost and two keep one', () => {
        expect(applyCollapseItemLoss([{ itemId: 'box_nifty', qty: 1, stickyQty: 0 }]).inventory).toEqual([]);
        expect(applyCollapseItemLoss([{ itemId: 'box_nifty', qty: 2, stickyQty: 0 }]).inventory).toEqual([
            { itemId: 'box_nifty', qty: 1, stickyQty: 0 },
        ]);
    });

    it('dungeon.scene.ts returnToHub: the live collapse folds stacks into rows first, so 99 + 1 Oran Berries keep 50', () => {
        const rows = collapseStacks([{ itemKey: 'oran_berry', count: 99 }, { itemKey: 'oran_berry', count: 1 }]);
        expect(applyCollapseItemLoss(rows).inventory).toEqual([{ itemId: 'oran_berry', qty: 50, stickyQty: 0 }]);
    });

    it('applyCollapsePenalty comment and BALANCE.collapseItemLossPct doc (STALE TEXT): item loss is already wired, it does not "land with the doc 06 bag"', async () => {
        // The penalty itself is the money; the item cut is the call right
        // after it in returnToHub, pinned above.
        const mutateProfile = vi.fn((fn: (p: { money: number }) => { result: number }) => fn({ money: 300 }).result);
        const lost = await sceneMethod('applyCollapsePenalty').call(
            Object.assign(Object.create(DungeonScene.prototype), { saveService: { mutateProfile } }),
        );
        expect(lost).toBe(Math.floor(300 * BALANCE.collapseMoneyLossPct));
        expect(applyCollapseItemLoss([{ itemId: 'oran_berry', qty: 4, stickyQty: 0 }]).lostQty).toBe(2);
    });

    it('save.service.ts settleFrozenCollapse (FIXED 2026-12-26): halves each ITEM, not each stack, so 99 + 1 Oran Berries keep 50 (DEFECT, ticketed): stuck copies land in storage unstuck', async () => {
        const { db, save } = await saveHarness();
        await db.saveRunState({
            dungeonId: 'tiny-woods', runSeed: 7, floorNumber: 2, belly: 50, status: 'awaiting-rescue',
            inventory: [
                { itemKey: 'oran_berry', count: 99 },
                { itemKey: 'oran_berry', count: 1 },
                // A frozen row never carries this today (see the freeze
                // tests below); written here to show the settle drops it too.
                { itemKey: 'reviver_seed', count: 2, sticky: true },
            ],
            rescueRewardItem: 'joy_seed',
        });
        const frozen = (await db.getRunState())!;
        expect(await save.settleFrozenCollapse(frozen, () => true)).toBe(true);
        const storage = Object.fromEntries((await save.getStorage()).map(r => [r.itemId, r.qty + r.lockedQty]));
        // As a live collapse keeps them; it would send the stuck seed home to the bag, still stuck.
        expect(storage).toEqual({ oran_berry: 50, reviver_seed: 1, joy_seed: 1 });
        expect(await save.getBag()).toEqual([]);
    });
});

// ─── SOS freeze, quicksave and resume ───

describe('SOS freeze and quicksave', () => {
    const stuckBag = [
        { itemKey: 'reviver_seed', count: 1, sticky: true },
        { itemKey: 'oran_berry', count: 3 },
    ];

    function freezeScene(opts: { signedIn: boolean; posted?: unknown }) {
        const store = runStore();
        store.resumeRunState(2, 80, stuckBag.map(s => ({ ...s })), 0, 250);
        const saveRunState = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => opts.signedIn, accountVersion: 1 },
            dungeonTurnStore: store,
            nameText: (key: string) => key,
            // The signed-in SOS prompt answers Post SOS (to anyone); every
            // other dialog (the code) closes unanswered.
            dialogService: {
                confirm: async () => true,
                open: vi.fn((component: unknown) => ({
                    closed: of(component === SosPostDialogComponent ? { friendsOnly: false } : undefined),
                })),
            },
            run: {
                runSeed: () => 123, restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined, cafeMealOn: () => null,
                isTutorial: () => false, dungeon: () => DUNGEON_REGISTRY[0], isPit: () => false,
                raidWeekKey: () => null,
            },
            rescue: { post: vi.fn().mockResolvedValue(opts.posted ?? { kind: 'posted', job: { id: 42 } }) },
            db: { saveRunState },
            rescueOffers: { options: vi.fn().mockResolvedValue([]) },
            saveService: { getProfile: async () => ({ teamName: 'Team' }), holdSosWallets: async () => {} },
            crashReports: { reportRejection: () => () => undefined },
            rescueCodes: { sosCodeFor: () => 'SOSCODE' },
            trans: { instant: (key: string) => key },
            dungeonState: { getLootedTiles: () => ['4,7'], getTrapUses: () => ({ '2,2': 1 }) },
            turnEngine: { getTurnsOnFloor: () => 12 },
            snapshotPartyVitals: () => [],
        });
        return { scene, saveRunState };
    }

    it('dungeon.scene.ts quicksaveRun: the park keeps each stack\'s sticky flag, the looted tiles, the trap uses and the run money', async () => {
        const { scene, saveRunState } = freezeScene({ signedIn: true });
        await sceneMethod('quicksaveRun').call(scene);
        expect(saveRunState).toHaveBeenCalledWith(expect.objectContaining({
            status: 'active',
            inventory: [
                { itemKey: 'reviver_seed', count: 1, sticky: true },
                { itemKey: 'oran_berry', count: 3, sticky: false },
            ],
            lootedTiles: ['4,7'],
            trapUses: { '2,2': 1 },
            money: 250,
        }));
    });

    it.each([
        ['board post (maybePostRescue)', { signedIn: true }],
        ['code (freezeWithRescueCode)', { signedIn: false }],
    ] as const)('doc 30 §1.4 "survives a collapse" (DEFECT, ticketed): an SOS freeze by %s drops the sticky flag', async (_label, opts) => {
        const { scene, saveRunState } = freezeScene(opts);
        expect(await sceneMethod('maybePostRescue').call(scene, DUNGEON_REGISTRY[0])).toBe(true);
        const written = saveRunState.mock.calls[0][0] as { inventory: unknown[]; status: string };
        expect(written.status).toBe('awaiting-rescue');
        expect(written.inventory).toEqual([
            { itemKey: 'reviver_seed', count: 1 },
            { itemKey: 'oran_berry', count: 3 },
        ]);
    });

    it.each([
        ['board post (maybePostRescue)', { signedIn: true }],
        ['code (freezeWithRescueCode)', { signedIn: false }],
    ] as const)('parked-resume.ts "no respawn on resume" and returnToHub "frozen runs keep it in the quicksave" (FIXED 2026-12-23): an SOS freeze by %s writes the looted tiles, trap uses and run money, and the resume hands them back', async (_label, opts) => {
        const { scene, saveRunState } = freezeScene(opts);
        await sceneMethod('maybePostRescue').call(scene, DUNGEON_REGISTRY[0]);
        const kept = { lootedTiles: ['4,7'], trapUses: { '2,2': 1 }, money: 250 };
        const written = saveRunState.mock.calls[0][0] as PmdRunState;
        expect(written).toMatchObject({ ...kept, status: 'awaiting-rescue' });
        expect(parkedRunResume(written, 2)).toMatchObject(kept);
    });

    it('expedition-settlement: a frozen run given up or expired loses its Poké with the collapse, once, and never pays it out', async () => {
        const { db, save } = await saveHarness();
        await db.saveRunState({
            dungeonId: 'tiny-woods', runSeed: 7, floorNumber: 2, belly: 50, status: 'awaiting-rescue', inventory: [], money: 250,
        });
        const frozen = (await db.getRunState())!;
        expect(frozen.money).toBe(250);
        expect(await save.settleFrozenCollapse(frozen, () => true)).toBe(true);
        // The wallet's own cut, and nothing of the run's 250.
        const after = 100 - Math.floor(100 * BALANCE.collapseMoneyLossPct);
        expect((await save.getProfile()).money).toBe(after);
        expect(await db.getRunState()).toBeNull();

        // Settled again (the board and the hub can both ask): nothing more.
        await save.earnMoney(80);
        expect(await save.settleFrozenCollapse(frozen, () => true)).toBe(false);
        expect((await save.getProfile()).money).toBe(after + 80);
    });
});

// ─── A shared floor's item ledger ───

describe('the shared floor item ledger', () => {
    it('floor-item-ledger.spec.ts header "the first player to claim a floor item gets it": a second claimant is refused and the item is not duplicated', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, 'aaa-host');
        state = upsertPeer(state, 'aaa-host', { x: 5, y: 5 }, 0);
        state = upsertPeer(state, 'bbb-peer', { x: 6, y: 5 }, 0);
        const at = { x: 4, y: 7 };
        const apply = (events: FloorEvent[]) => { for (const event of events) state = applyEvent(state, event); };
        apply(host.validate(state, 'bbb-peer', { kind: 'claimItem', at, itemKey: 'oran_berry' }));
        const late = host.validate(state, 'aaa-host', { kind: 'claimItem', at, itemKey: 'oran_berry' });
        expect(late.map(e => e.body)).toEqual([expect.objectContaining({ kind: 'itemClaimRejected', peerId: 'aaa-host' })]);
        apply(late);
        expect(floorItemAt(state, at)?.by).toBe('bbb-peer');
    });
});
