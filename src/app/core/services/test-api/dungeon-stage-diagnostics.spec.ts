import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { dungeonStageSnapshot } from './dungeon-stage-diagnostics';

const require = createRequire(join(process.cwd(), 'package.json'));
const native = (path: string) => require(join(dirname(require.resolve('phaser/package.json')), 'src', path));
const Clock: typeof Phaser.Time.Clock = native('time/Clock.js');
const TimerEvent: typeof Phaser.Time.TimerEvent = native('time/TimerEvent.js');
const Fade: typeof Phaser.Cameras.Scene2D.Effects.Fade = native('cameras/2d/effects/Fade.js');
const Flash: typeof Phaser.Cameras.Scene2D.Effects.Flash = native('cameras/2d/effects/Flash.js');
const TweenManager: typeof Phaser.Tweens.TweenManager = native('tweens/TweenManager.js');
const Tween: typeof Phaser.Tweens.Tween = native('tweens/tween/Tween.js');
const EventEmitter: typeof Phaser.Events.EventEmitter = native('events/EventEmitter.js');

function harness() {
    const scene = { sys: { events: new EventEmitter(), settings: { status: 5, active: true } },
        debugLifecycleVisit: 3, debugLifecycleTasks: ['outro'], debugLifecycleTaskOwners: [{ label: 'outro', visit: 3 }],
        cutsceneActive: true, bossIntroActive: false,
    } as unknown as Parameters<typeof dungeonStageSnapshot>[0] & Phaser.Scene;
    const camera = Object.assign(new EventEmitter(), { scene, alpha: 1 });
    const fade = new Fade(camera as unknown as Phaser.Cameras.Scene2D.Camera);
    const flash = new Flash(camera as unknown as Phaser.Cameras.Scene2D.Camera);
    Object.assign(scene, { time: new Clock(scene), tweens: new TweenManager(scene),
        cameras: { main: { ...camera, fadeEffect: fade, flashEffect: flash } },
        graypatchWash: { tweenTarget: { value: 0.9 },
            snapshot: () => ({ active: true, amount: 0.9, mode: 'filter', region: false }) }, bossFloor: { bossScene: { camera: { holding: true } } },
    });
    const clock = scene.time as Phaser.Time.Clock & { _active: Phaser.Time.TimerEvent[] };
    const manager = scene.tweens as Phaser.Tweens.TweenManager & { tweens: Phaser.Tweens.Tween[] };
    return { scene, clock, manager, fade, flash };
}

describe('guarded native dungeon stage observation', () => {
    it('does not touch a scene when the existing debug gate is closed', () => {
        const scene = new Proxy({}, { get() { throw new Error('guard accessed scene'); } });
        expect(dungeonStageSnapshot(scene as Phaser.Scene, false)).toBeNull();
        expect(dungeonStageSnapshot(null, true)).toEqual({ available: false, reason: 'No actual DungeonScene' });
    });
    it('returns unavailable after actual CameraManager shutdown and before plugin initialization', () => {
        // Loading the genuine manager also probes browser canvas support.
        // Supply only that jsdom platform boundary; the lifecycle implementation
        // below is the installed Phaser CameraManager, never a copied method.
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            fillRect() {}, putImageData() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
        } as unknown as CanvasRenderingContext2D);
        let CameraManager: typeof Phaser.Cameras.Scene2D.CameraManager & {
            prototype: Phaser.Cameras.Scene2D.CameraManager & { shutdown(): void };
        };
        try { CameraManager = native('cameras/2d/CameraManager.js'); }
        finally { canvas.mockRestore(); }
        const h = harness();
        const manager = Object.assign(Object.create(CameraManager.prototype) as Phaser.Cameras.Scene2D.CameraManager, {
            systems: h.scene.sys, main: h.scene.cameras.main, cameras: [],
        });
        Object.assign(h.scene, { cameras: manager });
        expect(dungeonStageSnapshot(h.scene, true)).toMatchObject({ available: true });
        // Actual installed lifecycle method removes main, just as a retiring
        // DungeonScene can remain selected until SceneService hands over.
        CameraManager.prototype.shutdown.call(manager);
        expect(manager.main).toBeUndefined();
        expect(dungeonStageSnapshot(h.scene, true)).toEqual({ available: false,
            reason: 'Dungeon native plugins are uninitialized or retired' });
        expect(dungeonStageSnapshot({} as Phaser.Scene, true)).toEqual({ available: false,
            reason: 'Dungeon native plugins are uninitialized or retired' });
    });
    it('copies actual installed effect and timer states without stepping or resetting them', () => {
        const h = harness();
        h.fade.start(true, 700, 255, 255, 255);
        h.fade.update(0, 350);
        h.flash.start(180, 255, 255, 255);
        const timer = new TimerEvent({ delay: 600 });
        timer.elapsed = 300;
        h.clock._active.push(timer);
        h.clock.paused = true;
        h.clock.timeScale = 0.5;
        const before = { elapsed: timer.elapsed, fade: h.fade.progress, running: h.fade.isRunning };
        const report = dungeonStageSnapshot(h.scene, true)!;
        expect(report).toMatchObject({ available: true, cutsceneActive: true, cameraHeld: true,
            clock: { paused: true, timeScale: 0.5, active: [{ delay: 600, elapsed: 300 }] },
            camera: { alpha: 1, fade: { running: true, direction: true, progress: 0.5, alpha: 0.5 }, flash: { running: true } } });
        expect({ elapsed: timer.elapsed, fade: h.fade.progress, running: h.fade.isRunning }).toEqual(before);
        h.fade.update(0, 350);
        expect(dungeonStageSnapshot(h.scene, true)).toMatchObject({ camera: { fade: { running: false, complete: true, alpha: 1 } } });
    });
    it('bounds actual timers/tweens and returns detached primitive ownership copies', () => {
        const h = harness();
        for (let i = 0; i < 25; i++) {
            h.clock._active.push(new TimerEvent({ delay: 100 + i }));
            h.manager.tweens.push(new Tween(h.manager, [h.scene.graypatchWash!.tweenTarget]));
        }
        const report = dungeonStageSnapshot(h.scene, true)!;
        expect(report).toMatchObject({ tweenManager: { count: 25 }, graypatch: { active: true, amount: 0.9, mode: 'filter', region: false } });
        if (!report.available) throw new Error('native report unavailable');
        expect(report.clock.active).toHaveLength(16);
        expect(report.tweenManager.tweens).toHaveLength(16);
        expect(report.tweenManager.tweens[0].targetsGraypatch).toBe(true);
        report.clock.active[0].delay = 999;
        report.taskOwners[0].visit = 99;
        expect(h.clock._active[0].delay).toBe(100);
        expect(dungeonStageSnapshot(h.scene, true)).toMatchObject({ taskOwners: [{ visit: 3 }] });
        expect(JSON.stringify(report)).not.toContain('targets"');
    });
});
