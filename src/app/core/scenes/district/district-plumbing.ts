import type Phaser from 'phaser';
import type { ColliderSpec } from './district-map';

/**
 * Crisp world-space text at a fixed camera zoom. The implementation moved to
 * `shared/lib/canvas-text/canvas-text.ts` (W7a) so the chat speech bubble can
 * call the very same factory — `shared/` may not import `core/`, and a second
 * copy of the raster rule is exactly what doc 32 §6 forbids. Every district
 * still reaches it by this name, through here.
 */
export { addWorldText, worldTextRaster } from '../../../shared/lib/canvas-text/canvas-text';

/**
 * The plumbing every outdoor map carries (doc 32 §6, H1).
 *
 * The hub and the plot had grown literal twins of all of this — colliders,
 * the fixed-zoom lerp-follow camera, the crisp world text rule. A third
 * outdoor map must not be a third copy, so the shapes live here and
 * `DistrictScene` calls them — for the plot, the two painted districts, and
 * (since H4) the square itself.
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
    /**
     * Art that draws OVER the player (cliffs, hut tops — doc 32 §2).
     *
     * 30, not the 20 it shipped at: the plot's yard band is 24–25
     * (`AMBIENT_DEPTH` and the ground band below it) and the walker is
     * y-sorted into it since W5a, so an above-player layer at 20 would have
     * been drawn UNDER the one thing it exists to cover. Only one map ships
     * such a layer today — the snow camp's ice pillars, reachable for the
     * first time as a base terrain — so this is the first build where the
     * two bands could meet at all.
     */
    above: 30,
    /** Station keepers: above the map's own set dressing, below the signs. */
    stationNpc: 40,
    /**
     * Road signposts. Above the keepers, below the walk-up prompt — which is
     * the only other world text and now the only one that MOVES.
     */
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
 * colliders; nothing here needs a fixed step's determinism. Long frames are
 * divided by `installDistrictPhysics`, without carrying a fixed-step remainder.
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

/** The two camera events `fadeCameraToBlack` settles on. */
export interface CameraFadeEvents {
    /** `Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE`. */
    readonly outComplete: string;
    /** `Phaser.Cameras.Scene2D.Events.FADE_IN_START`. */
    readonly inStart: string;
}

/**
 * Fade a camera to black, awaitably — and ALWAYS settle.
 *
 * A camera owns exactly one fade effect, and `Camera.fadeIn` restarts it with
 * `force = true` (Phaser's `Fade.start`): a fade-IN begun while a fade-out is
 * mid-flight takes the effect over, and `FADE_OUT_COMPLETE` is then never
 * emitted for the fade it replaced. A promise waiting on that event alone
 * never resolves, and every caller here is mid-transaction when it awaits, so
 * the wedge is not a dropped frame — it is a scene that takes no input again
 * until the page is reloaded (`PlotScene.enterInterior` strands `dialogBusy`
 * and `inputLocked` true; `leaveInterior` strands the player in a room it has
 * already torn down).
 *
 * The collision is reachable, not theoretical: `DistrictScene.onCreate` fades
 * the arrival IN as its last act, so anything that fades out while the map is
 * still staging loses its completion event. Walking into your own front door
 * on a cold cache does it, and so did `__pmdTestApi.openPlotHouse`, which
 * retries from the first frame the walker exists — about one run in three,
 * which is how `animated-swatches.spec.ts` failed.
 *
 * So settle on the takeover as well. `FADE_IN_START` is the exact signal that
 * the effect is gone, which beats the dungeon's answer to the same hazard
 * (`DungeonScene.fadeToBlack` backs the event with a `setTimeout`): no wall
 * clock. The screen is fading in rather than black by then, so the caller's
 * next step lands a beat early — that reads as the room appearing WITH the
 * map instead of after it, which is what the fade was for anyway.
 */
export function fadeCameraToBlack(
    camera: Phaser.Cameras.Scene2D.Camera,
    ms: number,
    events: CameraFadeEvents,
): Promise<void> {
    return new Promise(resolve => {
        const settle = (): void => {
            camera.off(events.outComplete, settle);
            camera.off(events.inStart, settle);
            resolve();
        };
        // Both subscribed BEFORE the call: `fadeOut` emits FADE_OUT_START
        // inline, and a listener added after it would miss a takeover that
        // arrives in the same tick.
        camera.once(events.outComplete, settle);
        camera.once(events.inStart, settle);
        camera.fadeOut(ms, 0, 0, 0);
    });
}
