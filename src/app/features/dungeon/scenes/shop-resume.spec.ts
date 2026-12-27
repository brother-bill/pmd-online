import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { HubWorldScene } from '../../town/scenes/hub-world/hub-world.scene';
import { resumeFrozenRaid } from '../../town/scenes/hub-world/frozen-raid';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

describe('shop state across save/resume', () => {
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;
    const dungeon = DUNGEON_REGISTRY[0];

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        run.startRun(dungeon, 1234);
    });

    async function save(hostile: boolean, rescue = false): Promise<PmdRunState> {
        store.setShopHostile(hostile);
        const saveRunState = vi.fn(async (_state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {});
        const scene = {
            run,
            dungeonTurnStore: store,
            db: { saveRunState },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            snapshotPartyVitals: () => [],
            auth: { isSignedIn: () => true },
            nameText: (key: string) => key,
            // The signed-in SOS prompt: Post SOS, to anyone.
            dialogService: { open: () => ({ closed: of({ friendsOnly: false }) }) },
            trans: { instant: (key: string) => key },
            pickRescueOffer: async () => null,
            saveService: { getProfile: async () => ({ teamName: 'Rescuers' }), holdSosWallets: async () => {} },
            freezeForRescue: DungeonScene.prototype['freezeForRescue'],
            crashReports: { reportRejection: () => () => undefined },
            rescue: { post: async () => ({ kind: 'posted', job: { id: 1 } }) },
            // No code beside the post: the snapshot is the subject here, and
            // the code dialog is `rescue-posting.spec.ts`'s.
            rescueCodes: { sosCodeFor: () => null },
        } as unknown as DungeonScene;
        if (rescue) {
            expect(await DungeonScene.prototype['maybePostRescue'].call(scene, dungeon)).toBe(true);
        } else {
            await DungeonScene.prototype['quicksaveRun'].call(scene);
        }
        expect(saveRunState).toHaveBeenCalledOnce();
        return {
            ...saveRunState.mock.calls[0][0],
            id: dungeon.id,
            updatedAt: '2026-09-17T00:00:00.000Z',
        };
    }

    it.each([true, false])('saves hostility=%s in quicksaves and SOS snapshots', async hostile => {
        expect((await save(hostile)).shopHostile).toBe(hostile);
        expect((await save(hostile, true)).shopHostile).toBe(hostile);
    });

    it.each(['story', 'pit', 'raid'] as const)('carries hostility through a %s resume', async mode => {
        store.holdForPurchase({ itemKey: 'apple', count: 1, price: 180, from: { x: 1, y: 1 } });
        store.commitShopTheft();
        const state = await save(true);
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            run,
            session: { isActive: () => false },
            packForRun: vi.fn(async () => undefined),
            settleFloorBoosts: vi.fn(async () => undefined),
            pitPartyReady: async () => true,
            // No story Keeper due here: the resume is not a story descent.
            storyDirector: { bossBeatAt: async () => null },
            signalCarriedRescues: vi.fn(),
            changeScene: vi.fn(),
        }) as unknown as HubWorldScene;
        if (mode === 'story') {
            await HubWorldScene.prototype['launchFrozenRun'].call(hub, dungeon, state);
        } else if (mode === 'pit') {
            await HubWorldScene.prototype['launchFrozenPit'].call(hub, state);
        } else {
            expect(await resumeFrozenRaid(run, {
                weekKey: '2026-W38',
                raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: dungeon.id },
                source: 'local',
            }, state, vi.fn())).toBe('resumed');
        }
        const resume = run.consumeResume()!;
        expect(resume.shopHostile).toBe(true);
        expect(resume.shopTheftValue).toBe(180);
        store.startDungeon();
        store.resumeRunState(resume.floor, resume.belly, resume.inventory,
            resume.turnCount, resume.money, resume.shopHostile, resume.shopTheftValue);
        expect(store.shopHostile()).toBe(true);
        expect(store.shopTheftValue()).toBe(180);
        // Hostility belongs to this floor, not the next shop or expedition.
        store.resetForNewFloor();
        expect(store.shopHostile()).toBe(false);
        expect(store.shopTheftValue()).toBe(180);
        store.setShopHostile(true);
        store.startDungeon();
        expect(store.shopTheftValue()).toBe(0);
        expect(store.shopHostile()).toBe(false);
    });

    it.each([undefined, false])('resumes legacy/calm saves (%s) without inherited hostility', hostile => {
        store.setShopHostile(true);
        store.resumeRunState(2, 80, [], 10, 0, hostile);
        expect(store.shopHostile()).toBe(false);
    });

    it.each([false, true])('preserves cumulative theft in a snapshot (SOS=%s)', async rescue => {
        store.holdForPurchase({ itemKey: 'apple', count: 1, price: 180, from: { x: 1, y: 1 } });
        store.commitShopTheft();
        store.resetForNewFloor();
        store.holdForPurchase({ itemKey: 'apple', count: 1, price: 120, from: { x: 2, y: 2 } });
        store.commitShopTheft();
        const state = await save(true, rescue);
        expect(state.shopTheftValue).toBe(300);
    });

    it('defaults legacy theft value to zero instead of inheriting another run', () => {
        store.holdForPurchase({ itemKey: 'apple', count: 1, price: 180, from: { x: 1, y: 1 } });
        store.commitShopTheft();
        store.resumeRunState(2, 80, [], 10, 0);
        expect(store.shopTheftValue()).toBe(0);
    });

    it.each([
        { outcome: 'escape' as const, frozen: false },
        { outcome: 'defeat' as const, frozen: false },
        { outcome: 'defeat' as const, frozen: true },
    ])('settles resumed theft on $outcome (SOS=$frozen)', async ({ outcome, frozen }) => {
        // Prior-floor theft survives the resume; held goods must be counted
        // before an SOS saves, and only a live exit charges rank points.
        store.resumeRunState(2, 80, [], 10, 0, false, 180);
        store.holdForPurchase({ itemKey: 'apple', count: 1, price: 120, from: { x: 2, y: 2 } });
        store.setEndReason(outcome);
        // The rank points go with the run's own mark (`SaveService.payFinishedRun`)
        const settleRunBag = vi.fn(async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 9 }));
        const maybePostRescue = vi.fn(async () => {
            expect(store.shopTheftValue()).toBe(300);
            expect(store.unpaidItems()).toEqual([]);
            if (frozen) expect((await save(true, true)).shopTheftValue).toBe(300);
            return frozen;
        });
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const handlers = new Map<string, () => Promise<void>>();
        const scene = {
            run,
            dungeonTurnStore: store,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => () => undefined },
            collectPartySummary: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            maybePostRescue,
            saveService: {
                getMissions: async () => [],
                settleRunBag,
                unstickAll: async () => 0,
            },
            db: { clearRunState: vi.fn() },
            syncService: { pushSnapshot: async () => {} },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            dialogService: { open },
            changeScene: vi.fn(),
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        if (outcome === 'escape') {
            expect(settleRunBag).toHaveBeenCalledExactlyOnceWith(
                expect.anything(), [], expect.objectContaining({ pay: { money: 0, stolenValue: 300 } }));
            expect(open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
                data: expect.objectContaining({ stolenValue: 300, rpLost: 9 }),
            }));
        } else {
            expect(maybePostRescue).toHaveBeenCalledOnce();
            if (frozen) expect(settleRunBag).not.toHaveBeenCalled();
            else expect(settleRunBag).toHaveBeenCalledExactlyOnceWith(
                expect.anything(), [], expect.objectContaining({ pay: { money: 0, stolenValue: 0 } }));
        }
    });

    it('reinstates retaliation even when the restored store is already hostile', async () => {
        store.resumeRunState(2, 80, [], 10, 0, true);
        const keeper = { isPassive: true };
        const spawnKecleonPosse = vi.fn(async () => {});
        const scene = {
            dungeonTurnStore: store,
            shopkeeper: keeper,
            shopHostilityApplied: false,
            musicService: { play: vi.fn() },
            session: { isActive: () => false },
            spawnKecleonPosse,
        } as unknown as DungeonScene;
        await DungeonScene.prototype['turnShopHostile'].call(scene);
        await DungeonScene.prototype['turnShopHostile'].call(scene);
        expect(keeper.isPassive).toBe(false);
        expect(spawnKecleonPosse).toHaveBeenCalledOnce();
    });
});
