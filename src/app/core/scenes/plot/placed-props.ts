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
    const animated = def.animated ? options.animatedProp?.(def) : null;
    if (animated) {
        const sprite = scene.add
            .sprite(box.x, box.y, animated.texture, animated.stillFrame)
            .setOrigin(0.5, 1)
            .setDisplaySize(box.w, box.h)
            .setDepth(depth);
        playAnimatedProp(sprite, animated, {
            phase: cellPhase(item.x, item.y),
            reducedMotion: options.reducedMotion,
        });
        out.push(sprite);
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
    const rect = footprintRect(def, item, options.origin);
    out.push(
        scene.add
            .rectangle(rect.x, rect.y, rect.w - 2, rect.h - 2, def.tint)
            .setDepth(depth)
            .setStrokeStyle(1, 0x1d1f3e),
    );
    out.push(
        options
            .text(rect.x, rect.y, options.nameOf(def), 5, {
                color: '#10121c',
                stroke: '#00000000',
                strokeThickness: 0,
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
