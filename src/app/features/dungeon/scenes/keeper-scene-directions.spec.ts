import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { BOSS_CUTSCENE_BGM, BOSS_INTRO_BGM } from '../../../shared/config/music-registry';
import { DUNGEON_ACTOR_DEPTH, DUNGEON_ACTOR_DEPTH_SPAN, dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import type { BossEncounterContext, CutsceneBody } from './boss-cutscene';
import {
    isKeeperDirection,
    isKeeperStagingDirection,
    keeperSceneKeys,
    keeperSceneMusic,
    playKeeperIntro,
    playKeeperOutro,
    type KeeperBeat,
    type KeeperSceneSpec,
} from './keeper-scene';
import { BOSS_REWARD_GIVEN_KEY } from '../lib/boss-story-reward';
import { AMBIENCE_TRACKS } from '../../../core/services/ambience/ambience-registry';
import * as ACT3 from './keeper-scenes.act3';
import * as ACT4 from './keeper-scenes.act4';
import { keeperSceneAnimations } from './cutscene-assets';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';

/**
 * The runner's in-dialogue directions (`KeeperStagingDirection`): walk,
 * face, emote, pan, shake, flash, anim and rings, each played between two boxes on
 * the body it names, under Reduce motion as the ticket says (walks snap,
 * shakes go), and never through the party vote.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const BOSS_TILE = { x: 5, y: 2 };

interface FakePart {
    x: number;
    y: number;
    active: boolean;
    displayHeight: number;
    setAlpha: ReturnType<typeof vi.fn>;
    setPosition(x: number, y: number): FakePart;
}

function part(x: number, y: number): FakePart {
    return {
        x,
        y,
        active: true,
        displayHeight: 24,
        setAlpha: vi.fn(),
        setPosition(nx: number, ny: number) {
            this.x = nx;
            this.y = ny;
            return this;
        },
    };
}

function actorAt(tile: { x: number; y: number }, manifest: readonly string[] = ['Idle', 'Walk', 'Nod']) {
    const sprite = part(tileToWorld(tile.x), tileToWorld(tile.y));
    const shadow = part(sprite.x, sprite.y);
    const driver = {
        playWalk: vi.fn(),
        setIdle: vi.fn(),
        playNamed: vi.fn(),
        hasAnimationInManifest: (name: string) => manifest.includes(name),
        getAnimDurationMs: () => 300,
        preloadAnimations: vi.fn(async () => undefined),
    };
    return { sprite, shadow, driver, destroy: vi.fn() };
}

function harness(opts: { reduced?: boolean; partner?: CutsceneBody | null; cast?: boolean } = {}) {
    const said: string[] = [];
    const batches: string[][] = [];
    const keeper = actorAt(BOSS_TILE);
    const cub = actorAt({ x: BOSS_TILE.x + 2, y: BOSS_TILE.y });
    const tweens = {
        add: vi.fn((config: { targets: FakePart | FakePart[]; x?: number; y?: number; onComplete?: () => void }) => {
            for (const target of [config.targets].flat()) {
                if (config.x !== undefined) target.x = config.x;
                if (config.y !== undefined) target.y = config.y;
            }
            config.onComplete?.();
        }),
        killTweensOf: vi.fn(),
    };
    const camera = { stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn(), fadeOut: vi.fn() };
    const director = {
        rumble: vi.fn(() => 0),
        wait: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        fadeToWhite: vi.fn(async () => undefined),
        fadeFromWhite: vi.fn(async () => undefined),
        stripeWipe: vi.fn(async () => undefined),
        clearStripes: vi.fn(),
        exclaim: vi.fn(async () => undefined),
        emote: vi.fn(async () => undefined),
        sparkle: vi.fn(async () => undefined),
        panTo: vi.fn(async () => undefined),
    };
    const heroSprite = part(tileToWorld(5), tileToWorld(5));
    const player = {
        sprite: heroSprite,
        turnLocked: false,
        direction: 'up',
        currentGridPosition: { x: 5, y: 5 },
        cinematicWalkTo: vi.fn(async () => undefined),
        cinematicStandAt: vi.fn(),
        cinematicPlayOnce: vi.fn(async () => undefined),
        preloadAnimations: vi.fn(async () => undefined),
        face: vi.fn(),
    };
    const partyChoice = vi.fn(async (asked: { optionKeys: string[] }) => asked.optionKeys[0]);
    const reframe = vi.fn();
    const declareKeeperAnimations = vi.fn();
    const spawnLoneBoss = vi.fn(async () => keeper);
    const ctx = {
        director,
        music: { play: vi.fn(), stop: vi.fn(async () => undefined) },
        sfx: { play: vi.fn(async () => undefined) },
        player,
        playerDexNo: HERO.dexNo,
        boss: { species: 'Raikou', dexNo: 243 },
        dungeonId: 'test',
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        say: async (lines: (string | StoryLine)[]) => {
            const batch = lines.flatMap(line => (typeof line === 'string' ? [] : [line.text]));
            batches.push(batch);
            said.push(...batch);
            return {};
        },
        partyChoice,
        spawnLoneBoss,
        spawn: vi.fn(async () => cub),
        passWithoutFight: async () => undefined,
        awardMoney: vi.fn(),
        dungeonLevel: 50,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: BOSS_TILE,
        scene: { tweens, cameras: { main: camera } },
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
        reducedMotion: () => opts.reduced ?? false,
        partnerBody: () => opts.partner ?? null,
        reframe,
        declareKeeperAnimations,
    } as unknown as BossEncounterContext;
    return { ctx, said, batches, keeper, cub, tweens, camera, director, player, partyChoice, reframe, declareKeeperAnimations, spawnLoneBoss };
}

const line = (key: string): KeeperBeat => ({ who: 'keeper', key });

function spec(intro: KeeperBeat[], extra: Partial<KeeperSceneSpec> = {}): KeeperSceneSpec {
    return { mood: 'calm', intro, challenge: [], outro: [], ...extra };
}

const CUB = { id: 'cub', species: 'Pichu', dexNo: 172, offset: { x: 2, y: 0 }, present: true } as const;

function fakePartner(): CutsceneBody & { calls: string[] } {
    const calls: string[] = [];
    return {
        calls,
        target: () => ({ x: tileToWorld(4), y: tileToWorld(5), displayHeight: 24 }),
        facing: () => 'up',
        face: direction => void calls.push(`face:${direction}`),
        walkTo: async (tile, { snap }) => void calls.push(`walk:${tile.x},${tile.y}:${snap ? 'snap' : 'walk'}`),
        playOnce: async (name, fallback) => void calls.push(`anim:${name}/${fallback ?? '-'}`),
        preloadAnimations: async () => undefined,
    };
}

describe('Keeper staging directions: the contract', () => {
    const all: KeeperBeat[] = [
        { walk: 'keeper', to: { x: 0, y: 1 } },
        { face: 'hero', to: 'keeper' },
        { emote: 'partner', glyph: '!' },
        { pan: 'keeper' },
        { shake: 'light' },
        { flash: 1 },
        { anim: 'cub', name: 'Nod', fallback: 'Idle' },
        { rings: 'sea' },
    ];

    it('reads every new kind as a direction, and a staging one, never as a line', () => {
        for (const entry of all) {
            expect(isKeeperDirection(entry)).toBe(true);
            if (isKeeperDirection(entry)) expect(isKeeperStagingDirection(entry)).toBe(true);
        }
        expect(isKeeperDirection(line('k'))).toBe(false);
        expect(isKeeperStagingDirection({ enter: 'cub' })).toBe(false);
    });

    it('carries no i18n key of its own', () => {
        expect(keeperSceneKeys(spec([line('a'), ...all, line('b')]))).toEqual(['a', 'b']);
    });

    it('closes the box batch, stages, and opens the next, with no vote', async () => {
        const { ctx, batches, partyChoice } = harness({ partner: fakePartner() });
        await playKeeperIntro(ctx, spec([line('a'), line('b'), ...all, line('c')], { cast: [CUB] }));
        expect(batches).toEqual([['a', 'b'], ['c']]);
        expect(partyChoice).not.toHaveBeenCalled();
    });

    it("declares the scene's animations before the Keeper is spawned", async () => {
        const { ctx, declareKeeperAnimations, spawnLoneBoss } = harness();
        const scene = spec([line('a')]);
        await playKeeperIntro(ctx, scene);
        expect(declareKeeperAnimations).toHaveBeenCalledWith(scene);
        expect(declareKeeperAnimations.mock.invocationCallOrder[0]).toBeLessThan(spawnLoneBoss.mock.invocationCallOrder[0]);
        declareKeeperAnimations.mockClear();
        await playKeeperOutro(ctx, scene);
        expect(declareKeeperAnimations).toHaveBeenCalledWith(scene);
    });
});

describe('{ walk }', () => {
    it('walks a cast member to its tile, an offset from the Keeper, and stands it facing the way it went', async () => {
        const { ctx, cub } = harness();
        await playKeeperIntro(ctx, spec([{ walk: 'cub', to: { x: 2, y: 2 } }], { cast: [CUB] }));
        expect(cub.sprite.x).toBe(tileToWorld(BOSS_TILE.x + 2));
        expect(cub.sprite.y).toBe(tileToWorld(BOSS_TILE.y + 2));
        expect(cub.shadow.y).toBe(cub.sprite.y);
        expect(cub.driver.playWalk).toHaveBeenCalledWith('down');
        expect(cub.driver.setIdle).toHaveBeenLastCalledWith('down');
    });

    it('walks the hero on the grid and the Partner through its own body', async () => {
        const partner = fakePartner();
        const { ctx, player } = harness({ partner });
        await playKeeperIntro(ctx, spec([{ walk: 'hero', to: { x: -1, y: 2 } }, { walk: 'partner', to: { x: 1, y: 2 } }]));
        expect(player.cinematicWalkTo).toHaveBeenLastCalledWith(BOSS_TILE.x - 1, BOSS_TILE.y + 2, BALANCE.keeperDirections.walkPxPerSec);
        expect(player.cinematicStandAt).not.toHaveBeenCalled();
        expect(partner.calls).toContain(`walk:${BOSS_TILE.x + 1},${BOSS_TILE.y + 2}:walk`);
    });

    it('snaps every body to its end point under Reduce motion', async () => {
        const partner = fakePartner();
        const { ctx, cub, player, tweens } = harness({ reduced: true, partner });
        await playKeeperIntro(
            ctx,
            spec(
                [
                    { walk: 'cub', to: { x: -2, y: 0 } },
                    { walk: 'hero', to: { x: 0, y: 2 } },
                    { walk: 'partner', to: { x: 1, y: 1 } },
                ],
                { cast: [CUB] },
            ),
        );
        expect(cub.sprite.x).toBe(tileToWorld(BOSS_TILE.x - 2));
        expect(cub.driver.playWalk).not.toHaveBeenCalled();
        expect(cub.driver.setIdle).toHaveBeenLastCalledWith('left');
        const walked = tweens.add.mock.calls.filter(([config]) => [config.targets].flat().includes(cub.sprite));
        expect(walked).toEqual([]);
        expect(player.cinematicStandAt).toHaveBeenCalledWith(BOSS_TILE.x, BOSS_TILE.y + 2, 'up');
        // The walk-in is the scene's, not a direction: only that one walks.
        expect(player.cinematicWalkTo).toHaveBeenCalledTimes(1);
        expect(partner.calls).toContain(`walk:${BOSS_TILE.x + 1},${BOSS_TILE.y + 1}:snap`);
    });

    it('skips a body that is not on stage and says the scene anyway', async () => {
        const { ctx, said } = harness();
        await playKeeperIntro(
            ctx,
            spec([{ walk: 'cub', to: { x: 1, y: 0 } }, { walk: 'partner', to: { x: 1, y: 0 } }, { anim: 'partner', name: 'Nod' }, line('a')]),
        );
        expect(said).toEqual(['a']);
    });
});

describe('{ face }, { emote }, { anim }', () => {
    it('turns a body to a direction, or toward a lead', async () => {
        const { ctx, keeper, player } = harness();
        await playKeeperIntro(ctx, spec([{ face: 'keeper', to: 'left' }, { face: 'hero', to: 'keeper' }, { face: 'keeper', to: 'hero' }]));
        expect(keeper.driver.setIdle).toHaveBeenCalledWith('left');
        expect(player.face).toHaveBeenLastCalledWith('up');
        expect(keeper.driver.setIdle).toHaveBeenLastCalledWith('down');
    });

    it("pops the glyph over the body it names", async () => {
        const { ctx, director, keeper, player } = harness();
        await playKeeperIntro(ctx, spec([{ emote: 'keeper', glyph: '♪' }, { emote: 'hero', glyph: '?' }]));
        expect(director.emote).toHaveBeenCalledWith(keeper.sprite, '♪', BALANCE.keeperDirections.emoteHoldMs);
        expect(director.emote).toHaveBeenCalledWith(player.sprite, '?', BALANCE.keeperDirections.emoteHoldMs);
    });

    it('plays the named one-shot, its fallback when the manifest lacks it, and nothing with neither', async () => {
        const { ctx, keeper, cub } = harness();
        await playKeeperIntro(
            ctx,
            spec(
                [
                    { anim: 'keeper', name: 'Nod' },
                    { anim: 'cub', name: 'Hop', fallback: 'Nod' },
                    { anim: 'cub', name: 'Hop', fallback: 'Dance' },
                ],
                { cast: [CUB] },
            ),
        );
        expect(keeper.driver.playNamed).toHaveBeenCalledWith('Nod', 'down');
        expect(cub.driver.playNamed.mock.calls).toEqual([['Nod', 'down']]);
        expect(keeper.driver.setIdle).toHaveBeenLastCalledWith('down');
    });

    it('hands the hero and the Partner their one-shot with its fallback', async () => {
        const partner = fakePartner();
        const { ctx, player } = harness({ partner });
        await playKeeperIntro(ctx, spec([{ anim: 'hero', name: 'Pose', fallback: 'Nod' }, { anim: 'partner', name: 'Hop' }]));
        expect(player.cinematicPlayOnce).toHaveBeenCalledWith('Pose', 'Nod', BALANCE.keeperDirections.animMaxMs);
        expect(partner.calls).toContain('anim:Hop/-');
    });
});

describe('{ dance } (the little dance, doc 71 §15 item 9)', () => {
    /** The Keeper's driver as `PMDAnimationDriver` has it: a frame it can hold, and Hop in its manifest. */
    function dancing(h: ReturnType<typeof harness>) {
        const holds: string[] = [];
        Object.assign(h.keeper.driver, {
            holdFrame: vi.fn((name: string, direction: string, frame: number) => (holds.push(`${name} ${direction} ${frame}`), true)),
            getWalkFrameCount: () => 4,
            hasAnimationInManifest: () => true,
        });
        return holds;
    }

    it("is a staging direction with no key of its own; a shade's dance is the block's, not the runner's", () => {
        expect(isKeeperDirection({ dance: 'hero' })).toBe(true);
        expect(isKeeperStagingDirection({ dance: 'hero' })).toBe(true);
        expect(isKeeperStagingDirection({ shade: 'them', dance: true })).toBe(false);
        expect(keeperSceneKeys(spec([line('a'), { dance: 'keeper' }, line('b')]))).toEqual(['a', 'b']);
    });

    it('dances a staged body where it stands: two held walk frames, the hop facing the way it faces, then rest', async () => {
        const h = harness();
        const holds = dancing(h);
        await playKeeperIntro(h.ctx, spec([line('a'), { face: 'keeper', to: 'left' }, { dance: 'keeper' }, line('b')]));
        expect(holds).toEqual(['Walk left 1', 'Walk right 3']);
        expect(h.keeper.driver.playNamed).toHaveBeenCalledExactlyOnceWith('Hop', 'left');
        expect(h.keeper.driver.setIdle).toHaveBeenLastCalledWith('left');
        expect({ x: h.keeper.sprite.x, y: h.keeper.sprite.y }).toEqual({ x: tileToWorld(BOSS_TILE.x), y: tileToWorld(BOSS_TILE.y) });
        expect(h.batches).toEqual([['a'], ['b']]);
    });

    it('is the two-step only under Reduce motion: no hop', async () => {
        const h = harness({ reduced: true });
        const holds = dancing(h);
        await playKeeperIntro(h.ctx, spec([{ dance: 'keeper' }]));
        expect(holds).toEqual(['Walk left 1', 'Walk right 3']);
        expect(h.keeper.driver.playNamed).not.toHaveBeenCalled();
    });

    it('hands the hero and the Partner their dance, and the Reduce motion setting with it', async () => {
        const partner = Object.assign(fakePartner(), { dance: vi.fn(async () => undefined) });
        const h = harness({ partner, reduced: true });
        const cinematicDance = vi.fn(async () => undefined);
        Object.assign(h.player, { cinematicDance });
        await playKeeperIntro(h.ctx, spec([{ dance: 'hero' }, { dance: 'partner' }]));
        expect(cinematicDance).toHaveBeenCalledWith(true);
        expect(partner.dance).toHaveBeenCalledWith({ reducedMotion: true });
    });

    it('declares Walk and Hop for every body a dance names, and nothing for one it does not', () => {
        const declared = keeperSceneAnimations(spec([{ dance: 'cub' }, { dance: 'hero' }], { cast: [CUB] }), 'Raikou');
        expect(declared.stage).toEqual([
            { species: 'Raikou', animations: [...CUTSCENE_WALK_ANIMATIONS] },
            { species: CUB.species, animations: [...new Set([...CUTSCENE_WALK_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS])] },
        ]);
        expect(declared.hero).toEqual([...LITTLE_DANCE_ANIMATIONS].sort());
        expect(declared.partner).toEqual([]);
    });
});

describe('{ pan }, { shake }, { flash }', () => {
    it('pans onto a body, and the block end hands the camera back', async () => {
        const { ctx, director, keeper, reframe } = harness();
        await playKeeperIntro(ctx, spec([{ pan: 'keeper' }, line('a')]));
        expect(director.panTo).toHaveBeenCalledWith({ x: keeper.sprite.x, y: keeper.sprite.y }, BALANCE.keeperDirections.panMs);
        expect(reframe).toHaveBeenCalledTimes(1);
    });

    it('cuts the pan under Reduce motion', async () => {
        const { ctx, director, camera, keeper } = harness({ reduced: true });
        await playKeeperIntro(ctx, spec([{ pan: 'keeper' }]));
        expect(director.panTo).not.toHaveBeenCalled();
        expect(camera.centerOn).toHaveBeenCalledWith(keeper.sprite.x, keeper.sprite.y);
    });

    it('aims a pan where the boss floor holds the camera on the map, cut or eased', async () => {
        // The floor's answer (`BossSceneCamera.clampTarget`): a body by the
        // wall is looked at from where the view meets the arena's edge.
        const held = { x: 192, y: 204 };
        const eased = harness();
        const easedCtx = { ...eased.ctx, cameraTarget: vi.fn(() => held) };
        await playKeeperIntro(easedCtx, spec([{ pan: 'keeper' }]));
        expect(easedCtx.cameraTarget).toHaveBeenCalledWith(expect.objectContaining({ x: eased.keeper.sprite.x, y: eased.keeper.sprite.y }));
        expect(eased.director.panTo).toHaveBeenCalledWith(held, BALANCE.keeperDirections.panMs);
        const cut = harness({ reduced: true });
        await playKeeperIntro({ ...cut.ctx, cameraTarget: () => held }, spec([{ pan: 'keeper' }]));
        expect(cut.camera.centerOn).toHaveBeenCalledWith(held.x, held.y);
    });

    it('does not reframe a block that never panned', async () => {
        const { ctx, reframe } = harness();
        await playKeeperIntro(ctx, spec([line('a'), { shake: 'light' }]));
        expect(reframe).not.toHaveBeenCalled();
    });

    it('rumbles by its weight (the one soft rumble), and not at all under Reduce motion', async () => {
        const moving = harness();
        await playKeeperIntro(moving.ctx, spec([{ shake: 'heavy' }]));
        expect(moving.director.rumble).toHaveBeenCalledWith('heavy', { reducedMotion: false });
        const still = harness({ reduced: true });
        await playKeeperIntro(still.ctx, spec([{ shake: 'heavy' }]));
        // Whatever the arrival asks for is asked with Reduce motion on, which the director drops.
        expect(still.director.rumble.mock.calls.every(call => (call as unknown[])[1] !== undefined
            && ((call as unknown[])[1] as { reducedMotion?: boolean }).reducedMotion === true)).toBe(true);
    });

    it('flashes white once or twice', async () => {
        const { ctx, director } = harness();
        await playKeeperIntro(ctx, spec([{ flash: 2 }]));
        const { ms, gapMs } = BALANCE.keeperDirections.flash;
        expect(director.flashWhite).toHaveBeenCalledWith(2, ms, gapMs);
    });
});

/** What a drawable stand-in scene made: every graphics and image, with the calls each took. */
interface Drawn {
    kind: string;
    calls: string[];
    active: boolean;
}

/**
 * Give a harness's scene what the set pieces draw with (graphics, images,
 * a clock, counters that finish at once) and its camera a size.
 */
function drawable(h: ReturnType<typeof harness>, opts: { textures?: readonly string[] } = {}): Drawn[] {
    const drawn: Drawn[] = [];
    const object = (kind: string) => {
        const o = { kind, calls: [] as string[], active: true } as Drawn & Record<string, unknown>;
        for (const name of ['setPosition', 'setScale', 'setScrollFactor', 'setDepth', 'setBlendMode', 'setOrigin', 'setAlpha', 'setAngle', 'clear', 'fillStyle', 'fillCircle', 'fillEllipse', 'fillRect', 'fillTriangle', 'lineStyle', 'lineBetween', 'strokeEllipse', 'beginPath', 'moveTo', 'lineTo', 'strokePath']) {
            o[name] = (...args: unknown[]) => {
                o.calls.push(`${name}(${args.join(',')})`);
                return o;
            };
        }
        o['destroy'] = () => void (o.active = false);
        drawn.push(o);
        return o;
    };
    const scene = h.ctx.scene as unknown as Record<string, unknown> & { tweens: Record<string, unknown> };
    scene['add'] = { graphics: () => object('graphics'), image: (x: number, y: number, key: string) => object(`image:${key}@${x},${y}`) };
    scene['time'] = { now: 0, delayedCall: (_ms: number, fn: () => void) => (fn(), { remove: () => undefined }) };
    scene['textures'] = { exists: (key: string) => (opts.textures ?? []).includes(key) };
    scene['assetUrl'] = (path: string) => `https://cdn.test/${path}`;
    // A loader that never delivers: a file not in `textures` is given up on at the (instant) timeout.
    const ignore = () => undefined;
    scene['load'] = { once: ignore, on: ignore, off: ignore, image: ignore, isLoading: () => false, start: ignore };
    // The harness's tweens land x and y; these land every number they name (a fade, the fire's level).
    const add = scene.tweens['add'] as (config: Record<string, unknown>) => void;
    scene.tweens['add'] = (config: Record<string, unknown> & { targets: object }) => {
        for (const target of [config['targets']].flat() as Record<string, unknown>[]) {
            for (const key of ['alpha', 'level']) if (typeof config[key] === 'number') target[key] = config[key];
        }
        add(config);
    };
    scene.tweens['addCounter'] = (config: { onComplete?: () => void; repeat?: number }) => {
        if (config.repeat !== -1) config.onComplete?.();
        return { stop: () => undefined };
    };
    Object.assign(h.camera, { width: 1280, height: 720, zoom: 4, worldView: { y: 0 } });
    return drawn;
}

describe('{ rings }', () => {
    it("plays the look on the Keeper, behind every Pokémon, across the film's share of the view", async () => {
        const h = harness();
        const drawn = drawable(h);
        await playKeeperIntro(h.ctx, spec([line('a'), { rings: 'sea' }, line('b')]));
        const rings = drawn.filter(o => o.kind === 'graphics');
        expect(rings).toHaveLength(1);
        expect(rings[0].calls).toEqual(
            expect.arrayContaining([
                `setPosition(${h.keeper.sprite.x},${h.keeper.sprite.y})`,
                `setScale(${1280 / 4 / 1920})`,
                'setScrollFactor(1)',
                `setDepth(${DUNGEON_ACTOR_DEPTH - 0.5})`,
                'setBlendMode(ADD)',
            ]),
        );
        expect(rings[0].active).toBe(false);
        expect(h.batches).toEqual([['a'], ['b']]);
    });

    it('plays on the body `on` names, and skips one that is not on stage', async () => {
        const h = harness();
        const drawn = drawable(h);
        await playKeeperIntro(h.ctx, spec([{ rings: 'storm', on: 'cub' }, { rings: 'magma', on: 'nobody' }], { cast: [CUB] }));
        const rings = drawn.filter(o => o.kind === 'graphics');
        expect(rings).toHaveLength(1);
        expect(rings[0].calls).toContain(`setPosition(${h.cub.sprite.x},${h.cub.sprite.y})`);
    });

    it('holds one still frame under Reduce motion', async () => {
        const h = harness({ reduced: true });
        const drawn = drawable(h);
        const counters = vi.fn();
        (h.ctx.scene.tweens as unknown as Record<string, unknown>)['addCounter'] = counters;
        await playKeeperIntro(h.ctx, spec([{ rings: 'magma' }]));
        expect(counters).not.toHaveBeenCalled();
        expect(drawn.filter(o => o.kind === 'graphics')[0].calls.some(call => call.startsWith('strokeEllipse'))).toBe(true);
    });
});

describe('{ fire }', () => {
    /** What was burning while each box was up: the fire's flames (its second graphics) live or not. */
    function watchFire(h: ReturnType<typeof harness>, drawn: Drawn[]): boolean[] {
        const seen: boolean[] = [];
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            const flames = drawn.filter(o => o.kind === 'graphics')[1];
            seen.push(flames?.active ?? false);
            return say(lines);
        };
        return seen;
    }

    it('lights a fire a tile in front of the Keeper that burns through the challenge, and goes with the stage', async () => {
        const h = harness();
        const drawn = drawable(h);
        const seen = watchFire(h, drawn);
        await playKeeperIntro(h.ctx, spec([{ fire: 'lit' }, line('a')], { challenge: [line('c')] }));
        expect(seen).toEqual([true, true]);
        const light = drawn.filter(o => o.kind === 'graphics')[0];
        expect(light.calls).toContain(`setPosition(${tileToWorld(BOSS_TILE.x)},${tileToWorld(BOSS_TILE.y + 1) + BALANCE.keeperFire.flame.baseDyPx})`);
        // Sorted with the actors on its floor line, the light a hair under the flames.
        expect(light.calls).toContain(`setDepth(${dungeonActorDepth(tileToWorld(BOSS_TILE.y + 1)) - 0.0008})`);
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('lights where `at` says, on its ring of stones when the CDN has it', async () => {
        const h = harness();
        const drawn = drawable(h, { textures: ['story-prop-Campfire.Flip'] });
        await playKeeperIntro(h.ctx, spec([{ fire: 'lit', at: { x: -1, y: 2 } }]));
        expect(drawn.find(o => o.kind.startsWith('image:'))?.kind).toBe(`image:story-prop-Campfire.Flip@${tileToWorld(BOSS_TILE.x - 1)},${tileToWorld(BOSS_TILE.y + 2)}`);
    });

    it('dies down on `out` and leaves the cold ring until the stage comes down', async () => {
        const h = harness();
        const drawn = drawable(h, { textures: ['story-prop-Campfire.Flip'] });
        const ringActive: boolean[] = [];
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            ringActive.push(drawn.find(o => o.kind.startsWith('image:'))?.active ?? false);
            return say(lines);
        };
        await playKeeperOutro(h.ctx, spec([], { outro: [{ fire: 'lit' }, line('o1'), { fire: 'out' }, line('o2')] }));
        const flames = drawn.filter(o => o.kind === 'graphics')[1];
        const afterOut = flames.calls.slice(flames.calls.lastIndexOf('clear()') + 1);
        expect(afterOut.filter(call => call.startsWith('fillTriangle'))).toEqual([]);
        expect(ringActive).toEqual([true, true]);
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('is a stage direction: no key, no box, and a scene with no way to draw still says its lines', async () => {
        expect(isKeeperDirection({ fire: 'lit' })).toBe(true);
        expect(isKeeperStagingDirection({ fire: 'lit' })).toBe(false);
        expect(keeperSceneKeys(spec([{ fire: 'lit' }, line('a'), { fire: 'out' }]))).toEqual(['a']);
        const { ctx, batches } = harness();
        await playKeeperIntro(ctx, spec([{ fire: 'lit' }, line('a'), { fire: 'out' }, line('b')]));
        expect(batches).toEqual([['a'], ['b']]);
    });
});

describe('{ hoard } (doc 71 A4-5c, §15 item 10)', () => {
    const DOOR = 'story-prop-Door_Dusk.None';
    const LANTERN = 'story-lantern-paper';
    const MOTE_DEPTH = DUNGEON_ACTOR_DEPTH + DUNGEON_ACTOR_DEPTH_SPAN + 0.01;

    it('hangs the hoard above the Keeper through the challenge, and it goes with the stage', async () => {
        const h = harness();
        const drawn = drawable(h, { textures: [DOOR, LANTERN] });
        const hanging: boolean[] = [];
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            hanging.push(drawn.some(o => o.kind.startsWith(`image:${DOOR}`) && o.active));
            return say(lines);
        };
        await playKeeperIntro(h.ctx, spec([{ hoard: 'hang' }, line('a')], { challenge: [line('c')] }));
        expect(hanging).toEqual([true, true]);
        const door = BALANCE.keeperHoard.things.find(thing => thing.art === 'door')!;
        expect(drawn.find(o => o.kind.startsWith(`image:${DOOR}`))?.kind).toBe(
            `image:${DOOR}@${tileToWorld(BOSS_TILE.x + door.at.x)},${tileToWorld(BOSS_TILE.y + door.at.y)}`,
        );
        expect(drawn.filter(o => o.kind.startsWith(`image:${LANTERN}`))).toHaveLength(BALANCE.keeperHoard.things.filter(thing => thing.art === 'lantern').length);
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('lifts with a sweep of motes, hung first when the stage has none, and the scene goes on at once', async () => {
        const h = harness();
        const drawn = drawable(h, { textures: [DOOR, LANTERN] });
        await playKeeperOutro(h.ctx, spec([], { outro: [line('o1'), { hoard: 'lift' }, line('o2')] }));
        expect(h.batches).toEqual([['o1'], ['o2']]);
        expect(drawn.some(o => o.kind.startsWith(`image:${DOOR}`))).toBe(true);
        expect(drawn.some(o => o.kind === 'graphics' && o.calls.includes(`setDepth(${MOTE_DEPTH})`) && o.calls.includes('setBlendMode(ADD)'))).toBe(true);
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('is a stage direction: no key, no box, and a scene with no way to draw still says its lines', async () => {
        expect(isKeeperDirection({ hoard: 'hang' })).toBe(true);
        expect(isKeeperStagingDirection({ hoard: 'lift' })).toBe(false);
        expect(keeperSceneKeys(spec([{ hoard: 'hang' }, line('a'), { hoard: 'lift' }]))).toEqual(['a']);
        const { ctx, batches } = harness();
        await playKeeperIntro(ctx, spec([{ hoard: 'hang' }, line('a'), { hoard: 'lift' }, line('b')]));
        expect(batches).toEqual([['a'], ['b']]);
    });
});

describe('{ sky } (Arceus\'s sky of wells, sky-of-wells.ts, doc 70 §14 item 12)', () => {
    /** Whether the sky (the scene's one graphics here) was up while each box was. */
    function watchSky(h: ReturnType<typeof harness>, drawn: Drawn[]): boolean[] {
        const seen: boolean[] = [];
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            seen.push(drawn.filter(o => o.kind === 'graphics').some(o => o.active));
            return say(lines);
        };
        return seen;
    }

    it('is a block-local direction: no key, no box, never a staging one', () => {
        for (const sky of ['wells', 'yours', 'away'] as const) {
            expect(isKeeperDirection({ sky })).toBe(true);
            expect(isKeeperStagingDirection({ sky })).toBe(false);
        }
        expect(keeperSceneKeys(spec([{ sky: 'wells' }, line('a'), { sky: 'yours' }, line('b'), { sky: 'away' }]))).toEqual(['a', 'b']);
    });

    it('comes up on `wells`, stays through the lines, and goes on `away`', async () => {
        const h = harness();
        const drawn = drawable(h);
        const seen = watchSky(h, drawn);
        await playKeeperIntro(h.ctx, spec([line('before'), { sky: 'wells' }, line('a'), { sky: 'yours' }, line('b'), { sky: 'away' }, line('after')]));
        expect(seen).toEqual([false, true, true, false]);
        expect(h.batches).toEqual([['before'], ['a'], ['b'], ['after']]);
        const sky = drawn.filter(o => o.kind === 'graphics');
        expect(sky).toHaveLength(1);
        expect(sky[0]!.calls.filter(call => call.startsWith('strokeEllipse')).length).toBeGreaterThan(40);
    });

    it('is cleared at the end of its block when nothing sent it away', async () => {
        const h = harness();
        const drawn = drawable(h);
        const seen = watchSky(h, drawn);
        await playKeeperIntro(h.ctx, spec([{ sky: 'wells' }, line('a')], { challenge: [line('c')] }));
        expect(seen).toEqual([true, false]);
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('is taken down at once when the visit ends mid-block', async () => {
        const h = harness();
        const drawn = drawable(h);
        let active = true;
        h.ctx.isActive = () => active;
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            active = false;
            return say(lines);
        };
        await playKeeperIntro(h.ctx, spec([{ sky: 'wells' }, line('a'), line('b')]));
        expect(drawn.every(o => !o.active)).toBe(true);
    });

    it('raises the sky for `yours` when it is not up yet, once', async () => {
        const h = harness();
        const drawn = drawable(h);
        const seen = watchSky(h, drawn);
        await playKeeperIntro(h.ctx, spec([{ sky: 'yours' }, line('a'), { sky: 'wells' }, line('b')]));
        expect(seen).toEqual([true, true]);
        expect(drawn.filter(o => o.kind === 'graphics')).toHaveLength(1);
    });

    it("pulses the players online the context counts (doc 70 §9), and is the authored sky without a count", async () => {
        const drawnWith = async (skyPulses?: () => number | null) => {
            const h = harness({ reduced: true });
            const drawn = drawable(h);
            if (skyPulses) Object.assign(h.ctx, { skyPulses });
            await playKeeperIntro(h.ctx, spec([{ sky: 'wells' }, line('a'), { sky: 'away' }]));
            return drawn.find(o => o.kind === 'graphics')!.calls;
        };
        const authored = await drawnWith();
        const skyPulses = vi.fn(() => 5);
        expect(await drawnWith(skyPulses)).not.toEqual(authored);
        expect(skyPulses).toHaveBeenCalled();
        expect(await drawnWith(() => null)).toEqual(authored);
        expect(await drawnWith(() => 0)).toEqual(authored);
    });

    it('under Reduce motion appears and goes with no tween: no pan, no fade, no flicker', async () => {
        const h = harness({ reduced: true });
        const drawn = drawable(h);
        const tweened: unknown[] = [];
        const tweens = h.ctx.scene.tweens as unknown as Record<string, (config: { targets: unknown }) => unknown>;
        const add = tweens['add']!;
        tweens['add'] = config => (tweened.push(config.targets), add(config));
        const counters = vi.fn();
        tweens['addCounter'] = counters;
        await playKeeperIntro(h.ctx, spec([{ sky: 'wells' }, line('a'), { sky: 'yours' }, line('b'), { sky: 'away' }]));
        const sky = drawn.find(o => o.kind === 'graphics')!;
        expect(sky.active).toBe(false);
        expect(sky.calls).toContain('setPosition(0,0)');
        expect(tweened.flat()).not.toContain(sky);
        expect(counters).not.toHaveBeenCalled();
    });

    it("Arceus's scene: up on the narrator's sky, the player's light on the line that points at it, down before the vow", () => {
        const intro = ACT3.ARCEUS_FIRST.intro;
        const at = (entry: object) => intro.findIndex(beat => JSON.stringify(beat) === JSON.stringify(entry));
        const key = (k: string) => intro.findIndex(beat => 'key' in beat && beat.key === k);
        const skies = intro.filter(beat => 'sky' in beat);
        expect(skies).toEqual([{ sky: 'wells' }, { sky: 'yours' }, { sky: 'away' }]);
        expect(at({ sky: 'wells' })).toBe(key('story.keeper.arceus.first.intro.3') - 1);
        // "(one hoof toward a small light, low on the horizon) That one's yours."
        expect(at({ sky: 'yours' })).toBe(key('story.keeper.arceus.first.intro.9') - 1);
        expect(at({ sky: 'away' })).toBe(key('story.keeper.arceus.first.intro.10') + 1);
        expect(at({ sky: 'away' })).toBeLessThan(intro.findIndex(beat => 'walk' in beat));
    });
});

describe('{ parting } and { ascend }: a goodbye before the white, then the results heading (owner playtest 2026-11-29)', () => {
    /** The hero's sprite with the calls the light needs, and a scene that can draw the orb. */
    function partingHarness(reduced: boolean) {
        const h = harness({ reduced });
        const log: string[] = [];
        const hero = h.player.sprite as unknown as Record<string, unknown>;
        Object.assign(hero, {
            scaleX: 1,
            scaleY: 1,
            alpha: 1,
            visible: true,
            setTint: () => hero,
            setTintMode: () => hero,
            clearTint: () => hero,
            setScale: () => hero,
            setAlpha: (alpha: number) => ((hero['alpha'] = alpha), hero),
            setVisible: (visible: boolean) => ((hero['visible'] = visible), log.push(`hero visible ${visible}`), hero),
        });
        const drawn = {
            setDepth: () => drawn,
            setBlendMode: () => drawn,
            setAlpha: () => drawn,
            setScale: () => drawn,
            setOrigin: () => drawn,
            setResolution: () => drawn,
            fillStyle: () => drawn,
            fillCircle: () => drawn,
            destroy: vi.fn(),
            active: true,
            x: 0,
            y: 0,
        };
        const scene = h.ctx.scene as unknown as Record<string, unknown>;
        const twinkle = () => {
            const star: Record<string, unknown> = { text: '✦', style: { update: () => undefined }, active: true, destroy: vi.fn() };
            for (const name of ['setOrigin', 'setScale', 'setDepth', 'setAlpha', 'setText']) star[name] = () => star;
            return star;
        };
        scene['add'] = { graphics: vi.fn(() => drawn), text: vi.fn(twinkle) };
        scene['time'] = { addEvent: vi.fn(() => ({ remove: vi.fn() })) };
        (scene['tweens'] as Record<string, unknown>)['add'] = vi.fn((config: { onComplete?: () => void }) => {
            config.onComplete?.();
            return { stop: vi.fn() };
        });
        (scene['cameras'] as { main: Record<string, unknown> }).main['worldView'] = { top: 0 };
        h.director.fadeToWhite.mockImplementation(async () => void log.push('white'));
        const say = h.ctx.say;
        h.ctx.say = async lines => {
            for (const entry of lines) if (typeof entry !== 'string') log.push(entry.text);
            return say(lines);
        };
        const headings: unknown[] = [];
        h.ctx.setResultsHeading = results => void (headings.push(results), log.push('heading'));
        return { ...h, log, headings, drawn };
    }

    const farewell = (extra: Partial<KeeperSceneSpec> = {}) =>
        spec([], {
            outro: [line('farewell')],
            parting: [{ ascend: 'hero' }, line('bell'), { pause: 10 }],
            after: [line('credits')],
            results: { headingKey: 'heading.key', subheadingKey: 'sub.key' },
            ...extra,
        });

    for (const reduced of [false, true]) {
        it(`plays the parting with the stage still up, before the white; the credits after it${reduced ? ' (Reduce motion: a fade)' : ''}`, async () => {
            const h = partingHarness(reduced);
            await playKeeperOutro(h.ctx, farewell());
            // The fight's own white opens the outro; the second white strikes the stage after the parting.
            expect(h.log).toEqual(['white', 'farewell', 'heading', 'hero visible false', 'bell', 'white', 'credits']);
            expect(h.headings).toEqual([{ headingKey: 'heading.key', subheadingKey: 'sub.key' }]);
            // The light is drawn, and gone by the time the bell is read.
            expect(h.drawn.destroy).toHaveBeenCalled();
        });
    }

    it('asks for no heading when the scene names none, and a passed scene says its parting before `after`', async () => {
        const h = partingHarness(false);
        await playKeeperOutro(h.ctx, farewell({ results: undefined }));
        expect(h.headings).toEqual([]);
        expect(keeperSceneKeys(farewell())).toEqual(['farewell', 'bell', 'credits']);
    });

    it('is a direction, never a line, with no key of its own', () => {
        expect(isKeeperDirection({ ascend: 'hero' })).toBe(true);
        expect(isKeeperStagingDirection({ ascend: 'hero' })).toBe(false);
    });
});

describe('{ credits } (the credits roll, doc 71 A4-6a)', () => {
    const credits = {
        between: [
            { who: 'partner', key: 'told.1' },
            { who: 'partner', key: 'told.2', emotion: 'Happy' },
        ],
        vows: [{ id: 'vow-1', promptKey: 'vow.ask' }],
    } as const;
    const rolled = spec([line('before'), { credits }, line('after')]);

    it('closes the box, opens the roll with what the direction names, and goes on once it is closed', async () => {
        const { ctx, batches, partyChoice } = harness();
        const order: string[] = [];
        let close: () => void = () => undefined;
        const rollCredits = vi.fn(
            (given: unknown) =>
                new Promise<void>(resolve => {
                    order.push(`roll:${batches.length}`);
                    expect(given).toBe(credits);
                    close = resolve;
                }),
        );
        const played = playKeeperIntro({ ...ctx, rollCredits } as BossEncounterContext, rolled);
        await vi.waitFor(() => expect(rollCredits).toHaveBeenCalledTimes(1));
        // The box before it was said and closed; nothing after it yet.
        expect(order).toEqual(['roll:1']);
        expect(batches).toEqual([['before']]);
        close();
        await played;
        expect(batches).toEqual([['before'], ['after']]);
        expect(partyChoice).not.toHaveBeenCalled();
    });

    it('says the lines between its blocks as a box where nothing can open the roll', async () => {
        const { ctx, batches } = harness();
        await playKeeperIntro(ctx, rolled);
        expect(batches).toEqual([['before'], ['told.1', 'told.2'], ['after']]);
    });

    it('is a direction, and the lines between its blocks are keys its scene can say', () => {
        expect(isKeeperDirection({ credits })).toBe(true);
        expect(isKeeperStagingDirection({ credits })).toBe(false);
        expect(keeperSceneKeys(rolled)).toEqual(['before', 'told.1', 'told.2', 'after']);
    });
});

describe('Keeper scene music before the fight (ticket #5223)', () => {
    /** The intro's music and lines, in order: `play:<track>`, `stop`, `say:<first key>`. */
    async function heard(dungeonId: string, mood: KeeperSceneSpec['mood']): Promise<string[]> {
        const log: string[] = [];
        const h = harness();
        const ctx = Object.assign(h.ctx, {
            dungeonId,
            music: {
                play: vi.fn((track: string) => void log.push(`play:${track}`)),
                stop: vi.fn(async () => void log.push('stop')),
            },
            say: async (lines: (string | StoryLine)[]) => {
                const first = lines.find((entry): entry is StoryLine => typeof entry !== 'string');
                if (first) log.push(`say:${first.text}`);
                return {};
            },
        });
        await playKeeperIntro(ctx, spec([line('first'), line('second')], { mood, challenge: [line('challenge')] }));
        return log.slice(0, log.indexOf('say:first') + 1);
    }
    const intro = (id: string) => BOSS_INTRO_BGM[id].track;

    it('a solemn Keeper with a row: the music dies as it comes, and its own track comes in with the first line', async () => {
        expect(await heard('world-abyss', 'solemn')).toEqual(['stop', `play:${intro('world-abyss')}`, 'say:first']);
    });

    it('a loud one: the room\'s theme at the walk-in, cut by the thunderclap, then its own track as it speaks', async () => {
        expect(await heard('magma-cavern', 'loud')).toEqual([
            `play:${BOSS_CUTSCENE_BGM.depths}`,
            'stop',
            `play:${intro('magma-cavern')}`,
            'say:first',
        ]);
    });

    it('an unseen one: the floor plays on as it shimmers in, and its own track comes in with the first line', async () => {
        expect(await heard('uproar-forest', 'unseen')).toEqual([`play:${intro('uproar-forest')}`, 'say:first']);
    });

    it('a calm one: its own track from the walk-in, nothing more before it speaks', async () => {
        expect(await heard('apple-woods', 'calm')).toEqual([`play:${intro('apple-woods')}`, 'say:first']);
    });

    it('Act 1 keeps its cuts: Zapdos\'s walk-in track ends at the thunderclap, and Entei talks in silence', async () => {
        expect(await heard('mt-thunder', 'loud')).toEqual([`play:${intro('mt-thunder')}`, 'stop', 'say:first']);
        expect(await heard('deep-dark-crater', 'solemn')).toEqual(['stop', 'say:first']);
    });
});

describe('keeperSceneMusic', () => {
    const row = { track: 'own/track', firstLine: true as const };
    it('answers the walk-in\'s track and what sounds at the first line, by mood', () => {
        expect(keeperSceneMusic('calm', null)).toEqual({ walkIn: BOSS_CUTSCENE_BGM.depths, firstLine: BOSS_CUTSCENE_BGM.depths });
        expect(keeperSceneMusic('playful', { track: 'own/track' })).toEqual({ walkIn: 'own/track', firstLine: 'own/track' });
        expect(keeperSceneMusic('swift', row)).toEqual({ walkIn: 'own/track', firstLine: 'own/track' });
        expect(keeperSceneMusic('loud', row)).toEqual({ walkIn: BOSS_CUTSCENE_BGM.depths, firstLine: 'own/track' });
        expect(keeperSceneMusic('loud', { track: 'own/track' })).toEqual({ walkIn: 'own/track', firstLine: null });
        expect(keeperSceneMusic('loud', null)).toEqual({ walkIn: BOSS_CUTSCENE_BGM.depths, firstLine: null });
        expect(keeperSceneMusic('solemn', row)).toEqual({ walkIn: null, firstLine: 'own/track' });
        expect(keeperSceneMusic('solemn', { track: 'own/track' })).toEqual({ walkIn: null, firstLine: null });
        expect(keeperSceneMusic('unseen', row)).toEqual({ walkIn: null, firstLine: 'own/track' });
        expect(keeperSceneMusic('unseen', null)).toEqual({ walkIn: null, firstLine: 'floor' });
    });
});

describe('{ chains } (Pecharunt\'s chains, keeper-chains.ts)', () => {
    /** A sprite with what a joint read needs, standing at `x, y`. */
    function jointSprite(x: number, y: number) {
        return {
            active: true, visible: true, x, y, width: 40, height: 56, displayOriginX: 20, displayOriginY: 28,
            scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false, depth: 3, alpha: 1,
            frame: { name: 'Walk-Anim_000_000.png' }, texture: { key: 'Walk_Anim_0133_0000' },
        };
    }

    /** A scene that can draw chains: Graphics it counts, a `postupdate` it can fire, a camera view. */
    function chainScene(h: ReturnType<typeof harness>) {
        const graphics: { calls: number; destroyed: boolean }[] = [];
        const listeners = new Set<() => void>();
        const scene = h.ctx.scene as unknown as Record<string, unknown>;
        scene['add'] = {
            graphics: () => {
                const g: Record<string, unknown> & { calls: number; destroyed: boolean } = { calls: 0, destroyed: false, active: true, depth: 0 };
                for (const name of ['clear', 'lineStyle', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'strokePath', 'lineBetween', 'fillStyle', 'fillRect', 'setVisible', 'setDepth']) {
                    g[name] = () => ((g.calls += 1), g);
                }
                g['destroy'] = () => ((g.destroyed = true), (g['active'] = false));
                graphics.push(g);
                return g;
            },
        };
        scene['events'] = { on: (_e: string, fn: () => void) => listeners.add(fn), once: () => undefined, off: (_e: string, fn: () => void) => listeners.delete(fn) };
        scene['time'] = { now: 0 };
        Object.assign(h.camera, { worldView: { x: 0, y: 0, width: 480, height: 270 } });
        return { graphics, listeners };
    }

    /** The Partner as a body whose hands can be read (any species: the dots are its own). */
    function chainedPartner() {
        const body = fakePartner();
        const sprite = jointSprite(tileToWorld(4), tileToWorld(5));
        const offsets = [{ direction: 0, frames: [{ red: [{ x: 12, y: 30 }], blue: [{ x: 28, y: 30 }], green: [{ x: 20, y: 30 }] }] }];
        return Object.assign(body, { joints: () => ({ sprite, offsets: () => offsets }) });
    }

    it('binds the Partner from the Keeper\'s hands, bites, and lets go, waiting on each, then goes with the stage', async () => {
        const h = harness({ partner: chainedPartner() });
        Object.assign(h.keeper.sprite, jointSprite(tileToWorld(BOSS_TILE.x), tileToWorld(BOSS_TILE.y)));
        const { graphics, listeners } = chainScene(h);
        const waits: number[] = [];
        // Each wait is that much of the scene's clock, a frame drawn at its end.
        const time = (h.ctx.scene as unknown as { time: { now: number } }).time;
        (h.director as unknown as { wait: ReturnType<typeof vi.fn> }).wait.mockImplementation(async (ms: number) => {
            waits.push(ms);
            time.now += ms;
            for (const frame of [...listeners]) frame();
        });
        await playKeeperIntro(h.ctx, spec([
            { chains: 'partner' },
            line('a'),
            { chains: 'partner', state: 'taut' },
            line('b'),
            { chains: 'all', state: 'loosened' },
            { chains: 'all', state: 'release' },
            line('c'),
        ]));
        expect(h.batches.flat()).toEqual(['a', 'b', 'c']);
        const T = BALANCE.keeperChains;
        expect(waits).toEqual(expect.arrayContaining([T.reachMs, T.biteMs, T.loosenMs, T.release.ms]));
        expect(waits.indexOf(T.reachMs)).toBeLessThan(waits.indexOf(T.biteMs));
        expect(waits.indexOf(T.biteMs)).toBeLessThan(waits.indexOf(T.release.ms));
        // Drawn, then taken down with the stage at the intro's end.
        expect(graphics).toHaveLength(1);
        expect(graphics[0].calls).toBeGreaterThan(20);
        expect(graphics[0].destroyed).toBe(true);
        expect(listeners.size).toBe(0);
    });

    it('binds out of sight in a direction, and to the neck, with no Keeper body needed', async () => {
        const h = harness();
        Object.assign(h.keeper.sprite, jointSprite(tileToWorld(BOSS_TILE.x), tileToWorld(BOSS_TILE.y)));
        const { graphics } = chainScene(h);
        await playKeeperIntro(h.ctx, spec([{ chains: 'keeper', from: 'up', joint: 'neck', reach: false }, line('a')]));
        expect(graphics).toHaveLength(1);
        expect(h.director.wait).not.toHaveBeenCalledWith(BALANCE.keeperChains.reachMs);
    });

    it('skips a body that is not on stage (a co-op run fields no Partner) and says the scene anyway', async () => {
        const h = harness({ partner: null });
        const { graphics } = chainScene(h);
        await playKeeperIntro(h.ctx, spec([{ chains: 'partner' }, line('a'), { chains: 'partner', state: 'taut' }, line('b')]));
        expect(h.batches).toEqual([['a'], ['b']]);
        expect(graphics).toHaveLength(0);
    });

    it('is a stage direction: no key, no box, and a scene with no way to draw still says its lines', async () => {
        expect(isKeeperDirection({ chains: 'partner' })).toBe(true);
        expect(isKeeperStagingDirection({ chains: 'partner' })).toBe(false);
        expect(keeperSceneKeys(spec([{ chains: 'partner' }, line('a'), { chains: 'all', state: 'release' }]))).toEqual(['a']);
        const { ctx, batches } = harness({ partner: chainedPartner() });
        await playKeeperIntro(ctx, spec([{ chains: 'partner' }, line('a'), { chains: 'partner', state: 'release' }, line('b')]));
        expect(batches).toEqual([['a'], ['b']]);
    });
});

describe('The Keeper gift pays on the first clear only (owner 2026-12-06)', () => {
    const gift = { key: 'gift' };

    it("pays the curve's sum for the run's dungeon level (DL 50: 3,380) and says the gift line while the save is owed it", async () => {
        const h = harness();
        (h.ctx as { storyRewardOwed?: () => boolean }).storyRewardOwed = () => true;
        await playKeeperOutro(h.ctx, spec([], { outro: [line('o1')], reward: gift }));
        expect(h.ctx.awardMoney).toHaveBeenCalledExactlyOnceWith(3380);
        expect(h.batches).toContainEqual(['gift']);
    });

    it('a smaller gift pays its share of the curve', async () => {
        const h = harness();
        await playKeeperOutro(h.ctx, spec([], { outro: [line('o1')], reward: { key: 'gift', share: 0.5 } }));
        expect(h.ctx.awardMoney).toHaveBeenCalledExactlyOnceWith(1690);
    });

    it('pays nothing on a later clear, and says one line in its place so a party stays in step', async () => {
        const owed = harness();
        await playKeeperOutro(owed.ctx, spec([], { outro: [line('o1')], reward: gift }));
        const paid = harness();
        (paid.ctx as { storyRewardOwed?: () => boolean }).storyRewardOwed = () => false;
        await playKeeperOutro(paid.ctx, spec([], { outro: [line('o1')], reward: gift }));
        expect(paid.ctx.awardMoney).not.toHaveBeenCalled();
        expect(paid.said).not.toContain('gift');
        expect(paid.batches).toContainEqual([BOSS_REWARD_GIVEN_KEY]);
        expect(paid.batches.length).toBe(owed.batches.length);
    });
});

describe('a Keeper scene\'s ambient bed (ticket #6495)', () => {
    it('is held from the walk-in through the talk, and let go when the intro ends, music left to the fight', async () => {
        const { ctx } = harness();
        const events: string[] = [];
        const placeSound = {
            play: vi.fn((id: string) => void events.push(`claim:${id}`)),
            stop: vi.fn((id: string, opts?: { handBackMusic?: boolean }) => void events.push(`let-go:${id}:${String(opts?.handBackMusic)}`)),
        };
        Object.assign(ctx, { placeSound });
        const say = ctx.say.bind(ctx);
        ctx.say = async lines => {
            events.push('say');
            return say(lines);
        };
        await playKeeperIntro(ctx, spec([line('a')], { ambience: 'clocks-out-of-step', challenge: [line('b')] }));
        expect(events).toEqual(['claim:clocks-out-of-step', 'say', 'say', 'let-go:clocks-out-of-step:false']);
    });

    it('is let go even when the visit is lost mid-talk', async () => {
        const { ctx } = harness();
        const placeSound = { play: vi.fn(), stop: vi.fn() };
        Object.assign(ctx, { placeSound });
        ctx.say = async () => {
            throw new Error('visit lost');
        };
        await expect(playKeeperIntro(ctx, spec([line('a')], { ambience: 'spacial-rift' }))).rejects.toThrow('visit lost');
        expect(placeSound.stop).toHaveBeenCalledWith('spacial-rift', { handBackMusic: false });
    });

    it('claims nothing for a scene without one, and a stand-in context with no place sound plays on', async () => {
        const { ctx, said } = harness();
        const placeSound = { play: vi.fn(), stop: vi.fn() };
        Object.assign(ctx, { placeSound });
        await playKeeperIntro(ctx, spec([line('a')]));
        expect(placeSound.play).not.toHaveBeenCalled();
        const bare = harness();
        await playKeeperIntro(bare.ctx, spec([line('a')], { ambience: 'plateau-wind' }));
        expect(bare.said).toEqual(['a']);
        expect(said).toEqual(['a']);
    });

    it('every story Keeper\'s bed is a pure loop of the registry, so it ducks under the Keeper\'s track and never replaces it', () => {
        const scenes = [...Object.values(ACT3), ...Object.values(ACT4)].filter(
            (value): value is KeeperSceneSpec => typeof value === 'object' && value !== null && 'mood' in value && 'intro' in value,
        );
        const beds = scenes.flatMap(scene => (scene.ambience ? [scene.ambience] : []));
        // Doc 70 §11 and doc 71 §12: Temporal Tower, Spacial Rift, World Abyss, The Nightmare,
        // Dark Crater, Hidden Land; Apple Woods, the three Paths, Uproar Forest, the Chasm.
        expect(new Set(beds)).toEqual(
            new Set([
                'clocks-out-of-step', 'spacial-rift', 'abyss-backwards-wind', 'nightmare-sleepers', 'crater-rumble', 'plateau-wind',
                'orchard-hooves', 'loyal-chains', 'hiding-forest', 'silent-chimes',
            ]),
        );
        for (const bed of beds) {
            const row = AMBIENCE_TRACKS.find(track => track.id === bed);
            expect(row, bed).toBeDefined();
            expect(row?.music, bed).toBeUndefined();
        }
        expect(ACT4.OKIDOGI_FIRST.ambience).toBe('loyal-chains');
        expect(ACT3.DIALGA_FIRST.ambience).toBe('clocks-out-of-step');
    });
});
