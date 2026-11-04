import type Phaser from 'phaser';

const LIMIT = 16;
interface NativeDungeonStage extends Phaser.Scene {
    /** `DungeonScene.graypatchWash` — the arena's or the A1-5 room's wash. */
    readonly graypatchWash?: {
        readonly tweenTarget: object;
        snapshot(): { active: boolean; amount: number; mode: 'filter' | 'overlay'; region: boolean };
    };
    readonly cutsceneActive?: boolean;
    readonly bossIntroActive?: boolean;
    /** `DungeonScene.bossFloor` — the boss scene's camera hold lives on it. */
    readonly bossFloor?: { readonly bossScene: { readonly camera: { readonly holding: boolean } } | null };
    readonly debugLifecycleVisit?: number;
    readonly debugLifecycleTasks?: readonly string[];
    readonly debugLifecycleTaskOwners?: readonly { label: string; visit: number }[];
}

/** Primitive copies only: never advances theater, subscribes, or exports handles. */
export function dungeonStageSnapshot(scene: NativeDungeonStage | null, enabled: boolean) {
    if (!enabled) return null;
    if (!scene) return { available: false as const, reason: 'No actual DungeonScene' };
    const clock = scene.time as Phaser.Time.Clock & {
        readonly _active: readonly Phaser.Time.TimerEvent[];
        readonly _pendingInsertion: readonly Phaser.Time.TimerEvent[];
        readonly _pendingRemoval: readonly Phaser.Time.TimerEvent[];
    };
    const timers = (events: readonly Phaser.Time.TimerEvent[]) => events.slice(0, LIMIT).map(event => ({
        delay: event.delay, elapsed: event.elapsed, paused: event.paused, timeScale: event.timeScale,
        repeatCount: event.repeatCount, hasDispatched: event.hasDispatched,
    }));
    const camera = scene.cameras?.main;
    if (!scene.sys?.settings || !camera?.fadeEffect || !camera.flashEffect ||
        !clock || !Array.isArray(clock._active) || !Array.isArray(clock._pendingInsertion) ||
        !Array.isArray(clock._pendingRemoval) || typeof scene.tweens?.getTweens !== 'function') {
        return { available: false as const, reason: 'Dungeon native plugins are uninitialized or retired' };
    }
    const fade = camera.fadeEffect as Phaser.Cameras.Scene2D.Effects.Fade & { readonly alpha: number };
    const flash = camera.flashEffect;
    const wash = scene.graypatchWash;
    const allTweens = scene.tweens.getTweens();
    return {
        available: true as const,
        sceneStatus: scene.sys.settings.status, sceneActive: scene.sys.settings.active,
        cutsceneActive: scene.cutsceneActive, bossIntroActive: scene.bossIntroActive,
        cameraHeld: scene.bossFloor?.bossScene?.camera.holding ?? null,
        visit: scene.debugLifecycleVisit,
        tasks: (scene.debugLifecycleTasks ?? []).slice(0, LIMIT).map(label => label.slice(0, 160)),
        taskOwners: (scene.debugLifecycleTaskOwners ?? []).slice(0, LIMIT).map(task => ({ label: task.label.slice(0, 160), visit: task.visit })),
        clock: { now: clock.now, paused: clock.paused, timeScale: clock.timeScale,
            active: timers(clock._active), pendingInsertion: timers(clock._pendingInsertion),
            pendingRemoval: timers(clock._pendingRemoval) },
        camera: { alpha: camera.alpha,
            fade: { running: fade.isRunning, complete: fade.isComplete, direction: fade.direction,
                duration: fade.duration, progress: fade.progress, alpha: fade.alpha },
            flash: { running: flash.isRunning, duration: flash.duration, progress: flash.progress, alpha: flash.alpha } },
        tweenManager: { paused: scene.tweens.paused, timeScale: scene.tweens.timeScale,
            count: allTweens.length, tweens: allTweens.slice(0, LIMIT).map(tween => ({
                state: tween.state, paused: tween.paused, timeScale: tween.timeScale,
                elapsed: tween.elapsed, totalElapsed: tween.totalElapsed,
                progress: tween.progress, totalProgress: tween.totalProgress,
                duration: tween.duration, totalDuration: tween.totalDuration,
                targetsGraypatch: !!wash && tween.targets.includes(wash.tweenTarget), targetCount: tween.targets.length,
            })) },
        graypatch: wash ? { ...wash.snapshot() } : null,
    };
}
