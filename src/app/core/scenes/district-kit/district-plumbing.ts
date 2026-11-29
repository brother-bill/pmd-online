import type Phaser from 'phaser';
import type { ColliderSpec } from './district-map';
import { CELL_PX, propDepth } from '../../../shared/lib/home-draw/furniture-draw';
import { WALKER_BODY_PX } from '../../../shared/class/walker-body';
import { centreShortBounds } from './district-letterbox';
import { gameOf } from '../../../shared/lib/canvas-text/canvas-text';
import { RENDER_SCALE_CHANGED } from '../../../shared/lib/canvas-text/device-pixel-canvas';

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
    /**
     * A way out, drawn on the ground (`district-exit-markers.ts`, owner
     * playtest 2026-11-13): over the painting, its patches and the lighting's
     * ground bands (4, 5), under the props and everything that stands.
     */
    exitMarker: 7,
    /** Set dressing and props; the hub and plot both already use 8. */
    prop: 8,
    /**
     * `PMDAnimationDriver.initSprites`' own default: shadow 9, sprite 10.
     *
     * Nothing on an outdoor map is left there any more — every standing thing
     * is y-sorted into `actor` below. It is written down because it is what a
     * freshly built sprite arrives at, and `districtActorDepth` is what it
     * must be moved to.
     */
    player: 10,
    /**
     * The one band every STANDING thing on an outdoor map shares: the leader,
     * a teammate's ghost, the station keepers, the map's own townsfolk, and
     * the scenery they walk between.
     *
     * One band, because they all have to sort against EACH OTHER, and two
     * bands can only ever answer that question one way. Until W8 they were
     * three: scenery y-sorted at 25, the leader y-sorted into the same 25,
     * and every Pokémon pinned flat at 40 — so the leader drew under a keeper
     * they were standing a tile in FRONT of, and under a teammate wherever
     * the two overlapped ("im standing in front of a pokemon but my sprite
     * appears underneath it", owner 2026-09-20). A flat depth cannot express
     * "in front of" at all: it is the same answer from every side.
     *
     * The value is the old `AMBIENT_DEPTH`, which is what the square's
     * flowers and the plot's yard already sort in, so the shipped scenery
     * ordering is unchanged and the Pokémon simply join it.
     */
    actor: 25,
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
    /**
     * Road signposts. Above everything that walks, below the walk-up prompt —
     * which is the only other world text and now the only one that MOVES.
     */
    stationLabel: 50,
    /** A ghost's floating name label — never y-sorted; it is UI, not a body. */
    ghostLabel: 60,
} as const;

/** World-only lighting bands; paired day/dusk art keeps its owner's depth. */
export const DISTRICT_LIGHTING_DEPTHS = {
    groundShadow: DISTRICT_DEPTHS.patch + 1,
    groundLight: DISTRICT_DEPTHS.patch + 2,
    windows: DISTRICT_DEPTHS.prop + 1,
    /**
     * A zone's night light map: over everything the world draws (the y-sorted
     * band, `above`, a cutscene's cast at 40 to 42), under the world's UI
     * (`stationLabel` signposts, then prompts, names and bubbles). The
     * square's `SQUARE_V5_LIGHT_MAP_DEPTH` is the same band and the precedent.
     */
    lightMap: DISTRICT_DEPTHS.stationLabel - 0.5,
    /**
     * What GIVES light and so is not darkened by the map: lava's glow, a
     * lamp's flame, an authored light's core. Above the light map, still
     * under the world's UI.
     */
    emissive: DISTRICT_DEPTHS.stationLabel - 0.25,
} as const;

/**
 * The y-sort (doc 31 §2.3, W1, W8) — one rule, in world pixels.
 *
 * `feetY` is where a thing TOUCHES THE GROUND, not where its art is anchored:
 * sorting by the middle of a sprite puts a walker behind a flower bed whose
 * petals are drawn entirely above them, and puts them in front of a keeper
 * they are standing behind. The `- 1` converts "feet at the bottom edge of
 * row R" to R, exactly as `yardWalkerDepth` does.
 *
 * Continuous, not rounded to whole rows: two Pokémon a few pixels apart still
 * order correctly, and `CELL_PX` is only the scale that keeps a whole map's
 * worth of rows inside one band (the square is 44 rows → 0.44, and the band
 * above it is 5 clear).
 */
export function districtSortRow(feetY: number): number {
    return feetY / CELL_PX - 1;
}

/** Depth for a PROP standing with its feet at `feetY`. */
export function districtPropDepth(feetY: number): number {
    return propDepth(DISTRICT_DEPTHS.actor, districtSortRow(feetY));
}

/**
 * Settles a body level with a prop in the BODY's favour — much smaller than
 * half a row, so it decides ties and never an ordering. Every body carries
 * the same one, so two Pokémon on the same row are settled by the display
 * list, not by which of them happens to be the local player.
 */
export const ACTOR_TIE_BREAK = 0.002;

/**
 * Depth for a BODY — anything with feet that stands on this map: the leader,
 * a station keeper, a townsfolk, a teammate's ghost.
 *
 * Its shadow goes one notch under it (`depth - SHADOW_DEPTH_GAP`): the shadow
 * belongs to that body and must never be sorted away from it.
 */
export function districtActorDepth(feetY: number): number {
    return districtPropDepth(feetY) + ACTOR_TIE_BREAK;
}

/** How far under its own body a PMD shadow sprite sits. */
export const SHADOW_DEPTH_GAP = 0.001;

/**
 * A standing Pokémon sprite's `y` to its FEET.
 *
 * `HubWorldPlayer` puts a 16×16 Arcade body with its TOP edge on `sprite.y`
 * (`shared/class/walker-body.ts` derives the offset from whatever frame the
 * sprite is showing), so the part of the leader standing on the ground runs
 * from `sprite.y` to `sprite.y + 16`.
 *
 * The SAME constant for every Pokémon, deliberately, and not each sprite's
 * own `displayHeight / 2`. PMD frame sizes differ per species AND per
 * animation — `AnimData.xml` gives Idle and Walk their own `FrameHeight` —
 * so a measured offset would make a walking peer pop a row forward and back
 * as their animation changed. A shared constant cancels out entirely when two
 * Pokémon are compared, which reduces "who is in front" to "who is further
 * down the map", which is the whole question.
 */
export const WALKER_FEET_DY = WALKER_BODY_PX;

/** Depth for a standing Pokémon, from the sprite's own position. */
export function monDepth(sprite: { y: number }): number {
    return districtActorDepth(sprite.y + WALKER_FEET_DY);
}

/**
 * Put a Pokémon and its shadow on their row.
 *
 * Guarded on the depth actually changing: Phaser queues a scene-wide display
 * list sort on every `setDepth`, even one that sets the value it already had,
 * and this runs per ghost per frame.
 */
export function sortMonByFeet(
    sprite: { y: number; depth: number; setDepth(depth: number): unknown },
    shadow?: { depth: number; setDepth(depth: number): unknown },
): number {
    const depth = monDepth(sprite);
    if (sprite.depth !== depth) sprite.setDepth(depth);
    if (shadow && shadow.depth !== depth - SHADOW_DEPTH_GAP) {
        shadow.setDepth(depth - SHADOW_DEPTH_GAP);
    }
    return depth;
}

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

/** What `obstacleShapes` reads off one obstacle: Arcade's static body, as the walker meets it. */
export interface ObstacleBodyLike {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly isCircle: boolean;
    readonly halfWidth: number;
    readonly center: { readonly x: number; readonly y: number };
}

/**
 * Every shape in an obstacle group, read back off the bodies: the map's own
 * colliders (`buildColliders`) AND every solid stood up since (`addSolidRect`:
 * a point of interest, the old well, the Colosseum). This is what a story's
 * cast walks round (`StageGround`), so it is read from the group the walker
 * collides with rather than from the map, which knows only the first half.
 */
export function obstacleShapes(
    children: readonly { body?: unknown; active?: boolean }[],
): ColliderSpec[] {
    const shapes: ColliderSpec[] = [];
    for (const child of children) {
        const body = child.body as ObstacleBodyLike | null | undefined;
        if (!body || child.active === false) continue;
        shapes.push(
            body.isCircle
                ? { kind: 'circle', cx: body.center.x, cy: body.center.y, r: body.halfWidth }
                : { kind: 'rect', x: body.x, y: body.y, w: body.width, h: body.height },
        );
    }
    return shapes;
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
    /** The rect the camera keeps to: the map, or its view rect (`paintingViewRect`). */
    bounds: { x?: number; y?: number; width: number; height: number },
    options: { centreShortAxes?: boolean } = {},
): void {
    const camera = scene.cameras.main;
    camera.setBounds(bounds.x ?? 0, bounds.y ?? 0, bounds.width, bounds.height);
    // A map narrower (or shorter) than the view sits in its middle rather
    // than against its left (or top) edge — `district-letterbox.ts`.
    if (options.centreShortAxes) centreShortBounds(camera);
    scene.physics.world.fixedStep = false;
    if (!sprite) return;
    camera.startFollow(sprite, true, 0.1, 0.1);
    // Integer zoom: every texel maps to a whole number of screen px, so
    // sprites stay uniform and roundPixels never steps unevenly.
    camera.setZoom(zoom);
    camera.roundPixels = true;
}

/**
 * Stop the follow and put the scroll back where a story scene left it
 * (`at`; null: leave it). For a scene that hands off to the next map with
 * the camera still on what it last showed (the guild tour's door): the
 * scene's end has re-followed the walker by then, and `startFollow` had
 * already snapped the scroll onto the walker, so a bare `stopFollow` held the
 * walker, not the door.
 */
export function holdCameraAt(
    camera: Pick<Phaser.Cameras.Scene2D.Camera, 'stopFollow' | 'setScroll'>,
    at: { x: number; y: number } | null,
): void {
    camera.stopFollow();
    if (at) camera.setScroll(at.x, at.y);
}

/**
 * Point a district camera back at the walker after something took it (a
 * story scene's `restoreCamera`, a rebuilt leader sprite): the follow
 * parameters `followWithFixedZoom` set, with the camera's `followOffset`
 * passed back in as it stands. Phaser's `startFollow` WRITES the offset (0
 * when it is left out) and snaps the scroll to `target - offset`, so a camp
 * looking down over its water (`camp-residents.ts` holds a negative y
 * offset every frame) snapped up onto the walker at every re-follow and slid
 * back down the next frame (`follow-handback.ts`, owner playtest 2026-11-29).
 */
export function refollowWalker(
    camera: Pick<Phaser.Cameras.Scene2D.Camera, 'startFollow'> & { readonly followOffset?: { x: number; y: number } },
    sprite: Phaser.GameObjects.Sprite,
): void {
    const offset = camera.followOffset;
    camera.startFollow(sprite, true, 0.1, 0.1, offset?.x ?? 0, offset?.y ?? 0);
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

/**
 * The fade-out that always settles (read its doc before touching a fade).
 * It moved to `core/scenes/base/camera-fade.ts` so cutscenes and non-district
 * scenes share the one copy; every district still reaches it by this name.
 */
export { fadeCameraOut as fadeCameraToBlack } from '../base/camera-fade';

/**
 * The base zoom a width-fitted district takes for a camera `viewWidth` game
 * px wide: the smallest whole zoom at which the map covers the view, never
 * below the authored one. Whole, so a texel stays a whole number of screen
 * px (see `followWithFixedZoom`); `ceil`, so the map's width times the zoom
 * is never short of the view and no void shows past either edge.
 */
export function districtFitZoom(authoredZoom: number, viewWidth: number, mapWidth: number): number {
    return Math.max(authoredZoom, Math.ceil(viewWidth / mapWidth));
}

/**
 * Fit a narrow native painting without scaling its sprites, bodies or HUD.
 * Runs only on scene entry, ScaleManager resize and a change of the canvas's
 * render scale (`RENDER_SCALE_CHANGED`: a DPR change, or the backing store
 * re-measured, which a Friend Area's whole-device-px zoom reads); a story
 * camera keeps its multiplier over the base zoom. The visit owns and retires
 * these listeners. `fit` picks the base zoom for a camera size: the Landing's
 * width cover by default, `outdoorFitZoom` for every other outdoor map.
 */
export function installDistrictViewportFit(
    scene: Phaser.Scene,
    authoredZoom: number,
    mapWidth: number,
    onBaseZoom: (zoom: number) => void,
    fit: (view: { width: number; height: number }) => number =
        view => districtFitZoom(authoredZoom, view.width, mapWidth),
): () => void {
    const camera = scene.cameras.main;
    let baseZoom = authoredZoom;
    let retired = false;
    const resize = (): void => {
        if (retired || mapWidth <= 0) return;
        const next = fit({ width: camera.width, height: camera.height });
        if (next === baseZoom) return;
        const multiplier = camera.zoom / baseZoom;
        baseZoom = next;
        camera.setZoom(next * multiplier);
        onBaseZoom(next);
    };
    resize();
    scene.scale.on('resize', resize);
    // A spec's scene double may have no game, or a game with no events.
    const gameEvents = (gameOf(scene) as { events?: Phaser.Events.EventEmitter } | undefined)?.events;
    gameEvents?.on(RENDER_SCALE_CHANGED, resize);
    return () => {
        if (retired) return;
        retired = true;
        scene.scale.off('resize', resize);
        gameEvents?.off(RENDER_SCALE_CHANGED, resize);
    };
}
