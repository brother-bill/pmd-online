import { boxViewKey, floorTopExtension } from '../../../shared/lib/home-draw/box-views';
import { ensureBoxViewTextures, ensureFloorTopTexture } from './box-view-textures';
import type Phaser from 'phaser';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import {
    cellPhase,
    playAnimatedProp,
    type AnimatedPropHandle,
} from '../../dungeon/lib/sheets/animated-prop';
import {
    CELL_PX,
    floorTopDrawBox,
    castsShadow,
    propDrawBox,
    quarterTurnBox,
    shadowBox,
    turnaroundStripFrames,
    turnaroundRegionName,
    type RoomOrigin,
} from '../../../shared/lib/home-draw/furniture-draw';
import { flowerLook } from '../../../shared/lib/garden/garden';
import type { FlowerLook } from '../../../shared/lib/garden/garden';
import {
    FLOWER_STRIP_FRAME_COUNT,
    flowerStripBox,
    flowerStripFrame,
    flowerStripFrameName,
    flowerStripHasPetals,
    flowerStripKeysFor,
    radiantSparkleSpot,
} from '../lib/flower-strip';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { registerDistrictArt } from '../../../core/scenes/district-kit/district-lighting';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';
import type { LightingTarget } from '../../../shared/lib/lighting/lighting.types';
import { furnitureBloom } from '../lib/furniture-glow';
import {
    flowerStripSwayFrameName,
    flowerStripSways,
    flowerStripSwayWidth,
    flowerSwayMotion,
} from '../lib/flower-strip-sway';
import type { FlowerStripSway } from './flower-strip-sway';
import { WATERED_SPARKLE_PERIOD_MS, WATERING, wateredSparkleAt, wateredSparklePhaseMs } from '../lib/watering';

/**
 * Draw ONE placed piece (design doc 31 §2.3, ticket D2).
 *
 * Lifted out of `interior-set.ts` because the yard now draws the same rows on
 * the outdoor map (doc 31 §1's last rendering gap: "the yard's placed
 * furniture is not drawn on the outdoor map; only interiors render
 * `placed[]`"). Two callers, one picture: a statue in the living room and the
 * same statue in the yard are feet-anchored the same way, phase their
 * animation the same way, and fall back to the same labelled primitive.
 *
 * Everything positional comes from `furniture-draw.ts`, which is pure and
 * spec'd; this file is the Phaser half and owns no maths of its own.
 */

/** The drop shadow's art, once the operator has uploaded it (doc 31 §1). */
export interface ShadowArt {
    texture: string;
    frame: string;
}

/** World-px size of a placeholder's name label (see the draw call below). */
const PLACEHOLDER_LABEL_PX = 5;

export interface PlacedPropOptions {
    scene: Phaser.Scene;
    /** Room origin in world pixels (top-left of cell 0,0). */
    origin: RoomOrigin;
    /**
     * Final depth for a piece. The caller owns its own bands — the interior
     * stacks five layers above an overlay, the yard sits in the hub's ambient
     * band — and both refine theirs with `propDepth(band, bottomRow)`.
     */
    depthFor: (def: FurnitureDef, item: PlacedItem, bottomRow: number) => number;
    /**
     * Animated props (doc 30 §3.2, A6). The scene owns the sheet loader — an
     * Angular service — and has already awaited the atlas, so all this asks
     * for is the handle. Returning null is normal and means "draw it still".
     */
    animatedProp?: (def: FurnitureDef) => AnimatedPropHandle | null;
    /** Hold every animation on frame 0 (the app reduced-motion opt-out). */
    reducedMotion?: boolean;
    /**
     * `Shadows.png`-style blob art, or null/undefined for the translucent
     * ellipse fallback (doc 31 §2.3). Nothing is gated on the upload: a prop
     * always stands on something.
     */
    shadow?: ShadowArt | null;
    /** Show the PLACEHOLDER labels (?debug only, fleet acceptance rule). */
    debug: boolean;
    /** Text factory — the scene owns crisp-text sizing at its own zoom. */
    text: (
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides?: Phaser.Types.GameObjects.Text.TextStyle,
    ) => Phaser.GameObjects.Text;
    /** Piece display name, translated by the scene. */
    nameOf: (def: FurnitureDef) => string;
    /**
     * Still-prop texture key (`furniture-<id>`), from the scene's preload —
     * per rotation, because a turned non-square piece may draw its own
     * `rotatedTexture` (doc 56 §1.1).
     */
    propKey: (def: FurnitureDef, rot?: number) => string;
    /** Depth for the PLACEHOLDER caption above a labelled primitive. */
    labelDepth: number;
    /**
     * The garden's current day key (doc 31 §2.1, D4). Absent means "the roll
     * has not been read yet", which draws every flower at its stage, none
     * watered — the right picture for a scene that does not yet know what
     * day the garden thinks it is.
     */
    gardenDay?: string;
    /**
     * The watered bed's sparkle (`WATERING.sparkleParticle`), loaded by the
     * scene (`PlotScene.loadSparkleArt`). Null until the sheet has loaded (or
     * forever, if the CDN does not have it): nothing is gated on it, and the
     * wet soil still says the bed drank.
     */
    sparkleArt?: SparkleArt | null;
    /**
     * The scene's flower sway driver. Absent: a strip bed draws still, as
     * it did before the sway (a spec, a scene with no update to drive it).
     */
    flowerSway?: FlowerStripSway;
}

/** A loaded sparkle sheet: its texture and its row's frame names, in the sheet's order. */
export interface SparkleArt {
    texture: string;
    frames: readonly string[];
}

/**
 * The display name a placed piece's own sprite carries, so the scene can
 * find the one it means (a rung bell sways) without holding every piece.
 */
export function placedPropName(item: Pick<PlacedItem, 'instanceId'>): string {
    return `placed:${item.instanceId}`;
}

/**
 * What a piece's sprite hands the outdoor lighting: the art's tint, and for
 * a piece that gives light (`FurnitureDef.emissive`) the shared bloom, on
 * the ground band under the props, in the piece's color and size.
 */
export function placedPropLighting(
    def: FurnitureDef,
    sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite,
    box: { h: number; feet: number },
): LightingTarget {
    const bloom = furnitureBloom(def, box);
    return bloom
        ? { sprite, kind: 'actor', emissive: true, lightDepth: DISTRICT_LIGHTING_DEPTHS.groundLight, bloom }
        : { sprite, kind: 'actor' };
}

/**
 * Everything created for one piece, in draw order. The caller owns them: one
 * list, destroyed together, so no stray rectangle can outlive its room.
 */
export function drawPlacedItem(
    item: PlacedItem,
    options: PlacedPropOptions,
): Phaser.GameObjects.GameObject[] {
    const { scene } = options;
    const def = getFurnitureDef(item.furnitureId);
    if (!def) return [];

    const box = propDrawBox(def, item, options.origin);
    const depth = options.depthFor(def, item, box.bottomRow);
    const out: Phaser.GameObjects.GameObject[] = [];

    // The ground shadow first, just under the piece: the thing that makes a
    // feet-anchored sprite look planted rather than floating (doc 31 §1).
    if (castsShadow(def, item)) {
        const blob = shadowBox(def, item, options.origin);
        if (options.shadow && scene.textures.exists(options.shadow.texture)) {
            out.push(
                scene.add
                    .image(blob.x, blob.y, options.shadow.texture, options.shadow.frame)
                    .setOrigin(0.5)
                    .setDisplaySize(blob.w, blob.h)
                    .setAlpha(0.45)
                    .setDepth(depth - 0.002),
            );
        } else {
            out.push(
                scene.add
                    .ellipse(blob.x, blob.y, blob.w, blob.h, 0x000000, 0.25)
                    .setDepth(depth - 0.002),
            );
        }
    }

    // An animated strip (doc 30 §3.2): the same picture as a still prop,
    // except every instance is a few frames out of step with its neighbours,
    // so a bed of flowers sways like a bed of flowers and not like one flower
    // drawn six times. The phase is the piece's CELL, not a random draw — a
    // room has to redraw the same way after every editor commit, and a
    // visitor has to see the bed the owner sees.
    // A flower is the same animated strip with three facts laid over it
    // (doc 31 §2.1, D4): how far along it is (size), what colour its genotype
    // says it wears (tint), and whether it drank today (wet soil and a
    // sparkle). All three
    // come out of `flowerLook`, which is pure — this file only paints them.
    const look = flowerLook(item, options.gardenDay);

    // A flower on its species' stage strips (v2, the art order's §2): the
    // stage's frame of the base strip as drawn, and the same frame of the
    // white petals strip tinted with the flower's colour over it. The base
    // is never tinted, so a red rose has green leaves. Until the base strip
    // has loaded, the bed falls through to its own row art below.
    const strip = look ? flowerStripKeysFor(item.furnitureId) : null;
    if (look && strip && scene.textures.exists(strip.base)) {
        out.push(...drawFlowerStrip(options, def, item, look, strip, depth));
        return out;
    }

    const animated = def.animated ? options.animatedProp?.(def) : null;
    if (animated) {
        const scale = look?.scale ?? 1;
        // The drop below the contact line scales with the picture, so a seed
        // still touches the floor where a bloom would (`feet`, doc 56 §1.2).
        const sprite = scene.add
            .sprite(box.x, box.y - box.feet * (1 - scale), animated.texture, animated.stillFrame)
            .setOrigin(0.5, 1)
            // Scaled about the FEET, because that is where the origin is: a
            // seed shrinks toward the ground it is in rather than toward the
            // middle of the cell, which is what makes a bed of mixed stages
            // read as one bed.
            .setDisplaySize(box.w * scale, box.h * scale)
            .setDepth(depth);
        if (look) {
            sprite.setTint(look.tint).setAlpha(look.alpha);
        }
        playAnimatedProp(sprite, animated, {
            phase: cellPhase(item.x, item.y),
            reducedMotion: options.reducedMotion || look?.still,
        });
        sprite.name = placedPropName(item);
        // Capture the flower's semantic tint before outdoor lighting composes
        // it. Sprite destruction releases the registration on every redraw.
        registerDistrictArt(scene, placedPropLighting(def, sprite, box));
        out.push(sprite);
        if (look?.damp) out.push(...drawWateredBed(options, item, box, depth));
        if (look?.radiant) {
            out.push(drawRadiantSparkle(scene, radiantSparkleSpot(box), depth));
        }
        return out;
    }

    if (!box.frame && def.boxTop !== undefined && item.rot > 0) ensureBoxViewTextures(scene, def, options.propKey(def, 0));
    const key = !box.frame && def.boxTop !== undefined && item.rot > 0
        ? boxViewKey(def.id, item.rot)
        : options.propKey(def, item.rot);
    if (box.sheet && !def.animated && scene.textures.exists(key)) {
        if (box.frame) ensureTurnaroundRegions(scene.textures.get(key), def.turnaround!.sheet);
        const floor = floorTopDrawBox(def, item, options.origin);
        const extension = floor ? floorTopExtension(def, scene.textures.getFrame(key).cutHeight) : 0;
        const drawKey = extension > 0 ? ensureFloorTopTexture(scene, def, key) : key;
        const sprite = scene.add
            .image(box.x, box.y, drawKey, box.frame)
            .setOrigin(0.5, 1)
            .setDisplaySize(box.w, box.h + extension)
            .setDepth(depth);
        // A square piece turned reuses the same art mirrored; a non-square
        // one never mirrors (`propDrawBox`).
        if (box.flipX) sprite.setFlipX(true);
        sprite.name = placedPropName(item);
        // Only the artwork participates: existing shadows and readable
        // placeholder labels stay outside the district lighting pass.
        registerDistrictArt(scene, placedPropLighting(def, sprite, box));
        out.push(sprite);
        return out;
    }

    // STAND-IN (doc 22 §8): a coloured FOOTPRINT with the piece's NAME on
    // it. Every registry row has art since `floor_tiles` got its sheet
    // (2026-11-18), so this draws only while a piece's texture is not in the
    // scene: a CDN miss or timeout, or an animated strip that has not loaded.
    // The label is what keeps such a room legible, so it is not hidden
    // behind ?debug the way the dev markers are. The box is the footprint and
    // not the art: a diagram of where a piece goes is more useful than a
    // diagram of how tall it would be.
    //
    // It has to read as a DIAGRAM and not as bad art (playtest 2026-09-15 —
    // the palette's own placeholder swatch said the bare word "art", which is
    // what a piece with no picture must never be reduced to). Two devices,
    // both cheap: a second inset outline, which no real prop has and which
    // says "this is a box drawn around where something goes"; and the name
    // WRAPPED to the footprint, so a two-word piece on a 1x1 cell reads down
    // the box instead of spilling across its neighbours.
    const rect = footprintRect(def, item, options.origin);
    out.push(
        scene.add
            .rectangle(rect.x, rect.y, rect.w - 2, rect.h - 2, def.tint)
            .setDepth(depth)
            .setStrokeStyle(1, 0x1d1f3e),
    );
    out.push(
        scene.add
            // No fill colour at all, so the rectangle is stroke-only and the
            // tinted box below shows through.
            .rectangle(rect.x, rect.y, rect.w - 6, rect.h - 6)
            .setStrokeStyle(1, 0xffffff, 0.45)
            .setDepth(depth + 0.25),
    );
    out.push(
        options
            .text(rect.x, rect.y, options.nameOf(def), PLACEHOLDER_LABEL_PX, {
                color: '#10121c',
                stroke: '#00000000',
                strokeThickness: 0,
                align: 'center',
                // `addWorldText` rasterises at 16px and scales the label down
                // to the world size it was asked for, so a wrap width has to
                // be stated in that 16px space — the world width divided by
                // the same scale factor — or the text wraps three times too
                // early.
                wordWrap: { width: (rect.w - 4) * (16 / PLACEHOLDER_LABEL_PX) },
            })
            .setOrigin(0.5)
            .setDepth(depth + 0.5),
    );
    if (options.debug) {
        out.push(
            options
                .text(rect.x, rect.y - rect.h / 2 - 2, 'PLACEHOLDER', 4, { color: '#8892a8' })
                .setOrigin(0.5, 1)
                .setDepth(options.labelDepth),
        );
    }
    // A flower whose animated strip has not loaded draws as a labelled box —
    // and it is still a flower, so it still has to say whether it drank. The
    // cue is the STATE's, not the art's.
    if (look?.damp) out.push(...drawWateredBed(options, item, box, depth));
    return out;
}

/**
 * One flower drawn from its stage strips: the base frame, the tinted petals
 * frame over it (seed and sprout have none), the watered look (wet soil
 * under, a sparkle over), and the radiant star. Both frames share one feet-anchored box (`flowerStripBox`), so the
 * petals land on the stem they were drawn for.
 *
 * With a sway driver, a bed that sways (not a seed, not a wilt) draws both
 * from their baked sway sheets instead and joins the driver as one plant:
 * the two images take the same shear frame every tick. A sway frame is the
 * strip frame with clear px either side, so it draws that much wider about
 * the same bottom middle, and its rest frame is the still picture exactly.
 */
function drawFlowerStrip(
    options: PlacedPropOptions,
    def: FurnitureDef,
    item: PlacedItem,
    look: FlowerLook,
    strip: { base: string; petals: string },
    depth: number,
): Phaser.GameObjects.GameObject[] {
    const { scene } = options;
    const box = flowerStripBox(def, item, options.origin);
    const stage = flowerStripFrame(look.stage);
    const frame = flowerStripFrameName(stage);
    const petals = flowerStripHasPetals(look.stage) && scene.textures.exists(strip.petals);
    const sway = flowerStripSways(look) ? options.flowerSway : undefined;
    const baseSway = sway?.texture(strip.base) ?? null;
    const petalsSway = baseSway && petals ? sway?.texture(strip.petals) ?? null : null;
    const swaying = baseSway !== null && (!petals || petalsSway !== null);
    const out: Phaser.GameObjects.GameObject[] = [];
    const swayImages: Phaser.GameObjects.Image[] = [];
    const layer = (key: string, swayKey: string | null, tint: number | null, at: number): void => {
        let image: Phaser.GameObjects.Image;
        if (swaying && swayKey) {
            image = scene.add
                .image(box.x, box.y, swayKey, flowerStripSwayFrameName(stage, 0))
                .setOrigin(0.5, 1)
                .setDisplaySize(flowerStripSwayWidth(box.size), box.size)
                .setDepth(at);
            swayImages.push(image);
        } else {
            ensureFlowerStripFrames(scene.textures.get(key));
            image = scene.add
                .image(box.x, box.y, key, frame)
                .setOrigin(0.5, 1)
                .setDisplaySize(box.size, box.size)
                .setDepth(at);
        }
        if (tint !== null) image.setTint(tint);
        // The semantic tint is captured before outdoor lighting composes it.
        registerDistrictArt(scene, { sprite: image, kind: 'actor' });
        out.push(image);
    };
    layer(strip.base, baseSway, null, depth);
    if (petals) layer(strip.petals, petalsSway, look.tint, depth + 0.0005);
    if (sway && swayImages.length) sway.add(swayImages, stage, flowerSwayMotion(item), box.x);
    const markBox = { x: box.x, y: box.y, w: box.size, h: box.size, feet: box.feet };
    if (look.damp) out.push(...drawWateredBed(options, item, markBox, depth));
    if (look.radiant) out.push(drawRadiantSparkle(scene, radiantSparkleSpot(markBox), depth));
    return out;
}

/** Cut a stage strip's five frames once per texture (`flowerStripFrameName`). */
export function ensureFlowerStripFrames(texture: Phaser.Textures.Texture): void {
    const base = texture.get();
    const frames = FLOWER_STRIP_FRAME_COUNT;
    const w = base.cutWidth / frames;
    for (let frame = 0; frame < frames; frame++) {
        const name = flowerStripFrameName(frame);
        if (!texture.has(name)) texture.add(name, base.sourceIndex, base.cutX + frame * w, base.cutY, w, base.cutHeight);
    }
}

/**
 * The radiant mark in 2D (v2): a small gold four-point star over the flower
 * head. It is a SHAPE, so a radiant flower never differs by colour alone
 * (WCAG 1.4.1), and it is still, so there is nothing for reduced motion to
 * stop. Named for `__pmdTestApi.sceneSprites('garden-radiant')`.
 */
function drawRadiantSparkle(
    scene: Phaser.Scene,
    spot: { x: number; y: number; size: number },
    depth: number,
): Phaser.GameObjects.GameObject {
    return scene.add
        .star(spot.x, spot.y, 4, spot.size * 0.18, spot.size * 0.5, RADIANT_SPARKLE_FILL)
        .setStrokeStyle(0.5, RADIANT_SPARKLE_EDGE)
        .setName(RADIANT_MARK_NAME)
        .setDepth(depth + 0.002);
}

const RADIANT_SPARKLE_FILL = 0xffe27a;
const RADIANT_SPARKLE_EDGE = 0x8a5a12;
const RADIANT_MARK_NAME = 'garden-radiant';

/**
 * The "this one drank today" look (owner #4607: "cant tell if a plant is
 * watered or not"), the same at every stage, seed to wilt:
 *
 *  - **Wet soil**: a dark patch lying at the bed's feet, UNDER the plant, so
 *    the strip art itself is never tinted. Always drawn, Reduce Motion or
 *    not, and with no art to wait for: the state is visible even where the
 *    CDN is not. Named `garden-damp`, the probe handle
 *    (`__pmdTestApi.sceneSprites('garden-damp')`).
 *  - **A sparkle**: `WATERING.sparkleParticle` twinkling over the bed: it
 *    eases in, fades out and rests (`wateredSparkleAt`, the one envelope
 *    the 3D views draw too; owner 2026-11-27: "a subtle twinkle and fade"),
 *    started out of step by the bed's id so a row of beds never twinkles as
 *    one. Named `garden-sparkle`, and always `visible`: through its pause
 *    it is at alpha 0, so a probe still finds it. None under Reduce Motion,
 *    where the wet soil alone says it, and none until the sheet has loaded.
 *
 * A watered bloom (the one that breeds tonight) is sparkle plus bloom. The
 * radiant flower's gold star (`drawRadiantSparkle`) stays a still shape, so
 * the two never look alike. Neither part is carried by colour alone: the
 * question is present-versus-absent (WCAG 1.4.1).
 */
function drawWateredBed(
    options: PlacedPropOptions,
    item: PlacedItem,
    box: { x: number; y: number; w: number; feet: number },
    depth: number,
): Phaser.GameObjects.GameObject[] {
    const { scene } = options;
    const width = Math.min(box.w, CELL_PX);
    const feetY = box.y - box.feet;
    const soilW = width * WATERING.wetSoilWidth;
    const soilH = soilW * WATERING.wetSoilDepth;
    const out: Phaser.GameObjects.GameObject[] = [
        scene.add
            .ellipse(box.x, feetY - soilH * 0.15, soilW, soilH, WATERING.wetSoilColour, WATERING.wetSoilAlpha)
            .setName(WET_SOIL_NAME)
            // Under the plant, over its drop shadow (depth - 0.002).
            .setDepth(depth - 0.001),
    ];
    const art = options.sparkleArt;
    if (options.reducedMotion || !art || art.frames.length === 0 || !scene.textures.exists(art.texture)) return out;
    const size = width * WATERING.sparkleScale;
    const phaseMs = wateredSparklePhaseMs(item.instanceId);
    const first = wateredSparkleAt(phaseMs, art.frames.length);
    const sparkle = scene.add
        .sprite(box.x, feetY - WATERING.sparkleRisePx, art.texture, art.frames[first.frame])
        .setOrigin(0.5)
        .setDisplaySize(size, size)
        .setAlpha(first.alpha)
        .setName(SPARKLE_NAME)
        .setDepth(depth + 0.001);
    // One counter a bed, on the scene's own clock, read through the shared envelope every frame.
    let shown = first.frame;
    const clock = scene.tweens.addCounter({
        from: 0,
        to: WATERED_SPARKLE_PERIOD_MS,
        duration: WATERED_SPARKLE_PERIOD_MS,
        repeat: -1,
        onUpdate: tween => {
            if (!sparkle.active) return;
            const look = wateredSparkleAt(phaseMs + (tween.getValue() ?? 0), art.frames.length);
            sparkle.setAlpha(look.alpha);
            if (look.frame === shown) return;
            shown = look.frame;
            // A new frame resets the sprite to the frame's own size: keep the bed's.
            sparkle.setFrame(art.frames[look.frame]).setDisplaySize(size, size);
        },
    });
    sparkle.once('destroy', () => clock.remove());
    out.push(sparkle);
    return out;
}

/** The wet soil's probe handle: an `Ellipse` has no texture, so `sceneSprites` finds it by name. */
const WET_SOIL_NAME = 'garden-damp';
/** The sparkle's probe handle. */
const SPARKLE_NAME = 'garden-sparkle';

/** Centre and size of a piece's footprint, in world px (the primitive box). */
function footprintRect(
    def: FurnitureDef,
    item: PlacedItem,
    origin: RoomOrigin,
): { x: number; y: number; w: number; h: number } {
    // The nearest quarter-turn, where the piece really stands (doc 73 §6).
    const footprint = quarterTurnBox(def, item);
    const w = footprint.w * CELL_PX;
    const h = footprint.h * CELL_PX;
    return {
        x: origin.x + footprint.x * CELL_PX + w / 2,
        y: origin.y + footprint.y * CELL_PX + h / 2,
        w,
        h,
    };
}

/** Cut a horizontal strip once per texture registry; rot 0 never draws these. */
export function ensureTurnaroundRegions(texture: Phaser.Textures.Texture, sheet: string): void {
    const frames = turnaroundStripFrames(sheet);
    if (frames === null) return;
    const base = texture.get();
    const w = base.cutWidth / frames;
    for (let frame = 0; frame < frames; frame++) {
        const name = turnaroundRegionName(frame);
        if (!texture.has(name)) {
            texture.add(name, base.sourceIndex, base.cutX + frame * w, base.cutY, w, base.cutHeight);
        }
    }
}
