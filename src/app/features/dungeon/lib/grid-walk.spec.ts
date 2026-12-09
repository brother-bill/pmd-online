import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';
import {
    FOLLOWER_HEAD_START_MAX_FRACTION,
    clampStepDurationMs,
    defaultStepDurationMs,
    followerWalkPlan,
    gridWalkSpeedPxPerSec,
    maxCatchUpStepPx,
    maxStepDurationMs,
} from './grid-walk';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { BALANCE } from '../../../shared/config/balance.config';
import { EnemyEntity } from './turn-system/enemy-entity';
import { createEntityStats } from './turn-system/entity-stats-factory';
import type { TurnEngineContext } from './turn-system/entity-types';
import type { IDungeonAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';

/**
 * The party walks as one body.
 *
 * The leader is integrated per frame at a constant pace and everyone else
 * tweens, so what keeps a follower from crossing its tile early and standing
 * still for the rest of the round is that the tween covers its OWN distance
 * at that same pace — not a flat duration (arrives early, freezes) and not
 * the leader's remaining step (arrives on time at a speed that changes every
 * round, which reads as shake and blur). These lock that, and the bound on
 * what a drifted follower may do to catch up.
 */

const TILE = DungeonConfig.TILE.TILE_SIZE;

interface StubSprite {
    x: number;
    y: number;
    scene?: Scene;
    setPosition(x: number, y: number): void;
    destroy(): void;
}

function stubSprite(x: number, y: number): StubSprite {
    return {
        x,
        y,
        setPosition(nx: number, ny: number) {
            this.x = nx;
            this.y = ny;
        },
        destroy: () => undefined,
    };
}

/**
 * A scene whose clock the spec turns by hand. A follower's walk is integrated
 * from the scene's `update` delta (`EnemyEntity.runWalk`), so `tick(ms)` is a
 * frame, and `walks` records how long each walk took to land and how far into
 * it the sprite stood before the first frame.
 */
function stubScene() {
    type Update = (time: number, delta: number) => void;
    const handlers = new Set<Update>();
    const walks: { duration: number; landed: boolean }[] = [];
    /** `postupdate` listeners: what runs after the scene's own update, before the frame is drawn. */
    const postHandlers = new Set<() => void>();
    let now = 0;
    const scene = {
        // No camera at all → isCameraVisible answers "visible", which is the
        // branch that actually animates.
        cameras: { main: undefined },
        tweens: { add: vi.fn(), killTweensOf: () => undefined },
        events: {
            on: (name: string, handler: Update) => {
                if (name === 'postupdate') return void postHandlers.add(handler as unknown as () => void);
                handlers.add(handler);
                walks.push({ duration: 0, landed: false });
                const walk = walks[walks.length - 1];
                const started = now;
                (handler as Update & { walk?: unknown }).walk = { walk, started };
            },
            off: (name: string, handler: Update) => {
                if (name === 'postupdate') return void postHandlers.delete(handler as unknown as () => void);
                const tag = (handler as Update & { walk?: { walk: (typeof walks)[number]; started: number } }).walk;
                if (tag && handlers.has(handler)) {
                    tag.walk.duration = now - tag.started;
                    tag.walk.landed = true;
                }
                handlers.delete(handler);
            },
        },
        // The safety net is never what lands a walk here: the spec's own
        // frames do, and a net that fired would hide a walk that never ends.
        time: { delayedCall: () => ({ remove: vi.fn() }) },
    } as unknown as Scene;
    /** One frame of `ms`. */
    const tick = (ms: number) => {
        now += ms;
        for (const handler of [...handlers]) handler(now, ms);
    };
    /** Frames of 1ms until every walk has landed. */
    const run = () => {
        for (let i = 0; i < 2_000 && handlers.size > 0; i++) tick(1);
    };
    /** The end of a frame's update: from here on the frame is what gets drawn. */
    const post = () => {
        for (const handler of [...postHandlers]) handler();
    };
    return { scene, walks, tick, post, run, tweens: (scene as unknown as { tweens: { add: ReturnType<typeof vi.fn> } }).tweens };
}

/** Start a walk and turn the clock until it lands. */
async function walk(
    scene: ReturnType<typeof stubScene>,
    ally: EnemyEntity,
    action: Parameters<EnemyEntity['executeAction']>[0],
    context: TurnEngineContext,
): Promise<void> {
    const done = ally.executeAction(action, context);
    scene.run();
    await done;
}

function makeWalker(scene: Scene) {
    const playWalk = vi.fn();
    // Handed back so a spec can DRIFT the sprite away from its tile — the
    // entity keeps it private, and drift is the whole catch-up story.
    const sprites: StubSprite[] = [];
    const driver = {
        initSprites: (x: number, y: number) => {
            const sprite = stubSprite(x, y);
            const shadow = stubSprite(x, y);
            // A live sprite knows its scene; a walk stops the moment it does not.
            sprite.scene = scene;
            shadow.scene = scene;
            sprites.push(sprite, shadow);
            return { sprite, shadow };
        },
        ensureAnimations: () => undefined,
        setIdle: () => undefined,
        playWalk,
    } as unknown as IDungeonAnimationDriver;

    const ally = new EnemyEntity(
        'ally-1',
        'Rattata',
        '0019',
        { x: 1, y: 1 },
        scene,
        driver,
        createEntityStats('Rattata', 5),
        ['Tackle'],
    );
    ally.isAlly = true;
    /** Shove the sprite off its tile, as a killed tween or a resync would. */
    const driftBy = (px: number) => sprites.forEach(s => s.setPosition(s.x - px, s.y));
    return { ally, playWalk, driftBy, sprites };
}

function stepContext(over: Partial<TurnEngineContext> = {}): TurnEngineContext {
    return over as unknown as TurnEngineContext;
}

describe('grid walk timing', () => {
    it('crosses a tile at the leader’s own pace', () => {
        expect(gridWalkSpeedPxPerSec(false)).toBe(BALANCE.dungeonWalkSpeedPxPerSec);
        // 24px at 96px/s — the number DungeonPlayer.updateMovement integrates to.
        expect(defaultStepDurationMs(false)).toBeCloseTo((TILE / 96) * 1000, 6);
        expect(defaultStepDurationMs(false)).toBeCloseTo(250, 6);
    });

    it('takes longer on a diagonal, because the leader does', () => {
        expect(maxStepDurationMs(false)).toBeCloseTo(defaultStepDurationMs(false) * Math.SQRT2, 6);
        expect(maxStepDurationMs(false)).toBeGreaterThan(defaultStepDurationMs(false));
    });

    it('scales the whole model by the run multiplier', () => {
        const ratio = BALANCE.dungeonRunSpeedMultiplier;
        expect(gridWalkSpeedPxPerSec(true)).toBe(gridWalkSpeedPxPerSec(false) * ratio);
        expect(defaultStepDurationMs(true)).toBeCloseTo(defaultStepDurationMs(false) / ratio, 6);
    });

    it('never lets one step outrun a diagonal, however far the sprite has drifted', () => {
        expect(clampStepDurationMs(9_000, false)).toBeCloseTo(maxStepDurationMs(false), 6);
        expect(clampStepDurationMs(180, false)).toBe(180);
    });

    it('never shortens a step into a teleport', () => {
        // A round that resolves a hair before the leader lands must not snap
        // the party across their tiles.
        expect(clampStepDurationMs(3, false)).toBeCloseTo(defaultStepDurationMs(false) / 2, 6);
    });
});

describe('a follower walks for as long as the round does', () => {
    it('walks its own distance at the leader’s pace, ignoring his remaining step', async () => {
        // The rewrite of an assertion that pinned the opposite (duration ===
        // stepDurationMs()). Sizing the tween from what the leader had LEFT
        // made a follower cross a whole tile in a fraction of a step — about
        // 1.43x his speed when it decided 30% in, and a different multiple
        // every round. It landed on time at a speed that changed under you,
        // which reads as shaky and, under `pixelArt: true`, snaps across pixel
        // boundaries as blur. Worse, on a slow machine it degraded until
        // presses stopped converting to rounds at all: CI measured 240 presses
        // producing ONE round and failed the deploy (2026-09-20).
        //
        // `stepDurationMs` is deliberately absurd here: the duration must come
        // from the follower's own distance, so an implementation that reads it
        // fails loudly rather than coincidentally agreeing.
        const stub = stubScene();
        const { ally, sprites } = makeWalker(stub.scene);

        await walk(
            stub,
            ally,
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false, stepDurationMs: () => 337 }),
        );

        expect(stub.walks).toHaveLength(1);
        expect(stub.walks[0].duration).toBe(defaultStepDurationMs(false));
        expect(sprites[0].x).toBe(tileToWorld(2));
        // Not a Phaser tween: the TweenManager keeps its own clock, and a
        // follower on it lands a frame or two after the leader (2026-11-30).
        expect(stub.tweens.add).not.toHaveBeenCalled();
    });

    it('takes proportionally longer across a diagonal, at the same speed', async () => {
        // The half a flat duration got wrong, and the reason constant SPEED is
        // the property worth holding rather than constant TIME: a diagonal is
        // sqrt(2) further, so it must take sqrt(2) longer at one pace.
        const plan = followerWalkPlan(TILE * Math.SQRT2, false, null);
        expect(plan.durationMs).toBeCloseTo(maxStepDurationMs(false), 6);
        expect(plan.durationMs / defaultStepDurationMs(false)).toBeCloseTo(Math.SQRT2, 6);
        expect(plan.headStartMs).toBe(0);

        const stub = stubScene();
        const { ally } = makeWalker(stub.scene);

        await walk(
            stub,
            ally,
            { type: 'move', direction: 'down-right', targetPosition: { x: 2, y: 2 } },
            stepContext({ isRunning: () => false, stepDurationMs: () => 337 }),
        );

        expect(stub.walks).toHaveLength(1);
        // 1ms frames: the walk lands on the first frame at or past 353.55ms.
        expect(stub.walks[0].duration).toBe(Math.ceil(maxStepDurationMs(false)));
    });

    it('falls back to one orthogonal tile when the leader is not stepping', async () => {
        const stub = stubScene();
        const { ally } = makeWalker(stub.scene);

        await walk(
            stub,
            ally,
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false, leaderStep: () => null }),
        );

        expect(stub.walks[0].duration).toBe(defaultStepDurationMs(false));
    });

    it('closes a drift faster than the leader, but never by more than the bound', async () => {
        // Duration is capped at a diagonal because the round will not wait,
        // so a drifted sprite necessarily covers its extra ground FASTER than
        // the leader. That is intended; unbounded is not. Drift right up to
        // the reach and the speed must land exactly on the multiplier.
        // The leader's step has no say in it: a drifted sprite is not walking
        // a step, so an orthogonal leader does not shorten its catch-up.
        const duration = followerWalkPlan(maxCatchUpStepPx(), false, {
            elapsedMs: 0,
            totalMs: defaultStepDurationMs(false),
        }).durationMs;
        expect(duration).toBeCloseTo(maxStepDurationMs(false), 6);
        const pxPerSec = (maxCatchUpStepPx() / duration) * 1000;
        expect(pxPerSec).toBeCloseTo(
            gridWalkSpeedPxPerSec(false) * BALANCE.followerCatchUpSpeedMultiplier,
            6,
        );
    });

    it('resyncs rather than sprinting when the drift is past the reach', async () => {
        // No speed past the bound both looks like walking and arrives in
        // time, so the sprite does not walk — it snaps, the same resync
        // `warpTo` performs. Without this a 5-tile drift crossed 120px in
        // 354ms: 3.5x the leader, i.e. the varying-speed artifact all of this
        // exists to remove, on the recovery path.
        const stub = stubScene();
        const { ally, driftBy, sprites } = makeWalker(stub.scene);

        driftBy(maxCatchUpStepPx()); // step ahead is now reach + one tile

        await ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false }),
        );

        expect(stub.walks).toHaveLength(0);
        for (const sprite of sprites) expect(sprite.x).toBe(tileToWorld(2));
    });

    it('never reaches the catch-up bound on a step anything actually takes', () => {
        // The guard is for drift only. A real step is at most one diagonal,
        // so if this ever goes red the snap has moved onto the normal path.
        expect(maxCatchUpStepPx()).toBeGreaterThan(TILE * Math.SQRT2);
        expect(maxCatchUpStepPx()).toBeCloseTo(
            TILE * Math.SQRT2 * BALANCE.followerCatchUpSpeedMultiplier,
            6,
        );
    });

    it('runs its legs at running cadence when the leader is running', async () => {
        const stub = stubScene();
        const { ally, playWalk } = makeWalker(stub.scene);

        await walk(
            stub,
            ally,
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => true }),
        );

        expect(playWalk).toHaveBeenCalledWith('right', true);
    });
});

describe('a follower lands in the frame the leader does', () => {
    // The pause on every tile (owner report 2026-11-30): with anything else on
    // the floor, a held direction stood still for 3 to 10 frames between
    // steps. The round ends when the SLOWEST walk lands, so every one of these
    // is a way a follower used to be slower than the leader beside it.
    const FRAME = 1000 / 60;

    it('takes the leader’s whole step across a diagonal, not 104ms longer', () => {
        // An enemy wandering diagonally on camera held every round of an
        // orthogonal walk for the difference between 354ms and 250ms.
        const leader = { elapsedMs: 0, totalMs: defaultStepDurationMs(false) };
        const plan = followerWalkPlan(TILE * Math.SQRT2, false, leader);
        expect(plan.durationMs).toBeCloseTo(defaultStepDurationMs(false), 6);
    });

    it('takes the leader’s whole step when HE is the one on the diagonal', () => {
        // The other half: an ally stepping straight behind a diagonal leader
        // crossed its tile 104ms early and stood until the next round.
        const leader = { elapsedMs: 0, totalMs: maxStepDurationMs(false) };
        const plan = followerWalkPlan(TILE, false, leader);
        expect(plan.durationMs).toBeCloseTo(maxStepDurationMs(false), 6);
    });

    it('enters the walk where the leader has got to', () => {
        // The follower decides after the frame the leader started in, so it
        // is handed that frame rather than landing one frame behind him.
        const leader = { elapsedMs: FRAME, totalMs: defaultStepDurationMs(false) };
        expect(followerWalkPlan(TILE, false, leader).headStartMs).toBeCloseTo(FRAME, 6);
    });

    it('caps the head start for a follower that decided late', () => {
        const leader = { elapsedMs: 200, totalMs: defaultStepDurationMs(false) };
        const plan = followerWalkPlan(TILE, false, leader);
        expect(plan.headStartMs).toBeCloseTo(plan.durationMs * FOLLOWER_HEAD_START_MAX_FRACTION, 6);
    });

    it('lands on the leader’s frame at 60fps, one frame after he started', async () => {
        // The leader walked one frame before this follower existed. Fifteen
        // 16.67ms frames make his 250ms step, so fourteen more land them both.
        const stub = stubScene();
        const { ally, sprites } = makeWalker(stub.scene);
        const from = sprites[0].x;

        const done = ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({
                isRunning: () => false,
                leaderStep: () => ({ elapsedMs: FRAME, totalMs: defaultStepDurationMs(false) }),
            }),
        );

        // Standing where the leader's first frame put him, before any frame.
        expect(sprites[0].x - from).toBeCloseTo((gridWalkSpeedPxPerSec(false) * FRAME) / 1000, 6);
        for (let frame = 0; frame < 13; frame++) stub.tick(FRAME);
        expect(stub.walks[0].landed).toBe(false);
        stub.tick(FRAME);
        expect(stub.walks[0].landed).toBe(true);
        expect(sprites[0].x).toBe(tileToWorld(2));
        await done;
    });

    it('stops where it is when the entity is warped mid-walk', async () => {
        const stub = stubScene();
        const { ally, sprites } = makeWalker(stub.scene);

        const done = ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false }),
        );
        stub.tick(FRAME);
        ally.warpTo({ x: 5, y: 5 });
        await done;

        stub.tick(FRAME);
        expect(sprites[0].x).toBe(tileToWorld(5));
        expect(sprites[0].y).toBe(tileToWorld(5));
    });
});

/**
 * The round that moves a partner is asynchronous: it reaches `executeAction`
 * after the frame that read the leader's input has been drawn. Sampled after
 * the frame, the partner was always in place, which is how this shipped; drawn,
 * it stood on its tile for the first frame of every step while the leader was
 * a frame into his (owner report 2026-11-30). These read the sprite where the
 * frame is drawn: after `postupdate`, before the round's continuation runs.
 */
describe('a trailing partner is drawn in step with the leader across a landing', () => {
    const FRAME = 1000 / 60;
    const STEP = defaultStepDurationMs(false);
    const PER_FRAME = (TILE * FRAME) / STEP;

    /** The partner on (1,1) has trailed the leader onto (2,1) and landed; he now stands on (3,1). */
    async function landed(over: Partial<TurnEngineContext> = {}, carryMs = 0) {
        const stub = stubScene();
        const { ally, sprites, playWalk } = makeWalker(stub.scene);
        let step: { elapsedMs: number; totalMs: number; from?: { x: number; y: number } } | null = null;
        const context = stepContext({
            isRunning: () => false,
            leaderVacatedTile: () => ({ x: 2, y: 1 }),
            leaderStep: () => step,
            ...over,
        });
        const done = ally.executeAction({ type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } }, context);
        let overshoot: { carryMs: number; tile: { x: number; y: number } } | null = null;
        (context as { leaderOvershoot?: () => typeof overshoot }).leaderOvershoot ??= () => overshoot;
        for (let i = 0; i < 15; i++) {
            // The leader lands in the same frame, with `carryMs` of it left over.
            if (i === 14 && carryMs > 0) overshoot = { carryMs, tile: { x: 3, y: 1 } };
            stub.tick(FRAME);
            stub.post();
        }
        await done;
        overshoot = null;
        if (!carryMs) expect(sprites[0].x).toBeCloseTo(tileToWorld(2), 6);
        /** The frame in which the leader reads the held direction and walks the first frame of his next step. */
        const leaderStepsOff = (from = { x: 3, y: 1 }) => {
            step = { elapsedMs: FRAME + carryMs, totalMs: STEP, from };
            stub.tick(FRAME);
            stub.post();
        };
        return { stub, ally, sprites, playWalk, context, leaderStepsOff, setStep: (next: typeof step) => (step = next) };
    }

    it('draws the partner one frame into its next step in the frame the leader starts his', async () => {
        const { sprites, leaderStepsOff } = await landed();
        leaderStepsOff();
        // Drawn now. The round has not reached the partner yet.
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo(PER_FRAME, 6);
        expect(sprites[1].x).toBe(sprites[0].x);
        expect(sprites[0].y).toBe(tileToWorld(1));
    });

    it('hands over to the real walk at the same point, and keeps the leader’s pace from there', async () => {
        const { stub, ally, sprites, context, leaderStepsOff, setStep } = await landed();
        leaderStepsOff();
        const done = ally.executeAction({ type: 'move', direction: 'right', targetPosition: { x: 3, y: 1 } }, context);
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo(PER_FRAME, 6);
        for (let frame = 2; frame <= 14; frame++) {
            setStep({ elapsedMs: frame * FRAME, totalMs: STEP, from: { x: 3, y: 1 } });
            stub.tick(FRAME);
            stub.post();
            expect(sprites[0].x - tileToWorld(2)).toBeCloseTo(frame * PER_FRAME, 6);
        }
        stub.tick(FRAME);
        await done;
        expect(sprites[0].x).toBe(tileToWorld(3));
    });

    it('turns with the trail: the tile the leader steps off, whichever way he goes', async () => {
        const { sprites, playWalk, leaderStepsOff } = await landed();
        // He stood diagonally ahead and steps away; the partner's next tile is his.
        leaderStepsOff({ x: 3, y: 2 });
        expect(sprites[0].x).toBeGreaterThan(tileToWorld(2));
        expect(sprites[0].y).toBeGreaterThan(tileToWorld(1));
        expect(playWalk).toHaveBeenLastCalledWith('down-right', false);
    });

    it('is back on its tile when the round has it do something else', async () => {
        const { ally, sprites, context, leaderStepsOff } = await landed();
        leaderStepsOff();
        await ally.executeAction({ type: 'wait' }, context);
        expect(sprites[0].x).toBe(tileToWorld(2));
        expect(sprites[1].x).toBe(tileToWorld(2));
    });

    it('is back on its tile a frame later when no turn claimed the coast', async () => {
        const { stub, sprites, leaderStepsOff } = await landed();
        leaderStepsOff();
        stub.tick(FRAME);
        stub.post();
        expect(sprites[0].x).toBe(tileToWorld(2));
        stub.tick(FRAME);
        stub.post();
        expect(sprites[0].x).toBe(tileToWorld(2));
    });

    it('stays put when the leader does not step on the very next frame', async () => {
        const { stub, sprites, leaderStepsOff } = await landed();
        stub.tick(FRAME);
        stub.post();
        leaderStepsOff();
        expect(sprites[0].x).toBe(tileToWorld(2));
    });

    it('is drawn past its tile on the landing frame by what the leader’s frame had left, and carries on from there', async () => {
        // Out of phase with the frames: 7ms of the landing frame are left over.
        const carry = 7;
        const { stub, ally, sprites, context, leaderStepsOff, setStep } = await landed({}, carry);
        const perMs = TILE / STEP;
        // The landing frame, as drawn.
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo(carry * perMs, 6);
        expect(sprites[1].x).toBe(sprites[0].x);
        // The frame the leader steps off: one more frame of travel, no jump.
        leaderStepsOff();
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo((carry + FRAME) * perMs, 6);
        // The round's walk takes over at the same point.
        const done = ally.executeAction({ type: 'move', direction: 'right', targetPosition: { x: 3, y: 1 } }, context);
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo((carry + FRAME) * perMs, 6);
        setStep({ elapsedMs: carry + 2 * FRAME, totalMs: STEP, from: { x: 3, y: 1 } });
        stub.tick(FRAME);
        stub.post();
        expect(sprites[0].x - tileToWorld(2)).toBeCloseTo((carry + 2 * FRAME) * perMs, 6);
        stub.run();
        await done;
    });

    it('is back on its tile when the leader overshot and then did not step', async () => {
        const { stub, sprites } = await landed({}, 7);
        expect(sprites[0].x).toBeGreaterThan(tileToWorld(2));
        stub.tick(FRAME);
        stub.post();
        expect(sprites[0].x).toBe(tileToWorld(2));
        expect(sprites[1].x).toBe(tileToWorld(2));
    });

    it('does not coast onto a trap, off a co-op floor’s shared round, or after a walk that was not a trail', async () => {
        const trap = await landed({ hasTrapAt: pos => pos.x === 3 && pos.y === 1 });
        trap.leaderStepsOff();
        expect(trap.sprites[0].x).toBe(tileToWorld(2));

        // Co-op: `leaderStep()` is always null there.
        const coop = await landed({ leaderStep: () => null });
        coop.stub.tick(FRAME);
        coop.stub.post();
        expect(coop.sprites[0].x).toBe(tileToWorld(2));

        const own = await landed({ leaderVacatedTile: () => null });
        own.leaderStepsOff();
        expect(own.sprites[0].x).toBe(tileToWorld(2));
    });

    it('coasts onto a Wonder Tile: it is in the trap records but no hazard', async () => {
        const onTile = (pos: { x: number; y: number }) => pos.x === 3 && pos.y === 1;
        const wonder = await landed({ hasTrapAt: onTile, hasTrapHazardAt: () => false });
        wonder.leaderStepsOff();
        expect(wonder.sprites[0].x - tileToWorld(2)).toBeCloseTo(PER_FRAME, 6);

        // The hazard predicate, when the context has it, is what holds a coast back.
        const hazard = await landed({ hasTrapAt: () => false, hasTrapHazardAt: onTile });
        hazard.leaderStepsOff();
        expect(hazard.sprites[0].x).toBe(tileToWorld(2));
    });
});
