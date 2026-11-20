import { describe, expect, it, vi } from 'vitest';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BOSS_ENCOUNTERS } from '../config/boss-encounters.config';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import type { BossEncounterContext } from './boss-cutscene';
import { playKeeperIntro, type KeeperSceneSpec } from './keeper-scene';
import { OKIDOGI_FIRST, OKIDOGI_REVISIT } from './keeper-scenes.act4';

/**
 * A Keeper with no sprite anywhere on the CDN (Okidogi, 1014; Glastrier,
 * 896) never stands in its scene as the CDN's 0000 placeholder. The boss
 * floor's `spawnLoneBoss` gives it no body, the way the cast's `spawn`
 * already did, and the Keeper scene plays on without one: the lines, the
 * entrance sound, the fight's hand-off. (The FIGHT's body is another path,
 * `boss-floor.ts`'s boss spawn, and still the Substitute: a follow-up.)
 */

const ROCK_PATH = getDungeonById('rock-path');

/** `buildBossCutsceneCtx` over a stand-in scene (`cutscene-assets.spec.ts`'s pattern). */
async function bossCtx(dungeon: { id: string; boss: { species: string; dexNo: number } }) {
    const spawnCutsceneActor = vi.fn(async () => ({ sprite: {}, shadow: {}, destroy: vi.fn() }));
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        logger: { debug: vi.fn(), warn: vi.fn() },
        run: { dungeon: () => dungeon, runInstanceId: () => 1, runSeed: () => 7 },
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
    it('spawns no lone boss for Okidogi at Rock Path, and asks the CDN for nothing', async () => {
        expect(ROCK_PATH?.boss.species).toBe('Okidogi');
        expect(getPMDSpriteInfo('Okidogi').hasSprite).toBe(false);
        const { ctx, spawnCutsceneActor } = await bossCtx(ROCK_PATH!);
        await expect(ctx.spawnLoneBoss(ctx.bossTile)).resolves.toBeNull();
        expect(spawnCutsceneActor).not.toHaveBeenCalled();
    });

    it('still spawns a Keeper that has a sprite', async () => {
        const { ctx, spawnCutsceneActor } = await bossCtx({ id: 'mt-faraway', boss: { species: 'Ho-Oh', dexNo: 250 } });
        await expect(ctx.spawnLoneBoss(ctx.bossTile)).resolves.not.toBeNull();
        expect(spawnCutsceneActor.mock.calls[0]?.slice(0, 2)).toEqual(['Ho-Oh', ctx.bossTile]);
    });

    it('holds for every guardian with a boss encounter: a body exactly when the CDN has a sprite', async () => {
        const rows = Object.keys(BOSS_ENCOUNTERS)
            .map(id => getDungeonById(id))
            .filter((def): def is NonNullable<typeof def> => !!def);
        expect(rows.some(def => !getPMDSpriteInfo(def.boss.species).hasSprite)).toBe(true);
        for (const def of rows) {
            const { ctx, spawnCutsceneActor } = await bossCtx(def);
            const lone = await ctx.spawnLoneBoss(ctx.bossTile);
            const drawn = getPMDSpriteInfo(def.boss.species).hasSprite;
            expect({ id: def.id, body: lone !== null, asked: spawnCutsceneActor.mock.calls.length > 0 })
                .toEqual({ id: def.id, body: drawn, asked: drawn });
        }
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

function keeperHarness() {
    const said: string[] = [];
    const sfx = { play: vi.fn(async () => undefined) };
    const spawnLoneBoss = vi.fn(async () => null);
    const ctx = {
        director: noop(),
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
    return { ctx, said, sfx, spawnLoneBoss };
}

const keyOf = (line: unknown): string[] => (line && typeof line === 'object' && 'key' in line ? [(line as { key: string }).key] : []);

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
