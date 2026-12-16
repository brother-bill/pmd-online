import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { CutsceneLoadingCueService } from '../../../core/services/scene/cutscene-loading-cue.service';
import { keeperCastOf, keeperSceneAnimations, keeperShapeAnimations, keeperStageAnimationsOf, warmPortraitsBounded } from './cutscene-assets';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import type { BossEncounterContext } from './boss-cutscene';
import { KeeperStage, type KeeperSceneSpec } from './keeper-scene';

/**
 * A boss cutscene's downloads (owner playtest 2026-11-04: the party stood
 * frozen ~15 s before a Keeper's intro on a slow link). The portrait wait
 * is bounded and no longer rides the scene's Phaser loader, the cast loads
 * side by side and starts while the floor stages, and a long wait shows
 * "Loading scene…".
 */

const never = <T>() => new Promise<T>(() => undefined);

describe('warmPortraitsBounded', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('plays on at the bound with whatever arrived, and leaves the warm running', async () => {
        const preloadPortraitsFor = vi.fn(() => never<void>());
        let outcome: string | undefined;
        void warmPortraitsBounded({ preloadPortraitsFor }, [25, 487, 25]).then(value => { outcome = value; });
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.portraitWaitMs - 1);
        expect(outcome).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        expect(outcome).toBe('timeout');
        // Each speaker once.
        expect(preloadPortraitsFor).toHaveBeenCalledWith([25, 487]);
    });

    it('resolves as soon as the portraits are in, and never throws', async () => {
        await expect(warmPortraitsBounded({ preloadPortraitsFor: () => Promise.resolve() }, [1])).resolves.toBe('ready');
        await expect(warmPortraitsBounded({ preloadPortraitsFor: () => Promise.reject(new Error('cdn')) }, [1])).resolves.toBe('ready');
    });
});

describe('keeperCastOf', () => {
    it("names a story Keeper's cast by species and dex number", () => {
        const cast = keeperCastOf('mt-faraway');
        expect(cast.species).toContain('Raikou');
        expect(cast.dexNos).toContain(243);
    });

    it('is empty for a guardian with no story scene', () => {
        expect(keeperCastOf('no-such-dungeon')).toEqual({ species: [], dexNos: [] });
    });
});

describe('keeperSceneAnimations', () => {
    const spec = {
        mood: 'calm',
        cast: [{ id: 'cub', species: 'Pichu', dexNo: 172, offset: { x: 2, y: 0 } }],
        intro: [
            { anim: 'keeper', name: 'Nod' },
            { when: { flag: 'f' }, lines: [{ anim: 'cub', name: 'Hop', fallback: 'Nod' }], otherwise: [{ anim: 'hero', name: 'Pose' }] },
        ],
        challenge: [{ anim: 'keeper', name: 'Roar' }],
        outro: [],
        outroChoice: { id: 'c', promptKey: 'k', options: ['a'], replies: { a: [{ anim: 'partner', name: 'Hop' } as never] } },
        after: [{ anim: 'hero', name: 'Nod' }],
    } as unknown as KeeperSceneSpec;

    it('declares every one-shot an { anim } names, fallbacks and both sides of a variant included, on the walk set', () => {
        const needs = keeperSceneAnimations(spec, 'Suicune');
        expect(needs.stage).toEqual([
            { species: 'Suicune', animations: [...CUTSCENE_WALK_ANIMATIONS, 'Nod', 'Roar'] },
            { species: 'Pichu', animations: [...CUTSCENE_WALK_ANIMATIONS, 'Hop', 'Nod'] },
        ]);
        expect(needs.hero).toEqual(['Nod', 'Pose']);
        expect(needs.partner).toEqual(['Hop']);
    });

    it('declares a scene with no { anim } exactly as the walk set the spawns already ask for', () => {
        const plain = { mood: 'calm', intro: [], challenge: [], outro: [] } as KeeperSceneSpec;
        expect(keeperSceneAnimations(plain, 'Suicune')).toEqual({
            stage: [{ species: 'Suicune', animations: [...CUTSCENE_WALK_ANIMATIONS] }],
            hero: [],
            partner: [],
            shapes: { hero: [], partner: [] },
        });
    });

    it("declares a remembered shape's little dance for the sprite it borrows, and the shapes' declaration for this save's pair", () => {
        const crossing = {
            mood: 'calm',
            intro: [],
            challenge: [],
            outro: [
                { black: true, memory: true },
                { silhouette: { id: 'them', shape: 'hero', at: { x: 1, y: 1 } } },
                { silhouette: { id: 'well', shape: 'partner', at: { x: 2, y: 2 } } },
                { shade: 'them', dance: true },
                { shade: 'well', to: { x: 3, y: 3 } },
                // A shade nobody stood is nobody's dance.
                { shade: 'nobody', dance: true },
            ],
        } as KeeperSceneSpec;
        const needs = keeperSceneAnimations(crossing, 'Calyrex');
        expect(needs.shapes).toEqual({ hero: [...LITTLE_DANCE_ANIMATIONS].sort(), partner: [] });
        expect(needs.hero).toEqual([]);
        const cast = { hero: { species: 'Pikachu' }, partner: { species: 'Eevee' } };
        expect(keeperShapeAnimations(needs.shapes, cast)).toEqual([
            { species: 'Pikachu', animations: [...new Set([...CUTSCENE_WALK_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS])] },
        ]);
        expect(keeperShapeAnimations({ hero: [], partner: [] }, cast)).toEqual([]);
    });

    it("covers a story Keeper's cast for the prewarm, and nothing for a guardian with no story", () => {
        expect(keeperStageAnimationsOf('mt-faraway', 'Ho-Oh').map(need => need.species)).toEqual(expect.arrayContaining(['Ho-Oh', 'Raikou']));
        expect(keeperStageAnimationsOf('no-such-dungeon', 'Bidoof')).toEqual([]);
    });
});

describe('KeeperStage.stagePresent', () => {
    it('spawns every present cast member side by side, not one after another', async () => {
        const finish: (() => void)[] = [];
        const spawn = vi.fn((_species: string) => new Promise<null>(resolve => finish.push(() => resolve(null))));
        const ctx = { bossTile: { x: 5, y: 5 }, spawn, isActive: () => true } as unknown as BossEncounterContext;
        const spec = {
            mood: 'calm', intro: [], challenge: [], outro: [],
            cast: [
                { id: 'a', species: 'Zangoose', dexNo: 335, offset: { x: -2, y: 0 }, present: true },
                { id: 'b', species: 'Seviper', dexNo: 336, offset: { x: 2, y: 0 }, present: true },
                { id: 'c', species: 'Raikou', dexNo: 243, offset: { x: 0, y: 1 } },
            ],
        } as unknown as KeeperSceneSpec;
        let staged = false;
        const pending = new KeeperStage(ctx, spec).stagePresent().then(() => { staged = true; });
        await Promise.resolve();
        // Both loads are in flight before either has finished.
        expect(spawn.mock.calls.map(([species]) => species)).toEqual(['Zangoose', 'Seviper']);
        finish[0]();
        await Promise.resolve();
        expect(staged).toBe(false);
        finish[1]();
        await pending;
        expect(staged).toBe(true);
    });
});

describe('KeeperStage: a silhouette cast member (the buyer\'s shadow, owner 2026-11-29)', () => {
    function shadowStage() {
        const sprite = { x: 100, y: 80, active: true, setTint: vi.fn().mockReturnThis(), setAlpha: vi.fn().mockReturnThis() };
        const shadow = { x: 100, setVisible: vi.fn().mockReturnThis() };
        const actor = { sprite, shadow, destroy: vi.fn() };
        const tweens = { add: vi.fn((config: { onComplete?: () => void }) => config.onComplete?.()) };
        const rumble = vi.fn();
        const ctx = {
            bossTile: { x: 5, y: 5 },
            spawn: vi.fn(async () => actor),
            isActive: () => true,
            reducedMotion: () => false,
            scene: { tweens },
            director: { rumble },
        } as unknown as BossEncounterContext;
        const spec = {
            mood: 'calm', intro: [], challenge: [], outro: [],
            cast: [{ id: 'shadow', species: 'Pecharunt', dexNo: 1025, offset: { x: 0, y: -1 }, silhouette: true }],
        } as unknown as KeeperSceneSpec;
        return { stage: new KeeperStage(ctx, spec), ctx, actor, sprite, shadow, tweens, rumble };
    }

    it('enters as its own sprite tinted black, faded in where it stands: no ground shadow, dash or rumble', async () => {
        const { stage, ctx, sprite, shadow, tweens, rumble } = shadowStage();
        await stage.enter('shadow');
        expect(ctx.spawn).toHaveBeenCalledWith('Pecharunt', { x: 5, y: 4 });
        expect(sprite.setTint).toHaveBeenCalledWith(0x000000);
        expect(shadow.setVisible).toHaveBeenCalledWith(false);
        expect(sprite.x).toBe(100);
        expect(tweens.add).toHaveBeenCalledTimes(1);
        expect(tweens.add.mock.calls[0][0]).toMatchObject({ targets: sprite, alpha: BALANCE.storySilhouette.alpha, duration: BALANCE.storySilhouette.fadeInMs });
        expect(rumble).not.toHaveBeenCalled();
        expect(stage.positionOf('shadow')).toEqual({ x: 100, y: 80 });
    });

    it('fades out on { leave } and is destroyed', async () => {
        const { stage, actor, tweens } = shadowStage();
        await stage.enter('shadow');
        await stage.leave('shadow');
        expect(tweens.add.mock.calls.at(-1)![0]).toMatchObject({ alpha: 0, duration: BALANCE.storySilhouette.fadeOutMs });
        expect(actor.destroy).toHaveBeenCalledTimes(1);
        expect(stage.positionOf('shadow')).toBeNull();
    });
});

/** The scene's own entry points over a stand-in (`boss-spawn-lifecycle.spec.ts`'s pattern). */
function sceneHarness(fields: Record<string, unknown>) {
    return Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        logger: { debug: vi.fn(), warn: vi.fn() },
        ...fields,
    }) as Record<string, unknown>;
}

describe("DungeonScene's cutscene portrait wait", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('never touches the Phaser loader, shows the cue past its threshold and gives up at the bound', async () => {
        const cue = new CutsceneLoadingCueService();
        const preloadPortraitsFor = vi.fn(() => never<void>());
        const load = { image: vi.fn(), once: vi.fn(), start: vi.fn() };
        const scene = sceneHarness({ portraitLoader: { preloadPortraitsFor }, cutsceneCue: cue, load });
        let done = false;
        void (scene['preloadCutscenePortraits'] as (dexNos: number[]) => Promise<void>)
            .call(scene, [1, 487, 25]).then(() => { done = true; });

        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.cueAfterMs - 1);
        expect(cue.visible()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(cue.visible()).toBe(true);

        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.portraitWaitMs - BALANCE.cutsceneAssets.cueAfterMs);
        expect(done).toBe(true);
        expect(cue.visible()).toBe(false);
        expect(preloadPortraitsFor).toHaveBeenCalledWith([1, 487, 25]);
        expect(load.image).not.toHaveBeenCalled();
        expect(load.start).not.toHaveBeenCalled();
    });
});

describe('BossFloor.prewarmBossIntro', () => {
    it("starts the guardian's and its cast's sprites at once, then every speaker's portraits", async () => {
        const prewarmCutscene = vi.fn();
        let script!: (value: object) => void;
        const scene = sceneHarness({
            run: { dungeon: () => ({ id: 'mt-faraway', boss: { species: 'Ho-Oh', dexNo: 250 } }) },
            leaderEntry: { dexNo: 25 },
            currentPokemonId: '0025',
            prewarmCutscene,
            buildDungeonStoryScript: () => new Promise(resolve => { script = resolve; }),
        });
        (scene as unknown as { bossFloor: BossFloor }).bossFloor.prewarmBossIntro();

        expect(prewarmCutscene).toHaveBeenCalledTimes(1);
        const sprites = prewarmCutscene.mock.calls[0][0] as { species: string[] };
        expect(sprites.species[0]).toBe('Ho-Oh');
        expect(sprites.species).toContain('Raikou');

        script({ cast: { partner: { dexNo: 7 } } });
        await vi.waitFor(() => expect(prewarmCutscene).toHaveBeenCalledTimes(2));
        const portraits = prewarmCutscene.mock.calls[1][0] as { dexNos: number[] };
        expect(portraits.dexNos).toEqual(expect.arrayContaining([25, 250, 7, 243]));
    });
});

describe("BossFloor's cast spawns and the cue", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('shows the cue for a slow spawn only as long as a scene waits on it', async () => {
        const cue = new CutsceneLoadingCueService();
        const scene = sceneHarness({ cutsceneCue: cue });
        const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor as unknown as {
            trackAssets<T>(work: Promise<T>): Promise<T>;
        };
        const spawn = never<null>();
        expect(floor.trackAssets(spawn)).toBe(spawn);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.cueAfterMs);
        expect(cue.visible()).toBe(true);
        // The scene's own wait gives up at the beat deadline; so does the cue.
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs - BALANCE.cutsceneAssets.cueAfterMs);
        expect(cue.visible()).toBe(false);
    });
});
