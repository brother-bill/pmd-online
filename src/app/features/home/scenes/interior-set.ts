import type { GroundSurfaceTile } from '../../../core/scenes/district-kit/district-ground-surfaces';
import { GROUND_TIMBER_TEXTURE, groundTimberReady } from '../../../core/scenes/district-kit/district-ground-surfaces-renderer';
import type { LightingRegistration } from '../../../shared/lib/lighting/lighting.types';
import { boxViewKey } from '../../../shared/lib/home-draw/box-views';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { homeStyleTrim, roomSurfaces } from '../../../shared/config/home/home-style.config';
import type { HomeStyleDef } from '../../../shared/config/home/home-style.config';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { houseDoorX } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { RoomEffects } from '../../../shared/config/room-effects.config';
import { atlasSwatch, isSheetSwatch } from '../../../shared/config/swatch-registry';
import type { SheetSwatchRef, SwatchRef } from '../../../shared/config/swatch-registry';
import { solidMiddleTileIndex } from '../../dungeon/lib/dungeon-renderer/dungeon-tile-selector';
import {
    cellPhase,
    playAnimatedProp,
    type AnimatedPropHandle,
} from '../../dungeon/lib/sheets/animated-prop';
import {
    CELL_PX,
    WALL_FACE_PX,
    cellToWorld,
    drawsRotatedTexture,
    turnedFrame,
    propDepth,
    quarterTurnBox,
    worldToCell,
    type RoomOrigin,
} from '../../../shared/lib/home-draw/furniture-draw';
import { roomDoor, surfaceHostAt } from '../../../shared/lib/home-layout/placement';
import type { Cell, PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { resolveRoomEffects } from '../lib/room-effects';
import {
    isOutdoorRoom,
    yardMarginBands,
    yardPaneRect,
    type YardGroundCut,
} from '../../../shared/lib/home-draw/yard-ground';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { registerDistrictArt } from '../../../core/scenes/district-kit/district-lighting';
import type { HouseVisualMounts } from './house-visual-controller';
import { drawPlacedItem, type ShadowArt, type SparkleArt } from './placed-props';
import type { FlowerStripSway } from './flower-strip-sway';
import { plotStructureTarget } from './plot-lighting';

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
 * A room with no swatch of its own is not flat colour any more (ticket
 * #1583): it draws its STRUCTURE's default wall and floor
 * (`home-style.config.ts`) through exactly the same three-step preference,
 * so flat colour is now only what a room looks like while its art is still
 * on the wire.
 *
 * The back wall is a two-cell FACE (`WALL_FACE_PX`): row 0, which the rules
 * own, plus the row above it, which is only picture. A style wall sheet is
 * one 16×32 column of it; anything else stacks its 16px tile twice. Thin
 * side-wall strips, a front lip with a gap at the door, a contact shadow at
 * the wall's foot and a lit threshold make the box read as a room; the
 * scene adds the style's ambient tint (`applyRoomLight`).
 *
 * THE YARD IS NOT A ROOM (owner playtest 2026-10-07). The editor's yard
 * pane comes through here too, and it used to get all of the above — the
 * structure's floor, the wall face, the trim — so it looked like the cabin.
 * It is outdoors: it draws the camp's own ground under the grid
 * (`yardGround`), more of the camp dimmed round it where a room has its wall
 * and void, the structure standing on its door, and its pieces. No swatch,
 * no wall, no trim; the scene lights it with the town's day/night instead of
 * a style's ambient.
 *
 * The final form (a Tiled room template re-skinned through the 47-rule
 * autotiler) is doc 22 §3.3's "Final"; it changes THIS FILE only, because
 * the scene, the editor, the rules and the save all speak in cells.
 */

/** World pixels per placement cell — the game's native tile. */
export { CELL_PX };

/** Depth origin in the dedicated room scene. */
export const INTERIOR_DEPTH = 0;

/** The atlas tile a skinned wall or floor cell draws (`skinFor`). */
const SOLID_MIDDLE = solidMiddleTileIndex();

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
    /** The lit door cell: over the floor's tile, under everything on it. */
    threshold: INTERIOR_DEPTH + 1.5,
    wallSkin: INTERIOR_DEPTH + 2,
    floorLayer: INTERIOR_DEPTH + 3,
    rug: INTERIOR_DEPTH + 4,
    /** The wall's contact shadow — light falls on a rug as well. */
    shadow: INTERIOR_DEPTH + 4.4,
    /** Side-wall strips and the front lip, under the residents' feet. */
    trim: INTERIOR_DEPTH + 4.5,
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
    /**
     * The structure's interior skin (ticket #1583): the wall and floor drawn
     * wherever the room has no swatch, and the colour of its trim. Required,
     * so no caller can forget it and quietly bring the flat brown box back.
     */
    style: HomeStyleDef;
    /**
     * Room origin in world pixels (top-left of cell 0,0). The wall face
     * reaches `WALL_FACE_PX - CELL_PX` above it, so the caller leaves that
     * much room (`ROOM_ORIGIN`).
     */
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
     * The garden's day key and the watered bed's sparkle art (doc 31 §2.1, D4; owner #4607). Read through
     * a callback at every draw — the day pointer moves under a room that is
     * already on screen, and a captured value would leave yesterday's beds
     * watered. A bed on a windowsill is a flower like any other.
     */
    gardenDay?: () => string | undefined;
    sparkleArt?: () => SparkleArt | null;
    /** The scene's flower sway driver (`flower-strip-sway.ts`); absent, beds stand still. */
    flowerSway?: FlowerStripSway;
    /**
     * What the YARD stands on (owner playtest 2026-10-07), read at every draw
     * of the yard and never of a room. Optional only for the rooms: a yard
     * drawn without it is generic grass, never the interior.
     */
    yardGround?: () => YardGroundArt;
    /**
     * The scene's house controller (`house-visual-controller.ts`): an
     * authored facade in the yard pane is attached to it, so its door row and
     * night flicker are the same clock the outdoor structure runs on.
     * Without it the facade holds its first cell.
     */
    houseVisuals?: HouseVisualMounts;
    /**
     * The wall cell the back room's door stands on (`backRoomDoor`, owner
     * playtest 2026-11-21), or absent for a room without one. A door in the
     * back wall, in the style's trim like the front doorway's lip.
     */
    backDoor?: Cell | null;
}

/**
 * The yard pane's art, resolved by the scene (it owns the loaders and knows
 * the camp): a cut of the camp's painting, and the structure standing on its
 * door. Either may be null — the painting is not in, the grid is off its
 * edge, or the structure has no art yet — and the pane still draws: generic
 * grass (`BALANCE.homeYard.grass`) under it all, and no house.
 */
export interface YardGroundArt {
    supports?: readonly GroundSurfaceTile[];
    ground: { texture: string; cut: YardGroundCut } | null;
    house: {
        def: HouseDef;
        texture: string;
        frame: string;
        /** The door point, feet of the sprite, in the yard's own px (cell (0,0)'s top-left is 0,0). */
        door: { x: number; y: number };
        /**
         * The authored sheets as the scene confirmed them in the texture
         * registry (`confirmHouseVisual`), or null for a held painting.
         * `nightTexture` is the loaded night sheet's key, present only when
         * `visual.night` is.
         */
        visual?: ResolvedHouseVisual | null;
        nightTexture?: string;
    } | null;
}

/** Depth of a structure in the yard pane: y-sorted with the pieces on its door row. */
export function yardPaneHouseDepth(doorRow: number): number {
    return propDepth(DEPTH.object, doorRow);
}

/**
 * Geometry moved to `shared/lib/home-draw/furniture-draw.ts` when D2 gave art a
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
     * `features/home/lib/room-effects.ts` — pure, so a visitor computing the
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
    const supportLighting: LightingRegistration[] = [];
    const houseMounts: (() => void)[] = [];

    const clear = () => {
        for (const release of houseMounts.splice(0)) release();
        for (const light of supportLighting.splice(0)) light.destroy();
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
        // The solid middle tile, the one a flat wall or floor fill wants:
        // index 7 by the 47-rule table, never index 0, which is a mass's
        // top-left corner (#4727 T1's survey). One tile per cell; the
        // autotiled edges are doc 22 §3.3's Final, and this is the interim
        // skin, still 104 themes.
        const frame = `tileset_${atlas.variant}_${section}_${SOLID_MIDDLE}`;
        return scene.textures.get(key).has(frame) ? { kind: 'atlas', key, frame } : null;
    };

    /**
     * One tile of wall or floor, at a world position and size. A sheet skin
     * is a SPRITE per tile, phased by `cellPhase` — never a random offset:
     * the room is redrawn from scratch on every editor commit, and a visitor
     * draws the same wall from the snapshot's cells.
     */
    const drawTile = (
        skin: Skin | null,
        world: { x: number; y: number },
        size: { w: number; h: number },
        cell: { x: number; y: number },
        isWall: boolean,
    ): void => {
        const depth = isWall ? DEPTH.wallSkin : DEPTH.floorSkin;
        if (skin?.kind === 'sheet') {
            const sprite = scene.add
                .sprite(world.x, world.y, skin.handle.texture, skin.handle.stillFrame)
                .setOrigin(0)
                .setDisplaySize(size.w, size.h)
                .setDepth(depth);
            playAnimatedProp(sprite, skin.handle, {
                phase: cellPhase(cell.x, cell.y),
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
                    .setDisplaySize(size.w, size.h)
                    .setDepth(depth),
            );
            return;
        }
        objects.push(
            scene.add
                .rectangle(world.x, world.y, size.w, size.h, isWall ? 0x6b5a48 : 0xd9b06a)
                .setOrigin(0)
                .setDepth(depth),
        );
    };

    /**
     * One column of the back wall's face (`WALL_FACE_PX`, ticket #1583).
     *
     * A style wall sheet IS a column — 24×48 source, drawn at 16×32. The
     * shipped atlases cut that column into two 24×24 row frames (the
     * pipeline's "vertical strip inferred"), so it is drawn row by row, each
     * row frame onto its share of the face; one sprite of frame 0 would be
     * the top half stretched to the whole face, with no wainscot or hem.
     * A player's wallpaper (an atlas tile, or a fill strip) is
     * a 16px cell, so it is stacked to the face's height; flat colour is one
     * rectangle either way. The face ends on row 0's bottom edge, which is
     * the wall line the rules and the hung art both use.
     */
    const drawWallColumn = (skin: Skin | null, x: number, wholeColumn: boolean): void => {
        const wallLine = cellToWorld(origin, x, 1);
        const top = { x: wallLine.x, y: wallLine.y - WALL_FACE_PX };
        if (skin?.kind === 'sheet' && wholeColumn && skin.handle.rowFrames.length > 1) {
            // A still picture: a row's animation would be a DIRECTION, and
            // a face has none.
            const rowH = WALL_FACE_PX / skin.handle.rowFrames.length;
            for (const [row, frame] of skin.handle.rowFrames.entries()) {
                objects.push(
                    scene.add
                        .sprite(top.x, top.y + row * rowH, skin.handle.texture, frame)
                        .setOrigin(0)
                        .setDisplaySize(CELL_PX, rowH)
                        .setDepth(DEPTH.wallSkin),
                );
            }
            return;
        }
        if (!skin || (skin.kind === 'sheet' && wholeColumn)) {
            drawTile(skin, top, { w: CELL_PX, h: WALL_FACE_PX }, { x, y: 0 }, true);
            return;
        }
        for (let row = 0; row < WALL_FACE_PX / CELL_PX; row++) {
            drawTile(
                skin,
                { x: top.x, y: top.y + row * CELL_PX },
                { w: CELL_PX, h: CELL_PX },
                // The phase of the row ABOVE the room is -1's, so the two
                // halves of a column never pulse in lockstep either.
                { x, y: row - (WALL_FACE_PX / CELL_PX - 1) },
                true,
            );
        }
    };

    /**
     * Trim and light (ticket #1583) — the four things that turn a skinned
     * box into a room. Every number is `BALANCE.homeInterior`'s.
     *
     *  - the CONTACT SHADOW the wall casts on floor row 1, two stacked bands
     *    so it darkens toward the wall rather than ending in a hard line;
     *  - the SIDE-WALL strips down both edges of the floor;
     *  - the FRONT LIP along the bottom edge, broken at the door;
     *  - the THRESHOLD, lit from outside: a soft wash over the door cell and
     *    a brighter sill in the lip's gap, where the dark `0x3a2c20` square
     *    used to read as a hole in the floor.
     *
     * Depths: the shadow sits over the floor and the rugs (light falls on a
     * rug too), the trim over that, and all of it under the wall art, the
     * furniture and the residents, which stand in front of the room's edges.
     */
    const drawTrimAndLight = (): void => {
        const tuning = BALANCE.homeInterior;
        const trim = homeStyleTrim(options.style.id);
        const width = room.w * CELL_PX;
        const floorTop = cellToWorld(origin, 0, 1);
        const floorBottom = cellToWorld(origin, 0, room.h).y;

        const shadow = tuning.wallShadow;
        for (const px of [shadow.px, Math.ceil(shadow.px / 2)]) {
            objects.push(
                scene.add
                    .rectangle(floorTop.x, floorTop.y, width, px, 0x000000, shadow.alpha)
                    .setOrigin(0)
                    .setDepth(DEPTH.shadow),
            );
        }

        const floorHeight = floorBottom - floorTop.y;
        for (const x of [floorTop.x, floorTop.x + width - tuning.sidePx]) {
            objects.push(
                scene.add
                    .rectangle(x, floorTop.y, tuning.sidePx, floorHeight, trim)
                    .setOrigin(0)
                    .setDepth(DEPTH.trim),
            );
        }

        // The doorway, drawn where the rules say it is (never stored, so the
        // picture and the validator can never disagree)
        const door = roomDoor(room);
        const doorWorld = cellToWorld(origin, door.x, door.y);
        const lipY = floorBottom - tuning.lipPx;
        const segments = [
            { from: floorTop.x, to: doorWorld.x },
            { from: doorWorld.x + CELL_PX, to: floorTop.x + width },
        ];
        for (const { from, to } of segments) {
            if (to <= from) continue;
            objects.push(
                scene.add
                    .rectangle(from, lipY, to - from, tuning.lipPx, trim)
                    .setOrigin(0)
                    .setDepth(DEPTH.trim),
            );
        }
        objects.push(
            scene.add
                .rectangle(
                    doorWorld.x,
                    doorWorld.y,
                    CELL_PX,
                    CELL_PX,
                    tuning.door.colour,
                    tuning.door.alpha,
                )
                .setOrigin(0)
                .setDepth(DEPTH.threshold),
            scene.add
                .rectangle(
                    doorWorld.x,
                    lipY,
                    CELL_PX,
                    tuning.lipPx,
                    tuning.door.colour,
                    tuning.door.sillAlpha,
                )
                .setOrigin(0)
                .setDepth(DEPTH.threshold),
        );
    };

    /**
     * The yard pane's ground (owner playtest 2026-10-07): generic grass under
     * the whole pane, the camp painting's cut over it, the margin dimmed, and
     * the structure on its door. Every picture here is world art, so it joins
     * the town lighting the scene put up for the yard (`registerDistrictArt`
     * is a no-op in a room, which has none).
     */
    const drawYardGround = (): void => {
        const tuning = BALANCE.homeYard;
        const art = options.yardGround?.() ?? { ground: null, house: null };
        if (art.supports?.length && !groundTimberReady(scene)) throw new Error('Required yard timber is unavailable');
        const pane = yardPaneRect(room);
        objects.push(
            scene.add
                .rectangle(origin.x + pane.x, origin.y + pane.y, pane.w, pane.h, tuning.grass)
                .setOrigin(0)
                .setDepth(INTERIOR_DEPTH),
        );
        const ground = art.ground;
        if (ground && scene.textures.exists(ground.texture)) {
            const { region, at } = ground.cut;
            const texture = scene.textures.get(ground.texture);
            // A named frame on the painting, not a crop: a frame is what the
            // lighting's dusk copy carries over, so the cut darkens at night
            // like the camp it was cut from.
            const frame = `yard-ground:${region.x},${region.y},${region.w},${region.h}`;
            if (!texture.has(frame)) texture.add(frame, 0, region.x, region.y, region.w, region.h);
            const image = scene.add
                .image(origin.x + at.x, origin.y + at.y, ground.texture, frame)
                .setOrigin(0)
                .setDepth(DEPTH.floorSkin);
            objects.push(image);
            registerDistrictArt(scene, { sprite: image, kind: 'surface' });
        }
        if (art.supports?.length && groundTimberReady(scene)) {
            const texture = scene.textures.get(GROUND_TIMBER_TEXTURE);
            for (const tile of art.supports) {
                const { x, y, w, h } = tile.source;
                const frame = `ground:${x},${y},${w},${h}`;
                if (!texture.has(frame)) texture.add(frame, 0, x, y, w, h);
                const image = scene.add.image(origin.x + tile.at.x, origin.y + tile.at.y, GROUND_TIMBER_TEXTURE, frame)
                    .setOrigin(0).setDepth((DEPTH.floorSkin + DEPTH.threshold) / 2);
                objects.push(image);
                const light = registerDistrictArt(scene, { sprite: image, kind: 'surface' });
                if (light) supportLighting.push(light);
            }
        }
        for (const band of yardMarginBands(room)) {
            objects.push(
                scene.add
                    .rectangle(origin.x + band.x, origin.y + band.y, band.w, band.h, tuning.veil.colour, tuning.veil.alpha)
                    .setOrigin(0)
                    .setDepth(DEPTH.trim),
            );
        }
        const house = art.house;
        if (house && scene.textures.exists(house.texture)) {
            const sprite = scene.add
                .sprite(origin.x + house.door.x, origin.y + house.door.y, house.texture, house.frame)
                .setOrigin(houseDoorX(house.def) / house.def.art.w, 1)
                .setDisplaySize(house.def.art.w, house.def.art.h)
                .setDepth(yardPaneHouseDepth(Math.floor(house.door.y / CELL_PX)));
            objects.push(sprite);
            // Attached BEFORE it is lit: the lighting pairs the authored frame on
            // screen with its night twin at registration.
            if (house.visual && options.houseVisuals) houseMounts.push(options.houseVisuals.attach(sprite, house.visual));
            registerDistrictArt(scene, plotStructureTarget(house.def, sprite,
                house.visual?.night && house.nightTexture ? { visual: house.visual, texture: house.nightTexture } : undefined));
        }
    };

    const draw = () => {
        if (isOutdoorRoom(room)) {
            drawYardGround();
            for (const item of room.placed) drawPiece(item);
            return;
        }
        const width = room.w * CELL_PX;
        // The face reaches above row 0; the void has to cover it too.
        const faceAbove = WALL_FACE_PX - CELL_PX;
        const height = room.h * CELL_PX + faceAbove;
        const centreX = options.originX + width / 2;
        const centreY = options.originY - faceAbove + height / 2;

        // The void beyond the walls, so the exterior never shows through
        objects.push(
            scene.add
                .rectangle(centreX, centreY, width + 64, height + 64, 0x0a0c14)
                .setDepth(INTERIOR_DEPTH),
        );

        // Floor and back wall, skinned from the room's swatches — or, where
        // it has none, its structure's (`roomSurfaces`) — when their art is
        // loaded, and flat-coloured when it is not. Resolved ONCE per draw,
        // not per cell: a 12×8 room is 96 cells and the answer is the same
        // for every one of them.
        // Never null here: the yard took the branch above.
        const surfaces = roomSurfaces(room, options.style)!;
        const floorSkin = skinFor(surfaces.floor, 'floor');
        const wallSkin = skinFor(surfaces.wall, 'wall');
        for (let x = 0; x < room.w; x++) drawWallColumn(wallSkin, x, surfaces.wallIsFace);
        for (let y = 1; y < room.h; y++) {
            for (let x = 0; x < room.w; x++) {
                drawTile(
                    floorSkin,
                    cellToWorld(origin, x, y),
                    { w: CELL_PX, h: CELL_PX },
                    { x, y },
                    false,
                );
            }
        }

        drawTrimAndLight();
        drawBackDoor();

        for (const item of room.placed) drawPiece(item);
    };

    /**
     * The back room's door, on its column of the wall face (owner playtest
     * 2026-11-21): the frame and lintel in the style's trim, the leaf and
     * its two panels inside, a knob on the leaf's right, and the front
     * door's warm wash over the step in front of it, where walking up goes
     * through. All of it hangs on the wall band, under the furniture.
     */
    const drawBackDoor = (): void => {
        const cell = options.backDoor;
        if (!cell || cell.x < 0 || cell.x >= room.w) return;
        const tuning = BALANCE.homeInterior;
        const door = tuning.backDoor;
        const trim = homeStyleTrim(options.style.id);
        const wallLine = cellToWorld(origin, cell.x, 1);
        const left = wallLine.x + (CELL_PX - door.frame) / 2;
        const top = wallLine.y - door.h;
        const rect = (x: number, y: number, w: number, h: number, colour: number, alpha = 1, depth: number = DEPTH.wall) =>
            objects.push(scene.add.rectangle(x, y, w, h, colour, alpha).setOrigin(0).setDepth(depth));
        rect(left - 1, top - door.lintel, door.frame + 2, door.lintel, trim);
        rect(left, top, door.frame, door.h, trim);
        const leafX = left + door.inset;
        const leafW = door.frame - door.inset * 2;
        const leafH = door.h - door.inset;
        rect(leafX, top + door.inset, leafW, leafH, door.leaf, 1, DEPTH.wall + 0.01);
        const panelW = leafW - 4;
        const panelH = Math.floor((leafH - 6) / 2);
        for (const y of [top + door.inset + 2, top + door.inset + 4 + panelH]) {
            rect(leafX + 2, y, panelW, panelH, door.panel, 1, DEPTH.wall + 0.02);
        }
        rect(leafX + leafW - 3, top + door.inset + Math.floor(leafH / 2), 2, 2, door.knob, 1, DEPTH.wall + 0.03);
        rect(wallLine.x, wallLine.y, CELL_PX, CELL_PX, tuning.door.colour, door.stepAlpha, DEPTH.threshold);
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
    const depthFor = (_def: FurnitureDef, item: PlacedItem, bottomRow: number): number => {
        // The placement's layer, never the row's: a piece on a host's top sorts as a surface piece.
        if (item.layer === 'surface') {
            const host = surfaceHostAt(room, { x: Math.floor(item.x), y: Math.floor(item.y) });
            const hostDef = host ? getFurnitureDef(host.furnitureId) : undefined;
            if (host && hostDef) {
                // The row the host is drawn standing on (`propDrawBox`).
                const drawn = quarterTurnBox(hostDef, host);
                const hostRow = drawn.y + drawn.h - 1;
                return propDepth(DEPTH.surface, hostRow);
            }
        }
        return propDepth(LAYER_DEPTH[item.layer] ?? DEPTH.object, bottomRow);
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
                sparkleArt: options.sparkleArt?.(),
                flowerSway: options.flowerSway,
            }),
        );
    };

    const drawOwned = () => {
        try { draw(); } catch (error) { clear(); throw error; }
    };
    drawOwned();

    return {
        refresh(next: RoomLayout) {
            room = next;
            clear();
            drawOwned();
        },
        effects: () => resolveRoomEffects(room),
        destroy: clear,
    };
}

/**
 * Texture key a prop's `objects/<Name>` art is preloaded under. A turned
 * piece with its own `rotatedTexture` has a second key (doc 56 §1.1).
 */
export function propKey(def: FurnitureDef, rot = 0): string {
    if (turnedFrame(def, rot)) return `furniture-${def.id}-turnaround`;
    if (def.boxTop !== undefined && rot > 0) return boxViewKey(def.id, rot);
    return drawsRotatedTexture(def, rot) ? `furniture-${def.id}-rot` : `furniture-${def.id}`;
}

/** Depth bands, exported so the scene's cursor and residents agree. */
export const INTERIOR_DEPTHS = DEPTH;
