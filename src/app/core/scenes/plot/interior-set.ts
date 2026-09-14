import { getFurnitureDef, rotatedFootprint } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import {
    playAnimatedProp,
    type AnimatedPropHandle,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import { roomDoor } from '../../../shared/lib/home/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';

/**
 * The house interior, drawn (design doc 22 §3.3, T2b).
 *
 * This is the INTERIM set that T2a lifted out of the guild-induction
 * cutscene, now parameterised by room size and re-skinned from the saved
 * wallpaper/floor swatches. When a `{tileset, variant}` is chosen AND that
 * dungeon atlas happens to be loaded in this scene, the room's walls and
 * floor draw from its real `tileset_<variant>_<section>_<index>` frames; if
 * it is not loaded, the same room draws in the atlas's absence as flat
 * colour. Both paths are correct — one is prettier.
 *
 * The final form (a Tiled room template re-skinned through the 47-rule
 * autotiler) is doc 22 §3.3's "Final"; it changes THIS FILE only, because
 * the scene, the editor, the rules and the save all speak in cells.
 */

/** World pixels per placement cell — the game's native tile. */
export const CELL_PX = 16;

/** Interior overlay sits above every map/prop depth (T2a precedent). */
export const INTERIOR_DEPTH = 7500;

/** Depth bands inside the room, so a walker passes behind tall objects. */
const DEPTH = {
    floorSkin: INTERIOR_DEPTH + 1,
    wallSkin: INTERIOR_DEPTH + 2,
    floorLayer: INTERIOR_DEPTH + 3,
    rug: INTERIOR_DEPTH + 4,
    object: INTERIOR_DEPTH + 5,
    wall: INTERIOR_DEPTH + 6,
    surface: INTERIOR_DEPTH + 7,
    resident: INTERIOR_DEPTH + 8,
    cursor: INTERIOR_DEPTH + 20,
    label: INTERIOR_DEPTH + 21,
} as const;

const LAYER_DEPTH: Record<string, number> = {
    floor: DEPTH.floorLayer,
    rug: DEPTH.rug,
    object: DEPTH.object,
    wall: DEPTH.wall,
    surface: DEPTH.surface,
};

export interface InteriorSetOptions {
    scene: Phaser.Scene;
    room: RoomLayout;
    /** Room origin in world pixels (top-left of cell 0,0). */
    originX: number;
    originY: number;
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
     * Animated props (doc 30 §3.2, A6). The scene owns the sheet loader — an
     * Angular service — and has already awaited the atlas, so all this file
     * asks for is the handle. Returning null is normal and means "draw it
     * still": the sheet has not landed yet, or there is no art at all.
     */
    animatedProp?: (def: FurnitureDef) => AnimatedPropHandle | null;
    /** Hold every animation on frame 0 (the app reduced-motion opt-out). */
    reducedMotion?: boolean;
}

/** Room origin in world pixels (top-left of cell 0,0). */
export interface RoomOrigin {
    x: number;
    y: number;
}

/** Where a room's cell sits in world pixels. */
export function cellToWorld(origin: RoomOrigin, x: number, y: number): RoomOrigin {
    return { x: origin.x + x * CELL_PX, y: origin.y + y * CELL_PX };
}

/** The inverse — used by touch tap-to-move. */
export function worldToCell(origin: RoomOrigin, worldX: number, worldY: number): RoomOrigin {
    return {
        x: Math.floor((worldX - origin.x) / CELL_PX),
        y: Math.floor((worldY - origin.y) / CELL_PX),
    };
}

export interface InteriorSet {
    /** Re-render after an editor commit (cheap: a room is ≤ 96 cells). */
    refresh(room: RoomLayout): void;
    destroy(): void;
}

/**
 * Build the room. Everything is created into one list and destroyed
 * together — no Phaser group ceremony, and no chance of a stray rectangle
 * outliving the interior the way an un-tracked `add.rectangle` would.
 */
export function buildInteriorSet(options: InteriorSetOptions): InteriorSet {
    const { scene } = options;
    let objects: Phaser.GameObjects.GameObject[] = [];
    let room = options.room;

    const clear = () => {
        for (const object of objects) object.destroy();
        objects = [];
    };

    const origin: RoomOrigin = { x: options.originX, y: options.originY };

    const skinFrame = (
        swatch: { tileset: string; variant: string } | undefined,
        section: 'wall' | 'floor',
    ): { key: string; frame: string } | null => {
        if (!swatch) return null;
        const key = `${swatch.tileset}-atlas`;
        if (!scene.textures.exists(key)) return null;
        // Index 0 is every atlas's "solid middle" tile — the one a flat
        // wall or floor fill wants. The autotiled edges are doc 22 §3.3's
        // Final; this is the interim skin, and it is still 104 themes.
        const frame = `tileset_${swatch.variant}_${section}_0`;
        return scene.textures.get(key).has(frame) ? { key, frame } : null;
    };

    const draw = () => {
        const width = room.w * CELL_PX;
        const height = room.h * CELL_PX;
        const centreX = options.originX + width / 2;
        const centreY = options.originY + height / 2;

        // The void beyond the walls, so the exterior never shows through
        objects.push(
            scene.add
                .rectangle(centreX, centreY, width + 64, height + 64, 0x0a0c14)
                .setDepth(INTERIOR_DEPTH),
        );

        // Floor and back wall, skinned from the chosen swatches when their
        // atlas is loaded and flat-coloured when it is not.
        const floorSkin = skinFrame(room.floor, 'floor');
        const wallSkin = skinFrame(room.wallpaper, 'wall');
        for (let y = 0; y < room.h; y++) {
            for (let x = 0; x < room.w; x++) {
                const world = cellToWorld(origin, x, y);
                const isWall = y === 0;
                const skin = isWall ? wallSkin : floorSkin;
                if (skin) {
                    objects.push(
                        scene.add
                            .image(world.x, world.y, skin.key, skin.frame)
                            .setOrigin(0)
                            .setDisplaySize(CELL_PX, CELL_PX)
                            .setDepth(isWall ? DEPTH.wallSkin : DEPTH.floorSkin),
                    );
                } else {
                    objects.push(
                        scene.add
                            .rectangle(
                                world.x,
                                world.y,
                                CELL_PX,
                                CELL_PX,
                                isWall ? 0x6b5a48 : 0xd9b06a,
                            )
                            .setOrigin(0)
                            .setDepth(isWall ? DEPTH.wallSkin : DEPTH.floorSkin),
                    );
                }
            }
        }

        // The doorway, drawn where the rules say it is (never stored, so the
        // picture and the validator can never disagree)
        const door = roomDoor(room);
        const doorWorld = cellToWorld(origin, door.x, door.y);
        objects.push(
            scene.add
                .rectangle(doorWorld.x, doorWorld.y, CELL_PX, CELL_PX, 0x3a2c20)
                .setOrigin(0)
                .setDepth(DEPTH.floorSkin + 0.5),
        );

        for (const item of room.placed) drawPiece(item);
    };

    const drawPiece = (item: PlacedItem) => {
        const def = getFurnitureDef(item.furnitureId);
        if (!def) return;
        const size = rotatedFootprint(def, item.rot);
        const world = cellToWorld(origin, item.x, item.y);
        const w = size.w * CELL_PX;
        const h = size.h * CELL_PX;
        const depth = LAYER_DEPTH[def.layer] ?? DEPTH.object;

        // An animated strip (doc 30 §3.2): the same picture as a still prop,
        // except every instance is a few frames out of step with its
        // neighbours, so a bed of flowers sways like a bed of flowers and
        // not like one flower drawn six times. The phase is the piece's
        // CELL, not a random draw — a room has to redraw the same way after
        // every editor commit, and a visitor has to see the bed the owner
        // sees.
        const animated = def.animated ? options.animatedProp?.(def) : null;
        if (animated) {
            const sprite = scene.add
                .sprite(world.x + w / 2, world.y + h / 2, animated.texture, animated.stillFrame)
                .setDisplaySize(w, h)
                .setDepth(depth);
            playAnimatedProp(sprite, animated, {
                phase: item.x * 3 + item.y * 5,
                reducedMotion: options.reducedMotion,
            });
            objects.push(sprite);
            return;
        }

        if (def.baseTexture && !def.animated && scene.textures.exists(propKey(def))) {
            const sprite = scene.add
                .image(world.x + w / 2, world.y + h / 2, propKey(def))
                .setDisplaySize(w, h)
                .setDepth(depth);
            // 2- and 4-rotation props reuse the same art mirrored; a real
            // directional sheet replaces this when the art lands.
            if (item.rot === 1 || item.rot === 2) sprite.setFlipX(true);
            objects.push(sprite);
            return;
        }

        // PLACEHOLDER (doc 22 §8): a coloured footprint with the piece's
        // NAME on it — the label is what keeps a room of primitives legible,
        // so it is not hidden behind ?debug the way the dev markers are.
        objects.push(
            scene.add
                .rectangle(world.x + w / 2, world.y + h / 2, w - 2, h - 2, def.tint)
                .setDepth(depth)
                .setStrokeStyle(1, 0x1d1f3e),
        );
        objects.push(
            options
                .text(world.x + w / 2, world.y + h / 2, options.nameOf(def), 5, {
                    color: '#10121c',
                    stroke: '#00000000',
                    strokeThickness: 0,
                })
                .setOrigin(0.5)
                .setDepth(depth + 0.5),
        );
        if (options.debug) {
            objects.push(
                options
                    .text(world.x + w / 2, world.y - 2, 'PLACEHOLDER', 4, { color: '#8892a8' })
                    .setOrigin(0.5, 1)
                    .setDepth(DEPTH.label),
            );
        }
    };

    draw();

    return {
        refresh(next: RoomLayout) {
            room = next;
            clear();
            draw();
        },
        destroy: clear,
    };
}

/** Texture key a prop's `objects/<Name>` art is preloaded under. */
export function propKey(def: FurnitureDef): string {
    return `furniture-${def.id}`;
}

/** Depth bands, exported so the scene's cursor and residents agree. */
export const INTERIOR_DEPTHS = DEPTH;
