/**
 * A full clear moves Jirachi's Week (owner 2026-12-06, #5705).
 *
 * `DungeonScene.returnToHub`'s `endReason === 'clear'` branch is the only
 * place a full clear is known, so it is the one caller of
 * `StoryDirectorService.recordFullClear`. Each case runs the scene's REAL
 * settlement over a stand-in that holds only what it reads:
 * - a registry dungeon's clear and a raid's each record it once, awaited
 *   before the results open (the square entered next must see the stamp);
 * - a collapse and an escape record nothing;
 * - the Pit, which has no end, records nothing;
 * - the ownership check it hands over goes false when the save or the
 *   account changes under it.
 */
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { DungeonScene } from './dungeon.scene';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}

type EndReason = 'clear' | 'defeat' | 'escape';

function settlingScene({ endReason = 'clear' as EndReason, raid = false, pit = false } = {}) {
    const def = getDungeonById('tiny-woods')!;
    const order: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: {
            dungeon: () => def, runSeed: () => 42, partyRun: () => false, dl: () => 5, floorsWalked: (floor: number) => floor, floorsSkipped: () => 0, isActive: () => true,
            sparring: () => false, dojoBout: () => null, isDojo: () => false, isTutorial: () => false,
            isStoryRun: () => false, isRaid: () => raid, isPit: () => pit, endRun: vi.fn(),
        },
        progress: { isCleared: () => true },
        progression: { recordClear: vi.fn(async () => undefined) },
        townRecords: { recordFoodRestock: vi.fn(async () => undefined), recordDungeonClear: async () => undefined },
        storyDirector: {
            recordFullClear: vi.fn(async (_owned?: () => boolean) => { order.push('full-clear'); }),
        },
        db: { saveGeneration: 3, clearRunState: vi.fn() },
        auth: { accountVersion: 7, isSignedIn: () => false },
        persistLeader: vi.fn(async () => undefined),
        maybePostRescue: vi.fn(async () => false),
        applyCollapsePenalty: vi.fn(async () => 0),
        collectPartySummary: () => [],
        crashReports: { reportRejection: () => () => undefined },
        dungeonTurnStore: { belly: () => 100,
            endReason: () => endReason, endCause: () => null, inventory: () => [], floorNumber: () => 3,
            shopTheftValue: () => 0, runMoney: () => 0, unpaidItems: () => [],
        },
        grants: { grant: vi.fn(async () => undefined) },
        crafting: { load: vi.fn(async () => new Set<string>()), learn: vi.fn(async () => []) },
        activeMissions: [], foundMissionItems: new Set(), missionClientSprites: new Map(),
        saveService: {
            claimStoryReward: vi.fn(async () => ({ claimed: true, crossed: [] })), getMissions: vi.fn(async () => []),
            settleRunBag: vi.fn(async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 })),
            bankToStorage: vi.fn(async () => undefined),
            unstickAll: vi.fn(async () => 0),
        },
        syncService: { pushSnapshot: vi.fn() },
        cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(),
        dialogService: {
            open: vi.fn(() => { order.push('results'); return { closed: of(undefined) }; }),
        },
    });
    Object.assign((scene as unknown as { bossFloor: object }).bossFloor, {
        bossPassedWithoutFight: true,
        maybeClaimRaidReward: vi.fn(async () => undefined),
        maybeRecruitBoss: vi.fn(async () => undefined),
    });
    return Object.assign(scene, { order });
}

async function settle(scene: object): Promise<void> {
    setGameplayRng(() => 0.5);
    try {
        await invoke<Promise<void>>(scene, 'returnToHub');
    } finally {
        resetGameplayRng();
    }
}

describe('a full clear advances Jirachi\'s Week', () => {
    it.each([
        ['a registry dungeon', false],
        ['a raid', true],
    ] as const)('records one full clear for %s, before the results open', async (_label, raid) => {
        const scene = settlingScene({ raid });
        await settle(scene);
        expect(scene.storyDirector.recordFullClear).toHaveBeenCalledTimes(1);
        expect(scene.order).toEqual(['full-clear', 'results']);
        expect(scene.changeScene).toHaveBeenCalled();
    });

    it.each(['defeat', 'escape'] as const)('records nothing on a run that ends in %s', async endReason => {
        const scene = settlingScene({ endReason });
        await settle(scene);
        expect(scene.storyDirector.recordFullClear).not.toHaveBeenCalled();
        expect(scene.changeScene).toHaveBeenCalled();
    });

    it('records nothing in the Pit, which has no end', async () => {
        const scene = settlingScene({ pit: true });
        await settle(scene);
        expect(scene.storyDirector.recordFullClear).not.toHaveBeenCalled();
        expect(scene.changeScene).toHaveBeenCalled();
    });

    it('hands over an ownership check that a save swap or an account switch turns false', async () => {
        const scene = settlingScene();
        await settle(scene);
        const owned = scene.storyDirector.recordFullClear.mock.calls[0][0]!;
        expect(owned()).toBe(true);
        scene.db.saveGeneration = 4;
        expect(owned()).toBe(false);
        scene.db.saveGeneration = 3;
        scene.auth.accountVersion = 8;
        expect(owned()).toBe(false);
    });
});
