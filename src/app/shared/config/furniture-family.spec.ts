import { describe, expect, it } from 'vitest';

import {
    FURNITURE_FAMILIES,
    furnitureFamily,
    furnitureFamilyClaims,
    ROOM_SET_FAMILIES,
    type FurnitureFamily,
} from './furniture-family';
import { FURNITURE_REGISTRY } from './furniture-registry';

const IDS = Object.keys(FURNITURE_REGISTRY);

/** The NEW rows each approved set has shipped so far, as its art order lists them. */
const ROOM_SET_NEW_ROWS: Partial<Record<FurnitureFamily, readonly string[]>> = {
    burrow: [
        'burrow_nightstand', 'burrow_bed_bench', 'burrow_headboard_shelf', 'burrow_peg_rail', 'burrow_chair',
        'burrow_floor_cushion', 'burrow_wall_sconce', 'burrow_curtains', 'burrow_bedside_clock', 'burrow_book_stack',
    ],
    hearth: [
        'hearth_chimney_hood', 'hearth_sink', 'hearth_counter_drawers', 'hearth_counter_corner', 'hearth_work_table',
        'hearth_cupboard', 'hearth_wall_cabinet', 'hearth_spice_shelf', 'hearth_pot_rack', 'hearth_chair',
        'hearth_hanging_lamp', 'hearth_rag_rug', 'hearth_cutting_board', 'hearth_crock_set',
    ],
    brook: [
        'brook_tub_screen', 'brook_water_heater', 'brook_stone_stool', 'brook_linen_cupboard', 'brook_bench',
        'brook_wall_shelf', 'brook_frosted_window', 'brook_sconce', 'brook_bath_mat', 'brook_soap_dish',
    ],
    chart: [
        'chart_captain_chair', 'chart_map_table', 'chart_map_chest', 'chart_bookcase_corner',
        'chart_ship_lantern', 'chart_compass_rug', 'chart_spyglass', 'chart_inkstand',
    ],
    ember: [
        'ember_chimney_breast', 'ember_log_hoop', 'ember_side_table', 'ember_floor_cushion', 'ember_piano_bench',
        'ember_floor_lamp', 'ember_sconce', 'ember_drapes', 'ember_photo_frames',
    ],
};

describe('furnitureFamily', () => {
    it('gives every furniture row exactly one family', () => {
        const problems = IDS.flatMap(id => {
            const claims = furnitureFamilyClaims(id);
            if (claims.length === 1) return [];
            return [`${id}: ${claims.length ? claims.join(' + ') : 'no family'}`];
        });
        expect(problems).toEqual([]);
    });

    it('leaves no family empty but an approved set whose rows have not landed yet', () => {
        const used = new Set(IDS.map(id => furnitureFamily(id)));
        const waiting = new Set<FurnitureFamily>(ROOM_SET_FAMILIES);
        expect(FURNITURE_FAMILIES.filter(family => !used.has(family) && !waiting.has(family))).toEqual([]);
    });

    it.each<[string, FurnitureFamily]>([
        ['burrow_headboard_shelf', 'burrow'],
        ['hearth_chimney_hood', 'hearth'],
        ['chart_globe_stand', 'chart'],
        ['brook_water_heater', 'brook'],
        ['ember_chimney_breast', 'ember'],
    ])('claims an approved set\'s new row by its prefix already: %s is %s', (id, family) => {
        expect(furnitureFamilyClaims(id)).toEqual([family]);
    });

    it('gives a set prefix only to that set\'s own NEW rows, never an older row', () => {
        // The approved sets' NEW rows (docs/art/furniture-sets-2026-11/art-order/<set>.json)
        // carry the prefix; no row from before them does, so a prefix takes nothing from
        // another family. A row listed here is one of its set's art order's NEW pieces.
        const newPieces = new Set(ROOM_SET_FAMILIES.flatMap(family => ROOM_SET_NEW_ROWS[family] ?? []));
        const prefixes = ROOM_SET_FAMILIES.map(family => `${family}_`);
        expect(IDS.filter(id => prefixes.some(prefix => id.startsWith(prefix)) && !newPieces.has(id))).toEqual([]);
        for (const family of ROOM_SET_FAMILIES) {
            for (const id of ROOM_SET_NEW_ROWS[family] ?? []) expect(furnitureFamily(id), id).toBe(family);
        }
    });

    it('lists each family once', () => {
        expect(new Set(FURNITURE_FAMILIES).size).toBe(FURNITURE_FAMILIES.length);
    });

    it.each<[string, FurnitureFamily]>([
        ['cottage_acorn_lamp', 'cottage'],
        ['spooky_cauldron', 'spooky'],
        ['flowers_tulip_wild', 'flowers'],
        ['statue_guild', 'statue'],
        ['trophy_shelf', 'trophy'],
        ['tent_mudkip', 'tents'],
        ['kitchen_fridge', 'kitchen'],
    ])('reads a themed row by its prefix: %s is %s', (id, family) => {
        expect(furnitureFamily(id)).toBe(family);
    });

    it.each(['bed', 'bed_double', 'bunk_bed', 'dresser', 'wardrobe_closet', 'stove', 'kitchen_counter', 'dining_table',
        'sofa_cozy', 'fireplace', 'bathtub', 'bookshelf', 'table', 'chair_wood'])(
        'puts the unprefixed staple %s under basics',
        id => {
            expect(furnitureFamily(id)).toBe('basics');
        },
    );

    it('keeps the kitchen counter a staple, out of the kitchen set its prefix names', () => {
        expect(furnitureFamilyClaims('kitchen_counter')).toEqual(['basics']);
    });

    it('answers null for an id no family claims', () => {
        expect(furnitureFamily('not_a_piece')).toBeNull();
    });
});
