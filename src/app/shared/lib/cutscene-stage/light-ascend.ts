import Phaser from 'phaser';
import { addCrispText } from '../canvas-text/canvas-text';
import { setPokemonBaseTint } from '../pokemon-sprite/pmd-animation-driver';

/**
 * A body going up into the sky as a small light (owner playtest 2026-11-29,
 * the Act 4 farewell: "have the pokemon fly into the sky as a light orb with
 * twinkles and fade away into the sky"). Built from what the cutscenes
 * already draw with: the sprite's own fill tint, a drawn circle with a soft
 * halo, and the director's gold `✦` sparkles (`CutsceneDirector.sparkle`).
 *
 * 1. The body goes white (a fill tint) and shrinks into a bright orb that
 *    comes up where its chest was.
 * 2. The orb rises off the top of the view, swaying a little, shedding
 *    twinkles that drift and fade behind it.
 * 3. Near the top it fades out with one last small burst.
 *
 * Under reduced motion nothing moves: the body fades out where it stands
 * and a still glow over it fades with it.
 *
 * The body is left hidden (alpha 0, not visible) with its tint and scale
 * put back, so whatever shows it again shows it as it was. Resolves when the
 * light is gone. Every object it adds is destroyed before it resolves.
 */
export interface LightAscendTarget {
    readonly sprite: Phaser.GameObjects.Sprite;
    /** Its ground shadow, hidden with it. */
    readonly shadow?: Phaser.GameObjects.Sprite | null;
}

export interface LightAscendOptions {
    reducedMotion: boolean;
    /** Over everything the floor draws (the props' depth). */
    depth?: number;
}

/** The timings and look, in one place (ms and world px). */
export const LIGHT_ASCEND = {
    /** The body whitening and shrinking into the orb. */
    gatherMs: 900,
    /** The climb, from the body to above the top of the view. */
    riseMs: 3200,
    /** The orb's fade at the top. */
    fadeMs: 700,
    /** Reduced motion: the body's fade where it stands. */
    stillFadeMs: 1400,
    /** A twinkle is shed this often on the way up. */
    twinkleEveryMs: 160,
    /** A twinkle's glyph size (world px, before its grow from half) and its life. */
    twinklePx: 14,
    twinkleMs: 950,
    /** How far a twinkle drifts as it fades. */
    twinkleDriftPx: 10,
    /** The orb's core and halo radii. */
    coreRadiusPx: 4,
    haloRadiusPx: 10,
    /** Side to side, a gentle sway on the way up. */
    swayPx: 6,
    /** How far above the view's top the light climbs before it fades. */
    overshootPx: 24,
    /** The light's color: a warm white, the bell's gold in the twinkles. */
    color: 0xfff6d8,
    twinkle: '#ffe680',
    twinkleStroke: '#6a4a00',
} as const;

const DEFAULT_DEPTH = 8000;

function tween(scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise(resolve => {
        scene.tweens.add({ ...config, onComplete: () => resolve() });
    });
}

/** The orb: a bright core in a soft halo, additive, drawn around its own origin. */
function makeOrb(scene: Phaser.Scene, x: number, y: number, depth: number): Phaser.GameObjects.Graphics {
    const orb = scene.add.graphics({ x, y });
    orb.fillStyle(LIGHT_ASCEND.color, 0.28);
    orb.fillCircle(0, 0, LIGHT_ASCEND.haloRadiusPx);
    orb.fillStyle(LIGHT_ASCEND.color, 0.55);
    orb.fillCircle(0, 0, LIGHT_ASCEND.haloRadiusPx * 0.6);
    orb.fillStyle(0xffffff, 1);
    orb.fillCircle(0, 0, LIGHT_ASCEND.coreRadiusPx);
    orb.setDepth(depth).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setScale(0.4);
    return orb;
}

/** One twinkle where the orb is now: it drifts a little, grows, and fades. */
function shedTwinkle(scene: Phaser.Scene, x: number, y: number, depth: number, index: number): Promise<void> {
    // Evenly turned, never rolled: a flourish draws nothing from the seeded gameplay stream.
    const angle = (index * 2.399963) % (Math.PI * 2);
    const star = addCrispText(scene, x, y, '✦', {
        fontSize: `${LIGHT_ASCEND.twinklePx}px`,
        color: LIGHT_ASCEND.twinkle,
        stroke: LIGHT_ASCEND.twinkleStroke,
        strokeThickness: 2,
    })
        .setOrigin(0.5, 0.5)
        .setScale(0.5)
        .setDepth(depth - 1);
    return tween(scene, {
        targets: star,
        x: x + Math.cos(angle) * LIGHT_ASCEND.twinkleDriftPx,
        y: y + Math.sin(angle) * LIGHT_ASCEND.twinkleDriftPx + 6,
        scale: 1,
        alpha: 0,
        duration: LIGHT_ASCEND.twinkleMs,
        ease: 'Cubic.easeOut',
    }).then(() => star.destroy());
}

/** Hide the body for good, its tint and scale put back as they were. */
function restBody(target: LightAscendTarget, scale: { x: number; y: number }): void {
    const { sprite } = target;
    if (!sprite.active) return;
    setPokemonBaseTint(sprite, 0xffffff, Phaser.TintModes.MULTIPLY);
    sprite.setScale(scale.x, scale.y).setAlpha(0).setVisible(false);
    target.shadow?.setVisible(false);
}

export async function ascendAsLight(scene: Phaser.Scene, target: LightAscendTarget, opts: LightAscendOptions): Promise<void> {
    const { sprite } = target;
    if (!sprite.active) return;
    const depth = opts.depth ?? DEFAULT_DEPTH;
    const scale = { x: sprite.scaleX, y: sprite.scaleY };
    const x = sprite.x;
    // The chest, not the feet: the sprite stands on its origin's line.
    const y = sprite.y - (sprite.displayHeight || 24) * 0.4;
    const orb = makeOrb(scene, x, y, depth);
    try {
        if (opts.reducedMotion) {
            // A fade, nothing moving: the body and a still glow over it go together.
            orb.setScale(1).setAlpha(0.8);
            target.shadow?.setVisible(false);
            await tween(scene, { targets: [sprite, orb], alpha: 0, duration: LIGHT_ASCEND.stillFadeMs, ease: 'Sine.easeInOut' });
            return;
        }
        // 1. Gather: white, smaller, and the orb comes up in its place.
        setPokemonBaseTint(sprite, 0xffffff, Phaser.TintModes.FILL);
        target.shadow?.setVisible(false);
        await Promise.all([
            tween(scene, { targets: sprite, scaleX: scale.x * 0.3, scaleY: scale.y * 0.3, alpha: 0, duration: LIGHT_ASCEND.gatherMs, ease: 'Sine.easeIn' }),
            tween(scene, { targets: orb, alpha: 1, scale: 1, duration: LIGHT_ASCEND.gatherMs, ease: 'Sine.easeOut' }),
        ]);
        // 2. Rise, off the top of what the camera sees, shedding twinkles.
        const top = scene.cameras.main.worldView.top;
        const goal = Math.min(y - 40, top - LIGHT_ASCEND.overshootPx);
        let shed = 0;
        const twinkles: Promise<void>[] = [];
        const timer = scene.time.addEvent({
            delay: LIGHT_ASCEND.twinkleEveryMs,
            loop: true,
            callback: () => {
                if (orb.active) twinkles.push(shedTwinkle(scene, orb.x, orb.y, depth, shed++));
            },
        });
        const sway = scene.tweens.add({
            targets: orb,
            x: x + LIGHT_ASCEND.swayPx,
            duration: LIGHT_ASCEND.riseMs / 4,
            ease: 'Sine.easeInOut',
            yoyo: true,
            repeat: -1,
        });
        await tween(scene, { targets: orb, y: goal, duration: LIGHT_ASCEND.riseMs, ease: 'Sine.easeIn' });
        timer.remove(false);
        sway.stop();
        // 3. Gone into the sky: one last small burst, and the orb fades.
        twinkles.push(...[0, 1, 2, 3, 4].map(i => shedTwinkle(scene, orb.x, orb.y, depth, shed + i * 3)));
        await tween(scene, { targets: orb, alpha: 0, scale: 0.3, duration: LIGHT_ASCEND.fadeMs, ease: 'Sine.easeOut' });
        await Promise.all(twinkles);
    } finally {
        scene.tweens.killTweensOf(orb);
        orb.destroy();
        restBody(target, scale);
    }
}
