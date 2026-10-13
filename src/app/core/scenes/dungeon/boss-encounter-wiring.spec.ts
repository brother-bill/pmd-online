import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossEncounterContext } from './boss-cutscene';
import { bossEncounter, GUARDIAN_TEMPLATE } from '../../../shared/config/boss-encounters.config';

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}

function harness({ cleared = false, firstMet = false, raid = false, pit = false } = {}) {
    return Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: {
            dungeon: () => ({ id: 'western-cave' }),
            isRaid: () => raid,
            isPit: () => pit,
        },
        progress: { whenLoaded: vi.fn(async () => undefined), isCleared: vi.fn(() => cleared) },
        saveService: {
            getStoryFlag: vi.fn(async () => firstMet),
            setStoryFlag: vi.fn(async () => undefined),
        },
        crashReports: { reportRejection: vi.fn(() => vi.fn()) },
        bossVisit: Promise.resolve('revisit'),
    });
}

describe('boss encounter scene wiring', () => {
    it.each([
        [false, false, 'first'],
        [true, false, 'revisit'],
        [false, true, 'revisit'],
        [true, true, 'revisit'],
    ] as const)('reads clear=%s and firstMet=%s at entry as %s', async (cleared, firstMet, expected) => {
        const scene = harness({ cleared, firstMet });
        expect(await invoke(scene, 'decideBossVisit')).toBe(expected);
        expect(scene.progress.isCleared).toHaveBeenCalledWith('western-cave');
        expect(scene.saveService.getStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
        if (cleared && !firstMet) {
            expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.western-cave');
        } else {
            expect(scene.saveService.setStoryFlag).not.toHaveBeenCalled();
        }
    });

    it('uses the latched entry visit for both halves even when the clear record changes', async () => {
        const scene = harness();
        scene.bossVisit = invoke(scene, 'decideBossVisit');
        await scene.bossVisit;
        scene.progress.isCleared.mockReturnValue(true);
        const ctx = { dungeonId: 'western-cave' } as BossEncounterContext;
        for (let half = 0; half < 2; half++) {
            expect(await invoke(scene, 'bossEncounterFor', ctx)).toEqual({
                visit: 'first', script: bossEncounter('western-cave').first,
            });
        }
        expect(scene.progress.isCleared).toHaveBeenCalledTimes(1);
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
            session: { updateLocalStatus: vi.fn() },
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

    it('preserves a known clear when the flag read fails and reports the failure', async () => {
        const scene = harness({ cleared: true });
        const failure = new Error('save unavailable');
        scene.saveService.getStoryFlag.mockRejectedValue(failure);
        expect(await invoke(scene, 'decideBossVisit')).toBe('revisit');
        expect(scene.crashReports.reportRejection).toHaveBeenCalledWith('dungeon/boss-visit');
        expect(scene.crashReports.reportRejection.mock.results[0].value).toHaveBeenCalledWith(failure);
    });
});
