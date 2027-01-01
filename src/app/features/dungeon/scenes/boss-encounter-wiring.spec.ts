import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import type { BossEncounterContext } from './boss-cutscene';
import { bossEncounter, GUARDIAN_TEMPLATE_SHORT } from '../config/boss-encounters.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { setGameplayRng, resetGameplayRng } from '../../../shared/lib/util/rng';
import { of } from 'rxjs';
import { sceneFloorSync } from '../../../../testing/scene-floor-sync.fake';
import { clearMoney } from './expedition-settlement';
import { firstClearRp } from '../../../shared/lib/rank/rank-engine';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}
const bossProto = BossFloor.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invokeBoss<T>(boss: object, method: string, ...args: unknown[]): T {
    return bossProto[method].call(boss, ...args) as T;
}
/** The stand-in's boss floor: a real `BossFloor` over the stand-in's own fields. */
function bossOf<T extends object>(scene: object, stubs: T = {} as T) {
    return Object.assign((scene as unknown as { bossFloor: object }).bossFloor, stubs);
}

function harness({ firstClear = true, raid = false, pit = false, party = true } = {}) {
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        session: { isActive: () => party, supportsPartyVotes: (): boolean => true },
        floorSync: sceneFloorSync(),
        run: {
            dungeon: () => ({ id: 'western-cave' }),
            partyVotesEnabled: (): boolean => true,
            hostFirstClear: vi.fn(() => firstClear),
            runSeed: () => 42,
            isRaid: () => raid,
            isPit: () => pit,
        },
        progress: { whenLoaded: vi.fn(async () => undefined), isCleared: vi.fn(() => false) },
        saveService: {
            getStoryFlag: vi.fn(async () => false),
            setStoryFlag: vi.fn(async () => undefined),
        },
        // Western Cave has a story row since Mewtwo's pay-off (A2-5e, #6489),
        // so choosing its scene asks whether that beat has played.
        storyState: { hasBeat: vi.fn(async () => false), setChoice: vi.fn() },
        crashReports: { reportRejection: vi.fn(() => vi.fn()) },
    });
    const boss = bossOf(scene, { bossVisit: Promise.resolve('revisit') as Promise<string> });
    return Object.assign(scene, { boss });
}

describe('boss encounter scene wiring', () => {
    it('keeps an old-starter or mixed-build party on the guardian template', async () => {
        const scene = harness();
        scene.boss.bossVisit = Promise.resolve('first');
        scene.run.partyVotesEnabled = () => false;
        expect((await invokeBoss<Promise<{ script: unknown }>>(scene.boss, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(GUARDIAN_TEMPLATE_SHORT);
        scene.run.partyVotesEnabled = () => true;
        scene.session.supportsPartyVotes = () => false;
        expect((await invokeBoss<Promise<{ script: unknown }>>(scene.boss, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(GUARDIAN_TEMPLATE_SHORT);
        scene.session.isActive = () => false;
        expect((await invokeBoss<Promise<{ script: unknown }>>(scene.boss, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(bossEncounter('western-cave').first);
    });

    it.each([
        [true, 'first'],
        [false, 'revisit'],
    ] as const)('uses the party first-clear flag %s as %s without personal save reads', async (firstClear, expected) => {
        const scene = harness({ firstClear });
        expect(await invokeBoss(scene.boss, 'decideBossVisit')).toBe(expected);
        expect(scene.progress.whenLoaded).not.toHaveBeenCalled();
        expect(scene.progress.isCleared).not.toHaveBeenCalled();
        expect(scene.saveService.getStoryFlag).not.toHaveBeenCalled();
        expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
    });

    it.each([
        [false, false, 'first'], [true, false, 'revisit'],
        [false, true, 'revisit'], [true, true, 'revisit'],
    ] as const)('solo clear=%s and firstMet=%s use %s despite an unset party flag', async (cleared, firstMet, visit) => {
        const scene = harness({ party: false, firstClear: false });
        scene.progress.isCleared.mockReturnValue(cleared);
        scene.saveService.getStoryFlag.mockResolvedValue(firstMet);
        expect(await invokeBoss(scene.boss, 'decideBossVisit')).toBe(visit);
        expect(scene.run.hostFirstClear).not.toHaveBeenCalled();
        if (cleared && !firstMet) expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
    });

    it('uses the latched entry visit for both halves even when the clear record changes', async () => {
        const scene = harness();
        scene.boss.bossVisit = invokeBoss(scene.boss, 'decideBossVisit');
        await scene.boss.bossVisit;
        scene.run.hostFirstClear.mockReturnValue(false);
        const ctx = { dungeonId: 'western-cave' } as BossEncounterContext;
        for (let half = 0; half < 2; half++) {
            expect(await invokeBoss(scene.boss, 'bossEncounterFor', ctx)).toEqual({
                visit: 'first', script: bossEncounter('western-cave').first,
            });
        }
        expect(scene.run.hostFirstClear).toHaveBeenCalledTimes(1);
    });

    it.each([{ raid: true }, { pit: true }])('forces the template for %j without reading or writing story progress', async mode => {
        const scene = harness(mode);
        scene.boss.bossVisit = invokeBoss(scene.boss, 'decideBossVisit');
        expect(await invokeBoss(scene.boss, 'bossEncounterFor', { dungeonId: 'western-cave' })).toEqual({
            visit: 'revisit', script: GUARDIAN_TEMPLATE_SHORT,
        });
        expect(scene.progress.whenLoaded).not.toHaveBeenCalled();
        expect(scene.saveService.getStoryFlag).not.toHaveBeenCalled();
        expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
    });

    it('records first-encounter choices and the meeting only after the outro succeeds', async () => {
        const scene = harness();
        const ctx = {
            dungeonId: 'western-cave', player: { currentGridPosition: { x: 1, y: 2 } },
            playerDexNo: 1, boss: { dexNo: 150 }, script: { cast: { partner: { dexNo: 2 } } },
        } as unknown as BossEncounterContext;
        const wired = Object.assign(scene, {
            session: { ...scene.session, updateLocalStatus: vi.fn() },
            dungeonTurnStore: { setCutsceneActive: vi.fn(), floorNumber: () => 6 },
            refreshLeaderSwitchLock: vi.fn(), preloadCutscenePortraits: vi.fn(),
            resyncPlayerGrid: vi.fn(),
            storyState: { hasBeat: vi.fn(async () => false), setChoice: vi.fn() },
            logger: { error: vi.fn() },
        });
        bossOf(scene, {
            bossVisit: Promise.resolve('first'),
            buildBossCutsceneCtx: async () => ctx,
            openBossScene: vi.fn(), closeBossScene: vi.fn(),
            recordBossStoryBeat: vi.fn(),
        });
        const outro = vi.spyOn(bossEncounter('western-cave').first, 'outro');
        try {
            outro.mockResolvedValue({ testChoice: 'accept' });
            await invokeBoss(wired.boss, 'runBossOutroCinematic');
            expect(outro).toHaveBeenCalledWith(ctx);
            expect(wired.storyState.setChoice).toHaveBeenCalledWith('testChoice', 'accept');
            expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
            scene.saveService.setStoryFlag.mockClear();
            outro.mockRejectedValue(new Error('dialog failed'));
            await invokeBoss(wired.boss, 'runBossOutroCinematic');
            expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
            expect(wired.logger.error).toHaveBeenCalled();
        } finally {
            outro.mockRestore();
        }
    });

    it.each([{ firstClear: false }, { raid: true }, { pit: true }])('rejects a no-fight pass outside the first story encounter: %j', async mode => {
        const scene = harness(mode);
        scene.boss.bossVisit = invokeBoss(scene.boss, 'decideBossVisit');
        await expect(invokeBoss<Promise<void>>(scene.boss, 'passBossWithoutFight')).rejects.toThrow('Only a first story encounter');
    });

    it('grants a scripted gift once per encounter and commits the same clear state as a fight', async () => {
        const scene = Object.assign(harness(), {
            turnEngine: { stop: vi.fn() },
            grants: { grant: vi.fn(async (_grant: { id: string; itemId: string; qty: number; source: string }) => undefined) },
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn() },
        });
        const boss = bossOf(scene, {
            bossVisit: Promise.resolve('first'),
            bossEncounterState: { outcome: null as string | null },
            recordBossStoryBeat: vi.fn(async () => undefined),
        });
        await invokeBoss(boss, 'passBossWithoutFight', { gift: { itemId: 'oran-berry', qty: 2 } });
        expect(scene.grants.grant).toHaveBeenCalledWith({
            id: 'encounter:western-cave:42', itemId: 'oran-berry', qty: 2, source: 'boss',
        });
        expect(boss.bossEncounterState.outcome).toBe('pass');
        await invokeBoss(boss, 'commitBossPass');
        expect(boss.recordBossStoryBeat).toHaveBeenCalledTimes(1);
        expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
        expect(scene.turnEngine.stop).toHaveBeenCalledTimes(1);
        expect(scene.turnEngine.stop.mock.invocationCallOrder[0]).toBeLessThan(scene.dungeonTurnStore.setEndReason.mock.invocationCallOrder[0]);
        expect(scene.dungeonTurnStore.addMessage).toHaveBeenCalledWith('dungeon.log.floor.passed');
        expect(scene.dungeonTurnStore.setEndReason).toHaveBeenCalledWith('clear');
    });

    it('does not commit a clear into a later visit after a story save finishes late', async () => {
        let finish!: () => void;
        let active = true;
        const scene = Object.assign(harness(), {
            turnEngine: { stop: vi.fn() },
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn() },
        });
        bossOf(scene, { recordBossStoryBeat: () => new Promise<void>(resolve => { finish = resolve; }) });
        const pending = invokeBoss<Promise<void>>(scene.boss, 'commitBossPass', () => active);
        active = false;
        finish();
        await pending;
        expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
        expect(scene.turnEngine.stop).not.toHaveBeenCalled();
        expect(scene.dungeonTurnStore.setEndReason).not.toHaveBeenCalled();
    });

    it.each([
        [false, false],
        [true, false],
        [false, true],
    ] as const)('settles passedWithoutFight=%s and revisit=%s with normal progression and missions', async (passed, revisit) => {
        const def = getDungeonById('tiny-woods')!;
        const rng = vi.fn(() => 0.5);
        const scene = Object.assign(harness(), {
            progress: { isCleared: () => revisit },
            run: {
                dungeon: () => def, runSeed: () => 42, partyRun: () => false, dl: () => 5, floorsWalked: (floor: number) => floor, floorsSkipped: () => 0,
                sparring: () => false, dojoBout: () => null,
                isRaid: () => false, isPit: () => false, endRun: vi.fn(),
            },
            persistLeader: vi.fn(async () => undefined),
            collectPartySummary: () => [],
            dungeonTurnStore: {
                endReason: () => 'clear', endCause: () => null, inventory: () => [], floorNumber: () => 3, belly: () => 100,
                shopTheftValue: () => 0, runMoney: () => 0,
            },
            progression: { recordClear: vi.fn(async () => undefined) },
            townRecords: { recordFoodRestock: vi.fn(async () => undefined), recordDungeonClear: async () => undefined },
            storyDirector: { recordFullClear: vi.fn(async () => undefined) }, auth: { accountVersion: 0 },
            grants: { grant: vi.fn(async (_grant: { id: string; itemId: string; qty: number; source: string }) => undefined) },
            crafting: { load: vi.fn(async () => new Set<string>()), learn: vi.fn(async () => []) },
            activeMissions: [{ doc: { id: 'mission', status: 'accepted' }, mission: { id: 'mission', type: 'find-item' } }],
            foundMissionItems: new Set(['mission']), missionClientSprites: new Map(),
            saveService: {
                claimStoryReward: vi.fn(async () => ({ claimed: true, crossed: [] })),
                getMissions: vi.fn(async () => []), completeMission: vi.fn(async () => undefined),
                settleRunBag: vi.fn(async (..._settled: unknown[]) => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 })),
                unstickAll: vi.fn(async () => 0),
            },
            db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(),
            dialogService: { open: vi.fn(() => ({ closed: of(undefined) })) },
        });
        const boss = bossOf(scene, {
            bossPassedWithoutFight: passed,
            maybeRecruitBoss: vi.fn(async () => undefined),
        });
        setGameplayRng(rng);
        try {
            await invoke(scene, 'returnToHub');
            const grants = scene.grants.grant.mock.calls.flat();
            expect(grants.some(grant => grant.id === 'boss:tiny-woods:42')).toBe(!passed);
            expect(rng).toHaveBeenCalledTimes(passed ? 0 : 1);
            expect(grants.some(grant => grant.id === 'clear:tiny-woods')).toBe(!revisit);
            expect(boss.maybeRecruitBoss).toHaveBeenCalledTimes(revisit ? 1 : 0);
            expect(scene.progression.recordClear).toHaveBeenCalledWith(def, { dungeonId: def.id, floor: 3, seed: '42' });
            // Every clear brings the green Kecleon counter its food delivery, seeded by the run.
            expect(scene.townRecords.recordFoodRestock).toHaveBeenCalledExactlyOnceWith(42);
            // …and moves Jirachi's Week (#5705), once.
            expect(scene.storyDirector.recordFullClear).toHaveBeenCalledTimes(1);
            expect(scene.saveService.settleRunBag.mock.lastCall![2]).toMatchObject({ pay: { money: clearMoney(5), stolenValue: 0 } });
            expect(scene.saveService.claimStoryReward.mock.calls).toEqual(revisit ? [] : [['first-clear.rp.tiny-woods', 0, firstClearRp(5)]]);
            expect(scene.saveService.completeMission).toHaveBeenCalledWith('mission', { found: true });
            expect(scene.run.endRun).toHaveBeenCalled();
            expect(scene.changeScene).toHaveBeenCalled();
        } finally {
            resetGameplayRng();
        }
    });
});
