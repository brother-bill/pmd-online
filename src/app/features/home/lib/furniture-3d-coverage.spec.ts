import { describe, expect, it } from 'vitest';

import { FLAT_FURNITURE_3D, flatModelSlot, flatPanelDepth } from '../../../shared/config/flat-furniture-3d.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { furniture3dKind } from '../../../shared/lib/home-layout/furniture-3d-kind';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import { decorOnHost } from '../../../../testing/decor-on-host';
import { camp3dYardPieces } from '../view-3d/camp/camp-3d-props';
import { interactVerbOf } from './home-interact';
import { home3dPieces, type Home3dPiece } from '../view-3d/home/home-3d-layout';
import { home3dModelSpots } from '../view-3d/home/home-3d-models';
import {
    awaitingFile,
    furniture3dCoverage,
    furniture3dCoverageCounts,
    furniture3dRoomDraw,
    furniture3dYardDraw,
    hiddenIn3dRow,
    missingModel,
    needsModel,
    rowVerdict,
    verdictAwaitsFile,
    type Furniture3dCoverageRow,
    type Furniture3dDraw,
    type Furniture3dPicture,
} from './furniture-3d-coverage';

/**
 * The coverage list (what each furniture row draws as in 3D) is the views'
 * own answer: every row resolves, and on a sample room and yard holding the
 * row it names the slot `home3dModelSpots` and `camp3dYardPieces` ask for,
 * and the picture `home3dPieces` draws.
 */

const COVERAGE = furniture3dCoverage();
const byId = new Map(COVERAGE.map(row => [row.id, row]));
const row = (id: string): Furniture3dCoverageRow => {
    const found = byId.get(id);
    if (!found) throw new Error(`no coverage row for ${id}`);
    return found;
};

const PICTURES: readonly Furniture3dPicture[] = ['box', 'turnaround', 'card', 'floor-decal', 'wall-decal'];

/** The layout's piece kind, in the coverage's words. */
function pictureOf(piece: Home3dPiece): Furniture3dPicture {
    switch (piece.kind) {
        case 'floor': return 'floor-decal';
        case 'wall': return 'wall-decal';
        default: return piece.kind;
    }
}

function placed(id: string, x: number, y: number, state?: PlacedItem['state']): PlacedItem {
    const def = getFurnitureDef(id)!;
    return { instanceId: `${id}-1`, furnitureId: id, x, y, rot: 0, layer: def.layer, ...(state ? { state } : {}) };
}

/** A room holding one piece, off the wall row. */
function sampleRoom(id: string, state?: PlacedItem['state']): RoomLayout {
    return { id: 'room_1', w: 12, h: 12, placed: [placed(id, 1, 1, state)] };
}

function sampleYard(item: PlacedItem): RoomLayout {
    return { id: EXTERIOR_ID, w: 6, h: 6, placed: [item] };
}

/** The picture a draw shows with no model in, whatever its kind. */
function meanwhileOf(draw: Furniture3dDraw): Furniture3dPicture | null {
    if (draw.kind === 'not-placed') return null;
    return 'meanwhile' in draw ? draw.meanwhile : draw.kind as Furniture3dPicture;
}

describe('furniture3dCoverage', () => {
    it('gives every registry row, in order, a draw in a room and in a yard', () => {
        expect(COVERAGE.map(entry => entry.id)).toEqual(Object.keys(FURNITURE_REGISTRY));
        const kinds = new Set<string>([...PICTURES, 'model', 'model-pending', 'garden', 'not-placed']);
        for (const entry of COVERAGE) {
            expect(kinds.has(entry.room.kind), `${entry.id} room`).toBe(true);
            expect(kinds.has(entry.yard.kind), `${entry.id} yard`).toBe(true);
            // Every row goes somewhere.
            expect([entry.room.kind, entry.yard.kind], entry.id).not.toEqual(['not-placed', 'not-placed']);
            for (const draw of [entry.room, entry.yard]) {
                if (draw.kind === 'model' || draw.kind === 'model-pending') {
                    expect(MODEL_REGISTRY, `${entry.id} → ${draw.modelId}`).toHaveProperty(draw.modelId);
                }
                if (draw.kind === 'garden') {
                    expect(draw.total).toBe(draw.stages.length);
                    expect(draw.total).toBeGreaterThan(0);
                    expect(draw.shipped).toBe(draw.stages.filter(stage => stage.shipped).length);
                }
            }
        }
    });

    it('agrees with home3dModelSpots and home3dPieces on a room holding each row', () => {
        for (const entry of COVERAGE) {
            if (entry.room.kind === 'not-placed') continue;
            if (entry.room.kind === 'garden') {
                // A bed stands its stage's model, read off the placed bed's state.
                for (const stage of entry.room.stages) {
                    const room = sampleRoom(entry.id, { genes: '111', stage: stage.stage, birthDay: '2026-01-01' });
                    expect(home3dModelSpots(room).map(spot => spot.modelId), `${entry.id} at ${stage.stage}`).toEqual([stage.modelId]);
                    expect(pictureOf(home3dPieces(room)[0])).toBe(entry.room.meanwhile);
                }
                continue;
            }
            const room = sampleRoom(entry.id);
            const spots = home3dModelSpots(room);
            const pieces = home3dPieces(room);
            expect(pieces, entry.id).toHaveLength(1);
            expect(meanwhileOf(entry.room), `${entry.id} picture`).toBe(pictureOf(pieces[0]));
            const modeled = entry.room.kind === 'model' || entry.room.kind === 'model-pending';
            expect(spots.map(spot => spot.modelId), `${entry.id} room slot`).toEqual(
                modeled ? [(entry.room as { modelId: string }).modelId] : [],
            );
        }
    });

    it('agrees with camp3dYardPieces on a yard holding each row, a bed at each stage', () => {
        const field = campTestField();
        for (const entry of COVERAGE) {
            const draw = entry.yard;
            if (draw.kind === 'not-placed') continue;
            if (draw.kind === 'garden') {
                for (const stage of draw.stages) {
                    const yard = sampleYard(placed(entry.id, 0, 0, { genes: '111', stage: stage.stage, birthDay: '2026-01-01' }));
                    const [piece] = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, field);
                    expect(piece.model?.id, `${entry.id} at ${stage.stage}`).toBe(stage.modelId);
                    expect(pictureOf(piece.piece)).toBe(draw.meanwhile);
                }
                continue;
            }
            const pieces = camp3dYardPieces(sampleYard(placed(entry.id, 0, 0)), FLAT_YARD_ORIGIN, field);
            expect(pieces, entry.id).toHaveLength(1);
            const [piece] = pieces;
            expect(pictureOf(piece.piece), `${entry.id} picture`).toBe(meanwhileOf(draw));
            const slot = draw.kind === 'model' || draw.kind === 'model-pending' ? draw.modelId : null;
            // A slot with no registry row draws its picture, so it reads as the picture here.
            const asked = piece.model && Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, piece.model.id) ? piece.model.id : null;
            expect(asked, `${entry.id} yard slot`).toBe(slot);
        }
    });

    it('names the rows the views stand as models today', () => {
        // An indoor-only row with a room slot of its own, tiered; never in the yard.
        expect(row('bed').room).toEqual({ kind: 'model', modelId: 'bed', tiered: true, slot: 'room', meanwhile: expect.any(String) });
        expect(row('bed').yard).toEqual({ kind: 'not-placed' });
        // An outdoor row: its yard slot in the yard and, standing in a room, the same slot.
        expect(row('barrel').yard).toMatchObject({ kind: 'model', modelId: 'barrel', tiered: true });
        expect(row('barrel').room).toMatchObject({ kind: 'model', modelId: 'barrel', slot: 'yard' });
        // A placeholder slot: the picture meanwhile. Every row ships today, so the slot is handed in as one.
        const pendingModels: Record<string, ModelRow> = { ...MODEL_REGISTRY, hedge: { ...MODEL_REGISTRY.hedge, status: 'placeholder' } };
        const [pending] = furniture3dCoverage([getFurnitureDef('hedge')!], pendingModels);
        expect(pending.yard).toMatchObject({ kind: 'model-pending', modelId: 'hedge' });
        expect(row('hedge').yard).toMatchObject({ kind: 'model', modelId: 'hedge', tiered: true });
        // A flower bed ships every stage, and so does the crop bed.
        expect(row('flowers_town_1').yard).toMatchObject({ kind: 'garden', bed: 'flower', shipped: 5, total: 5 });
        expect(row('crop_bed_reviver').yard).toMatchObject({ kind: 'garden', bed: 'crop', shipped: 4, total: 4 });
        expect(missingModel(row('crop_bed_reviver'))).toBe(false);
        expect(awaitingFile(row('crop_bed_reviver'))).toBe(false);
    });

    /**
     * Discord 2026-12-06, "Chairs aren't loading in 3D": every seat a player
     * can place (a row whose verb is sit, a seating row, a floor cushion)
     * stands as a SHIPPED model in each place it goes, or as the shipped
     * stand-in its flat row names (`FlatFurniture3d.meanwhile`). None of the
     * chairs lacked one; what they lacked was a second ask after a failed
     * request (`home-3d-scene.spec.ts`). The floor cushions with no model of
     * their own stand as a shipped set's floor cushion meanwhile (#6016), so
     * no seat is left waiting; a new one goes here only with a ticket that
     * owns it, and this list only shrinks.
     */
    const SEATS_AWAITING_STAND_IN: readonly string[] = [];

    it('stands every placeable seat as a shipped model, or its shipped stand-in, wherever it goes', () => {
        const seats = Object.values(FURNITURE_REGISTRY).filter(def =>
            interactVerbOf(def) === 'sit' || def.category === 'seating' || /(^|_)cushion$/.test(def.id));
        // Every chair-type row the catalogue had on 2026-12-10, so a new one is counted, not missed.
        expect(seats.length).toBeGreaterThanOrEqual(33);
        for (const id of ['chair_wood', 'chair_soft', 'hearth_chair', 'burrow_chair', 'chart_captain_chair', 'extra_armchair_leather']) {
            expect(seats.map(def => def.id), id).toContain(id);
        }
        const standsIn = (id: string, draw: Furniture3dDraw): boolean => {
            if (draw.kind === 'not-placed') return true;
            if (draw.kind !== 'model') return false;
            // A flat row's model: its own slot shipped, or the stand-in it names, which `flatModelAsk` asks for instead.
            const flat = flatModelSlot({ id });
            return flat === null || flat === draw.modelId;
        };
        const short = seats.filter(def => {
            const { room, yard } = row(def.id);
            const placedSomewhere = room.kind !== 'not-placed' || yard.kind !== 'not-placed';
            return !placedSomewhere || !standsIn(def.id, room) || !standsIn(def.id, yard);
        }).map(def => def.id);
        expect(short).toEqual(SEATS_AWAITING_STAND_IN);
        // The cushions stand their stand-in in the room; they are indoor rows, never placed in a yard.
        for (const [id, standIn] of [['cushion', 'ember_floor_cushion'], ['yarn_cushion', 'ember_floor_cushion'], ['pokeball_cushion', 'burrow_floor_cushion']]) {
            expect(row(id).room, id).toMatchObject({ kind: 'model', modelId: standIn, pictureless: true });
            expect(row(id).yard, id).toMatchObject({ kind: 'not-placed' });
        }
        // …and while they wait, they are slots with no file whose picture is never drawn: nothing stands.
        for (const id of SEATS_AWAITING_STAND_IN) {
            expect(row(id).room, id).toMatchObject({ kind: 'model-pending', pictureless: true });
        }
    });

    it("asks the placement, not the row (#4859): an object-layer row on a host's top draws as the views stand it there", () => {
        const { room, decor } = decorOnHost();
        const def = getFurnitureDef(decor.furnitureId)!;
        expect(def.layer).toBe('object');
        const inRoom = furniture3dRoomDraw(def, decor);
        expect(inRoom).toMatchObject({ kind: 'model', modelId: decor.furnitureId });
        const spot = home3dModelSpots(room).find(entry => entry.instanceId === decor.instanceId)!;
        expect(spot.on).toBeDefined();
        expect(spot.modelId).toBe((inRoom as { modelId: string }).modelId);
        const { room: yard, decor: onYardTable } = decorOnHost({ yard: true });
        const inYard = furniture3dYardDraw(def, onYardTable);
        expect(inYard).toMatchObject({ kind: 'model', modelId: decor.furnitureId });
        const piece = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, campTestField()).find(entry => entry.piece.instanceId === onYardTable.instanceId)!;
        expect(piece.model?.spot?.on).toBeDefined();
        expect(piece.model?.id).toBe((inYard as { modelId: string }).modelId);
        // The coverage list itself is the row at its own layer, unchanged.
        expect(row(def.id).room).toEqual(furniture3dRoomDraw(def, { ...decor, layer: def.layer }));
        expect(row(def.id).yard).toEqual(furniture3dYardDraw(def, { ...decor, layer: def.layer }));
    });

    it('marks a row that lights up at night', () => {
        const lit = Object.values(FURNITURE_REGISTRY).filter(def => def.emissive).map(def => def.id);
        expect(lit.length).toBeGreaterThan(0);
        expect(COVERAGE.filter(entry => entry.emissive).map(entry => entry.id)).toEqual(lit);
    });

    it('reads the model registry it is handed: shipping a placeholder slot makes it a model', () => {
        const hedge = getFurnitureDef('hedge')!;
        const models: Record<string, ModelRow> = { ...MODEL_REGISTRY, hedge: { path: 'models/hedge.glb', scale: 1, yOffset: 0, status: 'shipped' } };
        const [shipped] = furniture3dCoverage([hedge], models);
        expect(shipped.yard).toMatchObject({ kind: 'model', modelId: 'hedge', tiered: false });
        // And a slot with no row at all draws the picture.
        const { hedge: _gone, ...without } = MODEL_REGISTRY;
        const [bare] = furniture3dCoverage([hedge], without);
        expect(bare.yard).toEqual({ kind: furniture3dKind(hedge), slotless: true });
        expect(missingModel(bare)).toBe(true);
        expect(awaitingFile(bare)).toBe(false);
    });

    it('never asks a model of a piece that draws flat, and asks one of a standing piece with no slot', () => {
        const rug = getFurnitureDef('rug_round')!;
        expect(row(rug.id).room).toEqual({ kind: 'floor-decal', slotless: false });
        const wall = getFurnitureDef('clock')!;
        expect(row(wall.id).room).toEqual({ kind: 'wall-decal', slotless: false, panel: 'framed' });
        expect(row(wall.id).yard).toEqual({ kind: 'not-placed' });
        expect(missingModel(row(rug.id))).toBe(false);
        expect(missingModel(row(wall.id))).toBe(false);
        // An indoor object row with no slot: the picture, a slot is what it lacks. Every row has one today, so one is taken away.
        const { dresser: _noSlot, ...slotless } = MODEL_REGISTRY;
        const [standing] = furniture3dCoverage([getFurnitureDef('dresser')!], slotless);
        expect(getFurnitureDef(standing.id)!.layer).toBe('object');
        expect(standing.room).toMatchObject({ slotless: true });
        expect(missingModel(standing)).toBe(true);
    });

    it('names every wall row in a room as a panel of its depth class or a model hung on the face, and none in a yard', () => {
        const walls = COVERAGE.filter(entry => getFurnitureDef(entry.id)!.layer === 'wall');
        expect(walls).toHaveLength(46);
        for (const entry of walls) expect(entry.yard, entry.id).toEqual({ kind: 'not-placed' });
        const panels = walls.filter(entry => entry.room.kind === 'wall-decal');
        expect(panels).toHaveLength(30);
        for (const entry of panels) {
            expect(entry.room, entry.id).toEqual({ kind: 'wall-decal', slotless: false, panel: flatPanelDepth(getFurnitureDef(entry.id)!) });
        }
        expect(row('banner').room).toMatchObject({ panel: 'thin' });
        expect(row('painting_large').room).toMatchObject({ panel: 'framed' });
        expect(row('wall_wreath').room).toMatchObject({ panel: 'relief' });
        // The three with something standing out of their art: their own slot, hidden until it ships.
        for (const id of ['wall_plant_shelf', 'explorer_bag', 'festival_wind_chime']) {
            expect(row(id).room, id).toEqual({ kind: 'model-pending', modelId: id, slot: 'room', meanwhile: 'wall-decal', pictureless: true });
            expect(needsModel(row(id).room), id).toBe(true);
        }
        const shipped = { ...MODEL_REGISTRY, explorer_bag: { ...MODEL_REGISTRY.explorer_bag, status: 'shipped' as const } };
        const [bag] = furniture3dCoverage([getFurnitureDef('explorer_bag')!], shipped);
        expect(bag.room).toMatchObject({ kind: 'model', modelId: 'explorer_bag', pictureless: true });
        // Hearthside Kitchen's five wall pieces and Snug Burrow's three shipped with their models: each hangs on the face.
        for (const id of [
            'hearth_chimney_hood', 'hearth_wall_cabinet', 'hearth_spice_shelf', 'hearth_pot_rack', 'hearth_hanging_lamp',
            'burrow_headboard_shelf', 'burrow_peg_rail', 'burrow_wall_sconce',
        ]) {
            expect(row(id).room, id).toMatchObject({ kind: 'model', modelId: id, pictureless: true });
        }
        // So did Brookstone Washroom's shelf and sconce.
        for (const id of ['brook_wall_shelf', 'brook_sconce']) {
            expect(row(id).room, id).toMatchObject({ kind: 'model', modelId: id, pictureless: true });
        }
        // Chartroom Study's ship's lantern shipped with its model: it hangs on the face.
        expect(row('chart_ship_lantern').room).toMatchObject({ kind: 'model', modelId: 'chart_ship_lantern', pictureless: true });
        // Emberglow Parlor's chimney breast and candle sconce shipped with their models: each hangs on the face.
        for (const id of ['ember_chimney_breast', 'ember_sconce']) {
            expect(row(id).room, id).toMatchObject({ kind: 'model', modelId: id, pictureless: true });
        }
    });

    it('reports a flower bed in a room as its stages, as in the yard', () => {
        const beds = COVERAGE.filter(entry => entry.yard.kind === 'garden' && entry.room.kind !== 'not-placed');
        expect(beds.length).toBeGreaterThan(0);
        for (const entry of beds) {
            expect(entry.room, entry.id).toEqual(entry.yard);
            expect(entry.room).toMatchObject({ kind: 'garden', bed: 'flower' });
        }
        expect(row('flowers_town_1').room).toMatchObject({ kind: 'garden', bed: 'flower', shipped: 5, total: 5, meanwhile: 'floor-decal' });
    });

    it('gives every floor or rug row flat, model or hidden, and every wall row panel, model or hidden, in each place it goes', () => {
        const allowed: Record<string, readonly string[]> = { floor: ['flat', 'model', 'hidden'], rug: ['flat', 'model', 'hidden'], wall: ['panel', 'model', 'hidden'] };
        for (const entry of COVERAGE) {
            const layer = getFurnitureDef(entry.id)!.layer;
            const kinds = allowed[layer];
            if (!kinds) {
                expect(entry.verdict, entry.id).toEqual({ room: null, yard: null });
                continue;
            }
            for (const place of ['room', 'yard'] as const) {
                const verdict = entry.verdict[place];
                if (entry[place].kind === 'not-placed') {
                    expect(verdict, `${entry.id} ${place}`).toBeNull();
                    continue;
                }
                expect(kinds, `${entry.id} ${place}`).toContain(verdict?.kind);
            }
            // One entry for the row: the room and the yard agree wherever both take it.
            if (entry.verdict.room && entry.verdict.yard) expect(entry.verdict.room, entry.id).toEqual(entry.verdict.yard);
            // The table's verdict, bar the beds, whose slots are their stages'.
            const table = FLAT_FURNITURE_3D[entry.id];
            const verdict = rowVerdict(entry)!;
            if (table) expect(verdict.kind, entry.id).toBe(table.kind);
            else expect(verdict, entry.id).toMatchObject({ kind: 'model', bed: expect.any(String) });
        }
        expect(rowVerdict(row('tile_compass'))).toEqual({ kind: 'flat', slanted: false });
        expect(rowVerdict(row('rug_round'))).toEqual({ kind: 'flat', slanted: true });
        expect(rowVerdict(row('clock'))).toEqual({ kind: 'panel', depth: 'framed' });
        expect(rowVerdict(row('carpet_blossom'))).toEqual({ kind: 'hidden', reason: expect.stringContaining('stand-in carpet') });
        expect(hiddenIn3dRow(row('carpet_blossom'))).toBe(true);
        expect(hiddenIn3dRow(row('cushion'))).toBe(false);
        expect(hiddenIn3dRow(row('fairy_ring'))).toBe(false);
        // A model awaiting its file, and ones with a shipped stand-in named meanwhile.
        expect(rowVerdict(row('fairy_ring'))).toEqual({ kind: 'model', slots: [{ modelId: 'fairy_ring', shipped: false }], shipped: 0 });
        expect(rowVerdict(row('cushion'))).toEqual({
            kind: 'model',
            slots: [{ modelId: 'cushion', shipped: false }],
            shipped: 0,
            meanwhile: { modelId: 'ember_floor_cushion', shipped: true },
        });
        expect(rowVerdict(row('weeds_clover'))).toEqual({
            kind: 'model',
            slots: [{ modelId: 'weeds_clover', shipped: false }],
            shipped: 0,
            meanwhile: { modelId: 'scenery_grass_clump', shipped: true },
        });
        // The clover stands as the clump, and its own file is still wanted.
        expect(row('weeds_clover').room).toMatchObject({ kind: 'model', modelId: 'scenery_grass_clump' });
        expect(missingModel(row('weeds_clover'))).toBe(true);
        expect(awaitingFile(row('weeds_clover'))).toBe(true);
        expect(rowVerdict(row('weeds'))).toEqual({ kind: 'model', slots: [{ modelId: 'scenery_grass_clump', shipped: true }], shipped: 1 });
        expect(verdictAwaitsFile(rowVerdict(row('weeds')))).toBe(false);
        expect(rowVerdict(row('crop_bed_reviver'))).toMatchObject({ kind: 'model', bed: 'crop', shipped: 4 });
        expect(rowVerdict(row('bed'))).toBeNull();
    });

    it('counts what still lacks a model', () => {
        const counts = furniture3dCoverageCounts(COVERAGE);
        expect(counts.rows).toBe(COVERAGE.length);
        expect(counts.modeled + counts.missing + counts.flat).toBe(counts.rows);
        expect(counts.flat).toBeGreaterThan(0);
        expect(counts.missing).toBe(COVERAGE.filter(missingModel).length);
        expect(counts.awaitingFile).toBeLessThanOrEqual(counts.missing);
        expect(counts.modeled).toBeGreaterThan(0);
        expect(missingModel(row('bed'))).toBe(false);
    });

    it('counts each verdict once a row, and they add up', () => {
        const counts = furniture3dCoverageCounts(COVERAGE);
        const withVerdict = COVERAGE.filter(entry => rowVerdict(entry) !== null);
        expect(counts.verdictRows).toBe(withVerdict.length);
        const { flat, panel, model, hidden } = counts.verdicts;
        expect(flat + panel + model + hidden).toBe(counts.verdictRows);
        for (const kind of ['flat', 'panel', 'model', 'hidden'] as const) {
            expect(counts.verdicts[kind], kind).toBe(withVerdict.filter(entry => rowVerdict(entry)!.kind === kind).length);
        }
        expect(counts.verdictRows).toBe(COVERAGE.filter(entry => ['floor', 'rug', 'wall'].includes(getFurnitureDef(entry.id)!.layer)).length);
        expect(panel).toBe(30);
        expect(hidden).toBe(COVERAGE.filter(hiddenIn3dRow).length);
        expect(counts.verdictModelAwaiting).toBe(withVerdict.filter(entry => verdictAwaitsFile(rowVerdict(entry))).length);
        expect(counts.verdictModelAwaiting).toBeLessThanOrEqual(model);
        expect(counts.verdictModelAwaiting).toBeLessThanOrEqual(counts.awaitingFile);
    });
});
