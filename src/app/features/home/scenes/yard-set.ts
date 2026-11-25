import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { AnimatedPropHandle } from '../../dungeon/lib/sheets/animated-prop';
import { AMBIENT_DEPTH } from '../../../core/scenes/hub-props/hub-ambient-props';
import {
    CELL_PX,
    propDepth,
    quarterTurnBox,
    type RoomOrigin,
} from '../../../shared/lib/home-draw/furniture-draw';
import { surfaceHostAt } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { drawPlacedItem, type ShadowArt, type SparkleArt } from './placed-props';
import type { FlowerStripSway } from './flower-strip-sway';

/**
 * The yard, drawn on the outdoor map (design doc 31 §2.3, ticket D2).
 *
 * Doc 31 §1's last rendering gap: "the yard's placed furniture is not drawn
 * on the outdoor map; only interiors render `placed[]`". Everything needed to
 * close it already existed — the editor has always let you decorate the yard,
 * the yard has always been saved, and it has always ridden the snapshot to
 * visitors (`boundHomeSnapshot` even drops it first). It was simply never
 * drawn, so a player could spend an evening arranging a yard and then walk
 * out of the house into an empty one.
 *
 * WHAT IS DIFFERENT FROM THE INTERIOR. The yard has no room to build: no
 * void, no wall row, no floor skin, no doorway — the plot's own tilemap is
 * the ground, and the fence around it was drawn by `createProps` before any
 * of this existed. So this is the interior set with everything except the
 * pieces removed, which is exactly `drawPlacedItem` called in a loop.
 *
 * DEPTH is the hub's ambient-prop band (doc 31 §2.3: "with the hub's ambient
 * prop depth rules"), refined per row so a yard sorts front-to-back with
 * itself and with whoever is walking through it (`yardWalkerDepth`).
 */

export interface YardSetOptions {
    scene: Phaser.Scene;
    room: RoomLayout;
    /** Yard origin in world pixels (top-left of cell 0,0) on the plot map. */
    originX: number;
    originY: number;
    /** Show the PLACEHOLDER labels (?debug only, fleet acceptance rule). */
    debug: boolean;
    text: (
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides?: Phaser.Types.GameObjects.Text.TextStyle,
    ) => Phaser.GameObjects.Text;
    nameOf: (def: FurnitureDef) => string;
    propKey: (def: FurnitureDef, rot?: number) => string;
    animatedProp?: (def: FurnitureDef) => AnimatedPropHandle | null;
    reducedMotion?: boolean;
    shadow?: ShadowArt | null;
    /**
     * The garden's day key and the watered bed's sparkle art (doc 31 §2.1, D4; owner #4607) — read at
     * every draw through a callback rather than captured once, because the
     * day pointer moves under a yard that is already on screen (the roll runs
     * when the scene comes up, and again when the player sleeps) and a
     * captured value would leave yesterday's beds watered.
     */
    gardenDay?: () => string | undefined;
    sparkleArt?: () => SparkleArt | null;
    /** The scene's flower sway driver (`flower-strip-sway.ts`); absent, beds stand still. */
    flowerSway?: FlowerStripSway;
}

export interface YardSet {
    /** Re-render after an editor commit, or after the visited home changes. */
    refresh(room: RoomLayout): void;
    /** How many pieces are on screen — the scene y-sorts only when >0. */
    count(): number;
    destroy(): void;
}

/** Label depth on the plot: above the props, under the interact prompt. */
const YARD_LABEL_DEPTH = AMBIENT_DEPTH + 10;

/**
 * The band a piece you WALK ON draws in — flowers, rugs, floor decals.
 *
 * The interior has had this since D2: `interior-set.ts` stacks `floor` and
 * `rug` under the `object` band the residents share, so nobody is ever drawn
 * behind the rug they are standing on. The yard flattened every layer into
 * one band and sorted the lot by row, which is right for a hedge and wrong
 * for a flowerbed: a 2x2 flower's feet are on its BOTTOM row, so a walker
 * standing anywhere in its top row sorted behind it and the owner "appears
 * underneath flowers" (playtest 2026-09-15).
 *
 * A whole band below rather than a tie-break, because this is not a close
 * call to settle: `walkable` says the piece is ground, and ground is never in
 * front of what stands on it, at any row. One below AMBIENT_DEPTH is free —
 * the plot's own fence and set dressing sit at 8, the station labels at 50 —
 * and a room's worth of rows moves a piece by at most 0.12 (`ROW_DEPTH_STEP`),
 * so the two bands cannot meet.
 */
const YARD_GROUND_DEPTH = AMBIENT_DEPTH - 1;

/**
 * Is this piece part of the ground rather than a thing standing on it?
 *
 * `walkable` is the placement rules' own word for it (the door-path rule
 * reads the same flag), and the two floor-ish LAYERS are included so a
 * non-walkable floor decal still sorts as ground — the interior bands them
 * that way too.
 */
function isGround(def: FurnitureDef): boolean {
    return def.walkable === true || def.layer === 'floor' || def.layer === 'rug';
}

/** Depth for one placed yard piece — the band, refined by the row it stands on. */
export function yardPropDepth(def: FurnitureDef, bottomRow: number): number {
    return propDepth(isGround(def) ? YARD_GROUND_DEPTH : AMBIENT_DEPTH, bottomRow);
}

/**
 * Depth for one piece in a yard `room`: `yardPropDepth`, except a piece on a
 * host's top (`layer: 'surface'`: a surface row, or a perched one, #4859).
 * That one sorts on its HOST's bottom row, a hair in front of the host, as
 * the interior sorts it: a vase on the back half of a 2×2 table stands on a
 * row above the table's bottom row, and its own row would tuck it behind
 * the table it stands on.
 */
export function yardPieceDepth(room: RoomLayout, def: FurnitureDef, item: PlacedItem, bottomRow: number): number {
    if (item.layer === 'surface') {
        const host = surfaceHostAt(room, { x: Math.floor(item.x), y: Math.floor(item.y) });
        const hostDef = host ? getFurnitureDef(host.furnitureId) : undefined;
        if (host && hostDef) {
            const drawn = quarterTurnBox(hostDef, host);
            return propDepth(AMBIENT_DEPTH, drawn.y + drawn.h - 1) + SURFACE_TIE_BREAK;
        }
    }
    return yardPropDepth(def, bottomRow);
}

/** In front of its host, and still behind a walker level with both (`WALKER_TIE_BREAK`). */
const SURFACE_TIE_BREAK = 0.001;

/**
 * Depth for the STRUCTURE standing on the yard (doc 33 §3, W5a).
 *
 * A house is a tall yard prop that the player did not place: its feet are on
 * the door cell, its art overhangs upward, and it sorts against the walker by
 * that row like any hedge. So it is the standing band, refined by the door's
 * row — deliberately NOT `yardWalkerDepth`, whose tie-break settles a draw in
 * the WALKER's favour and would put the leader in front of a house they are
 * standing level with.
 */
export function yardStructureDepth(doorRow: number): number {
    return propDepth(AMBIENT_DEPTH, doorRow);
}

/**
 * Depth for a walker whose feet are at `worldY`, on the props' own scale.
 *
 * A prop that stands on row R has its feet on the BOTTOM of that row, one
 * cell further down than the row's top edge — so a walker's feet convert to
 * the same scale with `y/CELL - 1`, and the two are then directly comparable.
 * Continuous rather than snapped to a row: the plot's walker moves in pixels,
 * and a row-snapped depth would pop the leader in front of a hedge a whole
 * cell before their feet reached it.
 *
 * `WALKER_TIE_BREAK` settles the exact crossover in the walker's favour —
 * feet level with a prop's feet reads as standing in front of it — and is
 * deliberately much smaller than half a row, so it decides ties and never an
 * ordering.
 *
 * This is the STANDING band (`AMBIENT_DEPTH`), so the row comparison above is
 * against hedges, stools and statues only. Ground — a flowerbed, a rug — is a
 * whole band below (`YARD_GROUND_DEPTH`) and is never in front of the walker
 * at any row, which is what "you are standing ON it" means.
 */
export function yardWalkerDepth(originY: number, worldY: number): number {
    return propDepth(AMBIENT_DEPTH, (worldY - originY) / CELL_PX - 1) + WALKER_TIE_BREAK;
}

const WALKER_TIE_BREAK = 0.002;

export function buildYardSet(options: YardSetOptions): YardSet {
    const { scene } = options;
    let objects: Phaser.GameObjects.GameObject[] = [];
    let room = options.room;

    const origin: RoomOrigin = { x: options.originX, y: options.originY };

    const clear = () => {
        for (const object of objects) object.destroy();
        objects = [];
    };

    const depthFor = (def: FurnitureDef, item: PlacedItem, bottomRow: number): number =>
        yardPieceDepth(room, def, item, bottomRow);

    const draw = () => {
        for (const item of room.placed) {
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
                    propKey: options.propKey,
                    labelDepth: YARD_LABEL_DEPTH,
                    gardenDay: options.gardenDay?.(),
                    sparkleArt: options.sparkleArt?.(),
                    flowerSway: options.flowerSway,
                }),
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
        count(): number {
            return room.placed.length;
        },
        destroy: clear,
    };
}
