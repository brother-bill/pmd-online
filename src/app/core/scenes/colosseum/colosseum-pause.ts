/**
 * Pausing a Colosseum bout (owner 2026-10-27: "would be nice to be able to
 * pause combat"). The sim has already decided the bout, so a pause changes
 * nothing but WHEN the screen shows it: playback waits, and resumes exactly
 * where it stopped.
 *
 * Two halves, both Phaser-free (duck typed) so a spec drives them with
 * plain objects:
 *
 * - `PlaybackGate`: the presenter's turn clock. A turn (and each wave of
 *   one) waits at the gate before it starts, so nothing new begins while
 *   the bout is paused, however the turn's events arrived (a sealed plan,
 *   or a live bout the player just gave an order in).
 * - `freezeSceneClock`: what is already in flight. The scene's timers (the
 *   attack timeline's hit frames, the hit flash, the crowd's emotes), its
 *   tweens (walks, HP-carrying floats, the faint's fade, the flags and the
 *   hosts' bounce), every playing sprite animation (fighters, move
 *   particles and beams) and every object's own elapse timer (the crowd's
 *   `SpriteGPULayer` stands, whose shader animates off it) stop on the
 *   frame they show, and pick up from it.
 *   Phaser's clock advances timers by each frame's delta, never by the wall
 *   clock, so a timer half-way through its delay has the other half left
 *   after a resume, however long the pause was.
 */

/** Holds playback while paused; `wait()` resolves at once otherwise. */
export class PlaybackGate {
    private waiters: (() => void)[] = [];
    private held = false;

    get paused(): boolean {
        return this.held;
    }

    /** Pause or resume; resuming lets every waiter through, in order. */
    set(paused: boolean): void {
        if (paused === this.held) return;
        this.held = paused;
        if (!paused) this.open();
    }

    /** Resolves once playback may go on (now, unless paused). */
    wait(): Promise<void> {
        return this.held ? new Promise(resolve => this.waiters.push(resolve)) : Promise.resolve();
    }

    /** Let everyone through without resuming (the presenter is stopping). */
    open(): void {
        const waiters = this.waiters;
        this.waiters = [];
        for (const resolve of waiters) resolve();
    }
}

/** The slice of a sprite's `AnimationState` the freeze touches. */
interface FreezableAnims {
    isPlaying: boolean;
    isPaused: boolean;
    pause(): unknown;
    resume(): unknown;
}

/** The slice of a game object: a sprite's anims, an elapse timer, or a container's children. */
interface FreezableObject {
    anims?: FreezableAnims;
    /** Phaser's `ElapseTimer` component (a `SpriteGPULayer`, a shader). */
    timePaused?: boolean;
    list?: readonly unknown[];
}

/** The slice of a `Phaser.Scene` the freeze touches. */
export interface FreezableScene {
    time: { paused: boolean };
    tweens: { pauseAll(): unknown; resumeAll(): unknown };
    children: { list: readonly unknown[] };
}

/**
 * Stop the scene's clock, its tweens, every animation playing on its
 * display list and every elapse timer running there (inside containers
 * too). Returns the thaw, which resumes exactly what this paused: an
 * animation or timer something else had paused stays paused, and one
 * destroyed meanwhile is skipped.
 */
export function freezeSceneClock(scene: FreezableScene): () => void {
    scene.time.paused = true;
    scene.tweens.pauseAll();
    const frozen: FreezableAnims[] = [];
    const timers: FreezableObject[] = [];
    const walk = (objects: readonly unknown[]) => {
        for (const o of objects) {
            const obj = o as FreezableObject | null;
            if (!obj) continue;
            const anims = obj.anims;
            if (anims && anims.isPlaying && !anims.isPaused) {
                anims.pause();
                frozen.push(anims);
            }
            if (obj.timePaused === false) {
                obj.timePaused = true;
                timers.push(obj);
            }
            if (Array.isArray(obj.list)) walk(obj.list);
        }
    };
    walk(scene.children.list);
    let thawed = false;
    return () => {
        if (thawed) return;
        thawed = true;
        scene.time.paused = false;
        scene.tweens.resumeAll();
        for (const timer of timers) timer.timePaused = false;
        for (const anims of frozen) {
            // A sprite destroyed while paused has no AnimationState left to
            // resume (`Sprite.preDestroy` drops it); one replayed since is
            // already running.
            try {
                if (anims.isPaused) anims.resume();
            } catch {
                // Torn down with its sprite: nothing to resume.
            }
        }
    };
}
