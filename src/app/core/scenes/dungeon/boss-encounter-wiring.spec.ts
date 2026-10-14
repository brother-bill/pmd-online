import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossEncounterContext } from './boss-cutscene';
import { bossEncounter, GUARDIAN_TEMPLATE } from '../../../shared/config/boss-encounters.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { setGameplayRng, resetGameplayRng } from '../../../shared/lib/dungeon/rng';
import { of } from 'rxjs';

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}

function harness({ firstClear = true, raid = false, pit = false, party = true } = {}) {
    return Object.assign(Object.create(DungeonScene.prototype) as object, {
        session: { isActive: () => party, supportsPartyVotes: (): boolean => true },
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
        crashReports: { reportRejection: vi.fn(() => vi.fn()) },
        bossVisit: Promise.resolve('revisit'),
    });
}

describe('boss encounter scene wiring', () => {
    it('keeps an old-starter or mixed-build party on the guardian template', async () => {
        const scene = harness();
        scene.bossVisit = Promise.resolve('first');
        scene.run.partyVotesEnabled = () => false;
        expect((await invoke<Promise<{ script: unknown }>>(scene, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(GUARDIAN_TEMPLATE);
        scene.run.partyVotesEnabled = () => true;
        scene.session.supportsPartyVotes = () => false;
        expect((await invoke<Promise<{ script: unknown }>>(scene, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(GUARDIAN_TEMPLATE);
        scene.session.isActive = () => false;
        expect((await invoke<Promise<{ script: unknown }>>(scene, 'bossEncounterFor', { dungeonId: 'western-cave' })).script).toBe(bossEncounter('western-cave').first);
    });

    it.each([
        [true, 'first'],
        [false, 'revisit'],
    ] as const)('uses the party first-clear flag %s as %s without personal save reads', async (firstClear, expected) => {
        const scene = harness({ firstClear });
        expect(await invoke(scene, 'decideBossVisit')).toBe(expected);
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
        expect(await invoke(scene, 'decideBossVisit')).toBe(visit);
        expect(scene.run.hostFirstClear).not.toHaveBeenCalled();
        if (cleared && !firstMet) expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
    });

    it('uses the latched entry visit for both halves even when the clear record changes', async () => {
        const scene = harness();
        scene.bossVisit = invoke(scene, 'decideBossVisit');
        await scene.bossVisit;
        scene.run.hostFirstClear.mockReturnValue(false);
        const ctx = { dungeonId: 'western-cave' } as BossEncounterContext;
        for (let half = 0; half < 2; half++) {
            expect(await invoke(scene, 'bossEncounterFor', ctx)).toEqual({
                visit: 'first', script: bossEncounter('western-cave').first,
            });
        }
        expect(scene.run.hostFirstClear).toHaveBeenCalledTimes(1);
    });

    it.each([{ raid: true }, { pit: true }])('forces the template for %j without reading or writing story progress', async mode => {
        const scene = harness(mode);
        scene.bossVisit = invoke(scene, 'decideBossVisit');
        expect(await invoke(scene, 'bossEncounterFor', { dungeonId: 'western-cave' })).toEqual({
            visit: 'revisit', script: GUARDIAN_TEMPLATE,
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
            bossVisit: Promise.resolve('first'),
            buildBossCutsceneCtx: async () => ctx,
            session: { ...scene.session, updateLocalStatus: vi.fn() },
            dungeonTurnStore: { setCutsceneActive: vi.fn() },
            refreshLeaderSwitchLock: vi.fn(), preloadCutscenePortraits: vi.fn(),
            openBossScene: vi.fn(), closeBossScene: vi.fn(), resyncPlayerGrid: vi.fn(),
            recordBossStoryBeat: vi.fn(), storyState: { setChoice: vi.fn() },
            logger: { error: vi.fn() },
        });
        const outro = vi.spyOn(bossEncounter('western-cave').first, 'outro');
        try {
            outro.mockResolvedValue({ testChoice: 'accept' });
            await invoke(wired, 'runBossOutroCinematic');
            expect(outro).toHaveBeenCalledWith(ctx);
            expect(wired.storyState.setChoice).toHaveBeenCalledWith('testChoice', 'accept');
            expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
            scene.saveService.setStoryFlag.mockClear();
            outro.mockRejectedValue(new Error('dialog failed'));
            await invoke(wired, 'runBossOutroCinematic');
            expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
            expect(wired.logger.error).toHaveBeenCalled();
        } finally {
            outro.mockRestore();
        }
    });

    it.each([{ firstClear: false }, { raid: true }, { pit: true }])('rejects a no-fight pass outside the first story encounter: %j', async mode => {
        const scene = harness(mode);
        scene.bossVisit = invoke(scene, 'decideBossVisit');
        await expect(invoke<Promise<void>>(scene, 'passBossWithoutFight')).rejects.toThrow('Only a first story encounter');
    });

    it('grants a scripted gift once per encounter and commits the same clear state as a fight', async () => {
        const scene = Object.assign(harness(), {
            bossVisit: Promise.resolve('first'),
            bossEncounterState: { outcome: null as string | null },
            turnEngine: { stop: vi.fn() },
            grants: { grant: vi.fn(async (_grant: { id: string; itemId: string; qty: number; source: string }) => undefined) },
            recordBossStoryBeat: vi.fn(async () => undefined),
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn() },
        });
        await invoke(scene, 'passBossWithoutFight', { gift: { itemId: 'oran-berry', qty: 2 } });
        expect(scene.grants.grant).toHaveBeenCalledWith({
            id: 'encounter:western-cave:42', itemId: 'oran-berry', qty: 2, source: 'boss',
        });
        expect(scene.bossEncounterState.outcome).toBe('pass');
        await invoke(scene, 'commitBossPass');
        expect(scene.recordBossStoryBeat).toHaveBeenCalledTimes(1);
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
            recordBossStoryBeat: () => new Promise<void>(resolve => { finish = resolve; }),
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn() },
        });
        const pending = invoke<Promise<void>>(scene, 'commitBossPass', () => active);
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
            bossPassedWithoutFight: passed,
            progress: { isCleared: () => revisit },
            maybeRecruitBoss: vi.fn(async () => undefined),
            run: {
                dungeon: () => def, runSeed: () => 42, dl: () => 5,
                sparring: () => false, dojoBout: () => null,
                isRaid: () => false, isPit: () => false, endRun: vi.fn(),
            },
            persistLeader: vi.fn(async () => undefined),
            collectPartySummary: () => [],
            dungeonTurnStore: {
                endReason: () => 'clear', inventory: () => [], floorNumber: () => 3,
                shopTheftValue: () => 0, runMoney: () => 0,
            },
            progression: { recordClear: vi.fn() },
            grants: { grant: vi.fn(async (_grant: { id: string; itemId: string; qty: number; source: string }) => undefined) },
            crafting: { load: vi.fn(async () => new Set<string>()), learn: vi.fn(async () => []) },
            activeMissions: [{ doc: { id: 'mission', status: 'accepted' }, mission: { id: 'mission', type: 'find-item' } }],
            foundMissionItems: new Set(['mission']), missionClientSprites: new Map(),
            saveService: {
                earnMoney: vi.fn(), awardRp: vi.fn(),
                getMissions: vi.fn(async () => []), completeMission: vi.fn(async () => undefined),
                returnLootToBag: vi.fn(async () => ({ toBag: [], toStorage: [], owed: [] })),
            },
            db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), changeScene: vi.fn(),
            dialogService: { open: vi.fn(() => ({ closed: of(undefined) })) },
        });
        setGameplayRng(rng);
        try {
            await invoke(scene, 'returnToHub');
            const grants = scene.grants.grant.mock.calls.flat();
            expect(grants.some(grant => grant.id === 'boss:tiny-woods:42')).toBe(!passed);
            expect(rng).toHaveBeenCalledTimes(passed ? 0 : 1);
            expect(grants.some(grant => grant.id === 'clear:tiny-woods')).toBe(!revisit);
            expect(scene.maybeRecruitBoss).toHaveBeenCalledTimes(revisit ? 1 : 0);
            expect(scene.progression.recordClear).toHaveBeenCalledWith(def, { dungeonId: def.id, floor: 3, seed: '42' });
            expect(scene.saveService.earnMoney).toHaveBeenCalledWith(expect.any(Number));
            expect(scene.saveService.awardRp).toHaveBeenCalledTimes(revisit ? 0 : 1);
            expect(scene.saveService.completeMission).toHaveBeenCalledWith('mission', { found: true });
            expect(scene.run.endRun).toHaveBeenCalled();
            expect(scene.changeScene).toHaveBeenCalled();
        } finally {
            resetGameplayRng();
        }
    });
});
