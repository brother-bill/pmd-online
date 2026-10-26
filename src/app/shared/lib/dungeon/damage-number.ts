import type Phaser from 'phaser';
import { addReadableWorldText, readableGrowth } from '../canvas-text/screen-text-size';

/**
 * The floating damage number (doc 07 UX): "-X" pops above the hit body,
 * drifts up and fades out over a second. Red when the hurt side is the
 * player's, white for the other side; the log keeps the exact record, this
 * is the at-a-glance read.
 *
 * ONE look and one float. The dungeon (`DungeonScene.showDamageNumber`)
 * builds a label per hit; the Colosseum (`ColosseumPresenter`) keeps a pool
 * of the same labels and re-styles them, for its 30v30 budget. Both go
 * through `createDamageNumber` / `styleDamageNumber` / `floatDamageNumber`,
 * so a number reads the same in both places (owner 2026-10-26).
 */

export const DAMAGE_NUMBER = {
    /** World px at the base zoom; `addReadableWorldText` raises it to the floor. */
    fontPx: 7,
    friendly: '#ff6b6b',
    other: '#ffffff',
    stroke: '#000000',
    /** 2px at the old 7px font, in the 16px raster grid. */
    strokeThickness: 4,
    /** How far it drifts up (times the label's readable growth). */
    risePx: 14,
    /** Each number already floating over the same body lifts the next by this. */
    stackPx: 8,
    durationMs: 1000,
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
    return addReadableWorldText(scene, zoom, x, 0, damageNumberText(damage), DAMAGE_NUMBER.fontPx, {
        color: friendly ? DAMAGE_NUMBER.friendly : DAMAGE_NUMBER.other,
        stroke: DAMAGE_NUMBER.stroke,
        strokeThickness: DAMAGE_NUMBER.strokeThickness,
    }).setOrigin(0.5, 1);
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
 * Float the label up from `baseY` (world px, the bottom of the text) and
 * fade it. `stacked` numbers already over the same body lift it so two
 * never overlap. `onDone` runs when it has faded.
 */
export function floatDamageNumber(
    scene: Phaser.Scene,
    label: Phaser.GameObjects.Text,
    baseY: number,
    stacked: number,
    onDone: () => void,
): Phaser.Tweens.Tween {
    // The stack and the float grow with the number, so raised numbers
    // still stack without overlapping.
    const growth = readableGrowth(label);
    const y = baseY - stacked * DAMAGE_NUMBER.stackPx * growth;
    label.y = Math.round(y);
    const float = { progress: 0 };
    return scene.tweens.add({
        targets: float,
        progress: 1,
        duration: DAMAGE_NUMBER.durationMs,
        ease: 'Cubic.Out',
        onUpdate: () => {
            label.y = Math.round(y - DAMAGE_NUMBER.risePx * growth * float.progress);
            label.setAlpha(1 - float.progress);
        },
        onComplete: onDone,
    });
}
