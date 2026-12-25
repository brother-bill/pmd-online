import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { unstickReturnedRows } from './expedition-settlement';
import { DungeonRunService } from '../services/dungeon-run.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * Leaving a dungeon frees every stuck item (owner, 2026-12-04; doc 30 §1.4).
 *
 * A Sticky Trap's glue is a dungeon hazard. It used to follow the team home
 * and wait for a Cleanse Orb, and a Discord request asked for a town
 * "Cleanser" NPC to undo it. The owner's answer: there is no town cleanser,
 * because nothing reaches town stuck. Every way out (a clear, an escape, a
 * collapse, a Rest) frees the bag and the team's held items. A frozen SOS
 * run is the one exception: its bag never left the dungeon.
 *
 * Driven over the scene's REAL `RETURN_TO_HUB` and `SUSPEND_RUN` handlers,
 * the real save service, run store and run service, as `loot-return.spec.ts`
 * does; only the dialog, the scene change and the run-state store are doubles.
 */
describe('sticky items come unstuck on the way out of a dungeon', () => {
    const dungeon = DUNGEON_REGISTRY[0];
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(async () => {
        const db = fakeDatabaseService({
            bag: [{ itemId: 'oran_berry', qty: 4, stickyQty: 0 }, { itemId: 'apple_red', qty: 2 }],
            roster: [
                {
                    id: 'leader-1', species: 'Pikachu', dexNo: 25, level: 10, xp: 0, moves: ['Tackle'],
                    heldItem: 'power_band', heldItemSticky: true, partySlot: 0, isBossRecruit: false,
                    recruitedAt: '2026-12-04T00:00:00.000Z',
                },
                {
                    id: 'boxed-1', species: 'Eevee', dexNo: 133, level: 10, xp: 0, moves: ['Tackle'],
                    heldItem: 'oran_berry', heldItemSticky: true, partySlot: -1, isBossRecruit: false,
                    recruitedAt: '2026-12-04T00:00:00.000Z',
                },
            ],
        });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        run.startRun(dungeon, 4321);
        // Carry the bag in, then a Sticky Trap glues the Oran pile shut.
        await carryBagIntoRun(save, store, run.isActive());
        const slot = store.inventory().findIndex(i => i.itemKey === 'oran_berry');
        store.makeInventorySlotSticky(slot);
        expect(store.inventory().some(i => i.sticky)).toBe(true);
    });

    function sceneDouble(extra: Record<string, unknown> = {}) {
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const handlers = new Map<string, () => Promise<void>>();
        const scene = {
            run,
            dungeonTurnStore: store,
            saveService: save,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => () => undefined },
            collectPartySummary: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            db: { clearRunState: vi.fn() },
            syncService: { pushSnapshot: async () => {}, pushSuspendedRun: async () => true },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            dialogService: { open },
            changeScene: vi.fn(),
            applyCollapsePenalty: async () => 0,
            ...extra,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        const results = () => (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
        return { handlers, results };
    }

    const stuckHeld = async () => (await save.getRoster()).filter(m => m.heldItemSticky === true).map(m => m.id);

    it('an escape brings the stuck pile home loose, and frees every held item in the save', async () => {
        store.setEndReason('escape');
        const { handlers } = sceneDouble();
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        expect(await save.getBag()).toEqual(expect.arrayContaining([
            { itemId: 'oran_berry', qty: 4, stickyQty: 0 },
            { itemId: 'apple_red', qty: 2, stickyQty: 0 },
        ]));
        // The leader went in; the boxed Eevee is a stuck row from before the
        // rule. Neither comes out of the settlement stuck.
        expect(await stuckHeld()).toEqual([]);
        expect(await save.removeFromBag('oran_berry', 4)).toBe(true);
    });

    it('a collapse banks the surviving haul, stuck share included, and leaves nothing stuck in the bag', async () => {
        store.setEndReason('defeat');
        const { handlers, results } = sceneDouble({ maybePostRescue: async () => false });
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        expect(results().outcome).toBe('collapse');
        // Before the rule the stuck Oran copies came home to the bag, still
        // stuck. Freed, they go to Kangaskhan with the rest of the haul.
        expect((await save.getBag()).filter(row => row.stickyQty > 0)).toEqual([]);
        const stored = (await save.getStorage()).find(row => row.itemId === 'oran_berry');
        expect(stored?.qty).toBe(results().lootBanked.find(row => row.itemId === 'oran_berry')?.qty);
        expect(results().lootBanked.every(row => !('stickyQty' in row) || row.stickyQty === 0)).toBe(true);
        expect(await stuckHeld()).toEqual([]);
    });

    it('an SOS freeze keeps the bag stuck inside the frozen run; only its own exit frees it', async () => {
        store.setEndReason('defeat');
        const { handlers, results } = sceneDouble({ maybePostRescue: async () => true });
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        expect(results().outcome).toBe('sos');
        // The run's bag is still in the dungeon, glue and all.
        expect(store.inventory().some(i => i.itemKey === 'oran_berry' && i.sticky)).toBe(true);
        // Nothing came home to the bag, so nothing there is stuck either.
        expect((await save.getBag()).filter(row => row.stickyQty > 0)).toEqual([]);
    });

    it('a Rest parks the run with the bag already freed, and frees the team', async () => {
        let parked: { sticky?: boolean }[] = [];
        const { handlers } = sceneDouble({
            quicksaveRun: async () => { parked = store.inventory().map(i => ({ ...i })); },
        });
        await handlers.get(AppEvents.SUSPEND_RUN)!();
        expect(parked.length).toBeGreaterThan(0);
        expect(parked.some(i => i.sticky)).toBe(false);
        expect(await stuckHeld()).toEqual([]);
    });

    it('unstickReturnedRows frees every row and keeps the quantities', () => {
        expect(unstickReturnedRows([
            { itemId: 'oran_berry', qty: 5, stickyQty: 2 },
            { itemId: 'apple_red', qty: 1, stickyQty: 0 },
        ])).toEqual([
            { itemId: 'oran_berry', qty: 5, stickyQty: 0 },
            { itemId: 'apple_red', qty: 1, stickyQty: 0 },
        ]);
    });
});
