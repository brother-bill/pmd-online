import { describe, expect, it, vi } from 'vitest';
import { playArticunoIntro } from './articuno-encounter';
import type { ArticunoEncounterContext } from './articuno-encounter';
import { bossEncounterScript, GUARDIAN_TEMPLATE } from '../../../shared/config/boss-encounters.config';
import { StoryScript } from '../../../shared/lib/story/story-script';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { DungeonScene } from './dungeon.scene';
import { StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';

function harness(cleared: string[] = []) {
    const calls: string[] = [];
    const beat = (name: string) => vi.fn(async () => { calls.push(name); });
    const guide = Object.assign(Object.create(StageActor.prototype) as StageActor, {
        sprite: {}, face: vi.fn(() => { calls.push('turn'); }),
        walkPath: beat('walkPath'), destroy: vi.fn(),
    });
    const speaker = { rosterId: 'hero', species: 'Riolu', dexNo: 447, name: 'Riolu' };
    const ctx = {
        director: {
            exclaim: beat('exclaim'), panTo: beat('panTo'), emote: beat('emote'),
            flashWhite: beat('flashWhite'), stripeWipe: beat('stripeWipe'),
            fadeToWhite: beat('fadeToWhite'), fadeFromWhite: beat('fadeFromWhite'), clearStripes: vi.fn(),
        },
        music: { play: vi.fn() },
        player: { sprite: {}, turnLocked: false, face: vi.fn(), cinematicWalkTo: beat('heroWalk') },
        boss: { species: 'Articuno', dexNo: 144 }, dungeonId: 'frosty-forest', firstVisit: true,
        script: new StoryScript({ instant: (key: string) => key }, { hero: speaker, partner: speaker }),
        say: vi.fn(async (_lines: StoryLine[]) => ({})),
        spawnLoneBoss: vi.fn(async () => guide),
        walkAlliesTo: beat('alliesWalk'), walkInTarget: { x: 8, y: 8 }, bossTile: { x: 8, y: 4 },
        passWithoutFight: beat('pass'), awardMoney: vi.fn(), placeGoldenChest: vi.fn(),
        progress: { whenLoaded: beat('loaded'), isCleared: vi.fn((id: string) => cleared.includes(id)) },
        setEncounterStep: vi.fn(),
    };
    return { ctx, guide, calls, play: () => playArticunoIntro(ctx as unknown as ArticunoEncounterContext) };
}

describe('Articuno’s first encounter', () => {
    it('stages only a guide and passes without a combat boss, chest, money or gift', async () => {
        const h = harness();
        await h.play();
        expect(h.ctx.spawnLoneBoss).toHaveBeenCalledTimes(1);
        expect(h.ctx.passWithoutFight).toHaveBeenCalledExactlyOnceWith();
        expect(h.ctx.awardMoney).not.toHaveBeenCalled();
        expect(h.ctx.placeGoldenChest).not.toHaveBeenCalled();
        expect(h.guide.destroy).toHaveBeenCalledTimes(1);
        const beats = h.calls.slice(h.calls.indexOf('exclaim'));
        expect(beats).toEqual(['exclaim', 'turn', 'walkPath', 'panTo', 'heroWalk', 'alliesWalk', 'emote', 'flashWhite', 'stripeWipe', 'fadeToWhite', 'pass']);
        expect(h.ctx.setEncounterStep.mock.calls.map(([step]) => step)).toEqual([
            'articuno.greeting', 'articuno.leading', 'articuno.pass',
        ]);
    });

    it('the runtime commits the first visit as a clear without spawning combat bosses', async () => {
        const h = harness();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            buildBossCutsceneCtx: vi.fn(async () => h.ctx),
            bossEncounterFor: vi.fn(async () => ({
                script: bossEncounterScript('frosty-forest', 'first', { storyGuardian: true }), visit: 'first',
            })),
            bossVisit: Promise.resolve('first'), isStoryGuardianRun: () => true,
            run: { dungeon: () => ({ id: 'frosty-forest' }) },
            turnEngine: { stop: vi.fn(), setEnemies: vi.fn() },
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn(), setCutsceneActive: vi.fn() },
            session: { updateLocalStatus: vi.fn() },
            preloadCutscenePortraits: vi.fn(), openBossScene: vi.fn(), closeBossScene: vi.fn(),
            refreshLeaderSwitchLock: vi.fn(), bossFlankCount: () => 0,
            resyncPlayerGrid: vi.fn(), settleBossFormation: vi.fn(),
            spawnBosses: vi.fn(), grants: { grant: vi.fn() },
            recordBossStoryBeat: vi.fn(), saveService: { setStoryFlag: vi.fn() },
        });
        const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => Promise<void>>;
        h.ctx.passWithoutFight = vi.fn(() => proto['passBossWithoutFight'].call(scene));
        await proto['runBossIntroCinematic'].call(scene, []);
        expect(scene.spawnBosses).not.toHaveBeenCalled();
        expect(scene.turnEngine.setEnemies).not.toHaveBeenCalled();
        expect(scene.grants.grant).not.toHaveBeenCalled();
        expect(scene.dungeonTurnStore.setEndReason).toHaveBeenCalledWith('clear');
        expect(scene.saveService.setStoryFlag).toHaveBeenCalledWith('bossFirstMet.frosty-forest');
    });

    it.each([
        [[], 'both'], [['mt-blaze'], 'thunder'], [['mt-thunder'], 'blaze'],
        [['mt-thunder', 'mt-blaze'], 'coast'],
    ])('reads personal clears %j for the %s route line', async (cleared, route) => {
        const h = harness(cleared as string[]);
        await h.play();
        expect(h.ctx.progress.isCleared.mock.calls).toEqual([['mt-thunder'], ['mt-blaze']]);
        expect(h.ctx.say.mock.calls[0][0].map(line => line.text)).toContain(`story.act1.articuno.route.${route}`);
        expect(h.calls[0]).toBe('loaded');
    });

    it('routes only the first story visit here, never revisits or raids', () => {
        expect(bossEncounterScript('frosty-forest', 'first', { storyGuardian: true }).intro).toBe(playArticunoIntro);
        expect(bossEncounterScript('frosty-forest', 'revisit', { storyGuardian: true })).toBe(GUARDIAN_TEMPLATE);
        for (const visit of ['first', 'revisit'] as const) {
            expect(bossEncounterScript('frosty-forest', visit, { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE);
        }
    });

    it('refuses an unwired personal-progress read rather than guessing the route', async () => {
        const h = harness();
        const ctx = { ...h.ctx, progress: undefined } as unknown as ArticunoEncounterContext;
        await expect(playArticunoIntro(ctx)).rejects.toThrow('requires the player progress context');
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
    });
});
