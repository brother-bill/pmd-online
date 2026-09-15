import { getFurnitureDef, rotatedFootprint } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import {
    cellPhase,
    playAnimatedProp,
    type AnimatedPropHandle,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import {
    CELL_PX,
    castsShadow,
    propDrawBox,
    shadowBox,
    type RoomOrigin,
} from '../../../shared/lib/home/furniture-draw';
import { flowerLook } from '../../../shared/lib/home/garden';
import type { PlacedItem } from '../../../shared/lib/home/placement';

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

/**
 * `objects/` manifest key for the blob every standing prop sits on (doc 31
 * §1: "`Shadows.png`: the drop shadows every placed prop should sit on").
 *
 * Resolved through `SheetLoaderService`, which reads the LIVE manifest, so
 * until the operator uploads `objects/Shadow_Blob.None.png` this key is
 * simply not in the catalogue and nothing is ever requested for it — the
 * fallback ellipse is drawn instead and the network stays quiet. The day it
 * lands, the same code picks it up with no deploy.
 */
export const SHADOW_SHEET = 'Shadow_Blob.None';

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
    /** Still-prop texture key (`furniture-<id>`), from the scene's preload. */
    propKey: (def: FurnitureDef) => string;
    /** Depth for the PLACEHOLDER caption above a labelled primitive. */
    labelDepth: number;
    /**
     * The garden's current day key (doc 31 §2.1, D4). Absent means "the roll
     * has not been read yet", which draws every flower at its stage with no
     * glint — the right picture for a scene that does not yet know what day
     * the garden thinks it is.
     */
    gardenDay?: string;
    /**
     * `Aqua_Ring` frame 0, for the watered-bloom glint. Null until the sheet
     * has loaded (or forever, if the CDN does not have it): nothing is gated
     * on it, a flower without it is simply a flower.
     */
    glintArt?: { texture: string; frame: string } | null;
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
    if (castsShadow(def)) {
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
    // says it wears (tint), and whether it drank today (the glint). All three
    // come out of `flowerLook`, which is pure — this file only paints them.
    const look = flowerLook(item, options.gardenDay);

    const animated = def.animated ? options.animatedProp?.(def) : null;
    if (animated) {
        const scale = look?.scale ?? 1;
        const sprite = scene.add
            .sprite(box.x, box.y, animated.texture, animated.stillFrame)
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
        out.push(sprite);
        if (look?.glint) out.push(...drawGlint(options, box, depth));
        return out;
    }

    const key = options.propKey(def);
    if (def.baseTexture && !def.animated && scene.textures.exists(key)) {
        const sprite = scene.add
            .image(box.x, box.y, key)
            .setOrigin(0.5, 1)
            .setDisplaySize(box.w, box.h)
            .setDepth(depth);
        // 2- and 4-rotation props reuse the same art mirrored; a real
        // directional sheet replaces this when the art lands.
        if (box.flipX) sprite.setFlipX(true);
        out.push(sprite);
        return out;
    }

    // PLACEHOLDER (doc 22 §8): a coloured FOOTPRINT with the piece's NAME on
    // it — the label is what keeps a room of primitives legible, so it is not
    // hidden behind ?debug the way the dev markers are. The box is the
    // footprint and not the art: a diagram of where a piece goes is more
    // useful than a diagram of how tall it will be.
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
    return out;
}

/**
 * The watered-bloom glint (doc 31 §2.1: "a watered flower carries `Aqua_Ring`
 * frame 0 as a glint until the day rolls").
 *
 * Frame 0 and held there — not the 21-frame animation, which is a combat
 * effect and would have a yard of watered flowers pulsing like a boss room.
 * A still frame at low alpha over the piece's feet reads as "damp" and costs
 * one sprite.
 *
 * The art is the `particle/` sheet's, resolved by the scene; with none loaded
 * this draws a small translucent disc instead, so the STATE is always visible
 * even where the CDN is not. A player must be able to see which of twelve
 * flowers they have already watered without keeping a list.
 */
function drawGlint(
    options: PlacedPropOptions,
    box: { x: number; y: number; w: number; h: number },
    depth: number,
): Phaser.GameObjects.GameObject[] {
    const { scene } = options;
    const size = Math.min(box.w, CELL_PX);
    const y = box.y - size * 0.35;
    const art = options.glintArt;
    if (art && scene.textures.exists(art.texture)) {
        return [
            scene.add
                .image(box.x, y, art.texture, art.frame)
                .setOrigin(0.5)
                .setDisplaySize(size, size)
                .setAlpha(0.55)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setDepth(depth + 0.001),
        ];
    }
    return [
        scene.add
            .ellipse(box.x, y, size * 0.5, size * 0.3, 0x8fd8ff, 0.45)
            .setDepth(depth + 0.001),
    ];
}

/** Centre and size of a piece's footprint, in world px (the primitive box). */
function footprintRect(
    def: FurnitureDef,
    item: PlacedItem,
    origin: RoomOrigin,
): { x: number; y: number; w: number; h: number } {
    const footprint = rotatedFootprint(def, item.rot);
    const w = footprint.w * CELL_PX;
    const h = footprint.h * CELL_PX;
    return {
        x: origin.x + item.x * CELL_PX + w / 2,
        y: origin.y + item.y * CELL_PX + h / 2,
        w,
        h,
    };
}
