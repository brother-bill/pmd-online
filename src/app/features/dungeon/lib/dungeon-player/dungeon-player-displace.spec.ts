import { describe, expect, it, vi } from 'vitest';
import { DungeonPlayer } from './dungeon-player';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { clampStepDurationMs, walkDurationMs } from '../grid-walk';

/**
 * The PMD swap from the DISPLACED side is a WALK, not a warp (2026-09-22).
 *
 * A teammate walking through our tile used to land us in theirs through
 * `warpTo` — ring, flight, drop — which is the "teleporting" the owner saw.
 * `displaceWalkTo` plays it as the one step it is, at the follower's pace,
 * with input held until the body lands and the grid position final from the
 * first frame. When the body cannot walk it says so, and the caller warps.
 */
interface TweenCfg {
    x: number;
    y: number;
    duration: number;
    onComplete: () => void;
}

describe('DungeonPlayer.displaceWalkTo', () => {
    const TILE = DungeonConfig.TILE.TILE_SIZE;

    function makePlayer(at = { x: 3, y: 3 }) {
        const sprite = {
            x: tileToWorld(at.x),
            y: tileToWorld(at.y),
            scene: {},
            setPosition: vi.fn(function (this: { x: number; y: number }, x: number, y: number) {
                this.x = x;
                this.y = y;
            }),
        };
        const shadow = { x: sprite.x, y: sprite.y, scene: {}, setPosition: vi.fn() };
        const tween = { remove: vi.fn() };
        const settle = { remove: vi.fn() };
        const scene = {
            tweens: { add: vi.fn((_cfg: TweenCfg) => tween) },
            time: { delayedCall: vi.fn((_ms: number, _cb: () => void) => settle) },
        };
        const driver = { playWalk: vi.fn(), setIdle: vi.fn() };
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            sprite,
            shadow,
            scene,
            animationDriver: driver,
            currentGridPosition: { ...at },
            currentDirection: 'down',
            runHeld: false,
            turnLocked: false,
        }) as unknown as DungeonPlayer;
        const priv = player as unknown as Record<string, unknown>;
        return { player, priv, sprite, shadow, scene, driver, tween, settle };
    }

    const tweenConfig = (scene: { tweens: { add: { mock: { calls: [TweenCfg][] } } } }) =>
        scene.tweens.add.mock.calls[0][0];

    it('walks one tile at the follower pace, grid final on entry, input held until landing', () => {
        const { player, priv, sprite, scene, driver } = makePlayer({ x: 3, y: 3 });

        expect(player.displaceWalkTo(4, 3)).toBe(true);

        // The grid position is already the landed tile (the warpTo rule)…
        expect(player.currentGridPosition).toEqual({ x: 4, y: 3 });
        // …the body faces the way it is walking and plays the walk cycle…
        expect(player.direction).toBe('right');
        expect(driver.playWalk).toHaveBeenCalledWith('right', false);
        // …at the shared pace over its own distance, like every follower.
        const cfg = tweenConfig(scene);
        expect(cfg.x).toBe(tileToWorld(4));
        expect(cfg.y).toBe(tileToWorld(3));
        expect(cfg.duration).toBe(clampStepDurationMs(walkDurationMs(TILE, false), false));

        // Mid-walk: presence reports us mid-step (a teammate's engine treats
        // us as solid), and the walker takes no input.
        expect(player.isMidStep).toBe(true);
        expect((priv['readInput'] as () => { dx: number; dy: number }).call(player)).toEqual({
            dx: 0,
            dy: 0,
        });

        cfg.onComplete();
        expect(player.isMidStep).toBe(false);
        expect(sprite.x).toBe(tileToWorld(4));
        expect(driver.setIdle).toHaveBeenCalledWith('right');
    });

    it('the safety net lands the walk once, even if the tween never completes', () => {
        const { player, scene } = makePlayer();
        player.displaceWalkTo(3, 4);
        const settle = scene.time.delayedCall.mock.calls[0][1];
        settle();
        expect(player.isMidStep).toBe(false);
        // A late onComplete is a no-op, not a second landing
        tweenConfig(scene).onComplete();
        expect(scene.tweens.add).toHaveBeenCalledOnce();
    });

    it('refuses while the body is already stepping — the caller warps instead', () => {
        const { player, priv, scene } = makePlayer();
        priv['isMoving'] = true;
        expect(player.displaceWalkTo(4, 3)).toBe(false);
        expect(player.currentGridPosition).toEqual({ x: 3, y: 3 });
        expect(scene.tweens.add).not.toHaveBeenCalled();
    });

    it('refuses a displacement longer than one step can honestly cover', () => {
        const { player, scene } = makePlayer();
        expect(player.displaceWalkTo(9, 3)).toBe(false);
        expect(scene.tweens.add).not.toHaveBeenCalled();
    });

    it('a warp landing mid-walk ends the walk and takes the body', () => {
        const { player, sprite, tween, settle } = makePlayer();
        player.displaceWalkTo(4, 3);
        // Torn down before the flight would draw — the grid half of warpTo
        // is what this pins
        sprite.scene = undefined as unknown as object;
        player.warpTo(7, 7);
        expect(tween.remove).toHaveBeenCalledOnce();
        expect(settle.remove).toHaveBeenCalledOnce();
        expect(player.isMidStep).toBe(false);
        expect(player.currentGridPosition).toEqual({ x: 7, y: 7 });
    });
});
