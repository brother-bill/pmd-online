import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Scene modules read Phaser's UMD camera constants at import time.
vi.hoisted(async () => {
    const { phaserModuleMock } = await import('../../../../testing/phaser.mock');
    vi.stubGlobal('Phaser', phaserModuleMock()['default']);
});
afterAll(() => vi.unstubAllGlobals());

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { SaveService } from '../../services/save/save.service';
import { DatabaseService } from '../../services/database/database.service';
import { fakeDatabaseService } from '../../services/database/database.testing';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import type { ExpeditionResultsData } from '../../../shared/components/dialog/expedition-results-dialog/expedition-results-dialog.component';

/**
 * Walking out alive brings the bag home AS a bag (doc 06 / 2026-07-28).
 *
 * Entering a dungeon MOVES the home bag into the run so parked runs can't
 * duplicate stacks — which meant a successful exit that banked everything to
 * storage emptied the player's bag, supplies included. Only a collapse (or
 * an awaiting-rescue freeze) withholds the haul.
 *
 * The exit half runs the scene's REAL `RETURN_TO_HUB` settlement (captured
 * from `setupEventHandlers`, as `shop-resume.spec.ts` does) over the REAL
 * save service, run store and run service; only the save's storage, the
 * dialog and the scene change are doubles.
 *
 * The entry half is `carryBagIntoRun` — the function `initTurnSystem` calls
 * for a non-dojo run, pulled out of the scene so it can be driven here over
 * the same real save and run store.
 *
 * This replaced `e2e/tests/loot-return.spec.ts`.
 */
describe('expedition loot comes home to the bag', () => {
    const dungeon = DUNGEON_REGISTRY[0];
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        const db = fakeDatabaseService({
            bag: [
                { itemId: 'oran_berry', qty: 3 },
                { itemId: 'apple_red', qty: 2 },
            ],
        });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: db.service }],
        });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        run.startRun(dungeon, 1234);
    });

    /** `initTurnSystem`'s carry, for a live (non-dojo) run. */
    const carryIn = () => carryBagIntoRun(save, store, run.isActive());

    /** The scene's run-end settlement, for real, with the UI doubled. */
    async function exitRun() {
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const changeScene = vi.fn();
        const clearRunState = vi.fn();
        const handlers = new Map<string, () => Promise<void>>();
        const scene = {
            run,
            dungeonTurnStore: store,
            saveService: save,
            input: {},
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            collectPartySummary: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            db: { clearRunState },
            syncService: { pushSnapshot: async () => {} },
            cleanupTurnSystem: vi.fn(),
            dialogService: { open },
            changeScene,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1]
            .data;
        return { results, changeScene, clearRunState };
    }

    it('items carried in are back in the bag after a live exit', async () => {
        await carryIn();

        // The carry MOVES the bag into the run — nothing left at home
        expect(await save.getBag()).toHaveLength(0);
        expect(store.inventory().map(i => i.itemKey)).toEqual(
            expect.arrayContaining(['oran_berry', 'apple_red']),
        );

        // Walk out alive: an Escape Orb ends the run with endReason 'escape'
        // (the orb → reason step is `item-registry-effects.spec.ts`)
        store.setEndReason('escape');
        const { results, changeScene, clearRunState } = await exitRun();

        // The supplies are in the BAG, not swallowed by storage
        const byId = Object.fromEntries((await save.getBag()).map(e => [e.itemId, e.qty]));
        expect(byId['oran_berry']).toBe(3);
        expect(byId['apple_red']).toBe(2);
        expect(
            (await save.getStorage()).filter(
                s => s.itemId === 'oran_berry' || s.itemId === 'apple_red',
            ),
        ).toHaveLength(0);

        // The results screen reports it as brought home (its rendering of
        // that list is `expedition-results-dialog.component.spec.ts`)…
        expect(results.lootBanked).toEqual([
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'apple_red', qty: 2 },
        ]);
        expect(results.lootStored).toEqual([]);
        expect(results.lootOwed).toEqual([]);
        // …the parked run is dropped, and closing it goes back to town
        expect(clearRunState).toHaveBeenCalledWith(dungeon.id);
        expect(changeScene).toHaveBeenCalledOnce();
    });
});
