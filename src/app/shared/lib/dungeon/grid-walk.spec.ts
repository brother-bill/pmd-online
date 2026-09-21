import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';
import {
    clampStepDurationMs,
    defaultStepDurationMs,
    gridWalkSpeedPxPerSec,
    maxStepDurationMs,
} from './grid-walk';
import { DungeonConfig, tileToWorld } from '../../config/dungeon.config';
import { BALANCE } from '../../config/balance.config';
import { EnemyEntity } from './turn-system/enemy-entity';
import { createEntityStats } from './turn-system/entity-stats-factory';
import type { TurnEngineContext } from './turn-system/entity-types';
import type { IDungeonAnimationDriver } from './dungeon-player/pmd-animation-driver';

/**
 * The party walks as one body.
 *
 * The leader is integrated per frame at a constant pace and everyone else
 * tweens, so the only thing keeping a follower from crossing its tile early
 * and then standing still for the rest of the round is that the tween is
 * handed the round's own length. These lock that.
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

function stubScene() {
    const tweenCalls: Record<string, unknown>[] = [];
    const scene = {
        // No camera at all → isCameraVisible answers "visible", which is the
        // branch that actually animates.
        cameras: { main: undefined },
        tweens: {
            add: (config: Record<string, unknown> & { onComplete?: () => void }) => {
                tweenCalls.push(config);
                for (const target of ([] as unknown[]).concat(config['targets'] ?? [])) {
                    for (const prop of ['x', 'y'] as const) {
                        if (typeof config[prop] === 'number') {
                            (target as Record<string, number>)[prop] = config[prop] as number;
                        }
                    }
                }
                config.onComplete?.();
                return config;
            },
            killTweensOf: () => undefined,
        },
        time: {
            delayedCall: (_ms: number, cb: () => void) => {
                cb();
                return { remove: vi.fn() };
            },
        },
    } as unknown as Scene;
    return { scene, tweenCalls };
}

function makeWalker(scene: Scene) {
    const playWalk = vi.fn();
    const driver = {
        initSprites: (x: number, y: number) => ({
            sprite: stubSprite(x, y),
            shadow: stubSprite(x, y),
        }),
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
    return { ally, playWalk };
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
        const { scene, tweenCalls } = stubScene();
        const { ally } = makeWalker(scene);

        await ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false, stepDurationMs: () => 337 }),
        );

        expect(tweenCalls).toHaveLength(1);
        expect(tweenCalls[0]['duration']).toBe(defaultStepDurationMs(false));
        expect(tweenCalls[0]['ease']).toBe('Linear');
        expect(tweenCalls[0]['x']).toBe(tileToWorld(2));
    });

    it('takes proportionally longer across a diagonal, at the same speed', async () => {
        // The half a flat duration got wrong, and the reason constant SPEED is
        // the property worth holding rather than constant TIME: a diagonal is
        // sqrt(2) further, so it must take sqrt(2) longer at one pace.
        const { scene, tweenCalls } = stubScene();
        const { ally } = makeWalker(scene);

        await ally.executeAction(
            { type: 'move', direction: 'down-right', targetPosition: { x: 2, y: 2 } },
            stepContext({ isRunning: () => false, stepDurationMs: () => 337 }),
        );

        expect(tweenCalls).toHaveLength(1);
        expect(tweenCalls[0]['duration']).toBeCloseTo(maxStepDurationMs(false), 6);
        expect(
            Number(tweenCalls[0]['duration']) / defaultStepDurationMs(false),
        ).toBeCloseTo(Math.SQRT2, 6);
    });

    it('falls back to one orthogonal tile when the leader is not stepping', async () => {
        const { scene, tweenCalls } = stubScene();
        const { ally } = makeWalker(scene);

        await ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => false }),
        );

        expect(tweenCalls[0]['duration']).toBeCloseTo(defaultStepDurationMs(false), 6);
    });

    it('runs its legs at running cadence when the leader is running', async () => {
        const { scene } = stubScene();
        const { ally, playWalk } = makeWalker(scene);

        await ally.executeAction(
            { type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 } },
            stepContext({ isRunning: () => true }),
        );

        expect(playWalk).toHaveBeenCalledWith('right', true);
    });
});
