import { describe, expect, it, vi } from 'vitest';
import { BOSS_ENCOUNTERS } from '../config/boss-encounters.config';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { BossEncounterContext } from './boss-cutscene';
import { playBossIntro } from './boss-cutscene';
import { KEEPER_REVEAL_CUES, playRevealBeat, TEMPLATE_REVEAL_CUE, type RevealCue } from './boss-reveal';
import { playKeeperIntro, type KeeperMood, type KeeperSceneSpec } from './keeper-scene';

/**
 * The reveal beat (owner R11): every boss and legendary arrival pops a "!"
 * over the ARRIVING Pokémon, through `director.exclaim` (whose `onExclaim`
 * plays `EVT_Emote_Exclaim_Surprised`), with the arrival's reveal sound.
 */

/** The Phaser scene a mood pokes (camera, tweens): every call returns another, and a tween ends at once. */
function deepNoop(): unknown {
    const target = () => undefined;
    return new Proxy(target, {
        get: (_t, prop) => {
            if (prop === 'then') return undefined;
            if (prop === Symbol.toPrimitive) return () => 0;
            return deepNoop();
        },
        apply: () => deepNoop(),
    });
}

interface FakeSprite { x: number; y: number; displayHeight: number; active: boolean; setAlpha(): FakeSprite }

function sprite(x: number, y: number): FakeSprite {
    const body: FakeSprite = { x, y, displayHeight: 24, active: true, setAlpha: () => body };
    return body;
}

function actor(x: number, y: number) {
    return { sprite: sprite(x, y), shadow: sprite(x, y), destroy: vi.fn() };
}

/**
 * A boss context where every director, music and camera call resolves at
 * once, and the visit ends as soon as the boss has had its "!" (a scene
 * that reads `isActive` stops there; the rest run on over the stand-ins).
 */
function harness(opts: { body?: boolean; boss?: { species: string; dexNo: number } } = {}) {
    const keeper = actor(80, 40);
    const cast = actor(112, 40);
    const heroSprite = sprite(80, 120);
    const exclaims: unknown[] = [];
    const order: string[] = [];
    let revealed = false;
    const director = new Proxy({}, {
        get: (_t, prop) => {
            if (prop === 'exclaim') {
                return vi.fn(async (target: unknown) => {
                    exclaims.push(target);
                    order.push('exclaim');
                    if (target === keeper.sprite) revealed = true;
                });
            }
            return () => Promise.resolve();
        },
    });
    const sfx = { play: vi.fn(async (_key: string, _opts?: { volume?: number }) => undefined) };
    const tweens = { add: (config: { onComplete?: () => void }) => { config.onComplete?.(); return deepNoop(); }, killTweensOf: () => undefined };
    const ctx = {
        director,
        music: new Proxy({}, { get: () => () => Promise.resolve() }),
        sfx,
        player: {
            sprite: heroSprite,
            turnLocked: false,
            cinematicWalkTo: async () => undefined,
            face: () => undefined,
        },
        playerDexNo: 25,
        boss: opts.boss ?? { species: 'Ho-Oh', dexNo: 250 },
        dungeonId: 'test',
        firstVisit: true,
        runSeed: 7,
        runId: 'run',
        script: new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Pal' },
        }),
        say: vi.fn(async (_lines: (string | StoryLine)[]) => {
            order.push('say');
            return {};
        }),
        partyChoice: async (asked: { optionKeys: string[] }) => asked.optionKeys[0],
        spawnLoneBoss: vi.fn(async () => (opts.body === false ? null : keeper)),
        spawn: vi.fn(async () => cast),
        passWithoutFight: async () => undefined,
        placeGoldenChest: async () => null,
        awardMoney: vi.fn(),
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: { tweens, cameras: { main: deepNoop() }, add: deepNoop() },
        progress: { whenLoaded: async () => undefined, isCleared: () => false },
        isActive: () => !revealed,
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
    } as unknown as BossEncounterContext;
    return { ctx, keeper, cast, heroSprite, exclaims, order, sfx };
}

const MOODS: readonly KeeperMood[] = ['loud', 'swift', 'solemn', 'calm', 'playful', 'unseen'];

/** A mood's cue, widened (the table is `as const`). */
const cueOf = (mood: KeeperMood): RevealCue => KEEPER_REVEAL_CUES[mood];

function bare(mood: KeeperMood, extra: Partial<KeeperSceneSpec> = {}): KeeperSceneSpec {
    return { mood, intro: [{ who: 'keeper', key: 'story.test.line' }], challenge: [], outro: [], ...extra };
}

function expectCue(sfx: { play: ReturnType<typeof vi.fn> }, cue: RevealCue) {
    if (!cue.sound) return;
    if (cue.volume === undefined) expect(sfx.play).toHaveBeenCalledWith(cue.sound);
    else expect(sfx.play).toHaveBeenCalledWith(cue.sound, { volume: cue.volume });
}

describe('the reveal beat', () => {
    it('gives every mood a sound, and a solemn arrival is quieter than the others but not silent', () => {
        for (const mood of MOODS) expect(cueOf(mood).sound, mood).toBeTruthy();
        const level = (mood: KeeperMood) => cueOf(mood).volume ?? 0.4;
        for (const mood of MOODS) if (mood !== 'solemn') expect(level('solemn')).toBeLessThan(level(mood));
        expect(level('solemn')).toBeGreaterThan(0);
    });

    it('pops the "!" over the arrival and plays its sound', async () => {
        const h = harness();
        await playRevealBeat(h.ctx, h.keeper, { sound: 'EVT_Roar' });
        expect(h.exclaims).toEqual([h.keeper.sprite]);
        expect(h.sfx.play).toHaveBeenCalledWith('EVT_Roar');
    });

    it('with no body, still plays the sound and pops the "!" over the hero', async () => {
        const h = harness();
        await playRevealBeat(h.ctx, null, { sound: 'EVT_Fade_White', volume: 0.2 });
        expect(h.exclaims).toEqual([h.heroSprite]);
        expect(h.sfx.play).toHaveBeenCalledWith('EVT_Fade_White', { volume: 0.2 });
    });

    for (const mood of MOODS) {
        it(`a ${mood} Keeper gets the "!" over itself, with its sound, before its first line`, async () => {
            const h = harness();
            await playKeeperIntro(h.ctx, bare(mood));
            expect(h.exclaims).toEqual([h.keeper.sprite]);
            expectCue(h.sfx, cueOf(mood));
            expect(h.order.indexOf('exclaim')).toBeLessThan(h.order.indexOf('say') === -1 ? Infinity : h.order.indexOf('say'));
        });

        it(`a ${mood} Keeper with no body still gets the beat, over the hero`, async () => {
            const h = harness({ body: false });
            await playKeeperIntro(h.ctx, { ...bare(mood), intro: [] });
            expect(h.exclaims[0]).toBe(h.heroSprite);
            expectCue(h.sfx, cueOf(mood));
        });
    }

    it('a second Keeper dashing in gets the "!" over itself, not over the hero', async () => {
        const h = harness();
        // Keep the visit alive past the Keeper's own reveal.
        (h.ctx as { isActive: () => boolean }).isActive = () => true;
        const spec = bare('solemn', {
            cast: [{ id: 'raikou', species: 'Raikou', dexNo: 243, offset: { x: 2, y: 0 } }],
            intro: [{ enter: 'raikou' }],
        });
        await playKeeperIntro(h.ctx, spec);
        expect(h.exclaims).toEqual([h.keeper.sprite, h.cast.sprite]);
        expectCue(h.sfx, KEEPER_REVEAL_CUES.swift);
    });

    it('the guardian template (Bidoof) pops its arrival "!" over the guardian, after the hero\'s look around', async () => {
        const h = harness({ boss: { species: 'Bidoof', dexNo: 399 } });
        await playBossIntro(h.ctx);
        expect(h.exclaims.slice(0, 2)).toEqual([h.heroSprite, h.keeper.sprite]);
        expect(TEMPLATE_REVEAL_CUE.sound).toBeNull();
        expect(h.sfx.play).toHaveBeenCalledWith('EVT_CH01_Transition');
    });

    /** Every intro a boss floor can play: each row's first and revisit scenes, and a story Keeper's two. */
    const intros = Object.entries(BOSS_ENCOUNTERS).flatMap(([id, row]) => [
        { name: `${id} first`, play: (ctx: BossEncounterContext) => row.first.intro(ctx) },
        { name: `${id} revisit`, play: (ctx: BossEncounterContext) => row.revisit.intro(ctx) },
        ...(row.story
            ? [
                  { name: `${id} story first`, play: (ctx: BossEncounterContext) => playKeeperIntro(ctx, row.story!.first) },
                  { name: `${id} story revisit`, play: (ctx: BossEncounterContext) => playKeeperIntro(ctx, row.story!.revisit) },
              ]
            : []),
    ]);

    it.each(intros)('$name pops a "!" over the boss as it arrives', async ({ play }) => {
        const h = harness();
        await play(h.ctx);
        expect(h.exclaims).toContain(h.keeper.sprite);
    });
});
