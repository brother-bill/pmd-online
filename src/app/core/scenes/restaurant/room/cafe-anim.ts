import type Phaser from 'phaser';
import { CAFE_ATLAS } from '../../../../shared/config/restaurant/cafe-furniture';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';

/**
 * A looping café animation from the atlas (the stove's ember flicker, a
 * pot's steam): one Phaser animation per frame list, made the first time it
 * is asked for, started at a frame picked by `phase` so a row of stoves does
 * not flicker in lockstep. Under reduced motion it holds its first frame.
 */
export function playCafeLoop(
    scene: Phaser.Scene,
    sprite: Phaser.GameObjects.Sprite,
    frames: readonly string[],
    fps: number,
    phase: number,
): void {
    if (prefersReducedMotion()) {
        sprite.setFrame(frames[0]);
        return;
    }
    const key = cafeLoopKey(frames);
    if (!scene.anims.exists(key)) {
        scene.anims.create({
            key,
            frames: frames.map(frame => ({ key: CAFE_ATLAS.key, frame })),
            frameRate: fps,
            repeat: -1,
        });
    }
    sprite.play({ key, startFrame: Math.abs(phase) % frames.length });
}

export function cafeLoopKey(frames: readonly string[]): string {
    return `cafe-loop-${frames.join('+')}`;
}
