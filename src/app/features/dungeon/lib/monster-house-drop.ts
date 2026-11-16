import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The Monster House drop-in (doc 30 §1.7).
 *
 * A sprung house used to simply *contain* five more Pokémon the frame after
 * you stepped in — the room changed without anything happening in it, which
 * reads as a rendering glitch rather than an ambush. They drop in from above
 * instead: the sprite starts `heightPx` over its own tile and falls onto it
 * while its shadow — which never leaves the floor — grows from a pinprick to
 * full size. The shadow is the whole trick: it is the only thing on screen
 * that says the sprite is ABOVE the tile rather than beside it.
 *
 * Deliberately Phaser-free at the type level (the same narrow-interface
 * trick `screen-flash.ts` uses): the tween host and the two game objects are
 * structural, so `monster-house.spec.ts` can record what would have been
 * tweened without booting Phaser under jsdom.
 *
 * Nothing here consumes RNG. The wave's order is the spawner's (seeded), the
 * stagger is that order's index, and every client therefore draws the same
 * fall from the same replicated spawns — see doc 10 §2.
 */

/** The half of a Phaser Sprite this animation touches. */
export interface DropInSprite {
    x: number;
    y: number;
    setPosition(x: number, y: number): unknown;
    setAlpha(alpha: number): unknown;
    setScale(x: number, y?: number): unknown;
}

/** The tween properties this animation asks for. */
export interface DropInTweenConfig {
    targets: unknown;
    delay?: number;
    duration?: number;
    ease?: string;
    yoyo?: boolean;
    alpha?: number;
    y?: number;
    scaleX?: number;
    scaleY?: number;
    onComplete?: () => void;
}

/** The half of a Phaser Scene this animation touches. */
export interface DropInTweens {
    add(config: DropInTweenConfig): unknown;
}

export interface MonsterHouseDropOptions {
    /** 0-based position in the wave — each member lands a stagger later. */
    index: number;
    /** The player asked for less motion: fade the arrival in, never fall it. */
    reducedMotion: boolean;
}

/**
 * How long the whole wave takes to finish arriving, in ms.
 *
 * Exported because it is the number anything pacing-aware needs: the drop is
 * cosmetic and blocks NOTHING (the engine registers every spawn before the
 * first sprite has moved), so this is the answer to "how long until the room
 * has stopped changing", not a stall anyone waits on.
 */
export function monsterHouseDropDurationMs(waveSize: number, reducedMotion = false): number {
    const drop = BALANCE.monsterHouseDrop;
    if (waveSize <= 0) return 0;
    const last = (waveSize - 1) * drop.staggerMs;
    return last + (reducedMotion ? drop.reducedFadeMs : drop.fallMs + drop.squashMs);
}

/**
 * Drop one wave member onto the tile its sprites are already standing on.
 *
 * Returns the ms from now until this member is standing still, so a caller
 * that wants to know when the room has settled does not have to re-derive
 * the schedule.
 */
export function playMonsterHouseDropIn(
    tweens: DropInTweens,
    sprite: DropInSprite,
    shadow: DropInSprite,
    { index, reducedMotion }: MonsterHouseDropOptions,
): number {
    const drop = BALANCE.monsterHouseDrop;
    const delay = Math.max(0, index) * drop.staggerMs;
    // initSprites() has already put both objects on the destination tile, so
    // the landing point is simply where they are.
    const landX = sprite.x;
    const landY = sprite.y;

    if (reducedMotion) {
        // No translation at all — the arrival still has to be PERCEIVABLE
        // (it is the only non-audio cue that the room just filled), so it
        // fades in on the same staggered schedule.
        sprite.setAlpha(0);
        shadow.setAlpha(0);
        tweens.add({ targets: [sprite, shadow], alpha: 1, delay, duration: drop.reducedFadeMs });
        return delay + drop.reducedFadeMs;
    }

    sprite.setPosition(landX, landY - drop.heightPx);
    // Airborne: the shadow is a pinprick directly below, and stays on the
    // floor while the sprite comes down to meet it.
    shadow.setScale(drop.shadowStartScale);
    // Both start invisible. Without this a staggered member would hang
    // motionless in mid-air for the whole of its delay — 280ms of the fifth
    // one just being up there, which reads as a bug rather than a queue.
    sprite.setAlpha(0);
    shadow.setAlpha(0);

    tweens.add({
        targets: sprite,
        alpha: 1,
        delay,
        duration: drop.appearMs,
    });

    tweens.add({
        targets: shadow,
        scaleX: 1,
        scaleY: 1,
        alpha: 1,
        delay,
        duration: drop.fallMs,
        ease: 'Quad.easeIn',
    });

    tweens.add({
        targets: sprite,
        y: landY,
        delay,
        duration: drop.fallMs,
        // Gravity, not a glide: the fall accelerates into the floor, which
        // is what makes the landing read as an impact rather than an arrival.
        ease: 'Quad.easeIn',
        onComplete: () => {
            // One squash, no bounce. A bounce re-lifts the sprite off a tile
            // it is already occupying for collision purposes, and five of
            // them at once turned the room into popcorn.
            tweens.add({
                targets: sprite,
                scaleX: drop.squashScaleX,
                scaleY: drop.squashScaleY,
                duration: drop.squashMs / 2,
                yoyo: true,
                onComplete: () => sprite.setScale(1, 1),
            });
        },
    });

    return delay + drop.fallMs + drop.squashMs;
}
