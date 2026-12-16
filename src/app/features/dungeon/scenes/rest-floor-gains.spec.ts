import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { DungeonRunService } from '../services/dungeon-run.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { carriedItemCounts } from '../lib/floor-gains';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';

/**
 * Save & leave keeps nothing gained on the floor it leaves from (owner
 * ruling 2026-12-09/10, Discord sync, epic #84): the resume rerolls the
 * floor's items and Kecleon's wares, so a parked pickup or purchase could be
 * farmed. Driven over the scene's REAL `SUSPEND_RUN` handler, the real save
 * service, run store and run service, as `sticky-exit-cleanse.spec.ts` does.
 */
describe('Save & leave leaves this floor\'s gains behind', () => {
    const dungeon = DUNGEON_REGISTRY[0];
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;
    let leader: { id: string; heldItem: string | null; heldItemSticky?: boolean };
    let ally: { id: string; heldItem: string | null; heldItemSticky?: boolean };

    beforeEach(async () => {
        const db = fakeDatabaseService({
            bag: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }],
            roster: [
                {
                    id: 'leader-1', species: 'Pikachu', dexNo: 25, level: 10, xp: 0, moves: ['Tackle'],
                    heldItem: 'power_band', partySlot: 0, isBossRecruit: false,
                    recruitedAt: '2026-12-10T00:00:00.000Z',
                },
                {
                    id: 'ally-1', species: 'Eevee', dexNo: 133, level: 10, xp: 0, moves: ['Tackle'],
                    heldItem: null, partySlot: 1, isBossRecruit: false,
                    recruitedAt: '2026-12-10T00:00:00.000Z',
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
        await carryBagIntoRun(save, store, run.isActive());
        leader = { id: 'leader-1', heldItem: 'power_band' };
        ally = { id: 'ally-1', heldItem: null };
    });

    const holders = () => [leader, ally].map(body => ({ rosterId: body.id, heldItem: body.heldItem }));

    function sceneDouble() {
        const handlers = new Map<string, () => Promise<void>>();
        let parked: { itemKey: string; count: number }[] | null = null;
        let parkedTheft: { value: number; hostile: boolean } | null = null;
        const scene = {
            run,
            dungeonTurnStore: store,
            saveService: save,
            dungeonState: {},
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => () => undefined },
            syncService: { pushSuspendedRun: async () => true },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            changeScene: vi.fn(),
            leaderEntry: { id: 'leader-1', heldItem: 'power_band', heldItemSticky: false },
            playerAdapter: leader,
            entityGrid: { getAllAllies: () => [ally] },
            allyRoster: new Map([['ally-1', {}]]),
            quicksaveRun: async () => {
                parked = store.inventory().map(i => ({ itemKey: i.itemKey, count: i.count }));
                parkedTheft = { value: store.shopTheftValue(), hostile: store.shopHostile() };
            },
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        // The floor's arrival, as the scene marks it once the floor is built
        store.markFloorArrival(carriedItemCounts(store.inventory(), holders()));
        return {
            scene: scene as unknown as { leaderEntry: { heldItem: string | null } },
            parked: () => parked,
            parkedTheft: () => parkedTheft,
            rest: () => handlers.get(AppEvents.SUSPEND_RUN)!(),
        };
    }

    const heldOf = async (id: string) => (await save.getRoster()).find(m => m.id === id)?.heldItem ?? null;

    it('parks the bag the team arrived with, less what it used', async () => {
        const view = sceneDouble();
        // Both Orans eaten, one picked up, a Blast Seed bought: the find
        // stands in for an eaten one and comes out, so nothing eaten returns
        store.restoreInventory([]);
        store.addToInventory('oran_berry', 1);
        store.addToInventory('blast_seed', 1);
        await view.rest();
        expect(view.parked()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
    });

    it('an item eaten and another of its kind found is no gain: the bag parks as it arrived', async () => {
        const view = sceneDouble();
        store.restoreInventory([{ itemKey: 'oran_berry', count: 1 }]);
        store.addToInventory('oran_berry', 1);
        await view.rest();
        expect(view.parked()).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
    });

    it('a found item handed to a partner to hold leaves the slot, on the body and in the save', async () => {
        const view = sceneDouble();
        ally.heldItem = 'special_band';
        await save.updateRosterEntry('ally-1', { heldItem: 'special_band' });
        await view.rest();
        expect(view.parked()).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
        expect(ally.heldItem).toBeNull();
        expect(await heldOf('ally-1')).toBeNull();
        // What the leader came in holding stays held
        expect(leader.heldItem).toBe('power_band');
        expect(await heldOf('leader-1')).toBe('power_band');
    });

    it('a swap on the leader keeps the old item and drops the found one', async () => {
        const view = sceneDouble();
        leader.heldItem = 'defense_scarf';
        store.addToInventory('power_band', 1);
        await save.updateRosterEntry('leader-1', { heldItem: 'defense_scarf' });
        await view.rest();
        expect(view.parked()).toEqual([
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'power_band', count: 1 },
        ]);
        expect(leader.heldItem).toBeNull();
        expect(view.scene.leaderEntry.heldItem).toBeNull();
        expect(await heldOf('leader-1')).toBeNull();
    });

    it('a floor the stairs already finished is kept: the next arrival is a new baseline', async () => {
        const view = sceneDouble();
        store.addToInventory('blast_seed', 1);
        // Down the stairs: the new floor counts what the team carries now
        store.markFloorArrival(carriedItemCounts(store.inventory(), holders()));
        await view.rest();
        expect(view.parked()).toEqual([
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'blast_seed', count: 1 },
        ]);
    });

    it('a ware stolen off a hostile shelf stays behind, and the theft is parked with the run', async () => {
        const view = sceneDouble();
        store.setShopHostile(true);
        store.addToInventory('reviver_seed', 1);
        store.bookStolenWare(800);
        await view.rest();
        expect(view.parked()).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
        // Leaving the goods behind does not undo the theft: the rank
        // penalty and the angry brothers come back with the run
        expect(view.parkedTheft()).toEqual({ value: 800, hostile: true });
    });
});
