import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { followDungeonLeader, type FollowingCamera } from './camera-pixel-grid';
import {
    followHandBacks,
    followJumps,
    followRestCenter,
    followRestScroll,
    traceFollowFrame,
    type FollowTraceFrame,
    type TracedCamera,
} from './follow-handback';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

// Phaser's own camera and pan, from the vendor source: the hand-back is a
// question of what `startFollow`, `Pan` and `preRender` do to the scroll,
// and a double that only looked like them would prove nothing about it.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
type VendorCamera = TracedCamera & FollowingCamera & {
    setZoom(zoom: number): unknown;
    setBounds(x: number, y: number, width: number, height: number): unknown;
    stopFollow(): unknown;
    centerOn(x: number, y: number): unknown;
    pan(x: number, y: number, duration: number, ease: string): unknown;
    panEffect: { isRunning: boolean; update(time: number, delta: number): void };
};
/**
 * Loading the camera loads Phaser's device probes, and jsdom has no 2D
 * canvas for `CanvasFeatures` to draw its test pixel on: a context that
 * answers no pixel makes that probe report "no" and stop.
 */
function loadCamera(): new (x: number, y: number, width: number, height: number) => VendorCamera {
    const probe = { fillStyle: '', fillRect: () => undefined, getImageData: () => null };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(probe as never);
    try {
        return vendor('cameras/2d/Camera.js') as never;
    } finally {
        getContext.mockRestore();
    }
}
const Camera = loadCamera();

/** The dungeon's view: a 1920×1080 game canvas at `dungeonZoom.base`, the leader held above the HUD bar. */
const ZOOM = 5;
const HUD_OFFSET_Y = -24;
const LERP = 0.1;
const DT = 1000 / 60;

/**
 * One camera as the dungeon runs it: followed through `followDungeonLeader`,
 * its offset written each frame as `frameHudBar` writes it, and one frame
 * as `Systems.step` then the renderer run it (the camera's effects update,
 * the scene's `update` listeners, then `preRender`), traced after the draw.
 */
function harness() {
    const camera = new Camera(0, 0, 1920, 1080);
    camera.setZoom(ZOOM);
    const leader = { x: 400, y: 300 };
    // A floor that has framed its HUD bar already: the follow starts on its rest.
    camera.followOffset.y = HUD_OFFSET_Y;
    followDungeonLeader(camera, leader, LERP);
    const frames: FollowTraceFrame[] = [];
    let time = 0;
    const frame = (count = 1) => {
        for (let i = 0; i < count; i++) {
            time += DT;
            camera.panEffect.update(time, DT);
            if (camera.followOffset.y !== HUD_OFFSET_Y) camera.followOffset.y = HUD_OFFSET_Y;
            camera.preRender();
            frames.push(traceFollowFrame(camera));
        }
    };
    /** A pan to a view center, run to its end (Phaser's `pan` ends on `centerOn`). */
    const panTo = (x: number, y: number, ms = 800) => {
        camera.stopFollow();
        camera.pan(x, y, ms, 'Sine.easeInOut');
        while (camera.panEffect.isRunning) frame();
    };
    frame(30);
    return { camera, leader, frames, frame, panTo };
}

describe('followRestScroll', () => {
    it('is the target less the offset and half the view, which startFollow snaps to', () => {
        const camera = new Camera(0, 0, 1920, 1080);
        camera.setZoom(ZOOM);
        camera.startFollow({ x: 400, y: 300 }, true, LERP, LERP, 0, HUD_OFFSET_Y);
        expect(followRestScroll(camera, { x: 400, y: 300 })).toEqual({ x: camera.scrollX, y: camera.scrollY });
        expect(camera.scrollY).toBe(300 + 24 - 540);
    });

    it('is clamped to the bounds, as preRender clamps the follow', () => {
        const camera = new Camera(0, 0, 1920, 1080);
        camera.setZoom(ZOOM);
        camera.setBounds(0, 0, 480, 240);
        camera.startFollow({ x: 30, y: 30 }, true, LERP, LERP, 0, HUD_OFFSET_Y);
        expect(followRestScroll(camera, { x: 30, y: 30 })).toEqual({ x: camera.scrollX, y: camera.scrollY });
        const center = followRestCenter(camera, { x: 30, y: 30 });
        camera.stopFollow();
        camera.centerOn(center.x, center.y);
        expect({ x: camera.scrollX, y: camera.scrollY }).toEqual(followRestScroll(camera, { x: 30, y: 30 }));
    });
});

describe('followDungeonLeader', () => {
    it('keeps the follow offset through a re-arm, so the scroll does not move', () => {
        const { camera, leader } = harness();
        const before = { x: camera.scrollX, y: camera.scrollY };
        followDungeonLeader(camera, leader, LERP);
        expect(camera.followOffset.y).toBe(HUD_OFFSET_Y);
        expect({ x: camera.scrollX, y: camera.scrollY }).toEqual(before);
    });
});

describe('a staged look away and back, handed to the follow (owner playtest 2026-11-29)', () => {
    it('does not jump: the return pan ends on the follow rest and the re-arm keeps the offset', () => {
        const { camera, leader, frames, frame, panTo } = harness();
        // The tip's subject: the pickup tile under the leader's feet.
        panTo(leader.x, leader.y);
        frame(30); // the box is up
        const back = followRestCenter(camera, leader);
        panTo(back.x, back.y);
        // The tip's `after` resolves on the pan's last frame; its release runs before the next.
        followDungeonLeader(camera, leader, LERP);
        frame(60);
        const handBacks = followHandBacks(frames);
        expect(handBacks.length).toBe(1);
        expect(followJumps(frames)).toEqual([]);
        // …and the frames after it stand still: the follow had nothing left to do.
        const after = frames.slice(handBacks[0]);
        expect(new Set(after.map(f => f.scrollY)).size).toBe(1);
    });

    it('the check catches the shipped bug: a re-arm without the offset snaps, and frameHudBar slides it back', () => {
        const { camera, leader, frames, frame, panTo } = harness();
        panTo(leader.x, leader.y);
        const back = followRestCenter(camera, leader);
        panTo(back.x, back.y);
        // What `followDungeonLeader` did before: the offsets left out.
        camera.startFollow(leader, true, LERP, LERP);
        frame(60);
        const jumps = followJumps(frames);
        expect(jumps.length).toBe(1);
        expect(jumps[0]).toMatchObject({ handBack: true, dx: 0 });
        // 90% of the 24 px offset in one frame, 108 screen px at zoom 5:
        // what the probe measured on the live floor.
        expect(jumps[0].dy).toBeCloseTo(-21.6, 5);
    });

    it('a return that ends on the leader rather than the follow rest is a jump too', () => {
        const { camera, leader, frames, frame, panTo } = harness();
        panTo(leader.x + 48, leader.y - 48);
        panTo(leader.x, leader.y);
        followDungeonLeader(camera, leader, LERP);
        frame(10);
        expect(followJumps(frames).map(j => j.handBack)).toEqual([true]);
    });

    it('a re-arm straight from the subject (Reduce motion\'s cut) is a jump by design, and named one', () => {
        const { camera, leader, frames, frame, panTo } = harness();
        panTo(leader.x + 72, leader.y);
        followDungeonLeader(camera, leader, LERP);
        frame(5);
        expect(followJumps(frames)).toHaveLength(1);
    });
});

describe('followJumps', () => {
    const at = (scrollY: number, following = true, restY: number | null = following ? 0 : null): FollowTraceFrame => ({
        scrollX: 0, scrollY, zoom: ZOOM, following, lerpX: following ? LERP : 1, lerpY: following ? LERP : 1,
        restX: following ? 0 : null, restY,
    });

    it('allows a lerp step and one screen pixel of the grid\'s snap', () => {
        // 10% of 20 is 2, and the grid may round up to 1/5 px more.
        expect(followJumps([at(20), at(17.8)])).toEqual([]);
        expect(followJumps([at(20), at(17.7)])).toHaveLength(1);
    });

    it('does not judge frames a pan or a hold owns', () => {
        expect(followJumps([at(0, false), at(40, false), at(80, false)])).toEqual([]);
    });

    it('marks the frame the follow took over on', () => {
        expect(followHandBacks([at(0, false), at(0, false), at(0), at(0)])).toEqual([2]);
        expect(followJumps([at(5, false), at(0)])).toEqual([
            expect.objectContaining({ frame: 1, handBack: true, dy: -5 }),
        ]);
    });
});
