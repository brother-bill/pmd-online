import { describe, expect, it } from 'vitest';

import { cropOf } from './crops.config';
import {
    FLAT_FURNITURE_3D,
    flatFurniture3d,
    flatModelAsk,
    flatModelSlot,
    flatPanelDepth,
    flatPictureHeld,
    flatPictureSlanted,
    hiddenIn3d,
    type FlatFurniture3d,
    type FlatFurniture3dKind,
    type FlatFurnitureModelLookup,
} from './flat-furniture-3d.config';
import { isFlowerRow } from './flower-genetics';
import { FURNITURE_REGISTRY, type FurnitureDef, type FurnitureLayer } from './furniture-registry';
import { hasYardModel, MODEL_REGISTRY, ROOM_MODEL_FURNITURE, type ModelRow } from './model-registry';

type Row = Pick<FurnitureDef, 'id' | 'layer'>;

const FLAT_LAYERS: ReadonlySet<FurnitureLayer> = new Set<FurnitureLayer>(['floor', 'rug', 'wall']);

/** What each layer's row may be: a floor or rug row is never a wall panel, a wall row never a lit picture on the floor. */
const KINDS_FOR: Readonly<Record<'floor' | 'rug' | 'wall', readonly FlatFurniture3dKind[]>> = {
    floor: ['flat', 'model', 'hidden'],
    rug: ['flat', 'model', 'hidden'],
    wall: ['panel', 'model', 'hidden'],
};

/** A flower or crop bed: its stage's slot is its model already (`flowerModelId`, `cropModelId`). */
function isGardenRow(id: string): boolean {
    return isFlowerRow(id) || cropOf(id) !== undefined;
}

/**
 * Every way `table` falls short of `furniture` and `models`, one line each:
 * a flat row with no entry or a kind its layer may not take, a hidden entry
 * with no reason, an entry for a row that does not exist or is on another
 * layer (or is a bed, which has its slots already), and a slot with no
 * registry row or a `meanwhile` that has not shipped.
 */
function flatFurnitureProblems(
    table: Readonly<Record<string, FlatFurniture3d>>,
    furniture: Readonly<Record<string, Row>>,
    models: Readonly<Record<string, ModelRow>>,
): string[] {
    const problems: string[] = [];
    const has = (record: object, id: string) => Object.prototype.hasOwnProperty.call(record, id);
    for (const def of Object.values(furniture)) {
        if (!FLAT_LAYERS.has(def.layer) || isGardenRow(def.id)) continue;
        if (!has(table, def.id)) {
            problems.push(`${def.id}: a ${def.layer} row with no entry`);
            continue;
        }
        const entry = table[def.id];
        if (!KINDS_FOR[def.layer as keyof typeof KINDS_FOR].includes(entry.kind)) {
            problems.push(`${def.id}: a ${def.layer} row may not be ${entry.kind}`);
        }
        if (entry.kind === 'hidden' && !entry.reason.trim()) problems.push(`${def.id}: hidden with no reason`);
        if (entry.kind === 'panel' && !['thin', 'framed', 'relief'].includes(entry.depth)) {
            problems.push(`${def.id}: panel depth ${String(entry.depth)}`);
        }
    }
    for (const [id, entry] of Object.entries(table)) {
        const def = has(furniture, id) ? furniture[id] : undefined;
        if (!def) problems.push(`${id}: no furniture row`);
        else if (!FLAT_LAYERS.has(def.layer)) problems.push(`${id}: on the ${def.layer} layer`);
        else if (isGardenRow(id)) problems.push(`${id}: a flower or crop bed, which has its stage slots`);
        if (entry.kind !== 'model') continue;
        if (!has(models, entry.modelId)) problems.push(`${id}: no model row ${entry.modelId}`);
        if (entry.meanwhile !== undefined) {
            if (!has(models, entry.meanwhile)) problems.push(`${id}: no model row ${entry.meanwhile} (meanwhile)`);
            else if (models[entry.meanwhile].status !== 'shipped') problems.push(`${id}: meanwhile ${entry.meanwhile} is not shipped`);
        }
    }
    return problems;
}

/** The ids of the table's entries of one kind (and panel depth), in table order. */
function idsOf(kind: FlatFurniture3dKind, depth?: string): string[] {
    return Object.entries(FLAT_FURNITURE_3D)
        .filter(([, entry]) => entry.kind === kind && (depth === undefined || (entry.kind === 'panel' && entry.depth === depth)))
        .map(([id]) => id);
}

/**
 * The whole-room sets' rug and wall pieces with a model of their own, shipped with their set
 * (art-order/hearth.json, art-order/brook.json, art-order/chart.json, art-order/burrow.json,
 * art-order/ember.json).
 */
const ROOM_SET_FLAT_MODELS: readonly string[] = [
    'hearth_chimney_hood', 'hearth_wall_cabinet', 'hearth_spice_shelf', 'hearth_pot_rack', 'hearth_hanging_lamp',
    'brook_wall_shelf', 'brook_sconce',
    'chart_ship_lantern',
    'burrow_floor_cushion', 'burrow_headboard_shelf', 'burrow_peg_rail', 'burrow_wall_sconce',
    'ember_floor_cushion', 'ember_chimney_breast', 'ember_sconce',
];

describe('FLAT_FURNITURE_3D', () => {
    it('holds every floor, rug and wall row that is not a bed, each as its layer allows, and every slot it names exists', () => {
        expect(flatFurnitureProblems(FLAT_FURNITURE_3D, FURNITURE_REGISTRY, MODEL_REGISTRY)).toEqual([]);
    });

    it('is the 73 rows, sorted as the parent plan sorts them', () => {
        const flatRows = Object.values(FURNITURE_REGISTRY).filter(def => FLAT_LAYERS.has(def.layer) && !isGardenRow(def.id));
        expect(flatRows).toHaveLength(73);
        expect(Object.keys(FLAT_FURNITURE_3D).sort()).toEqual(flatRows.map(def => def.id).sort());
        const sorted = (ids: readonly string[]) => [...ids].sort();
        expect(sorted(idsOf('flat'))).toEqual(sorted([
            'tile_compass', 'tile_rescue', 'tile_reset', 'tile_shop', 'tile_switch', 'tile_wonder', 'tile_signal',
            'floor_tiles', 'rug_round', 'rug_long', 'fiber_mat', 'carpet_gust', 'carpet_tidepool', 'hearth_rag_rug',
            'brook_bath_mat', 'chart_compass_rug',
        ]));
        expect(sorted(idsOf('model'))).toEqual(sorted([
            'picnic_blanket', 'flowerbed', 'fairy_ring', 'cushion', 'pokeball_cushion', 'yarn_cushion', 'weeds', 'weeds_clover',
            'wall_plant_shelf', 'explorer_bag', 'festival_wind_chime',
            ...ROOM_SET_FLAT_MODELS,
        ]));
        expect(idsOf('hidden')).toEqual(['carpet_blossom']);
        expect(sorted(idsOf('panel', 'thin'))).toEqual(sorted([
            'wall_calendar', 'explorer_poster', 'explorer_map', 'wall_star_chart', 'banner', 'cloth_banner',
            'wall_guild_tapestry', 'guild_banner_wigglytuff', 'expedition_map_wall', 'festival_fan', 'winter_stocking',
            'burrow_curtains', 'ember_drapes',
        ]));
        expect(sorted(idsOf('panel', 'framed'))).toEqual(sorted([
            'painting_small', 'painting_large', 'window', 'clock', 'pokeball_clock', 'wall_mirror', 'extra_mirror_gold', 'bidoof_plaque',
            'brook_frosted_window',
        ]));
        expect(sorted(idsOf('panel', 'relief'))).toEqual(sorted([
            'wall_wreath', 'twig_wreath', 'wreath_flower', 'wreath_ribbon', 'beach_lifebuoy', 'fish_mount', 'tool_rack', 'bath_towel_rack',
        ]));
    });

    it('gives each model piece its own slot, bar the weeds on the shipped grass clump, with the clover patch and three cushions on a stand-in meanwhile', () => {
        expect(FLAT_FURNITURE_3D['weeds']).toEqual({ kind: 'model', modelId: 'scenery_grass_clump' });
        expect(FLAT_FURNITURE_3D['weeds_clover']).toEqual({ kind: 'model', modelId: 'weeds_clover', meanwhile: 'scenery_grass_clump' });
        // #6016: the square, red cushions stand as the ember set's floor cushion, the round one as the burrow set's.
        expect(FLAT_FURNITURE_3D['cushion']).toEqual({ kind: 'model', modelId: 'cushion', meanwhile: 'ember_floor_cushion' });
        expect(FLAT_FURNITURE_3D['yarn_cushion']).toEqual({ kind: 'model', modelId: 'yarn_cushion', meanwhile: 'ember_floor_cushion' });
        expect(FLAT_FURNITURE_3D['pokeball_cushion']).toEqual({ kind: 'model', modelId: 'pokeball_cushion', meanwhile: 'burrow_floor_cushion' });
        const own = Object.entries(FLAT_FURNITURE_3D).filter(([id, entry]) => entry.kind === 'model' && id !== 'weeds');
        expect(own).toHaveLength(25);
        for (const [id, entry] of own) expect(entry, id).toMatchObject({ kind: 'model', modelId: id });
        // Only the clover patch and those cushions have a meanwhile: the rest hide until their model ships.
        expect(own.filter(([, entry]) => entry.kind === 'model' && entry.meanwhile !== undefined).map(([id]) => id).sort())
            .toEqual(['cushion', 'pokeball_cushion', 'weeds_clover', 'yarn_cushion']);
    });

    it('keeps the new slots outside the room\'s list, reached only through the table', () => {
        const slots = idsOf('model').flatMap(id => {
            const entry = FLAT_FURNITURE_3D[id];
            return entry.kind === 'model' && entry.modelId === id ? [id] : [];
        });
        expect(slots).toHaveLength(25);
        for (const id of slots) {
            const row: ModelRow = MODEL_REGISTRY[id as keyof typeof MODEL_REGISTRY];
            // #4720's slots wait as placeholders; a whole-room set's rug and wall pieces shipped with their set.
            expect(row, id).toEqual(ROOM_SET_FLAT_MODELS.includes(id)
                ? { path: `models/${id}.glb`, scale: 1, yOffset: 0, status: 'shipped', tiered: true, fitted: true }
                : { path: `models/${id}.glb`, scale: 1, yOffset: 0, status: 'placeholder' });
            expect(ROOM_MODEL_FURNITURE, id).not.toContain(id);
        }
        // The room's and the yard's object-row lookups never reach a flat row: it stands only by
        // `flatModelAsk` (`home3dModelSpot`, `camp3dPieceModelId`), which reads this table.
        for (const id of Object.keys(FLAT_FURNITURE_3D)) {
            const def = FURNITURE_REGISTRY[id];
            expect(['object', 'surface'], id).not.toContain(def.layer);
            expect(hasYardModel(def), id).toBe(false);
        }
    });

    it('stretches only the two rows whose art is the 2D view\'s slant, each a truly flat rug', () => {
        const slanted = Object.keys(FLAT_FURNITURE_3D).filter(id => flatPictureSlanted({ id }));
        expect(slanted.sort()).toEqual(['fiber_mat', 'rug_round']);
        for (const id of slanted) {
            const def = FURNITURE_REGISTRY[id];
            expect(def.layer, id).toBe('rug');
            // Shallower than its footprint, which is what the stretch makes good.
            expect(def.art!.h, id).toBeLessThan(def.footprint.h * 16);
            expect(def.art!.w, id).toBe(def.footprint.w * 16);
        }
    });
});

describe('flatFurnitureProblems — what the completeness check refuses', () => {
    const shipped: ModelRow = { path: 'models/grass.glb', scale: 1, yOffset: 0, status: 'shipped' };
    const pending: ModelRow = { path: 'models/blanket.glb', scale: 1, yOffset: 0, status: 'placeholder' };
    const models = { grass: shipped, blanket: pending };
    const furniture: Record<string, Row> = {
        mat: { id: 'mat', layer: 'rug' },
        tile: { id: 'tile', layer: 'floor' },
        poster: { id: 'poster', layer: 'wall' },
        chair: { id: 'chair', layer: 'object' },
    };
    const good: Record<string, FlatFurniture3d> = {
        mat: { kind: 'flat' },
        tile: { kind: 'model', modelId: 'blanket', meanwhile: 'grass' },
        poster: { kind: 'panel', depth: 'thin' },
    };

    it('passes a complete table', () => {
        expect(flatFurnitureProblems(good, furniture, models)).toEqual([]);
    });

    it('refuses a floor or rug row with no entry, a panel, or hidden with no reason', () => {
        const { mat: _mat, ...missing } = good;
        expect(flatFurnitureProblems(missing, furniture, models)).toEqual(['mat: a rug row with no entry']);
        expect(flatFurnitureProblems({ ...good, mat: { kind: 'panel', depth: 'thin' } }, furniture, models)).toEqual(['mat: a rug row may not be panel']);
        expect(flatFurnitureProblems({ ...good, tile: { kind: 'hidden', reason: ' ' } }, furniture, models)).toEqual(['tile: hidden with no reason']);
    });

    it('refuses a wall row with no entry or a flat one, and lets it be a model or hidden with a reason', () => {
        const { poster: _poster, ...missing } = good;
        expect(flatFurnitureProblems(missing, furniture, models)).toEqual(['poster: a wall row with no entry']);
        expect(flatFurnitureProblems({ ...good, poster: { kind: 'flat' } }, furniture, models)).toEqual(['poster: a wall row may not be flat']);
        expect(flatFurnitureProblems({ ...good, poster: { kind: 'model', modelId: 'grass' } }, furniture, models)).toEqual([]);
        expect(flatFurnitureProblems({ ...good, poster: { kind: 'hidden', reason: 'Torn.' } }, furniture, models)).toEqual([]);
    });

    it('refuses an entry for a row that does not exist, a standing row, or a bed', () => {
        expect(flatFurnitureProblems({ ...good, ghost: { kind: 'flat' } }, furniture, models)).toEqual(['ghost: no furniture row']);
        expect(flatFurnitureProblems({ ...good, chair: { kind: 'flat' } }, furniture, models)).toEqual(['chair: on the object layer']);
        const bed = Object.values(FURNITURE_REGISTRY).find(def => isFlowerRow(def.id))!;
        expect(flatFurnitureProblems({ ...good, [bed.id]: { kind: 'flat' } }, { ...furniture, [bed.id]: bed }, models))
            .toEqual([`${bed.id}: a flower or crop bed, which has its stage slots`]);
    });

    it('leaves a bed with no entry alone: its stage slots are its model', () => {
        const bed = Object.values(FURNITURE_REGISTRY).find(def => isFlowerRow(def.id) && FLAT_LAYERS.has(def.layer))!;
        const crop = Object.values(FURNITURE_REGISTRY).find(def => cropOf(def.id))!;
        expect(flatFurnitureProblems(good, { ...furniture, [bed.id]: bed, [crop.id]: crop }, models)).toEqual([]);
    });

    it('refuses a model or meanwhile id with no registry row, and a meanwhile that has not shipped', () => {
        expect(flatFurnitureProblems({ ...good, tile: { kind: 'model', modelId: 'rug_model' } }, furniture, models)).toEqual(['tile: no model row rug_model']);
        expect(flatFurnitureProblems({ ...good, tile: { kind: 'model', modelId: 'blanket', meanwhile: 'moss' } }, furniture, models))
            .toEqual(['tile: no model row moss (meanwhile)']);
        expect(flatFurnitureProblems({ ...good, tile: { kind: 'model', modelId: 'grass', meanwhile: 'blanket' } }, furniture, models))
            .toEqual(['tile: meanwhile blanket is not shipped']);
    });
});

describe('flatFurniture3d, flatModelSlot, hiddenIn3d and what the views ask', () => {
    const def = (id: string) => ({ id });
    const ship = (registry: FlatFurnitureModelLookup, id: string): FlatFurnitureModelLookup => ({
        ...registry,
        [id]: { ...registry[id], status: 'shipped' },
    });

    it('reads a flat row\'s entry, and nothing for a standing piece, a bed or an unknown id', () => {
        expect(flatFurniture3d('rug_long')).toEqual({ kind: 'flat' });
        expect(flatFurniture3d('rug_round')).toEqual({ kind: 'flat', slanted: true });
        expect(flatFurniture3d('window')).toEqual({ kind: 'panel', depth: 'framed' });
        expect(flatFurniture3d('bench')).toBeNull();
        expect(flatFurniture3d(Object.values(FURNITURE_REGISTRY).find(row => isFlowerRow(row.id))!.id)).toBeNull();
        expect(flatFurniture3d('toString')).toBeNull();
    });

    it('stands a shipped slot, the shipped meanwhile before its own ships, and nothing for a pending slot with none', () => {
        expect(flatModelSlot(def('weeds'))).toBe('scenery_grass_clump');
        expect(flatModelSlot(def('weeds_clover'))).toBe('scenery_grass_clump');
        expect(flatModelSlot(def('weeds_clover'), ship(MODEL_REGISTRY, 'weeds_clover'))).toBe('weeds_clover');
        expect(flatModelSlot(def('picnic_blanket'))).toBeNull();
        expect(flatModelSlot(def('picnic_blanket'), ship(MODEL_REGISTRY, 'picnic_blanket'))).toBe('picnic_blanket');
        const { scenery_grass_clump: _clump, ...noClump } = MODEL_REGISTRY;
        expect(flatModelSlot(def('weeds_clover'), noClump)).toBeNull();
        // The cushions' stand-ins, retired the moment the cushion's own slot ships.
        expect(flatModelSlot(def('cushion'))).toBe('ember_floor_cushion');
        expect(flatModelSlot(def('yarn_cushion'))).toBe('ember_floor_cushion');
        expect(flatModelSlot(def('pokeball_cushion'))).toBe('burrow_floor_cushion');
        expect(flatModelSlot(def('cushion'), ship(MODEL_REGISTRY, 'cushion'))).toBe('cushion');
    });

    it('has no slot for a flat, panel or hidden entry, or a row the table does not hold', () => {
        for (const id of ['rug_round', 'window', 'carpet_blossom', 'bench']) expect(flatModelSlot(def(id)), id).toBeNull();
    });

    it('hides a hidden entry and a model entry with nothing standing yet, and never a flat or panel one', () => {
        expect(hiddenIn3d(def('carpet_blossom'))).toBe(true);
        expect(hiddenIn3d(def('picnic_blanket'))).toBe(true);
        expect(hiddenIn3d(def('festival_wind_chime'))).toBe(true);
        expect(hiddenIn3d(def('picnic_blanket'), ship(MODEL_REGISTRY, 'picnic_blanket'))).toBe(false);
        expect(hiddenIn3d(def('weeds'))).toBe(false);
        expect(hiddenIn3d(def('weeds_clover'))).toBe(false);
        for (const id of ['cushion', 'pokeball_cushion', 'yarn_cushion']) expect(hiddenIn3d(def(id)), id).toBe(false);
        for (const id of ['rug_round', 'tile_wonder', 'window', 'wall_wreath', 'bench']) expect(hiddenIn3d(def(id)), id).toBe(false);
    });

    it('asks a floor, rug or wall row\'s standing slot, its own placeholder while nothing stands, and nothing for any other row', () => {
        const row = (id: string) => ({ id, layer: FURNITURE_REGISTRY[id].layer });
        expect(flatModelAsk(row('weeds'))).toBe('scenery_grass_clump');
        expect(flatModelAsk(row('weeds_clover'))).toBe('scenery_grass_clump');
        expect(flatModelAsk(row('weeds_clover'), ship(MODEL_REGISTRY, 'weeds_clover'))).toBe('weeds_clover');
        // A placeholder: the library makes no request and stands nothing, but a staging registry stands the staged file.
        expect(flatModelAsk(row('picnic_blanket'))).toBe('picnic_blanket');
        expect(flatModelAsk(row('fairy_ring'))).toBe('fairy_ring');
        expect(flatModelAsk(row('cushion'))).toBe('ember_floor_cushion');
        // A wall row's slot, which only the room stands (on the wall face).
        for (const id of ['wall_plant_shelf', 'explorer_bag', 'festival_wind_chime']) expect(flatModelAsk(row(id)), id).toBe(id);
        expect(flatModelAsk(row('explorer_bag'), ship(MODEL_REGISTRY, 'explorer_bag'))).toBe('explorer_bag');
        for (const id of ['rug_round', 'carpet_blossom', 'window', 'wall_wreath', 'bench']) expect(flatModelAsk(row(id)), id).toBeNull();
        // A row on another layer, even one the table holds as a model, is never asked.
        expect(flatModelAsk({ id: 'explorer_bag', layer: 'object' })).toBeNull();
    });

    it('holds the picture of every floor, rug or wall model row and the hidden one, and of no flat, panel or standing row', () => {
        const row = (id: string) => ({ id, layer: FURNITURE_REGISTRY[id].layer });
        for (const id of [
            'picnic_blanket', 'weeds', 'weeds_clover', 'cushion', 'flowerbed', 'fairy_ring', 'carpet_blossom',
            'wall_plant_shelf', 'explorer_bag', 'festival_wind_chime',
        ]) {
            expect(flatPictureHeld(row(id)), id).toBe(true);
        }
        for (const id of ['rug_round', 'fiber_mat', 'tile_wonder', 'window', 'wall_wreath', 'banner', 'bench']) {
            expect(flatPictureHeld(row(id)), id).toBe(false);
        }
    });

    it('names a wall panel\'s depth class, and none for any other row', () => {
        const row = (id: string) => ({ id, layer: FURNITURE_REGISTRY[id].layer });
        expect(flatPanelDepth(row('banner'))).toBe('thin');
        expect(flatPanelDepth(row('painting_large'))).toBe('framed');
        expect(flatPanelDepth(row('wall_mirror'))).toBe('framed');
        expect(flatPanelDepth(row('wall_wreath'))).toBe('relief');
        const panels = Object.values(FURNITURE_REGISTRY).filter(def => flatPanelDepth(def) !== null);
        expect(panels).toHaveLength(30);
        expect(panels.every(def => def.layer === 'wall')).toBe(true);
        for (const id of ['explorer_bag', 'rug_round', 'carpet_blossom', 'bench']) expect(flatPanelDepth(row(id)), id).toBeNull();
        expect(flatPanelDepth({ id: 'banner', layer: 'object' })).toBeNull();
    });
});
