import type Phaser from 'phaser';
import { addCrispText } from '../../../shared/lib/canvas-text/canvas-text';
import type { ColliderSpec } from './district-map';

/**
 * The plumbing every outdoor map carries (doc 32 §6, H1).
 *
 * The hub and the plot had grown literal twins of all of this — colliders,
 * the fixed-zoom lerp-follow camera, the crisp world text rule. A third
 * outdoor map must not be a third copy, so the shapes live here and the
 * scenes call them: `DistrictScene` for the plot and the districts, and the
 * hub directly (it is rebased in H4, but it shares these helpers today so the
 * code is not tripled in the meantime).
 *
 * Deliberately `import type Phaser` only: nothing here reaches a Phaser
 * runtime symbol, so a spec can drive it against a scene double without
 * booting the bundle under jsdom.
 */

/** Painted-map / prop / player / above-art depths on an outdoor map. */
export const DISTRICT_DEPTHS = {
    /** The painting the map IS (doc 32 §2) — under everything. */
    below: 0,
    /**
     * A strip the map animates over the painting (doc 32 §2 `animLayers`):
     * the Landing's sea. Above the painting it replaces, below everything
     * that stands on it.
     */
    animLayer: 2,
    /**
     * Art that patches a gap in the painting itself (the Landing's pier
     * deck). Above the animated strip, because the strip carries the same
     * gap — see `LandingScene.createPierDeck`.
     */
    patch: 3,
    /** Set dressing and props; the hub and plot both already use 8. */
    prop: 8,
    /** `PMDAnimationDriver.initSprites`: shadow 9, sprite 10. */
    player: 10,
    /** Art that draws OVER the player (cliffs, hut tops — doc 32 §2). */
    above: 20,
    /** Station keepers: above the map's own set dressing, below the labels. */
    stationNpc: 40,
    stationLabel: 50,
    /** Ghost sprites and their name labels. */
    ghost: 40,
    ghostLabel: 60,
} as const;

/**
 * Build the static colliders for an `obstacles` object layer.
 *
 * Both shapes are invisible bodies over the painting: a Tiled ellipse becomes
 * an Arcade CIRCLE body (`setCircle` — the default Arcade body would be its
 * bounding box and the player would stop short of a round pond), everything
 * else an AABB. `debug` strokes them green, which is what the hub has drawn
 * in dev mode since doc 08.
 */
export function buildColliders(
    scene: Phaser.Scene,
    specs: readonly ColliderSpec[],
    opts: { debug?: boolean } = {},
): Phaser.Physics.Arcade.StaticGroup {
    const group = scene.physics.add.staticGroup();
    const debugGraphics = opts.debug ? scene.add.graphics().setAlpha(0.75) : null;
    debugGraphics?.lineStyle(2, 0x00ff00, 1);
    for (const spec of specs) {
        if (spec.kind === 'circle') {
            const collider = scene.add.circle(spec.cx, spec.cy, spec.r, 0xff0000, 0);
            scene.physics.add.existing(collider, true);
            (collider.body as Phaser.Physics.Arcade.StaticBody).setCircle(spec.r);
            group.add(collider);
            debugGraphics?.strokeEllipse(spec.cx, spec.cy, spec.r * 2, spec.r * 2);
        } else {
            const collider = scene.add.rectangle(
                spec.x + spec.w / 2,
                spec.y + spec.h / 2,
                spec.w,
                spec.h,
                0xff0000,
                0,
            );
            scene.physics.add.existing(collider, true);
            group.add(collider);
            debugGraphics?.strokeRect(spec.x, spec.y, spec.w, spec.h);
        }
    }
    return group;
}

/**
 * The outdoor camera: bounded to the map, fixed integer zoom, lerp-following
 * the player, `roundPixels`, and — the non-obvious half — a VARIABLE physics
 * step.
 *
 * With the default fixed 60Hz step, any refresh rate ≠ 60fps packs 0/1/2
 * steps into a rendered frame (uneven walk deltas) while the lerped camera
 * glides through the average, so the followed sprite visibly oscillates a few
 * px whenever the camera moves. Outdoor physics is walking plus static
 * colliders; nothing here needs a fixed step's determinism.
 */
export function followWithFixedZoom(
    scene: Phaser.Scene,
    sprite: Phaser.GameObjects.Sprite | undefined,
    zoom: number,
    bounds: { width: number; height: number },
): void {
    const camera = scene.cameras.main;
    camera.setBounds(0, 0, bounds.width, bounds.height);
    scene.physics.world.fixedStep = false;
    if (!sprite) return;
    camera.startFollow(sprite, true, 0.1, 0.1);
    // Integer zoom: every texel maps to a whole number of screen px, so
    // sprites stay uniform and roundPixels never steps unevenly.
    camera.setZoom(zoom);
    camera.roundPixels = true;
}

/**
 * Crisp world-space text at a fixed camera zoom (the hub's `addHubText` and
 * the plot's `addPlotText`, which were literal twins).
 *
 * Two rules make it look right:
 * 1. Pokemon-MD shapes cleanly ONLY at its native 16px grid — smaller font
 *    sizes break its advances ("Kec leon"). So every label rasterises at 16px
 *    and SCALES down to the wanted world size.
 * 2. The raster must land on integer device pixels: resolution =
 *    zoom × (size/16) × dpr.
 *
 * Pick sizes where zoom × size/16 is an integer: at zoom 4 that is 4/8/12/16,
 * at the districts' zoom 3 it is 16 and 32 (doc 32 §2).
 */
export function addWorldText(
    scene: Phaser.Scene,
    zoom: number,
    x: number,
    y: number,
    text: string,
    sizeWorldPx: number,
    overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.GameObjects.Text {
    const scale = sizeWorldPx / 16;
    return addCrispText(scene, x, y, text, {
        fontSize: '16px',
        resolution: Math.max(1, Math.round(zoom * scale * (window.devicePixelRatio || 1))),
        stroke: '#1d1f3e',
        strokeThickness: 3,
        ...overrides,
    }).setScale(scale);
}

/**
 * Nudge a world-space label fully inside the map so an edge station (the hub
 * gate sits at x=881 of 944) does not run off the camera bounds. Origin is
 * assumed (0.5, 1) — x is the label's centre, y its bottom edge.
 */
export function keepLabelOnMap(
    label: Phaser.GameObjects.Text,
    mapWidthPx: number,
    mapHeightPx: number,
    margin = 4,
): void {
    if (!mapWidthPx) return;
    const halfW = label.displayWidth / 2;
    label.x = Math.min(Math.max(label.x, halfW + margin), mapWidthPx - halfW - margin);
    label.y = Math.min(
        Math.max(label.y, label.displayHeight + margin),
        mapHeightPx - margin,
    );
}
