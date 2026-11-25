import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';

/**
 * How tall a piece of furniture stands as a 3D model, in the room
 * (`home3dStandModel`) and in the yard (`Camp3dProps`) alike: ONE table,
 * read by both views (owner playtest 2026-11-20: "table legs must not stand
 * taller than a Pokémon sprite; tables about as tall as a crate. Barstools
 * and tall tables may be tall, but the rule must be consistent").
 *
 * Every length is in placement cells (`HOME_3D.cellWorld`, half a world
 * unit in both views) unless it says world. Deliberately free of three.js:
 * the coverage list and the specs read it.
 */
export const FURNITURE_3D_HEIGHTS = {
    /** A table top's height: a crate's, well under a Pokémon's shoulder. */
    tableTopCells: 0.85,
    /**
     * A model over its top is first pressed down, to no less than this share
     * of its height (short legs read as a low table; more would flatten its
     * top), and only then scaled down whole.
     */
    minPress: 0.7,
    /**
     * Tops by furniture id, for the pieces the table rule gets wrong: a
     * counter and a desk are worked at standing, so they sit a little higher
     * than a table; the deep storage box is a big chest, not a cupboard; the
     * double bed's headboard.
     */
    topCells: {
        kitchen_counter: 1,
        // Hearthside Kitchen's counter run: every base module meets the counter's line
        // (docs/art/furniture-sets-2026-11/art-order/README.md, "A table at the counter line").
        hearth_work_table: 1,
        hearth_counter_drawers: 1,
        hearth_counter_corner: 1,
        // Snug Burrow's nightstand: its top is the bed rail, the 14 px line of its 18 px art
        // box, level with the foot bench (docs/art/furniture-sets-2026-11/art-order/burrow.json).
        burrow_nightstand: 0.875,
        desk_study: 1,
        extra_desk_writing: 1,
        storage_box: 1.4,
        bed_double: 1.15,
    } as Readonly<Partial<Record<string, number>>>,
    /**
     * The tall tables: a bar and the like, which may stand taller than a
     * Pokémon (the owner's "barstools and tall tables"). A row here is a
     * table, but no top holds it; only its picture's height does. The
     * registry has no barstool today; one goes here when it comes.
     */
    tall: ['spinda_juice_bar'] as readonly string[],
    /**
     * The models of the flat rows that stand (`flatFurniture3d`'s floor and
     * rug `model` entries: a basket on the blanket, a cushion, a weed
     * patch): each one's height cap in cells, by furniture id, read off
     * the art order's height guides (`docs/art/flat-pieces-3d/README.md`).
     * A flat row's picture is as deep as it is tall, so its height says
     * nothing about the model's: this is what the fit holds it to instead.
     * `furniture-3d-heights.spec.ts` holds every such row to a cap here.
     */
    flatModelCells: {
        picnic_blanket: 0.5,
        flowerbed: 0.67,
        fairy_ring: 0.25,
        cushion: 0.25,
        pokeball_cushion: 0.25,
        yarn_cushion: 0.25,
        burrow_floor_cushion: 0.25,
        // Emberglow Parlor's tufted floor cushion (art-order/ember.json), held as `cushion` is.
        ember_floor_cushion: 0.25,
        weeds: 0.5,
        weeds_clover: 0.5,
    } as Readonly<Partial<Record<string, number>>>,
    /** Ids that name a table and are not one: a lamp on a side table is a lamp. */
    notTables: ['extra_side_table_lamp'] as readonly string[],
    /**
     * The leader's sprite as it stands in either view, world units: a
     * standing Pokémon's head (`HOME_3D.chatHeadWorld`, 28 sprite texels),
     * where both views hang its chat line. No table but a tall one stands
     * above it (`furniture-3d-heights.spec.ts`).
     */
    leaderSpriteWorld: HOME_3D.chatHeadWorld,
    /**
     * The bands the fit audit holds each furniture model's stood height to
     * (`furniture-3d-fit-audit.spec.ts`, part of #4859), in table tops
     * (`tableTopCells`): every piece is sized against the same crate-high
     * table, which is the owner's "the rule must be consistent". A piece's
     * band is `furniture3dHeightBand`'s; a model that stands outside its band
     * is fixed by its fit row (`FURNITURE_3D_FIT_ROWS`: `heightCells`,
     * `scale`) or carries an `exception` there.
     *
     * Not banded, their picture's height holds them: a tall table, a flat
     * row's model (its `flatModelCells` cap) and a piece of four cells or
     * more that no top holds (a bed, a tent, a log pile), which is sized by
     * its footprint.
     */
    bands: {
        /** A piece held to a top (a table, a counter, a named top): its max is that piece's own top, its min a low table's. */
        top: { min: 0.4, max: 1 },
        /** A seat with no back: no higher than the table it is pulled up to. */
        stool: { min: 0.5, max: 1 },
        /** A chair, a sofa, a bench: a seat at a stool's height and a back over it. */
        seat: { min: 0.5, max: 1.5 },
        /** A piece on a table's top (a vase, a candle): no taller than the table under it. */
        surface: { min: 0, max: 1 },
        /** Anything else of one or two cells: a wardrobe, a clock or a fridge may top a Pokémon, by a fifth at most. */
        piece: { min: 0, max: 2.5 },
    },
} as const;

/** A height band's name (`FURNITURE_3D_HEIGHTS.bands`), or `picture` for a piece only its picture's height holds. */
export type Furniture3dHeightBandName = keyof typeof FURNITURE_3D_HEIGHTS.bands | 'picture';

/** A piece's height band, in world units; `max` is absent for `picture` (its picture's height holds it). */
export interface Furniture3dHeightBand {
    readonly band: Furniture3dHeightBandName;
    readonly min: number;
    readonly max?: number;
}

/** A stool, by a word of its id. */
const STOOL_WORD = /(^|_)stool(_|$)/;
/** A seat with a back, by a word of its id. */
const SEAT_WORD = /(^|_)(chair|armchair|sofa|bench|beanbag)(_|$)/;
/** A footprint this many cells or more is sized by its footprint and picture, never a band. */
const LARGE_CELLS = 4;

/**
 * The height band the fit audit holds `def`'s model to (`FURNITURE_3D_HEIGHTS.bands`),
 * in world units. In order: a surface piece; a tall table or a flat row's model
 * (`picture`); a piece held to a top (its own top is its max); a large piece
 * (`picture`); a stool; a seat; any other piece.
 */
export function furniture3dHeightBand(def: HeightRow & Pick<FurnitureDef, 'footprint'>): Furniture3dHeightBand {
    const bands = FURNITURE_3D_HEIGHTS.bands;
    const top = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;
    const band = (name: keyof typeof bands, max?: number): Furniture3dHeightBand =>
        ({ band: name, min: bands[name].min * top, max: max ?? bands[name].max * top });
    if (def.layer === 'surface') return band('surface');
    const flat = Object.prototype.hasOwnProperty.call(FURNITURE_3D_HEIGHTS.flatModelCells, def.id);
    if (furniture3dIsTall(def) || flat) return { band: 'picture', min: 0 };
    const held = furniture3dTopWorld(def);
    if (held !== undefined) return band('top', held);
    if (def.footprint.w * def.footprint.h >= LARGE_CELLS) return { band: 'picture', min: 0 };
    if (STOOL_WORD.test(def.id)) return band('stool');
    if (SEAT_WORD.test(def.id)) return band('seat');
    return band('piece');
}

type HeightRow = Pick<FurnitureDef, 'id' | 'category' | 'surfaceSlots' | 'layer'>;

/** An id that names a table, a desk, a counter or a bar, as a word of it (`chess_table`, not `stable`). */
const TABLE_WORD = /(^|_)(table|desk|counter|bar|kotatsu)(_|$)/;

/**
 * Is this a table-class piece: a standing piece with a table's top? A
 * table things are set on (`tables` with surface slots), or any object row
 * whose id names a table, a desk, a counter or a bar. The tall ones
 * (`FURNITURE_3D_HEIGHTS.tall`) are tables too.
 */
export function furniture3dIsTable(def: HeightRow): boolean {
    if (def.layer !== 'object' || FURNITURE_3D_HEIGHTS.notTables.includes(def.id)) return false;
    return (def.category === 'tables' && (def.surfaceSlots ?? 0) > 0) || TABLE_WORD.test(def.id);
}

/** Is this one of the tables allowed to stand tall (a bar)? */
export function furniture3dIsTall(def: Pick<FurnitureDef, 'id'>): boolean {
    return FURNITURE_3D_HEIGHTS.tall.includes(def.id);
}

/**
 * The height a piece's top is held to, in cells: a named top, else a
 * crate's for every table but a tall one. Null: no top holds it (only its
 * picture's height does).
 */
export function furniture3dTopCells(def: HeightRow): number | null {
    const named = FURNITURE_3D_HEIGHTS.topCells[def.id];
    if (named !== undefined) return named;
    return furniture3dIsTable(def) && !furniture3dIsTall(def) ? FURNITURE_3D_HEIGHTS.tableTopCells : null;
}

/** `furniture3dTopCells` in world units, or undefined when nothing holds it. */
export function furniture3dTopWorld(def: HeightRow): number | undefined {
    const cells = furniture3dTopCells(def);
    return cells === null ? undefined : cells * HOME_3D.cellWorld;
}

/**
 * A flat row's model's height cap (`FURNITURE_3D_HEIGHTS.flatModelCells`),
 * world units, or undefined for a row with none.
 */
export function furniture3dFlatModelWorld(def: Pick<FurnitureDef, 'id'>): number | undefined {
    const cells = Object.prototype.hasOwnProperty.call(FURNITURE_3D_HEIGHTS.flatModelCells, def.id)
        ? FURNITURE_3D_HEIGHTS.flatModelCells[def.id]
        : undefined;
    return cells === undefined ? undefined : cells * HOME_3D.cellWorld;
}

/** Where a surface piece's model stands over the floor with no host model to stand on: a table's top, world units. */
export const FURNITURE_3D_SURFACE_FALLBACK_Y = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;

/**
 * How a model `height` world units tall is held under `topH`: pressed down
 * on its height first (`press`, never below `minPress`), so it keeps its
 * footprint, then shrunk whole by `shrink` for what is left over. Both 1
 * when it is low enough already or nothing holds it. The stood height is
 * `height * press * shrink`, never over `topH`.
 */
export function furniture3dPress(height: number, topH: number | undefined): { readonly press: number; readonly shrink: number } {
    if (topH === undefined || !(topH > 0) || !(height > topH)) return { press: 1, shrink: 1 };
    const press = Math.max(FURNITURE_3D_HEIGHTS.minPress, topH / height);
    return { press, shrink: Math.min(1, topH / (height * press)) };
}
