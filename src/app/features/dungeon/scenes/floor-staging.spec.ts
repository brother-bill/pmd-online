import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CutsceneBody } from './boss-cutscene';
import type { KeeperStagingDirection } from './keeper-scene';
import {
    cutsceneActorBody,
    endStaging,
    facingMemory,
    floorMayWalk,
    floorStagingHost,
    liveEntityBody,
    newStagingState,
    playStagingDirection,
    returnFromStaging,
    stagingNames,
    type FloorStage,
    type StagingHost,
} from './floor-staging';

/**
 * The one executor of the runner's staging directions (`floor-staging.ts`),
 * on a fake host: each direction on the body it names, the floor's walk
 * policy (only a display-only Keeper walks), a body that is off stage,
 * Reduce motion, and the deadline every beat is held to. The boss floor's
 * own use of it is `keeper-scene-directions.spec.ts`.
 */

const ORIGIN = { x: 10, y: 4 };

type FakeBody = CutsceneBody & { calls: string[] };

function fakeBody(at: { x: number; y: number }, name: string, log: string[]): FakeBody {
    const calls: string[] = [];
    const note = (call: string) => {
        calls.push(call);
        log.push(`${name}:${call}`);
    };
    return {
        calls,
        target: () => ({ x: at.x, y: at.y, displayHeight: 24 }),
        facing: () => 'down',
        face: direction => note(`face:${direction}`),
        walkTo: async (tile, { speedPxPerSec, snap }) => note(`walk:${tile.x},${tile.y}:${speedPxPerSec}:${snap ? 'snap' : 'walk'}`),
        playOnce: async (anim, fallback, maxMs) => note(`anim:${anim}/${fallback ?? '-'}:${maxMs}`),
        preloadAnimations: async () => undefined,
        dance: async ({ reducedMotion }) => note(`dance:${reducedMotion ? 'two-step' : 'hop'}`),
    };
}

function fakeStage(opts: { reduced?: boolean; partner?: boolean; enemy?: boolean; followCenter?: { x: number; y: number } } = {}) {
    const log: string[] = [];
    const hero = fakeBody({ x: 100, y: 200 }, 'hero', log);
    const partner = fakeBody({ x: 80, y: 200 }, 'partner', log);
    const enemy = fakeBody({ x: 100, y: 100 }, 'enemy', log);
    const camera = { stopFollow: vi.fn(), centerOn: vi.fn() };
    const director = {
        rumble: vi.fn(() => 0),
        wait: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        emote: vi.fn(async () => undefined),
        panTo: vi.fn(async () => undefined),
    };
    const reframe = vi.fn();
    const sfx = vi.fn();
    const stage: FloorStage = {
        hero: () => hero,
        partner: () => (opts.partner === false ? null : partner),
        enemy: () => (opts.enemy === false ? null : enemy),
        director: director as unknown as FloorStage['director'],
        camera: () => camera as unknown as ReturnType<FloorStage['camera']>,
        reducedMotion: () => opts.reduced ?? false,
        reframe,
        ...(opts.followCenter ? { followCenter: () => opts.followCenter ?? null } : {}),
        sfx,
    };
    return { stage, log, hero, partner, enemy, camera, director, reframe, sfx };
}

/** A floor host whose `keeper` is a display-only actor (a sleeper), or the live mini-boss. */
function floorHost(opts: {
    reduced?: boolean; partner?: boolean; displayOnly?: boolean; keeperOnStage?: boolean; followCenter?: { x: number; y: number };
} = {}) {
    const parts = fakeStage(opts);
    const keeper = fakeBody({ x: 220, y: 80 }, 'keeper', parts.log);
    const host = floorStagingHost(parts.stage, {
        body: () => (opts.keeperOnStage === false ? null : keeper),
        origin: ORIGIN,
        displayOnly: opts.displayOnly ?? true,
    });
    return { ...parts, keeper, host };
}

async function play(host: StagingHost, entries: readonly KeeperStagingDirection[]) {
    const state = newStagingState();
    for (const entry of entries) await playStagingDirection(host, entry, state);
    return state;
}

const tuning = BALANCE.keeperDirections;

describe('playStagingDirection: each direction on the body it names', () => {
    it('walks a display-only Keeper to its offset from the origin, at the runner speed', async () => {
        const { host, keeper } = floorHost();
        await play(host, [{ walk: 'keeper', to: { x: 2, y: -1 } }]);
        expect(keeper.calls).toEqual([`walk:${ORIGIN.x + 2},${ORIGIN.y - 1}:${tuning.walkPxPerSec}:walk`]);
    });

    it('turns a body to a direction, or toward a lead', async () => {
        const { host, keeper, hero } = floorHost();
        await play(host, [{ face: 'keeper', to: 'left' }, { face: 'hero', to: 'keeper' }, { face: 'keeper', to: 'hero' }]);
        expect(keeper.calls).toEqual(['face:left', 'face:down-left']);
        expect(hero.calls).toEqual(['face:up-right']);
    });

    it('pops the glyph over the body it names', async () => {
        const { host, director, partner } = floorHost();
        await play(host, [{ emote: 'partner', glyph: '♪' }]);
        expect(director.emote).toHaveBeenCalledWith(partner.target(), '♪', tuning.emoteHoldMs);
    });

    it('pans onto a body, and the block end hands the camera back once', async () => {
        const { host, director, reframe, keeper } = floorHost();
        const state = await play(host, [{ pan: 'keeper' }]);
        expect(director.panTo).toHaveBeenCalledWith({ x: keeper.target()?.x, y: keeper.target()?.y }, tuning.panMs);
        expect(state.panned).toBe(true);
        endStaging(host, state);
        endStaging(host, state);
        expect(reframe).toHaveBeenCalledTimes(1);
    });

    it('a block that played out eases back onto where the follow will hold the leader, then reframes (owner playtest 2026-11-29)', async () => {
        const rest = { x: 100, y: 222 };
        const { host, director, reframe } = floorHost({ followCenter: rest });
        const state = await play(host, [{ pan: 'keeper' }]);
        const order: string[] = [];
        director.panTo.mockImplementation(async () => void order.push('pan'));
        reframe.mockImplementation(() => void order.push('reframe'));
        await returnFromStaging(host, state);
        expect(director.panTo).toHaveBeenLastCalledWith(rest, tuning.panMs);
        expect(order).toEqual(['pan', 'reframe']);
        // The block's `finally` then has nothing left to do.
        endStaging(host, state);
        expect(reframe).toHaveBeenCalledTimes(1);
    });

    it('returns by a cut under Reduce motion, on a host with no follow point, and not at all for a camera no longer its own', async () => {
        const reduced = floorHost({ reduced: true, followCenter: { x: 1, y: 2 } });
        await returnFromStaging(reduced.host, await play(reduced.host, [{ pan: 'keeper' }]));
        expect(reduced.director.panTo).not.toHaveBeenCalled();
        expect(reduced.reframe).toHaveBeenCalledTimes(1);

        const bare = floorHost();
        await returnFromStaging(bare.host, await play(bare.host, [{ pan: 'keeper' }]));
        expect(bare.director.panTo).toHaveBeenCalledTimes(1);
        expect(bare.reframe).toHaveBeenCalledTimes(1);

        const gone = floorHost({ followCenter: { x: 1, y: 2 } });
        await returnFromStaging(gone.host, await play(gone.host, [{ pan: 'keeper' }]), () => false);
        expect(gone.director.panTo).toHaveBeenCalledTimes(2);
        expect(gone.reframe).not.toHaveBeenCalled();
    });

    it('does not reframe a block that never panned', async () => {
        const { host, reframe } = floorHost();
        endStaging(host, await play(host, [{ shake: 'light' }]));
        expect(reframe).not.toHaveBeenCalled();
    });

    it('rumbles by its weight (the one soft rumble) and waits it out, played or dropped', async () => {
        const { host, director } = floorHost();
        await play(host, [{ shake: 'heavy' }]);
        expect(director.rumble).toHaveBeenCalledWith('heavy', { reducedMotion: false });
        // The director may drop it (the scene's cap, never stacked); the beat keeps its length.
        expect(director.wait).toHaveBeenCalledWith(BALANCE.cameraRumble.strengths.heavy.ms);
    });

    it('flashes white once or twice, never more', async () => {
        const { host, director } = floorHost();
        await play(host, [{ flash: 1 }, { flash: 3 as 2 }]);
        expect(director.flashWhite.mock.calls).toEqual([
            [1, tuning.flash.ms, tuning.flash.gapMs],
            [2, tuning.flash.ms, tuning.flash.gapMs],
        ]);
    });

    it('plays a one-shot with its fallback on the hero, the Partner and the Keeper', async () => {
        const { host, hero, partner, keeper } = floorHost();
        await play(host, [
            { anim: 'hero', name: 'Pose', fallback: 'Nod' },
            { anim: 'partner', name: 'Hop' },
            { anim: 'keeper', name: 'Sleep' },
        ]);
        expect(hero.calls).toEqual([`anim:Pose/Nod:${tuning.animMaxMs}`]);
        expect(partner.calls).toEqual([`anim:Hop/-:${tuning.animMaxMs}`]);
        expect(keeper.calls).toEqual([`anim:Sleep/-:${tuning.animMaxMs}`]);
    });
});

describe('{ dance }: the little dance (doc 71 §15 item 9)', () => {
    it('dances the body it names where it stands, on a live floor too: a dance is not a walk', async () => {
        const { host, hero, partner, keeper } = floorHost({ displayOnly: false });
        await play(host, [{ dance: 'hero' }, { dance: 'partner' }, { dance: 'keeper' }]);
        expect(hero.calls).toEqual(['dance:hop']);
        expect(partner.calls).toEqual(['dance:hop']);
        expect(keeper.calls).toEqual(['dance:hop']);
    });

    it('is the two-step only under Reduce motion', async () => {
        const { host, hero } = floorHost({ reduced: true });
        await play(host, [{ dance: 'hero' }]);
        expect(hero.calls).toEqual(['dance:two-step']);
    });

    it('skips a body that cannot dance, and one off stage', async () => {
        const { host, hero, log } = floorHost({ partner: false });
        delete hero.dance;
        await play(host, [{ dance: 'hero' }, { dance: 'partner' }, { dance: 'cub' }]);
        expect(log).toEqual([]);
    });

    it('is held to the beat deadline like every direction', async () => {
        vi.useFakeTimers();
        try {
            const { host, keeper } = floorHost();
            keeper.dance = () => new Promise<void>(() => undefined);
            let done = false;
            const run = play(host, [{ dance: 'keeper' }]).then(() => {
                done = true;
            });
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs + 1);
            await run;
            expect(done).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("a cutscene actor's body dances on its own driver, facing the way it was last turned", async () => {
        const calls: string[] = [];
        const actor = {
            sprite: { active: true, x: 0, y: 0 },
            shadow: { active: true, x: 0, y: 0 },
            driver: {
                holdFrame: (name: string, direction: string, frame: number) => (calls.push(`hold ${name} ${direction} ${frame}`), true),
                getWalkFrameCount: () => 4,
                playWalk: vi.fn(),
                playNamed: (name: string, direction: string) => void calls.push(`play ${name} ${direction}`),
                setIdle: (direction: string) => void calls.push(`idle ${direction}`),
                hasAnimationInManifest: () => true,
                getAnimDurationMs: () => 300,
            },
            destroy: vi.fn(),
        };
        const waits: number[] = [];
        const facing = facingMemory();
        const body = cutsceneActorBody(
            { tweens: {} } as unknown as Pick<Phaser.Scene, 'tweens'>,
            async ms => void waits.push(ms),
            actor as unknown as Parameters<typeof cutsceneActorBody>[2],
            facing,
        );
        body.face('up-left');
        calls.length = 0;
        await body.dance?.({ reducedMotion: false });
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'play Hop up-left', 'idle up-left']);
        expect(waits).toEqual([BALANCE.littleDance.stepMs, BALANCE.littleDance.stepMs, 300]);
        calls.length = 0;
        await body.dance?.({ reducedMotion: true });
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'idle up-left']);
        // The dance turns the body but leaves the facing it was given.
        expect(body.facing()).toBe('up-left');
    });
});

describe('the floor walk policy', () => {
    it('lets only a display-only Keeper walk', () => {
        const display = floorMayWalk({ displayOnly: true });
        expect(['keeper', 'hero', 'partner', 'cub'].map(display)).toEqual([true, false, false, false]);
        const live = floorMayWalk({ displayOnly: false });
        expect(['keeper', 'hero', 'partner'].map(live)).toEqual([false, false, false]);
    });

    it('skips a walk on the hero, the Partner or the live mini-boss, and plays everything else on them', async () => {
        const { host, hero, partner, keeper, log } = floorHost({ displayOnly: false });
        await play(host, [
            { walk: 'hero', to: { x: 0, y: 1 } },
            { walk: 'partner', to: { x: 1, y: 1 } },
            { walk: 'keeper', to: { x: 0, y: -1 } },
            { face: 'keeper', to: 'hero' },
            { anim: 'hero', name: 'Nod' },
        ]);
        expect(hero.calls).toEqual([`anim:Nod/-:${tuning.animMaxMs}`]);
        expect(partner.calls).toEqual([]);
        expect(keeper.calls).toEqual(['face:down-left']);
        expect(log.some(call => call.includes(':walk:'))).toBe(false);
    });

    it('has no cast on a floor: a cast id is off stage', async () => {
        const { host, log, director } = floorHost();
        await play(host, [{ walk: 'cub', to: { x: 1, y: 0 } }, { emote: 'cub', glyph: '!' }, { anim: 'cub', name: 'Nod' }]);
        expect(log).toEqual([]);
        expect(director.emote).not.toHaveBeenCalled();
    });
});

describe('a body that is off stage', () => {
    it('is skipped, every direction, and leaves no pan to undo', async () => {
        const { host, director, log } = floorHost({ partner: false, keeperOnStage: false });
        const state = await play(host, [
            { walk: 'keeper', to: { x: 1, y: 0 } },
            { emote: 'partner', glyph: '!' },
            { anim: 'partner', name: 'Nod' },
            { pan: 'keeper' },
            { face: 'hero', to: 'partner' },
            { face: 'keeper', to: 'left' },
        ]);
        expect(log).toEqual([]);
        expect(director.emote).not.toHaveBeenCalled();
        expect(director.panTo).not.toHaveBeenCalled();
        expect(state.panned).toBe(false);
    });

    it('names the bodies each direction points at, for a runner that has to stand one up', () => {
        expect(stagingNames({ walk: 'keeper', to: { x: 0, y: 0 } }, 'keeper')).toBe(true);
        expect(stagingNames({ face: 'hero', to: 'keeper' }, 'keeper')).toBe(true);
        expect(stagingNames({ face: 'hero', to: 'left' }, 'keeper')).toBe(false);
        expect(stagingNames({ emote: 'partner', glyph: '!' }, 'keeper')).toBe(false);
        expect(stagingNames({ shake: 'light' }, 'keeper')).toBe(false);
        expect(stagingNames({ flash: 1 }, 'keeper')).toBe(false);
        expect(stagingNames({ anim: 'keeper', name: 'Nod' }, 'keeper')).toBe(true);
        expect(stagingNames({ pan: 'keeper' }, 'keeper')).toBe(true);
        expect(stagingNames({ dance: 'keeper' }, 'keeper')).toBe(true);
        expect(stagingNames({ dance: 'hero' }, 'keeper')).toBe(false);
    });
});

describe('Reduce motion', () => {
    it('snaps a walk, cuts a pan and drops a shake', async () => {
        const { host, keeper, camera, director } = floorHost({ reduced: true });
        await play(host, [{ walk: 'keeper', to: { x: -1, y: 0 } }, { pan: 'keeper' }, { shake: 'light' }]);
        expect(keeper.calls).toEqual([`walk:${ORIGIN.x - 1},${ORIGIN.y}:${tuning.walkPxPerSec}:snap`]);
        expect(director.panTo).not.toHaveBeenCalled();
        expect(camera.stopFollow).toHaveBeenCalled();
        expect(camera.centerOn).toHaveBeenCalledWith(keeper.target()?.x, keeper.target()?.y);
        expect(director.rumble).not.toHaveBeenCalled();
    });
});

describe('the deadline', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('gives up on a beat that never finishes at cutsceneBeatDeadlineMs', async () => {
        vi.useFakeTimers();
        const { host, keeper } = floorHost();
        keeper.walkTo = () => new Promise<void>(() => undefined);
        keeper.playOnce = () => new Promise<void>(() => undefined);
        let done = false;
        const run = play(host, [{ walk: 'keeper', to: { x: 1, y: 0 } }, { anim: 'keeper', name: 'Nod' }]).then(() => {
            done = true;
        });
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs - 1);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs + 1);
        await run;
        expect(done).toBe(true);
    });
});

describe('liveEntityBody', () => {
    it("turns, poses and points like any body, and never walks: its tile is the engine's", async () => {
        const entity = {
            direction: 'down' as const,
            cinematicTarget: () => ({ x: 1, y: 2, displayHeight: 24 }),
            cinematicFace: vi.fn(),
            cinematicPlayOnce: vi.fn(async () => undefined),
            preloadAnimations: vi.fn(async () => undefined),
        };
        const body = liveEntityBody(entity);
        body.face('left');
        await body.playOnce('Nod', undefined, 500);
        await body.walkTo({ x: 9, y: 9 }, { speedPxPerSec: 72, snap: false });
        expect(entity.cinematicFace).toHaveBeenCalledWith('left');
        expect(entity.cinematicPlayOnce).toHaveBeenCalledWith('Nod', undefined, 500);
        expect(body.target()).toEqual({ x: 1, y: 2, displayHeight: 24 });
        // No dance of its own: `{ dance }` skips it.
        expect(body.dance).toBeUndefined();
    });

    it('dances through the entity when it can', async () => {
        const entity = {
            direction: 'down' as const,
            cinematicTarget: () => ({ x: 1, y: 2, displayHeight: 24 }),
            cinematicFace: vi.fn(),
            cinematicPlayOnce: vi.fn(async () => undefined),
            cinematicDance: vi.fn(async () => undefined),
            preloadAnimations: vi.fn(async () => undefined),
        };
        await liveEntityBody(entity).dance?.({ reducedMotion: true });
        expect(entity.cinematicDance).toHaveBeenCalledWith(true);
    });
});
