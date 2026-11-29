import { afterEach, describe, expect, it, vi } from 'vitest';
import { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';
import type { BossFloorHost } from './boss-floor';
import { buildBossArena } from '../lib/boss/boss-arena-builder';

/**
 * The boss floor's half of the scene camera (owner playtest 2026-11-29,
 * Mew's quiz: "the camera pans offcenter off the map to the left … I got a
 * question wrong and it jarringly moved away, then the fight began and the
 * camera panned back"):
 *
 * - the map the camera keeps to is the arena's painting, or its tiles;
 * - a question's box is measured while the vote is open, as it grows, so
 *   the framing widens with the question and the reply after it (Mew's
 *   "Wrong!", said in the same tall box) moves nothing;
 * - the hand-back lands where the dungeon's follow will hold the camera
 *   (the sprite less the follow offset), so the follow has nothing left
 *   to move after it.
 */

const bossProto = BossFloor.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;

interface Delayed {
    ms: number;
    run: () => void;
}

function rig(opts: { painted?: { x: number; y: number; width: number; height: number } | null } = {}) {
    const delayed: Delayed[] = [];
    const refresh = vi.fn();
    const host = {
        stage: {
            cameras: { main: { followOffset: { x: 0, y: -23 } } },
            time: { delayedCall: (ms: number, run: () => void) => delayed.push({ ms, run }) },
        },
        player: { sprite: { x: 252, y: 204 } },
        bossArena: buildBossArena(1),
        bossBackdrop: opts.painted === undefined ? undefined : { paintedRect: () => opts.painted },
    } as unknown as BossFloorHost;
    const boss = new BossFloor(host);
    (boss as unknown as { bossScene: unknown }).bossScene = { camera: { refresh } };
    return { boss, delayed, refresh };
}

afterEach(() => {
    document.body.innerHTML = '';
});

/** A story box on the page, `top` px from the top; with reply buttons when it asks. */
function storyBox(top: number, asks: boolean): void {
    document.body.innerHTML = `<app-story-text-dialog>${asks ? '<button class="choice-option">A</button>' : ''}</app-story-text-dialog>`;
    const box = document.querySelector('app-story-text-dialog')!;
    box.getBoundingClientRect = () => ({ left: 32, top, width: 1216, height: 690 - top, right: 1248, bottom: 690, x: 32, y: top, toJSON: () => ({}) });
}

describe('the boss scene camera on the boss floor', () => {
    it('keeps to the arena tiles, or to the painting where there is one', () => {
        expect(bossProto['bossSceneFloor'].call(rig().boss)).toEqual({ x: 0, y: 0, width: 21 * 24, height: 17 * 24 });
        const painted = { x: 36, y: 28, width: 432, height: 352 };
        expect(bossProto['bossSceneFloor'].call(rig({ painted }).boss)).toEqual(painted);
        expect(bossProto['bossSceneFloor'].call(rig({ painted: null }).boss)).toEqual({ x: 0, y: 0, width: 504, height: 408 });
    });

    it('hands back onto where the follow rests: the leader less the follow offset', () => {
        // Phaser's follow aims at target - followOffset; the HUD bar's offset
        // is negative, so the rest is below the sprite.
        expect(bossProto['bossSceneFollowRest'].call(rig().boss)).toEqual({ x: 252, y: 227 });
    });

    it('measures a question\'s box while the vote is open, so the reply after it moves nothing', () => {
        const { boss, delayed, refresh } = rig();
        let voting = true;
        // The prompt typing: a line's box.
        storyBox(560, false);
        bossProto['measureBossSceneBoxWhile'].call(boss, () => voting);
        delayed.splice(0).forEach(call => call.run());
        expect(refresh).toHaveBeenCalledTimes(1);
        // The replies appear and the box grows: measured while the vote is open.
        storyBox(362, true);
        delayed.splice(0).forEach(call => call.run());
        expect(refresh).toHaveBeenCalledTimes(2);
        delayed.splice(0).forEach(call => call.run());
        expect(refresh).toHaveBeenCalledTimes(2);
        // The vote closes; the reply ("Wrong!") is said in the same tall box.
        voting = false;
        delayed.splice(0).forEach(call => call.run());
        expect(delayed).toEqual([]);
        storyBox(362, false);
        bossProto['measureBossSceneBoxSoon'].call(boss);
        delayed.splice(0).forEach(call => call.run());
        expect(refresh).toHaveBeenCalledTimes(2);
    });
});

describe('the follow offset across a scene', () => {
    const frameHudBar = (scene: object) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)['frameHudBar'].call(scene);

    function scene(cover: number, cutscene: boolean) {
        const camera = { followOffset: { x: 0, y: -23 }, height: 1080, zoom: 5 };
        const state = { cover, cutscene };
        const dungeon = {
            cameras: { main: camera },
            dungeonTurnStore: { hudBarCover: () => state.cover, cutsceneActive: () => state.cutscene },
        };
        return { camera, state, dungeon };
    }

    it('holds the open bar\'s offset while a scene folds the bar, so the hand-back has nothing left to drift', () => {
        const { camera, state, dungeon } = scene(0, true);
        frameHudBar(dungeon);
        expect(camera.followOffset.y).toBe(-23);
        // The scene ends and the bar opens again at the cover it had.
        state.cutscene = false;
        state.cover = 0.2125;
        frameHudBar(dungeon);
        expect(camera.followOffset.y).toBe(-23);
    });

    it('follows the bar outside a scene', () => {
        const { camera, dungeon } = scene(0, false);
        frameHudBar(dungeon);
        expect(camera.followOffset.y).toBe(0);
    });
});
