import type Phaser from 'phaser';
import { addWorldText, worldTextRasterOf } from '../../../shared/lib/canvas-text/canvas-text';
import { makeWorldTextReadable, readableGrowth } from '../../../shared/lib/canvas-text/screen-text-size';
import { standingAt, turnTo } from '../../../shared/lib/pokemon-sprite/view-turn';

/**
 * The floating damage number (doc 07 UX): "-X" pops in over the hit body,
 * holds a moment, drifts up and fades. Red when the hurt side is the
 * player's, white for the other side; the log keeps the exact record, this
 * is the at-a-glance read.
 *
 * ONE look and one float. The dungeon (`DungeonScene.showDamageNumber`)
 * builds a label per hit; the Colosseum (`ColosseumPresenter`) keeps a pool
 * of the same labels and re-styles them, for its 30v30 budget. Both go
 * through `createDamageNumber` / `styleDamageNumber` / `floatDamageNumber`,
 * so a number reads the same in both places (owner 2026-10-26).
 *
 * Bigger since 2026-10-30 (owner: "seeing the damage numbers bigger floating
 * over pokemon who get hit would be nice, right now its hard to see how much
 * damage is being done"). Three things make it read at a glance: its own
 * legibility floor (`minCssPx`, well over the one every other canvas label
 * keeps), a heavy outline with a drop shadow so it holds on sand, grass and a
 * busy crowd of bodies, and a pop that starts it small and overshoots, so
 * the eye catches it landing. It stays fully opaque until the last part of
 * its life, where the old one faded from the first frame.
 *
 * A notch smaller since 2026-11-01 (owner: "the dungeon damage numbers are
 * so big now … its ok if it was a little smaller in the dungeon, and in
 * colosseum. just not as hard to see as before"). What decides the size on
 * screen is the RASTER, not the floor alone: a glyph box is a whole multiple
 * of 16 device px (`worldTextRaster`), so on a DPR 1 screen the number can
 * only be 16, 32 or 48 CSS px, and on DPR 2 a multiple of 8. The 2026-10-30
 * sizes (`fontPx` 11, `minCssPx` 24) drew 48 CSS px over a 1080p dungeon
 * floor and 32 in the Colosseum; the pre-2026-10-30 ones (7 and 14) drew 32
 * and 16. Today's draw the dungeon one step down (32 at 1080p, 48 on a 1440p
 * screen, 32 on a DPR 2 laptop) and hold the Colosseum where it was (32 at
 * 1080p, 24 on a DPR 2 laptop), because its only smaller step there is the
 * 16 the owner could not read. A phone (DPR 3) gets the floor itself: 21 CSS
 * px, between the old 16 and the 27 of 2026-10-30. `damage-number.spec.ts`
 * pins those drawn sizes, not just the constants.
 */

export const DAMAGE_NUMBER = {
    /**
     * World px at the base zoom; the readable floor below may raise it. The
     * size the dungeon draws at on a desktop (zoom 5 shows it above every
     * floor there): 7 world px is 32 CSS px at 1080p, the step under the 48
     * that 11 drew (header).
     */
    fontPx: 7,
    /**
     * The number's own floor: its glyph box is at least this many CSS px on
     * screen, times the player's text size (`makeWorldTextReadable`). Every
     * other label keeps `BALANCE.canvasTextMinCssPx` (14); a number lives
     * about a second, over a moving body, so it is held above that. On a
     * DPR 1 screen anything from 17 to 32 draws the same 32 CSS px; the
     * value itself is what a phone draws (header).
     */
    minCssPx: 18,
    friendly: '#ff6b6b',
    other: '#ffffff',
    stroke: '#000000',
    /** In the 16px raster grid. */
    strokeThickness: 6,
    /** A hard drop shadow under the outline, in the raster grid. */
    shadow: { offsetX: 0, offsetY: 2, color: 'rgba(0, 0, 0, 0.7)' },
    /** A critical hit draws this much bigger, for its whole life. */
    critScale: 1.3,
    /** The pop: from `popFrom` up to `popPeak` and back to 1 over `popMs`. */
    popMs: 160,
    popFrom: 0.5,
    popPeak: 1.25,
    /** How far it drifts up (times the label's readable growth). */
    risePx: 14,
    /** Each number already floating over the same body lifts the next by this. */
    stackPx: 12,
    /** Fully opaque for this share of its life, then a linear fade. */
    holdShare: 0.6,
    durationMs: 1100,
} as const;

export function damageNumberText(damage: number): string {
    return `-${damage}`;
}

/** A new label, styled, at `x` (its `y` is set by `floatDamageNumber`). */
export function createDamageNumber(
    scene: Phaser.Scene,
    zoom: number,
    x: number,
    damage: number,
    friendly: boolean,
): Phaser.GameObjects.Text {
    const { shadow } = DAMAGE_NUMBER;
    const label = addWorldText(scene, zoom, x, 0, damageNumberText(damage), DAMAGE_NUMBER.fontPx, {
        color: friendly ? DAMAGE_NUMBER.friendly : DAMAGE_NUMBER.other,
        stroke: DAMAGE_NUMBER.stroke,
        strokeThickness: DAMAGE_NUMBER.strokeThickness,
        shadow: { ...shadow, blur: 0, stroke: true, fill: true },
        // Room for the shadow under the outline, which Phaser does not measure.
        padding: { x: 1, y: shadow.offsetY },
    }).setOrigin(0.5, 1);
    return makeWorldTextReadable(label, DAMAGE_NUMBER.minCssPx);
}

/** Re-use a label (a pool's) for a new number. */
export function styleDamageNumber(label: Phaser.GameObjects.Text, damage: number, friendly: boolean): void {
    label
        .setText(damageNumberText(damage))
        .setColor(friendly ? DAMAGE_NUMBER.friendly : DAMAGE_NUMBER.other)
        .setAlpha(1)
        .setVisible(true);
}

/**
 * The size the float draws at, `t` ms into its life: the pop (small, past
 * full size, back) and then 1. Pure, for the spec.
 */
export function damageNumberPop(t: number): number {
    const { popMs, popFrom, popPeak } = DAMAGE_NUMBER;
    if (t >= popMs) return 1;
    const rise = popMs * 0.6;
    if (t < rise) return popFrom + (popPeak - popFrom) * (Math.max(0, t) / rise);
    return popPeak - (popPeak - 1) * ((t - rise) / (popMs - rise));
}

/** Its opacity at `progress` (0..1) of its life: full through the hold, then a fade. Pure. */
export function damageNumberAlpha(progress: number): number {
    const { holdShare } = DAMAGE_NUMBER;
    if (progress <= holdShare) return 1;
    return Math.max(0, 1 - (progress - holdShare) / (1 - holdShare));
}

/** Draw the label `k` times its raster size (a world label's scale IS its raster's). */
function setSizeMultiplier(label: Phaser.GameObjects.Text, k: number): void {
    const raster = worldTextRasterOf(label);
    if (raster) label.setScale(raster.scale * k, raster.scaleY * k);
}

export interface DamageNumberFloat {
    /** A critical hit: drawn `critScale` bigger. */
    crit?: boolean;
    /**
     * How many times its usual speed it floats (`partner-pace.ts`); 1 when
     * absent. A quick hit's number leaves sooner, or the next ones would
     * stack on it over somebody else's head.
     */
    pace?: number;
    /** No pop and no drift: it appears, holds and fades in place. */
    reducedMotion?: boolean;
    /**
     * Stand the number upright over `pivot` (the hit body's tile) under a
     * turned view (`view-turn.ts`): `rotation` is read every frame, since
     * the view may turn while it floats.
     */
    stand?: { readonly pivot: { readonly x: number; readonly y: number }; rotation(): number };
}

/**
 * Pop the label in at `baseY` (world px, the bottom of the text), float it
 * up and fade it. `stacked` numbers already over the same body lift it so
 * two never overlap. `onDone` runs when it has faded; the label is left at
 * its plain raster size, so a pool can re-use it.
 */
export function floatDamageNumber(
    scene: Phaser.Scene,
    label: Phaser.GameObjects.Text,
    baseY: number,
    stacked: number,
    onDone: () => void,
    opts: DamageNumberFloat = {},
): Phaser.Tweens.Tween {
    // The stack and the float grow with the number, so raised numbers
    // still stack without overlapping.
    const growth = readableGrowth(label);
    const y = baseY - stacked * DAMAGE_NUMBER.stackPx * growth;
    const size = opts.crit ? DAMAGE_NUMBER.critScale : 1;
    const still = !!opts.reducedMotion;
    const x = label.x;
    const draw = (progress: number): void => {
        const t = progress * DAMAGE_NUMBER.durationMs;
        setSizeMultiplier(label, size * (still ? 1 : damageNumberPop(t)));
        // Cubic out: quick off the body, settling as it fades.
        const lift = still ? 0 : 1 - (1 - progress) ** 3;
        const drawnY = Math.round(y - DAMAGE_NUMBER.risePx * growth * lift);
        const rotation = opts.stand?.rotation() ?? 0;
        if (opts.stand && (rotation || label.rotation)) {
            const { pivot } = opts.stand;
            const at = standingAt(pivot, rotation, x - pivot.x, drawnY - pivot.y);
            label.setPosition(at.x, at.y);
            turnTo(label, rotation);
        } else label.y = drawnY;
        label.setAlpha(damageNumberAlpha(progress));
    };
    draw(0);
    const float = { progress: 0 };
    return scene.tweens.add({
        targets: float,
        progress: 1,
        duration: DAMAGE_NUMBER.durationMs / (opts.pace ?? 1),
        ease: 'Linear',
        onUpdate: () => draw(float.progress),
        onComplete: () => {
            setSizeMultiplier(label, 1);
            onDone();
        },
    });
}
