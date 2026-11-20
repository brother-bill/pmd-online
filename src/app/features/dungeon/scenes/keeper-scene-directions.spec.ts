import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { BossEncounterContext, CutsceneBody } from './boss-cutscene';
import {
    isKeeperDirection,
    isKeeperStagingDirection,
    keeperSceneKeys,
    playKeeperIntro,
    playKeeperOutro,
    type KeeperBeat,
    type KeeperSceneSpec,
} from './keeper-scene';

/**
 * The runner's in-dialogue directions (`KeeperStagingDirection`): walk,
 * face, emote, pan, shake, flash and anim, each played between two boxes on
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
    const camera = { shake: vi.fn(), stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn(), fadeOut: vi.fn() };
    const director = {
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

    it('does not reframe a block that never panned', async () => {
        const { ctx, reframe } = harness();
        await playKeeperIntro(ctx, spec([line('a'), { shake: 'light' }]));
        expect(reframe).not.toHaveBeenCalled();
    });

    it('shakes by its weight, and not at all under Reduce motion', async () => {
        const moving = harness();
        await playKeeperIntro(moving.ctx, spec([{ shake: 'heavy' }]));
        expect(moving.camera.shake).toHaveBeenCalledWith(...BALANCE.keeperDirections.shake.heavy);
        const still = harness({ reduced: true });
        await playKeeperIntro(still.ctx, spec([{ shake: 'heavy' }]));
        expect(still.camera.shake).not.toHaveBeenCalled();
    });

    it('flashes white once or twice', async () => {
        const { ctx, director } = harness();
        await playKeeperIntro(ctx, spec([{ flash: 2 }]));
        const { ms, gapMs } = BALANCE.keeperDirections.flash;
        expect(director.flashWhite).toHaveBeenCalledWith(2, ms, gapMs);
    });
});
