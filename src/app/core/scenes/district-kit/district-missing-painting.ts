import type Phaser from 'phaser';
import type { ColliderSpec } from './district-map';
import { DISTRICT_DEPTHS } from './district-plumbing';

/**
 * What a painted map draws when its painting did not load (not uploaded, a
 * CDN miss, offline): never black and never Phaser's 32 px missing-texture
 * square in a corner, which is how the six region maps looked while their
 * paintings were unpublished (2026-11-28). The ground is one flat tone over
 * the whole map and every collider is drawn darker on it, so the player can
 * see where the walls are and walk the map, and the scene says in words that
 * the painting is missing (`DistrictScene.standInForMissingPainting`).
 *
 * The stand-in is deliberately plain: it is a fault state that has to read
 * as one, not a second art style.
 */
export const MISSING_PAINTING_LOOK = {
    /** The walkable ground: a muted slate, clear of both black and the night grade. */
    ground: 0x4a5163,
    /** Every collider: darker, so a wall reads against the ground. */
    wall: 0x232733,
    /** A lighter edge round each collider, so two touching ones stay apart. */
    edge: 0x7b849a,
} as const;

/** True when a painted map's painting is not in the texture cache. */
export function paintingMissing(scene: Pick<Phaser.Scene, 'textures'>, image: string | undefined, textureKey: string): boolean {
    return !!image && !scene.textures.exists(textureKey);
}

/** Draw the stand-in under everything that stands on the map (the painting's own depth). */
export function mountMissingPainting(
    scene: Pick<Phaser.Scene, 'add'>,
    size: { readonly width: number; readonly height: number },
    colliders: readonly ColliderSpec[],
): Phaser.GameObjects.Graphics {
    const look = MISSING_PAINTING_LOOK;
    const g = scene.add.graphics().setDepth(DISTRICT_DEPTHS.below);
    g.fillStyle(look.ground, 1);
    g.fillRect(0, 0, size.width, size.height);
    g.lineStyle(1, look.edge, 1);
    for (const collider of colliders) {
        g.fillStyle(look.wall, 1);
        if (collider.kind === 'rect') {
            g.fillRect(collider.x, collider.y, collider.w, collider.h);
            g.strokeRect(collider.x, collider.y, collider.w, collider.h);
        } else {
            g.fillCircle(collider.cx, collider.cy, collider.r);
            g.strokeCircle(collider.cx, collider.cy, collider.r);
        }
    }
    return g;
}
