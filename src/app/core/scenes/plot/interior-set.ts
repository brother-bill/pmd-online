import { getFurnitureDef, rotatedFootprint } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { RoomEffects } from '../../../shared/config/room-effects.config';
import { atlasSwatch, isSheetSwatch } from '../../../shared/config/swatch-registry';
import type { SheetSwatchRef, SwatchRef } from '../../../shared/config/swatch-registry';
import {
    cellPhase,
    playAnimatedProp,
    type AnimatedPropHandle,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import {
    CELL_PX,
    cellToWorld,
    propDepth,
    worldToCell,
    type RoomOrigin,
} from '../../../shared/lib/home/furniture-draw';
import { roomDoor, surfaceHostAt } from '../../../shared/lib/home/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import { resolveRoomEffects } from '../../../shared/lib/home/room-effects';
import { drawPlacedItem, type ShadowArt } from './placed-props';

/**
 * The house interior, drawn (design doc 22 §3.3, T2b).
 *
 * This is the INTERIM set that T2a lifted out of the guild-induction
 * cutscene, now parameterised by room size and re-skinned from the saved
 * wallpaper/floor swatches. When a `{tileset, variant}` is chosen, the room's
 * walls and floor draw from that dungeon atlas's real
 * `tileset_<variant>_<section>_<index>` frames; if the atlas is not in the
 * texture registry, the same room draws in its absence as flat colour. Both
 * paths are correct — one is prettier.
 *
 * FETCHING that atlas is the scene's job, not this file's: `plot.scene.ts`
 * `loadSwatchAtlases()` pulls the ≤ 2 a room names before the set is built
 * and redraws when one lands, the same lifecycle `loadSwatchSheets()` has for
 * the animated half. This file only ever asks whether the art is there.
 *
 * The final form (a Tiled room template re-skinned through the 47-rule
 * autotiler) is doc 22 §3.3's "Final"; it changes THIS FILE only, because
 * the scene, the editor, the rules and the save all speak in cells.
 */

/** World pixels per placement cell — the game's native tile. */
export { CELL_PX };

/** Depth origin in the dedicated room scene. */
export const INTERIOR_DEPTH = 0;

/**
 * Depth bands inside the room, so a walker passes behind tall objects.
 *
 * Each band is refined by the row a piece STANDS on (`propDepth`, doc 31
 * §2.3) — a hundredth per cell, which never reaches the next band.
 *
 * Two orderings here are load-bearing and were chosen when feet-anchoring
 * landed (D2), because a squashed sprite could not expose either:
 *
 *  - **`wall` is BELOW `object`.** Wall art hangs on the back wall; a
 *    bookshelf standing in front of it now overhangs upward across that wall,
 *    and the shelf has to win. (Before D2 nothing overhung anything, so a
 *    band above worked by never being tested.)
 *  - **residents share the `object` band** (`residentDepth`), sorted by their
 *    own row. That is the whole point of doc 31 §2.3's "depth by the
 *    footprint's bottom cell so a tall bookshelf sorts with the residents
 *    walking past it": a band of its own would make a resident either always
 *    in front of the shelf or always behind it, and both are wrong half the
 *    time.
 */
const DEPTH = {
    floorSkin: INTERIOR_DEPTH + 1,
    wallSkin: INTERIOR_DEPTH + 2,
    floorLayer: INTERIOR_DEPTH + 3,
    rug: INTERIOR_DEPTH + 4,
    wall: INTERIOR_DEPTH + 5,
    object: INTERIOR_DEPTH + 6,
    /** Shares the object band; `residentDepth()` is how the scene reads it. */
    resident: INTERIOR_DEPTH + 6,
    surface: INTERIOR_DEPTH + 7,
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

/**
 * Where a resident standing on `row` draws.
 *
 * Half a row step above the furniture on the same row, so somebody standing
 * beside a chair is in FRONT of it rather than tied with it — a tie is
 * resolved by creation order, which changes every time the room is redrawn.
 */
export function residentDepth(row: number): number {
    return propDepth(DEPTH.resident, row) + ROW_TIE_BREAK;
}

const ROW_TIE_BREAK = 0.005;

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
    /**
     * Animated wallpapers and floors (doc 31 §2.2, D3) — the same bargain as
     * `animatedProp`, for the SURFACE rather than the props on it: the scene
     * owns the loader and has already awaited the atlas, and returning null
     * means "the strip is not in yet", which falls back to the swatch's still
     * twin and then to flat colour.
     */
    swatchSkin?: (ref: SheetSwatchRef) => AnimatedPropHandle | null;
    /**
     * Texture key a dungeon atlas is registered under — the STILL half of a
     * swatch, and the same bargain again: the scene owns `DungeonLoaderService`,
     * so the scene owns how that loader names its keys.
     *
     * Required, not optional, and that is the fix: this file used to spell the
     * format itself as `<tileset>-atlas`, which is a key nothing in the app has
     * ever registered (the loader's is `dungeon:atlas:<tileset>`). Every atlas
     * swatch — 2 per dungeon across 104 dungeons, i.e. nearly the whole
     * catalogue — therefore fell straight through to the flat tan rectangle
     * below, for every player, always. A key format that lives in one place
     * cannot drift again; an optional parameter with a default here could.
     */
    atlasKey: (tileset: string) => string;
    /** Hold every animation on frame 0 (the app reduced-motion opt-out). */
    reducedMotion?: boolean;
    /** Drop-shadow art if the operator has uploaded it (doc 31 §2.3, D2). */
    shadow?: ShadowArt | null;
    /**
     * The garden's day key and the glint art (doc 31 §2.1, D4). Read through
     * a callback at every draw — the day pointer moves under a room that is
     * already on screen, and a captured value would leave yesterday's glints
     * lit. A bed on a windowsill is a flower like any other.
     */
    gardenDay?: () => string | undefined;
    glintArt?: () => { texture: string; frame: string } | null;
}

/**
 * Geometry moved to `shared/lib/home/furniture-draw.ts` when D2 gave art a
 * size of its own; re-exported here because half the app imports the pair
 * from this file and a scene file is the wrong place for a pure function.
 */
export { cellToWorld, worldToCell };
export type { RoomOrigin };

export interface InteriorSet {
    /** Re-render after an editor commit (cheap: a room is ≤ 96 cells). */
    refresh(room: RoomLayout): void;
    /**
     * What this room DOES, resolved from the wallpaper, the floor and the
     * rugs currently in it (doc 31 §2.2: "resolved by `interior-set.ts` from
     * the room's current wall + floor + rugs").
     *
     * Re-resolved on every `refresh`, so the scene reads the room it is
     * looking at rather than the one it opened. The maths is
     * `shared/lib/home/room-effects.ts` — pure, so a visitor computing the
     * same thing from a snapshot needs no scene at all.
     */
    effects(): RoomEffects;
    destroy(): void;
}

/** A cell's surface art: an atlas tile, or a frame of an animated strip. */
type Skin =
    | { kind: 'atlas'; key: string; frame: string }
    | { kind: 'sheet'; handle: AnimatedPropHandle };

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

    /**
     * How one section's cells are drawn, in preference order (doc 31 §2.2).
     *
     *  1. the ANIMATED strip, when the swatch names one and its atlas is in;
     *  2. the swatch's still twin out of a dungeon atlas — which for a sheet
     *     swatch is the fallback that makes the pipeline's upload a no-deploy
     *     change (see `swatch-registry.ts`), and for an atlas swatch is the
     *     whole thing;
     *  3. null, and the caller paints flat colour.
     *
     * All three are correct; the first is prettiest.
     */
    const skinFor = (swatch: SwatchRef | undefined, section: 'wall' | 'floor'): Skin | null => {
        if (!swatch) return null;
        if (isSheetSwatch(swatch)) {
            const handle = options.swatchSkin?.(swatch);
            if (handle) return { kind: 'sheet', handle };
        }
        const atlas = atlasSwatch(swatch);
        if (!atlas) return null;
        const key = options.atlasKey(atlas.tileset);
        if (!scene.textures.exists(key)) return null;
        // Index 0 is every atlas's "solid middle" tile — the one a flat
        // wall or floor fill wants. The autotiled edges are doc 22 §3.3's
        // Final; this is the interim skin, and it is still 104 themes.
        const frame = `tileset_${atlas.variant}_${section}_0`;
        return scene.textures.get(key).has(frame) ? { kind: 'atlas', key, frame } : null;
    };

    /**
     * One cell of wall or floor. A sheet skin is a SPRITE per cell, phased by
     * `cellPhase` — never a random offset: the room is redrawn from scratch
     * on every editor commit, and a visitor draws the same wall from the
     * snapshot's cells.
     */
    const drawCell = (skin: Skin | null, x: number, y: number, isWall: boolean): void => {
        const world = cellToWorld(origin, x, y);
        const depth = isWall ? DEPTH.wallSkin : DEPTH.floorSkin;
        if (skin?.kind === 'sheet') {
            const sprite = scene.add
                .sprite(world.x, world.y, skin.handle.texture, skin.handle.stillFrame)
                .setOrigin(0)
                .setDisplaySize(CELL_PX, CELL_PX)
                .setDepth(depth);
            playAnimatedProp(sprite, skin.handle, {
                phase: cellPhase(x, y),
                reducedMotion: options.reducedMotion,
            });
            objects.push(sprite);
            return;
        }
        if (skin) {
            objects.push(
                scene.add
                    .image(world.x, world.y, skin.key, skin.frame)
                    .setOrigin(0)
                    .setDisplaySize(CELL_PX, CELL_PX)
                    .setDepth(depth),
            );
            return;
        }
        objects.push(
            scene.add
                .rectangle(world.x, world.y, CELL_PX, CELL_PX, isWall ? 0x6b5a48 : 0xd9b06a)
                .setOrigin(0)
                .setDepth(depth),
        );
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
        // art is loaded and flat-coloured when it is not. Resolved ONCE per
        // draw, not per cell: a 12×8 room is 96 cells and the answer is the
        // same for every one of them.
        const floorSkin = skinFor(room.floor, 'floor');
        const wallSkin = skinFor(room.wallpaper, 'wall');
        for (let y = 0; y < room.h; y++) {
            for (let x = 0; x < room.w; x++) {
                const isWall = y === 0;
                drawCell(isWall ? wallSkin : floorSkin, x, y, isWall);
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

    /**
     * Depth for one piece: its layer's band, refined by the row it stands on.
     *
     * A SURFACE item is the exception and takes its host's row rather than
     * its own. A vase on the back half of a table stands on a row ABOVE the
     * table's bottom row, and sorting it by that row would tuck it behind the
     * table it is standing on — the one place where "the row you stand on" is
     * not the row you are seen from.
     */
    const depthFor = (def: FurnitureDef, item: PlacedItem, bottomRow: number): number => {
        if (def.layer === 'surface') {
            const host = surfaceHostAt(room, { x: item.x, y: item.y });
            const hostDef = host ? getFurnitureDef(host.furnitureId) : undefined;
            if (host && hostDef) {
                const hostRow = host.y + rotatedFootprint(hostDef, host.rot).h - 1;
                return propDepth(DEPTH.surface, hostRow);
            }
        }
        return propDepth(LAYER_DEPTH[def.layer] ?? DEPTH.object, bottomRow);
    };

    const drawPiece = (item: PlacedItem) => {
        objects.push(
            ...drawPlacedItem(item, {
                scene,
                origin,
                depthFor,
                animatedProp: options.animatedProp,
                reducedMotion: options.reducedMotion,
                shadow: options.shadow,
                debug: options.debug,
                text: options.text,
                nameOf: options.nameOf,
                propKey,
                labelDepth: DEPTH.label,
                gardenDay: options.gardenDay?.(),
                glintArt: options.glintArt?.(),
            }),
        );
    };

    draw();

    return {
        refresh(next: RoomLayout) {
            room = next;
            clear();
            draw();
        },
        effects: () => resolveRoomEffects(room),
        destroy: clear,
    };
}

/** Texture key a prop's `objects/<Name>` art is preloaded under. */
export function propKey(def: FurnitureDef): string {
    return `furniture-${def.id}`;
}

/** Depth bands, exported so the scene's cursor and residents agree. */
export const INTERIOR_DEPTHS = DEPTH;
