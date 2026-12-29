import type Phaser from 'phaser';

/** `Phaser.Animations.Events.PAUSE_ALL` and `RESUME_ALL`, by value: this file imports Phaser's types only. */
const PAUSE_ALL = 'pauseall';
const RESUME_ALL = 'resumeall';

/** The parts of the game-wide animation manager used here; a spec's fake may have no `off`. */
interface AnimationOwner {
    remove(key: string): unknown;
    off?(event: string, listener: unknown, context: unknown): unknown;
}

/**
 * Remove a game-wide animation so that it can be collected.
 *
 * `AnimationManager.remove` (Phaser 4.2.1) forgets the key and leaves the two
 * listeners the animation put on the manager, which hold it, its frames and
 * their textures' records until the page ends: about 2,000 frames for every
 * trip out of the square (`e2e/perf/town-home-memory.spec.ts`).
 * `Animation.destroy` drops them but also empties the frames, which a sprite
 * that stopped on this animation still reads, so only the listeners go here.
 */
export function removeAnimation(anims: AnimationOwner, key: string): void {
    const animation = anims.remove(key) as Partial<Phaser.Animations.Animation> | null | undefined;
    if (!animation) return;
    anims.off?.(PAUSE_ALL, animation.pause, animation);
    anims.off?.(RESUME_ALL, animation.resume, animation);
}
