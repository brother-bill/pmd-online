import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { setViewTurn } from '../../../shared/lib/pokemon-sprite/view-turn';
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
 * - the follow frames the leader around the HUD bar's cover as it was
 *   while open, through a scene's fold, so the hand-back (onto
 *   `leaderFollowCenter`, `follow-handback.ts`), the re-armed follow and
 *   the reopened bar all agree and nothing moves after it.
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
    const call = (scene: object, method: string) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].call(scene);

    function scene() {
        const camera = { followOffset: { x: 0, y: 0 }, height: 1080, zoom: 5 };
        const state = { cover: 0.2125, cutscene: false };
        const dungeon = Object.assign(Object.create(DungeonScene.prototype) as object, {
            cameras: { main: camera },
            hudBarOpenCover: 0,
            dungeonTurnStore: { hudBarCover: () => state.cover, cutsceneActive: () => state.cutscene },
        });
        return { camera, state, dungeon };
    }

    it('frames around the open bar\'s cover while a scene folds the bar, so the hand-back has nothing left to drift', () => {
        const { camera, state, dungeon } = scene();
        call(dungeon, 'frameHudBar');
        // 0.2125 x 1080 / (2 x 5) = 22.95: half the bar's height, in world px.
        expect(camera.followOffset.y).toBe(-23);
        // The scene folds the bar: its cover reads 0, the framing keeps the open one.
        state.cutscene = true;
        state.cover = 0;
        expect(call(dungeon, 'hudBarFramingCover')).toBe(0.2125);
        call(dungeon, 'frameHudBar');
        expect(camera.followOffset.y).toBe(-23);
        // The scene ends and the bar opens at the cover it had: nothing changes.
        state.cutscene = false;
        state.cover = 0.2125;
        call(dungeon, 'frameHudBar');
        expect(camera.followOffset.y).toBe(-23);
    });

    it('holds the leader up the SCREEN under a turned view', () => {
        const { camera, dungeon } = scene();
        setViewTurn(dungeon as unknown as Phaser.Scene, Math.PI);
        call(dungeon, 'frameHudBar');
        expect(camera.followOffset).toEqual({ x: 0, y: 23 });
        setViewTurn(dungeon as unknown as Phaser.Scene, Math.PI / 2);
        call(dungeon, 'frameHudBar');
        // The camera at 90°: up the screen is west on the board.
        expect(camera.followOffset).toEqual({ x: -23, y: 0 });
        setViewTurn(dungeon as unknown as Phaser.Scene, 0);
        call(dungeon, 'frameHudBar');
        expect(camera.followOffset).toEqual({ x: 0, y: -23 });
    });

    it('follows the bar outside a scene, a bar that goes away included', () => {
        const { camera, state, dungeon } = scene();
        call(dungeon, 'frameHudBar');
        state.cover = 0;
        call(dungeon, 'frameHudBar');
        expect(camera.followOffset.y).toBe(0);
    });
});
