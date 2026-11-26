import type Phaser from 'phaser';

import { BALANCE } from '../../../shared/config/balance.config';
import { PMD_GOLD } from '../../../shared/config/ui-colours.config';
import { WALKER_BODY_DY } from '../../../shared/class/walker-body';
import type { GroundPoint } from '../../../shared/lib/cutscene-stage/stage-ground';

/**
 * The ground marker where a click walk ends (`click-walk.ts`): a small gold
 * ring on the walker's feet at its goal, pulsing unless motion is reduced.
 * One drawing for every scene a click walks in, so the square, the outdoor
 * maps and the Stadium put the same ring down (movement parity, owner
 * 2026-11-26). It moved here from `DistrictScene`.
 */
export interface ClickWalkMarkerOptions {
    /** Draw depth: on the ground, under the bodies. */
    depth: number;
    /**
     * World px per texture px of the walker (`HubWorldPlayer.paceScale`):
     * the ring and its lift onto the feet box scale with the body. 1 outdoors.
     */
    scale?: number;
    /** Reduce Motion: the ring stands still. */
    reducedMotion: boolean;
}

/** The bits of a scene the marker draws through. */
export type ClickWalkMarkerScene = Pick<Phaser.Scene, 'add' | 'tweens'>;

/** Draw the ring for a walk that ends at `at` (a sprite position). */
export function showClickWalkMarker(
    scene: ClickWalkMarkerScene,
    at: GroundPoint,
    options: ClickWalkMarkerOptions,
): Phaser.GameObjects.Graphics {
    const scale = options.scale ?? 1;
    const { markerWidthPx, markerPulseMs } = BALANCE.clickWalk;
    const width = markerWidthPx * scale;
    const gold = Number.parseInt(PMD_GOLD.slice(1), 16);
    const marker = scene.add.graphics().setDepth(options.depth);
    marker.fillStyle(gold, 0.3);
    marker.fillEllipse(0, 0, width, width / 2);
    marker.lineStyle(scale, gold, 0.95);
    marker.strokeEllipse(0, 0, width, width / 2);
    // On the feet: the walker's feet box is centred WALKER_BODY_DY below its
    // position, times the body's scale.
    marker.setPosition(at.x, at.y + WALKER_BODY_DY * scale);
    if (options.reducedMotion) return marker;
    scene.tweens.add({
        targets: marker,
        scale: { from: 1, to: 1.35 },
        alpha: { from: 1, to: 0.55 },
        duration: markerPulseMs,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
    });
    return marker;
}

/** Take a ring down, its pulse with it. Safe with none. */
export function hideClickWalkMarker(
    scene: Partial<Pick<Phaser.Scene, 'tweens'>>,
    marker: Phaser.GameObjects.Graphics | undefined,
): void {
    if (!marker) return;
    scene.tweens?.killTweensOf(marker);
    marker.destroy();
}
