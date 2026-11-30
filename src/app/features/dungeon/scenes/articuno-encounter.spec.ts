import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { playArticunoIntro } from './articuno-encounter';
import type { ArticunoEncounterContext } from './articuno-encounter';
import { bossEncounter, bossEncounterScript, GUARDIAN_TEMPLATE_SHORT } from '../config/boss-encounters.config';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import { sceneFloorSync } from '../../../../testing/scene-floor-sync.fake';
import { StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';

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
        sfx: { play: vi.fn(async () => undefined) },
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

afterEach(() => vi.useRealTimers());

describe('Articuno’s first encounter', () => {
    it('stages only a guide and passes without a combat boss, chest, money or gift', async () => {
        const h = harness();
        await h.play();
        expect(h.ctx.spawnLoneBoss).toHaveBeenCalledTimes(1);
        expect(h.ctx.passWithoutFight).toHaveBeenCalledExactlyOnceWith();
        expect(h.ctx.awardMoney).not.toHaveBeenCalled();
        expect(h.ctx.placeGoldenChest).not.toHaveBeenCalled();
        expect(h.guide.destroy).toHaveBeenCalledTimes(1);
        // The arrival's reveal "!" over Articuno, then the hero's as it sets off.
        const beats = h.calls.slice(h.calls.lastIndexOf('exclaim'));
        expect(h.calls.filter(call => call === 'exclaim')).toHaveLength(2);
        expect(h.ctx.director.exclaim.mock.calls[0]).toEqual([h.guide.sprite]);
        expect(h.ctx.director.exclaim.mock.calls[1]).toEqual([h.ctx.player.sprite]);
        expect(h.ctx.sfx.play).toHaveBeenCalledWith('EVT_Fade_White', { volume: 0.28 });
        expect(beats).toEqual(['exclaim', 'turn', 'walkPath', 'panTo', 'heroWalk', 'alliesWalk', 'emote', 'flashWhite', 'stripeWipe', 'fadeToWhite', 'pass']);
        expect(h.ctx.setEncounterStep.mock.calls.map(([step]) => step)).toEqual([
            'articuno.greeting', 'articuno.leading', 'articuno.pass',
        ]);
    });

    it('the runtime commits the first visit as a clear without spawning combat bosses', async () => {
        const h = harness();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            scene: { isActive: () => true },
            run: { dungeon: () => ({ id: 'frosty-forest' }), runInstanceId: () => 'articuno-test-run' },
            turnEngine: { stop: vi.fn(), setEnemies: vi.fn() },
            dungeonTurnStore: { addMessage: vi.fn(), setEndReason: vi.fn(), setCutsceneActive: vi.fn(), floorNumber: () => 6 },
            session: { isActive: () => false, updateLocalStatus: vi.fn() },
            floorSync: sceneFloorSync(),
            preloadCutscenePortraits: vi.fn(), refreshLeaderSwitchLock: vi.fn(),
            resyncPlayerGrid: vi.fn(), grants: { grant: vi.fn() }, saveService: { setStoryFlag: vi.fn() },
        });
        // The stand-in's boss floor: a real controller over the stand-in's fields.
        const boss = Object.assign((scene as unknown as { bossFloor: object }).bossFloor, {
            buildBossCutsceneCtx: vi.fn(async () => h.ctx),
            bossEncounterFor: vi.fn(async () => ({
                script: bossEncounterScript('frosty-forest', 'first', { storyGuardian: true }), visit: 'first',
            })),
            bossVisit: Promise.resolve('first'), isStoryGuardianRun: () => true,
            openBossScene: vi.fn(), closeBossScene: vi.fn(), bossFlankCount: () => 0,
            settleBossFormation: vi.fn(), spawnBosses: vi.fn(), recordBossStoryBeat: vi.fn(),
        });
        const proto = BossFloor.prototype as unknown as Record<string, (...args: unknown[]) => Promise<void>>;
        h.ctx.passWithoutFight = vi.fn(() => proto['passBossWithoutFight'].call(boss));
        await proto['runBossIntroCinematic'].call(boss, []);
        expect(boss.spawnBosses).not.toHaveBeenCalled();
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

    it.each([
        [[], true], [['mt-blaze'], true], [['mt-thunder'], true], [['mt-thunder', 'mt-blaze'], false],
    ])('with clears %j, says why the mountains just before the route line: %s (owner playtest 2026-11-29)', async (cleared, says) => {
        const h = harness(cleared as string[]);
        await h.play();
        const keys: string[] = h.ctx.say.mock.calls[0][0].map((line: { text: string }) => line.text);
        const why = keys.indexOf('story.act1.articuno.why');
        if (!says) {
            expect(why).toBe(-1);
            return;
        }
        expect(keys[why + 1]).toMatch(/^story\.act1\.articuno\.route\./);
    });

    it('routes only the first story visit here; a revisit is Articuno remembering, a raid the template', () => {
        expect(bossEncounterScript('frosty-forest', 'first', { storyGuardian: true }).intro).toBe(playArticunoIntro);
        expect(bossEncounterScript('frosty-forest', 'revisit', { storyGuardian: true })).toBe(bossEncounter('frosty-forest').revisit);
        expect(bossEncounter('frosty-forest').revisit).not.toBe(GUARDIAN_TEMPLATE_SHORT);
        for (const visit of ['first', 'revisit'] as const) {
            expect(bossEncounterScript('frosty-forest', visit, { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE_SHORT);
        }
    });

    it('does not clear after the visit ends while personal progress is loading', async () => {
        const h = harness();
        let finish!: () => void;
        let active = true;
        h.ctx.progress.whenLoaded.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
        const pending = playArticunoIntro({ ...h.ctx, isActive: () => active } as unknown as ArticunoEncounterContext);
        active = false;
        finish();
        await pending;
        expect(h.ctx.say).not.toHaveBeenCalled();
        expect(h.ctx.spawnLoneBoss).not.toHaveBeenCalled();
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
    });

    it('removes its guide without passing after shutdown during dialogue', async () => {
        const h = harness();
        let finish!: () => void;
        let active = true;
        h.ctx.say.mockImplementation(() => new Promise<Record<string, string>>(resolve => { finish = () => resolve({}); }));
        const pending = playArticunoIntro({ ...h.ctx, isActive: () => active } as unknown as ArticunoEncounterContext);
        // Until the first line is up, however many steps (each `bounded`) lead to it.
        await vi.waitFor(() => expect(h.ctx.say).toHaveBeenCalledOnce());
        active = false;
        finish();
        await pending;
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
        expect(h.guide.destroy).toHaveBeenCalledOnce();
    });

    it('bounds a stalled guide load and destroys a late sprite after the dialogue-only pass', async () => {
        vi.useFakeTimers();
        const h = harness();
        let finish!: (guide: typeof h.guide) => void;
        h.ctx.spawnLoneBoss.mockImplementation(() => new Promise<typeof h.guide>(resolve => { finish = resolve; }));
        const pending = h.play();
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs);
        await pending;
        expect(h.ctx.say).toHaveBeenCalledOnce();
        expect(h.ctx.passWithoutFight).toHaveBeenCalledOnce();
        finish(h.guide);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.guide.destroy).toHaveBeenCalledOnce();
    });

    it('refuses an unwired personal-progress read rather than guessing the route', async () => {
        const h = harness();
        const ctx = { ...h.ctx, progress: undefined } as unknown as ArticunoEncounterContext;
        await expect(playArticunoIntro(ctx)).rejects.toThrow('requires the player progress context');
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
    });
});
