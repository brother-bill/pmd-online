import { TestBed } from '@angular/core/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Scene modules read Phaser's UMD camera constants at import time.
vi.hoisted(async () => {
    const { phaserModuleMock } = await import('../../../../testing/phaser.mock');
    vi.stubGlobal('Phaser', phaserModuleMock()['default']);
});
afterAll(() => vi.unstubAllGlobals());

import { DungeonScene } from './dungeon.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { resumeFrozenRaid } from '../hub-world/frozen-raid';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import type { PmdRunState } from '../../services/database/database.service';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

describe('shop hostility across save/resume', () => {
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
            dungeonState: { getLootedTiles: () => [] },
            snapshotPartyVitals: () => [],
            auth: { isSignedIn: () => true },
            dialogService: { confirm: async () => true },
            pickRescueReward: async () => null,
            saveService: { getProfile: async () => ({ teamName: 'Rescuers' }) },
            rescue: { post: async () => ({ id: 1 }) },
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
        const state = await save(true);
        const hub = {
            run,
            session: { isActive: () => false },
            changeScene: vi.fn(),
        } as unknown as HubWorldScene;
        if (mode === 'story') {
            await HubWorldScene.prototype['launchFrozenRun'].call(hub, dungeon, state);
        } else if (mode === 'pit') {
            HubWorldScene.prototype['launchFrozenPit'].call(hub, state);
        } else {
            expect(await resumeFrozenRaid(run, {
                weekKey: '2026-W38',
                raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: dungeon.id },
                source: 'local',
            }, state, vi.fn())).toBe('resumed');
        }
        const resume = run.consumeResume()!;
        expect(resume.shopHostile).toBe(true);
        store.startDungeon();
        store.resumeRunState(resume.floor, resume.belly, resume.inventory,
            resume.turnCount, resume.money, resume.shopHostile);
        expect(store.shopHostile()).toBe(true);
        // Hostility belongs to this floor, not the next shop or expedition.
        store.resetForNewFloor();
        expect(store.shopHostile()).toBe(false);
        store.setShopHostile(true);
        store.startDungeon();
        expect(store.shopHostile()).toBe(false);
    });

    it.each([undefined, false])('resumes legacy/calm saves (%s) without inherited hostility', hostile => {
        store.setShopHostile(true);
        store.resumeRunState(2, 80, [], 10, 0, hostile);
        expect(store.shopHostile()).toBe(false);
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
