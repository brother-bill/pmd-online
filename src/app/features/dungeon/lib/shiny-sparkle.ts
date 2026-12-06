import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { addCrispText } from '../../../shared/lib/canvas-text/canvas-text';
import { SPARKLE_GOLD } from '../../../shared/lib/cutscene-stage/cutscene-director';

/**
 * The sparkle a wild shiny gives off the first time the leader sees it on a
 * floor (`shiny-sighting.ts` decides when). Drawn on the 2D floor, above the
 * sprites and the darkness mask, in the reward sparkle's gold.
 *
 * With motion on: `BALANCE.shinySighting.waves` rings of gold ✦ bursting off
 * the sprite (the same ring as `CutsceneDirector.sparkle`, a reward handed
 * over), each wave centered where the Pokémon is when it starts, so a shiny
 * walking away still sparkles where it is.
 *
 * Under reduced motion nothing moves or grows: one ✦ fades up over the
 * sprite's head, holds and fades out, following the sprite. The log line and
 * the sound carry the rest of the cue either way.
 *
 * Angles are evenly spaced, never rolled: a flourish has no business drawing
 * from the seeded gameplay stream (combat determinism).
 */

/** The body the sparkle sits on: a live sprite, read every time it is needed. */
export interface SparkleTarget {
    readonly x: number;
    readonly y: number;
    readonly displayHeight?: number;
}

/** Above every floor sprite and the darkness mask (900), like the cutscene sparkle. */
export const SHINY_SPARKLE_DEPTH = 8000;

/** Where the sparkle centers on a body: a little above its middle. */
export function sparkleCenter(target: SparkleTarget): { x: number; y: number } {
    return { x: target.x, y: target.y - (target.displayHeight ?? 24) * 0.3 };
}

/** The point each of a wave's stars flies out to, evenly round the ring, the first straight up. */
export function sparkleRing(
    center: { x: number; y: number },
    stars: number,
    radius: number,
): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < stars; i++) {
        const angle = (i / stars) * Math.PI * 2 - Math.PI / 2;
        points.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
    }
    return points;
}

/**
 * Play the sparkle. `target` is read when each wave starts (null: the body
 * has gone, and nothing more is drawn). Resolves when the last star has
 * faded and never rejects. A scene that shuts down mid-way takes its stars
 * (and their tweens) with it, so the caller never awaits this: it is a
 * decoration, and nothing waits on a decoration.
 */
export function playShinySparkle(
    scene: Phaser.Scene,
    target: () => SparkleTarget | null,
    reducedMotion: boolean,
): Promise<void> {
    return reducedMotion ? glint(scene, target) : bursts(scene, target);
}

function star(scene: Phaser.Scene, x: number, y: number, fontSize: string): Phaser.GameObjects.Text {
    return addCrispText(scene, x, y, '✦', {
        fontSize,
        color: SPARKLE_GOLD.color,
        stroke: SPARKLE_GOLD.stroke,
        strokeThickness: 2,
    })
        .setOrigin(0.5, 0.5)
        .setDepth(SHINY_SPARKLE_DEPTH);
}

function bursts(scene: Phaser.Scene, target: () => SparkleTarget | null): Promise<void> {
    const tuning = BALANCE.shinySighting;
    const waves: Promise<void>[] = [];
    for (let wave = 0; wave < tuning.waves; wave++) {
        waves.push(
            new Promise<void>(resolve => {
                const start = () => {
                    const body = scene.sys?.isActive() ? target() : null;
                    if (!body) {
                        resolve();
                        return;
                    }
                    const center = sparkleCenter(body);
                    const ring = sparkleRing(center, tuning.stars, tuning.radiusPx);
                    let left = ring.length;
                    ring.forEach((to, i) => {
                        const glyph = star(scene, center.x, center.y, `${tuning.fontPx}px`).setScale(0.5);
                        scene.tweens.add({
                            targets: glyph,
                            x: to.x,
                            y: to.y,
                            scale: 1.25,
                            // Bright for most of the flight, then gone: an
                            // ease-out fade had the ring half faded before
                            // it had spread.
                            alpha: { value: 0, ease: 'Cubic.easeIn' },
                            duration: tuning.burstMs,
                            delay: i * 20,
                            ease: 'Cubic.easeOut',
                            onComplete: () => {
                                glyph.destroy();
                                if (--left === 0) resolve();
                            },
                            onStop: () => {
                                glyph.destroy();
                                if (--left === 0) resolve();
                            },
                        });
                    });
                };
                if (wave === 0) start();
                else scene.time.delayedCall(wave * tuning.waveGapMs, start);
            }),
        );
    }
    return Promise.all(waves).then(() => undefined);
}

/**
 * The glint's opacity `t` ms in: up over `glintInMs`, held, down over
 * `glintOutMs`. Brightness only, one rise and one fall: nothing moves.
 */
export function glintAlpha(t: number): number {
    const { glintInMs, glintHoldMs, glintOutMs } = BALANCE.shinySighting;
    if (t <= 0) return 0;
    if (t < glintInMs) return t / glintInMs;
    if (t <= glintInMs + glintHoldMs) return 1;
    const out = t - glintInMs - glintHoldMs;
    return out >= glintOutMs ? 0 : 1 - out / glintOutMs;
}

function glint(scene: Phaser.Scene, target: () => SparkleTarget | null): Promise<void> {
    const { glintInMs, glintHoldMs, glintOutMs } = BALANCE.shinySighting;
    const body = scene.sys?.isActive() ? target() : null;
    if (!body) return Promise.resolve();
    // Just over the head: a sprite's frame is taller than the Pokémon in
    // it, so half a frame up from the sparkle's center left the star
    // floating well clear of a small one (Cutiefly, the 2026-12-06 probe).
    const overHead = (of: SparkleTarget) => {
        const c = sparkleCenter(of);
        return { x: c.x, y: c.y - (of.displayHeight ?? 24) * 0.3 };
    };
    const at = overHead(body);
    const glyph = star(scene, at.x, at.y, `${BALANCE.shinySighting.fontPx + 4}px`).setAlpha(0);
    return new Promise<void>(resolve => {
        const done = () => {
            glyph.destroy();
            resolve();
        };
        // One counter over the whole glint: each step sets the opacity and
        // sits the star over the sprite's head wherever the sprite is now,
        // so it rides along with a walking Pokémon without moving on its own.
        scene.tweens.addCounter({
            from: 0,
            to: glintInMs + glintHoldMs + glintOutMs,
            duration: glintInMs + glintHoldMs + glintOutMs,
            onUpdate: tween => {
                if (!glyph.active) return;
                glyph.setAlpha(glintAlpha(tween.getValue() ?? 0));
                const now = target();
                if (now) glyph.setPosition(overHead(now).x, overHead(now).y);
            },
            onComplete: done,
            onStop: done,
        });
    });
}
