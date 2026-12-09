import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { IDungeonAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { BOSS_ENCOUNTERS } from '../config/boss-encounters.config';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { createEntityStats } from '../lib/turn-system';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import type { BossEncounterContext } from './boss-cutscene';
import { playKeeperIntro, type KeeperSceneSpec } from './keeper-scene';
import { OKIDOGI_FIRST, OKIDOGI_REVISIT } from './keeper-scenes.act4';

/**
 * A boss with no sprite anywhere on the CDN (Okidogi, 1014; Glastrier, 896;
 * Zarude, Wo-Chien, Chien-Pao) still STANDS, as the placeholder, with its
 * name over it (owner R7, 2026-11-28, point 167: "it would be nice to at
 * least have the name of the pokemon above the missing sprite so we can at
 * least know who we are up against. In cutscenes, missing pokemon sprites
 * should still appear instead of being invisible").
 *
 * This reverses #1598, which gave such a Keeper no body in its scene. Now:
 * the boss floor's `spawnLoneBoss` and the cast's `spawn` stage it like any
 * other species (`spawnCutsceneActor` draws the placeholder and writes the
 * name), the reveal beat's "!" lands on that body, and the fight's body
 * (`spawnBosses`, `EnemyEntity.showNameplate`) carries the name too. A
 * Keeper whose body a slow link never delivered still plays its scene with
 * none, which the last block holds.
 */

const ROCK_PATH = getDungeonById('rock-path');

/** `buildBossCutsceneCtx` over a stand-in scene (`cutscene-assets.spec.ts`'s pattern). */
async function bossCtx(dungeon: { id: string; boss: { species: string; dexNo: number } }) {
    const spawnCutsceneActor = vi.fn(async (_species: string, _pos: { x: number; y: number }) => ({ sprite: {}, shadow: {}, destroy: vi.fn() }));
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        logger: { debug: vi.fn(), warn: vi.fn() },
        run: { dungeon: () => dungeon, runInstanceId: () => 1, runSeed: () => 7, dl: () => 3 },
        bossArena: { playerSpawn: { x: 5, y: 9 }, bossSpawns: [{ x: 5, y: 3 }] },
        player: { sprite: {} },
        currentPokemonId: '0025',
        buildDungeonStoryScript: async () => ({}),
        spawnCutsceneActor,
    }) as Record<string, unknown>;
    const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor as unknown as {
        buildBossCutsceneCtx(): Promise<BossEncounterContext | null>;
    };
    const ctx = await floor.buildBossCutsceneCtx();
    if (!ctx) throw new Error('no boss cutscene context');
    return { ctx, spawnCutsceneActor };
}

describe("BossFloor's lone boss for a Keeper with no sprite", () => {
    it('stages Okidogi at Rock Path as the placeholder body', async () => {
        expect(ROCK_PATH?.boss.species).toBe('Okidogi');
        expect(getPMDSpriteInfo('Okidogi').hasSprite).toBe(false);
        const { ctx, spawnCutsceneActor } = await bossCtx(ROCK_PATH!);
        await expect(ctx.spawnLoneBoss(ctx.bossTile)).resolves.not.toBeNull();
        expect(spawnCutsceneActor.mock.calls[0]?.slice(0, 2)).toEqual(['Okidogi', ctx.bossTile]);
    });

    it('stages a sprite-less member of the cast too (Glastrier), rather than leaving it invisible', async () => {
        expect(getPMDSpriteInfo('Glastrier').hasSprite).toBe(false);
        const { ctx, spawnCutsceneActor } = await bossCtx(ROCK_PATH!);
        await expect(ctx.spawn('Glastrier', { x: 4, y: 3 })).resolves.not.toBeNull();
        expect(spawnCutsceneActor.mock.calls[0]?.[0]).toBe('Glastrier');
    });

    it('still spawns a Keeper that has a sprite', async () => {
        const { ctx, spawnCutsceneActor } = await bossCtx({ id: 'mt-faraway', boss: { species: 'Ho-Oh', dexNo: 250 } });
        await expect(ctx.spawnLoneBoss(ctx.bossTile)).resolves.not.toBeNull();
        expect(spawnCutsceneActor.mock.calls[0]?.slice(0, 2)).toEqual(['Ho-Oh', ctx.bossTile]);
    });

    it('holds for every guardian with a boss encounter: a body whether or not the CDN has a sprite', async () => {
        const rows = Object.keys(BOSS_ENCOUNTERS)
            .map(id => getDungeonById(id))
            .filter((def): def is NonNullable<typeof def> => !!def);
        expect(rows.some(def => !getPMDSpriteInfo(def.boss.species).hasSprite)).toBe(true);
        for (const def of rows) {
            const { ctx, spawnCutsceneActor } = await bossCtx(def);
            const lone = await ctx.spawnLoneBoss(ctx.bossTile);
            expect({ id: def.id, body: lone !== null, asked: spawnCutsceneActor.mock.calls[0]?.[0] })
                .toEqual({ id: def.id, body: true, asked: def.boss.species });
        }
    });
});

/** A sprite double with what a body and its nameplate read, and its own `destroy` event. */
function fakeBody(scene: object, x = 120, y = 72) {
    const onDestroy = new Set<() => void>();
    const body = {
        x, y, alpha: 1, visible: true, depth: 5, height: 32, displayOriginY: 16, scaleY: 1,
        displayHeight: 32,
        texture: { key: '__DEFAULT', frames: {}, getSourceImage: () => null },
        scene: scene as object | undefined,
        once: (event: string, fn: () => void) => { if (event === 'destroy') onDestroy.add(fn); },
        off: (event: string, fn: () => void) => { if (event === 'destroy') onDestroy.delete(fn); },
        setDepth: () => body,
        destroy: () => {
            body.scene = undefined;
            for (const fn of [...onDestroy]) fn();
        },
    };
    return body;
}

/** A scene double with frame events and the `add.text` a readable label is made through; `texts` is every label it made. */
function textScene() {
    const texts: { text: string; scene: object | null; destroy(): void }[] = [];
    const listeners = new Set<() => void>();
    const scene: Record<string, unknown> = {
        cameras: { main: { zoom: 3 } },
        events: {
            on: (event: string, fn: () => void) => { if (event === 'postupdate') listeners.add(fn); },
            off: (event: string, fn: () => void) => { listeners.delete(fn); },
        },
        add: {
            text: (_x: number, _y: number, text: string, style: { resolution: number }) => {
                const label = {
                    text, style: { ...style }, scaleX: 1, scaleY: 1, active: true, displayHeight: 12,
                    scene: scene as object | null,
                    setResolution: () => label, setScale: () => label, setOrigin: () => label,
                    setPosition: () => label, setAlpha: () => label, setVisible: () => label, setDepth: () => label,
                    setText: () => label, once: () => undefined,
                    destroy: () => { label.scene = null; },
                };
                texts.push(label);
                return label;
            },
        },
    };
    return { scene, texts, listening: () => listeners.size };
}

describe("The placeholder's nameplate", () => {
    it("is written over a cutscene actor with no sprite, by `spawnCutsceneActor`, and leaves with it", async () => {
        const { scene, texts, listening } = textScene();
        const bodies: ReturnType<typeof fakeBody>[] = [];
        Object.assign(scene, {
            cutsceneStage: {
                ensureLoaded: async () => undefined,
                spawn: async () => {
                    const body = fakeBody(scene);
                    bodies.push(body);
                    return { sprite: body, shadow: fakeBody(scene), destroy: () => body.destroy() };
                },
            },
        });
        const spawn = (DungeonScene.prototype as unknown as {
            spawnCutsceneActor(this: object, species: string, pos: { x: number; y: number }): Promise<{ destroy(): void } | null>;
        }).spawnCutsceneActor;

        const okidogi = await spawn.call(scene, 'Okidogi', { x: 5, y: 3 });
        expect(texts.map(t => t.text)).toEqual(['Okidogi']);
        await spawn.call(scene, 'Ho-Oh', { x: 6, y: 3 });
        expect(texts.map(t => t.text), 'a species with its own sprite is not labeled').toEqual(['Okidogi']);

        okidogi!.destroy();
        expect(texts[0].scene).toBeNull();
        expect(listening()).toBe(0);
    });

    it("is written over the fight's body when the guardian is drawn as the placeholder", () => {
        const { scene, texts } = textScene();
        const driver = {
            initSprites: (x: number, y: number) => ({ sprite: fakeBody(scene, x, y), shadow: fakeBody(scene, x, y) }),
            ensureAnimations: () => undefined,
            setIdle: () => undefined,
        } as unknown as IDungeonAnimationDriver;
        const build = (species: string) => new EnemyEntity(
            'boss-0', species, getPMDSpriteInfo(species).spriteId, { x: 5, y: 3 },
            scene as unknown as Phaser.Scene, driver, createEntityStats(species, 40), [],
        );

        const okidogi = build('Okidogi');
        expect(okidogi.pokemonId).toBe('0000');
        okidogi.showNameplate();
        okidogi.showNameplate(); // once
        expect(okidogi.nameplateText()).toBe('Okidogi');
        expect(texts.map(t => t.text)).toEqual(['Okidogi']);

        const hoOh = build('Ho-Oh');
        hoOh.showNameplate();
        expect(hoOh.nameplateText()).toBeNull();
        expect(texts).toHaveLength(1);

        okidogi.destroy();
        expect(okidogi.nameplateText()).toBeNull();
        expect(texts[0].scene).toBeNull();
    });
});

/** Every director/music call resolves at once (`keeper-scenes.latias.spec.ts`'s harness). */
function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

/** The Phaser scene a mood pokes (camera, tweens): every call returns another. */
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

function keeperHarness(lone: { sprite: object } | null = null) {
    const said: string[] = [];
    const sfx = { play: vi.fn(async () => undefined) };
    const spawnLoneBoss = vi.fn(async () => lone);
    const exclaim = vi.fn(async () => undefined);
    const director = new Proxy({}, { get: (_t, prop) => (prop === 'exclaim' ? exclaim : () => Promise.resolve()) });
    const ctx = {
        director,
        music: noop(),
        sfx,
        player: { sprite: {}, turnLocked: false, cinematicWalkTo: async () => undefined, face: () => undefined },
        playerDexNo: 25,
        boss: { rosterId: 'boss', species: 'Okidogi', dexNo: 1014, level: 60 },
        dungeonId: 'rock-path',
        script: new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Pal' },
        }),
        say: async (lines: (string | StoryLine)[]) => {
            for (const line of lines) if (typeof line !== 'string') said.push(line.text);
            return {};
        },
        partyChoice: async (asked: { optionKeys: string[] }) => asked.optionKeys[0],
        spawnLoneBoss,
        spawn: async () => null,
        passWithoutFight: async () => undefined,
        awardMoney: vi.fn(),
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: deepNoop(),
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
    } as unknown as BossEncounterContext;
    return { ctx, said, sfx, spawnLoneBoss, exclaim };
}

const keyOf = (line: unknown): string[] => (line && typeof line === 'object' && 'key' in line ? [(line as { key: string }).key] : []);

describe("Okidogi's Keeper scene over its placeholder body", () => {
    for (const [name, spec] of [['first', OKIDOGI_FIRST], ['revisit', OKIDOGI_REVISIT]] as const) {
        it(`lands the reveal beat's "!" on the body in the ${name} intro`, async () => {
            const body = { sprite: { x: 120, y: 48, displayHeight: 32 }, shadow: {}, destroy: vi.fn() };
            const { ctx, exclaim, said } = keeperHarness(body);
            await playKeeperIntro(ctx, spec);
            expect(exclaim).toHaveBeenCalledWith(body.sprite);
            expect(exclaim).not.toHaveBeenCalledWith(ctx.player.sprite);
            for (const key of spec.challenge.flatMap(keyOf)) expect(said).toContain(key);
        });
    }
});

// A body a slow link never delivered (`spawnLoneBoss` gave null) is the one
// way a Keeper has none now; its scene still plays to the end.
describe('A Keeper scene with no lone boss', () => {
    for (const [name, spec] of [['first', OKIDOGI_FIRST], ['revisit', OKIDOGI_REVISIT]] as const) {
        it(`plays Okidogi's ${name} intro through to the challenge with no body`, async () => {
            const { ctx, said, spawnLoneBoss } = keeperHarness();
            await playKeeperIntro(ctx, spec);
            expect(spawnLoneBoss).toHaveBeenCalledTimes(1);
            expect(said.length).toBeGreaterThan(0);
            for (const key of spec.challenge.flatMap(keyOf)) expect(said).toContain(key);
        });
    }

    for (const mood of ['calm', 'loud', 'swift', 'solemn', 'playful', 'unseen'] as const) {
        it(`plays the entrance sound of a ${mood} arrival without a body`, async () => {
            const { ctx, sfx } = keeperHarness();
            const spec = { mood, entranceSfx: 'EVT_Test_Entrance', intro: [], challenge: [], outro: [] } as unknown as KeeperSceneSpec;
            await playKeeperIntro(ctx, spec);
            expect(sfx.play).toHaveBeenCalledWith('EVT_Test_Entrance');
        });
    }
});
