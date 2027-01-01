import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import { FLAT_FURNITURE_3D } from '../../../shared/config/flat-furniture-3d.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, footprintSize, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../shared/lib/three/grid-world';
import { FURNITURE_3D_FIT } from '../lib/furniture-3d-fit';
import { FURNITURE_3D_HEIGHTS, furniture3dFlatModelWorld } from '../config/furniture-3d-heights.config';
import { camp3dPieceModelId, camp3dPrefetchModelIds } from '../lib/camp-model-ids';
import { furniture3dCoverage } from '../lib/furniture-3d-coverage';
import type { PlotFacts } from '../services/camp-3d-walk.service';
import type { Home3dSheetLookup } from './home/home-3d-art';
import { Camp3dProps, camp3dStandYardModel, camp3dYardPieces, type Camp3dModelSource } from './camp/camp-3d-props';
import { Home3dCursor, type Home3dCursorState, type Home3dGhostModels } from './home/home-3d-cursor';
import {
    HOME_3D_WORLD_PER_PX,
    home3dCursorRect,
    home3dEmptyHandCursor,
    home3dPiece,
    home3dPieces,
    home3dShell,
    homeGrid,
} from './home/home-3d-layout';
import { home3dModelSpot, home3dModelSpots, home3dStandModel, home3dYardStandsModel } from './home/home-3d-models';
import { Home3dRoom, type Home3dModelSource, type Home3dTextureSource } from './home/home-3d-room';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * #4720 fault 2, for floor and rug rows: a row with something standing in
 * its art (a basket on the picnic blanket, a cushion, a weed patch) stands
 * its model in the camp and the room, fitted to its footprint and held to
 * its row's height cap, or nothing at all, and never its flat picture of a
 * standing thing, not even while the model loads. A row hidden in 3D
 * draws nothing, and its cells still take the editor's pick. Two truly flat
 * rugs whose art is the 2D view's slant are stretched to their footprint.
 */

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const cell = HOME_3D.cellWorld;

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

/** A file as the library hands one back: a box `w x h x d` in its own units, base on y = 0. */
function file(w: number, h: number, d = w): THREE.Object3D {
    const holder = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial());
    mesh.position.y = h / 2;
    holder.add(mesh);
    return holder;
}

function sizeOf(object: THREE.Object3D): THREE.Vector3 {
    object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
}

/** The registry with these slots shipped: a test model stands for each, as a shipped slot's would. */
function shipping(...ids: string[]): Readonly<Record<string, ModelRow>> {
    const out: Record<string, ModelRow> = { ...MODEL_REGISTRY };
    for (const id of ids) out[id] = { ...out[id], status: 'shipped' };
    return out;
}

const floorModelRows = Object.entries(FLAT_FURNITURE_3D)
    .filter(([id, entry]) => entry.kind === 'model' && ['floor', 'rug'].includes(FURNITURE_REGISTRY[id].layer))
    .map(([id]) => id);

describe('the flat rows\' height caps (`FURNITURE_3D_HEIGHTS.flatModelCells`)', () => {
    it('holds every floor and rug row that stands to a cap, and only those', () => {
        expect(floorModelRows.sort()).toEqual(Object.keys(FURNITURE_3D_HEIGHTS.flatModelCells).sort());
        for (const id of floorModelRows) expect(furniture3dFlatModelWorld({ id }), id).toBeGreaterThan(0);
        expect(furniture3dFlatModelWorld({ id: 'rug_round' })).toBeUndefined();
        expect(furniture3dFlatModelWorld({ id: 'table' })).toBeUndefined();
    });

    it('keeps each low: under a cell, well under the leader\'s sprite', () => {
        for (const id of floorModelRows) {
            expect(FURNITURE_3D_HEIGHTS.flatModelCells[id], id).toBeLessThan(1);
            expect(furniture3dFlatModelWorld({ id })! * FURNITURE_3D_FIT.heightAllowance, id).toBeLessThan(FURNITURE_3D_HEIGHTS.leaderSpriteWorld);
        }
    });
});

describe('the room\'s spot for a flat row that stands', () => {
    const room = (...placed: PlacedItem[]): RoomLayout => ({ id: 'main', w: 10, h: 8, placed });

    it('asks its slot as an object row\'s, on its footprint\'s middle, held to its cap', () => {
        const blanket = item('picnic_blanket', 2, 2);
        const layout = room(blanket);
        const spot = home3dModelSpot(layout, blanket)!;
        const centre = gridToWorld(homeGrid(layout), 3, 3);
        expect(spot).toMatchObject({ modelId: 'picnic_blanket', flat: true, x: centre.x, z: centre.z, w: 2 * cell, d: 2 * cell });
        expect(spot.maxH).toBeCloseTo(FURNITURE_3D_HEIGHTS.flatModelCells['picnic_blanket']! * cell, 12);
        // Its picture's height (its depth, 22 px) is not what holds it.
        expect(spot.maxH).not.toBeCloseTo(home3dPiece(layout, blanket)!.h, 3);
    });

    it('stands the weeds as the grass clump and the clover patch on it meanwhile; a truly flat or hidden row has no spot', () => {
        const layout = room(item('weeds', 1, 1), item('weeds_clover', 3, 1), item('rug_round', 5, 1), item('carpet_blossom', 1, 4));
        expect(home3dModelSpots(layout).map(spot => [spot.modelId, spot.flat])).toEqual([
            ['scenery_grass_clump', true], ['scenery_grass_clump', true],
        ]);
    });

    it('stands the three cushions with no model yet as a shipped set\'s floor cushion meanwhile (#6016)', () => {
        const pieces = [item('cushion', 1, 1), item('yarn_cushion', 3, 1), item('pokeball_cushion', 5, 1)];
        const layout = room(...pieces);
        expect(home3dModelSpots(layout).map(spot => [spot.modelId, spot.flat])).toEqual([
            ['ember_floor_cushion', true], ['ember_floor_cushion', true], ['burrow_floor_cushion', true],
        ]);
        // Each held to its own row's cap, the cushions' 0.25 cells, not the stand-in's.
        for (const piece of pieces) {
            expect(home3dModelSpot(layout, piece)!.maxH, piece.furnitureId).toBeCloseTo(FURNITURE_3D_HEIGHTS.flatModelCells[piece.furnitureId]! * cell, 12);
        }
    });

    it('fills its footprint with the model and no more, no taller than its cap allows', () => {
        const cushion = item('cushion', 2, 2);
        const spot = home3dModelSpot(room(cushion), cushion)!;
        // A tall file: the cap holds it, not the footprint.
        const tall = sizeOf(home3dStandModel(file(1, 3), spot));
        expect(tall.y).toBeCloseTo(spot.maxH * FURNITURE_3D_FIT.heightAllowance, 6);
        expect(tall.x).toBeLessThanOrEqual(cell * FURNITURE_3D_FIT.footprintFill + 1e-9);
        // A flat one: the footprint holds it.
        const low = sizeOf(home3dStandModel(file(1, 0.1), spot));
        expect(low.x).toBeCloseTo(cell * FURNITURE_3D_FIT.footprintFill, 6);
        expect(low.y).toBeLessThan(spot.maxH);
    });

    it('stands in the room\'s yard as in the camp, where only beds stood as models before', () => {
        expect(home3dYardStandsModel({ flat: true })).toBe(true);
        expect(home3dYardStandsModel({})).toBe(false);
    });
});

describe('the camp\'s slot for a flat row that stands', () => {
    const field = campTestField();
    const yard = (...placed: PlacedItem[]): RoomLayout => ({ id: EXTERIOR_ID, w: 6, h: 6, placed });

    it('names the slot, fitted to the footprint whatever the row\'s size, held to its cap, its picture never drawn', () => {
        const weeds = item('weeds', 1, 1);
        const blanket = item('picnic_blanket', 3, 3);
        const mat = item('fiber_mat', 0, 4);
        const [w, b, m] = camp3dYardPieces(yard(weeds, blanket, mat), FLAT_YARD_ORIGIN, field);
        expect(camp3dPieceModelId(weeds, null)).toBe('scenery_grass_clump');
        // The landscape's clump carries its own size; on a yard cell it is fitted as the room fits it.
        expect(MODEL_REGISTRY.scenery_grass_clump.fitted).toBeUndefined();
        expect(w.model).toMatchObject({ id: 'scenery_grass_clump', fitted: true, spot: { flat: true, w: cell, d: cell } });
        expect(w.model!.spot!.maxH).toBeCloseTo(furniture3dFlatModelWorld({ id: 'weeds' })!, 12);
        expect(w.piece).toMatchObject({ kind: 'floor', pictureless: true });
        // Not shipped: its own slot is asked, and the library stands nothing for a placeholder.
        expect(b.model).toMatchObject({ id: 'picnic_blanket', fitted: true, spot: { flat: true, w: 2 * cell, d: 2 * cell } });
        expect(b.piece).toMatchObject({ kind: 'floor', pictureless: true });
        // A truly flat rug: its picture, no slot.
        expect(m.model).toBeNull();
        expect('pictureless' in m.piece).toBe(false);
    });

    it('stands a cushion with no model yet as its stand-in, fitted and held to the cushion\'s own cap (#6016)', () => {
        // The cushions are indoor rows, so the placement rule keeps them out of a yard today; this is the slot one would stand.
        const pieces = [item('cushion', 0, 0), item('yarn_cushion', 2, 0), item('pokeball_cushion', 4, 0)];
        const entries = camp3dYardPieces(yard(...pieces), FLAT_YARD_ORIGIN, field);
        expect(entries.map(entry => entry.model?.id)).toEqual(['ember_floor_cushion', 'ember_floor_cushion', 'burrow_floor_cushion']);
        for (const [i, entry] of entries.entries()) {
            const id = pieces[i].furnitureId;
            expect(camp3dPieceModelId(pieces[i], null), id).toBe(entry.model!.id);
            expect(entry.model, id).toMatchObject({ fitted: true, spot: { flat: true, w: cell, d: cell } });
            expect(entry.model!.spot!.maxH, id).toBeCloseTo(furniture3dFlatModelWorld({ id })!, 12);
            expect(entry.piece, id).toMatchObject({ pictureless: true });
        }
    });

    it('stands the model on the footprint\'s middle, its base on the ground, no taller than its cap allows', () => {
        const weeds = item('weeds', 2, 2);
        const [entry] = camp3dYardPieces(yard(weeds), FLAT_YARD_ORIGIN, field);
        const slot = entry.model!;
        const stood = camp3dStandYardModel(file(1, 3), slot);
        const box = new THREE.Box3().setFromObject(stood);
        expect(box.min.y).toBeCloseTo(slot.y, 6);
        expect(box.max.y - box.min.y).toBeCloseTo(slot.spot!.maxH * FURNITURE_3D_FIT.heightAllowance, 6);
        const centre = box.getCenter(new THREE.Vector3());
        expect(centre.x).toBeCloseTo(slot.x, 6);
        expect(centre.z).toBeCloseTo(slot.z, 6);
    });

    it('prefetches the slot that stands; the prefetch skips a placeholder itself', () => {
        const ids = camp3dPrefetchModelIds({ house: null, yard: yard(item('weeds', 0, 0), item('picnic_blanket', 2, 2), item('fiber_mat', 5, 5)) });
        expect(ids).toEqual(['scenery_grass_clump', 'picnic_blanket']);
    });
});

const sheets: Home3dSheetLookup = () => undefined;

/** Every picture load, so a spec can say what was never asked. */
function textures(): Home3dTextureSource & { loads: string[] } {
    const loads: string[] = [];
    return {
        loads,
        load: art => {
            loads.push(JSON.stringify(art));
            return Promise.resolve(new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1));
        },
    };
}

/** A model source: a test model for each id in `shipped`, the placeholder for every other, answering when `gate` opens. */
function campSource(shipped: readonly string[], gate: Promise<void> = Promise.resolve()): Camp3dModelSource & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        load: async (id, placeholder) => {
            asked.push(id);
            await gate;
            // A low file, as a blanket or a clump is: its footprint, not its cap, sizes it.
            return shipped.includes(id) ? file(1, 0.2, 1) : placeholder;
        },
    };
}

describe('Camp3dProps — a flat row stands its model or nothing', () => {
    const field = campTestField();
    const weeds = item('weeds', 0, 0);
    const blanket = item('picnic_blanket', 2, 2);
    const blossom = item('carpet_blossom', 0, 4);
    const mat = item('fiber_mat', 5, 5);
    const YARD: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [weeds, blanket, blossom, mat] };
    const facts: PlotFacts = {
        terrainId: 'forest', painting: { key: 'forest-below', image: null, w: 320, h: 320 }, yardOrigin: FLAT_YARD_ORIGIN, yard: YARD, house: null, sign: null,
    };

    /** What of a piece is in the group now: its picture or its model. */
    const drawn = (props: Camp3dProps, id: string): THREE.Object3D[] => {
        const out: THREE.Object3D[] = [];
        props.group.traverse(node => { if (node.userData['instanceId'] === id && node.parent === props.group) out.push(node); });
        return out;
    };

    it('never puts the picture in the scene, not while the model loads nor after a miss, and loads no picture for it', async () => {
        let open!: () => void;
        const gate = new Promise<void>(resolve => (open = resolve));
        const source = campSource([], gate);
        const art = textures();
        const props = new Camp3dProps(facts, field, art, { sheets, models: source });
        try {
            // Loading: nothing stands for the flat rows; the truly flat mat is its picture as ever.
            for (const id of [weeds.instanceId, blanket.instanceId, blossom.instanceId]) expect(drawn(props, id), id).toEqual([]);
            expect(drawn(props, mat.instanceId)).toHaveLength(1);
            open();
            await props.settled();
            // A miss (every slot a placeholder here): still nothing.
            for (const id of [weeds.instanceId, blanket.instanceId, blossom.instanceId]) {
                expect(drawn(props, id), id).toEqual([]);
                expect(props.pieceObjects(id), id).toEqual([]);
            }
            // Asked: the clump and the blanket's own slot; the hidden row asks for nothing.
            expect(source.asked.sort()).toEqual(['picnic_blanket', 'scenery_grass_clump']);
            const loaded = art.loads.join('\n');
            for (const def of [weeds, blanket, blossom].map(each => getFurnitureDef(each.furnitureId)!)) {
                expect(loaded, def.id).not.toContain(def.baseTexture);
            }
            expect(props.counts().pieces).toBe(1);
        } finally {
            props.dispose();
        }
    });

    it('stands a shipped model in the picture\'s place, fitted to its footprint under its cap', async () => {
        const source = campSource(['scenery_grass_clump', 'picnic_blanket']);
        const props = new Camp3dProps(facts, field, textures(), { sheets, models: source });
        try {
            await props.settled();
            const [weedsModel] = props.pieceObjects(weeds.instanceId);
            const [blanketModel] = props.pieceObjects(blanket.instanceId);
            expect(props.modelObjects()).toEqual(expect.arrayContaining([weedsModel, blanketModel]));
            const blanketSize = sizeOf(blanketModel);
            expect(blanketSize.x).toBeCloseTo(2 * cell * FURNITURE_3D_FIT.footprintFill, 6);
            expect(blanketSize.y).toBeLessThanOrEqual(furniture3dFlatModelWorld({ id: 'picnic_blanket' })! * FURNITURE_3D_FIT.heightAllowance + 1e-9);
            expect(sizeOf(weedsModel).y).toBeLessThanOrEqual(furniture3dFlatModelWorld({ id: 'weeds' })! * FURNITURE_3D_FIT.heightAllowance + 1e-9);
            // The hidden row still draws nothing; the picture of neither model's piece is anywhere.
            expect(props.pieceObjects(blossom.instanceId)).toEqual([]);
            expect(props.pieceMeshes().map(mesh => mesh.userData['instanceId'])).not.toContain(weeds.instanceId);
            expect(props.counts()).toMatchObject({ pieces: 3, models: 2 });
        } finally {
            props.dispose();
        }
    });
});

/** The room's build with a picture for every piece, so a picture that shows would show. */
function buildRoom(layout: RoomLayout): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null),
        yard: null,
    }, textures());
}

function roomSource(shipped: readonly string[], gate: Promise<void> = Promise.resolve()): Home3dModelSource & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        load: async id => {
            asked.push(id);
            await gate;
            return shipped.includes(id) ? file(1, 0.6, 1) : null;
        },
    };
}

describe('Home3dRoom — a flat row stands its model or nothing', () => {
    /** Is the piece's picture drawn: its mesh in the room, its material shown? */
    const pictureShown = (view: Home3dRoom, id: string): boolean => {
        const mesh = view.group.getObjectByName(`home-3d-floor:${id}`) as THREE.Mesh | undefined;
        return !!mesh && (mesh.material as THREE.Material).visible;
    };

    it('holds the picture hidden from the first frame, while the model loads and after a miss, and draws a hidden row nothing', async () => {
        const ring = item('fairy_ring', 1, 2);
        const blossom = item('carpet_blossom', 4, 2);
        const rug = item('rug_round', 6, 3);
        const layout: RoomLayout = { id: 'main', w: 10, h: 8, placed: [ring, blossom, rug] };
        const view = buildRoom(layout);
        let open!: () => void;
        const source = roomSource([], new Promise<void>(resolve => (open = resolve)));
        try {
            expect(pictureShown(view, ring.instanceId)).toBe(false);
            expect(pictureShown(view, blossom.instanceId)).toBe(false);
            view.syncModels(home3dModelSpots(layout), source);
            expect(pictureShown(view, ring.instanceId)).toBe(false);
            open();
            await settle();
            expect(source.asked).toEqual(['fairy_ring']);
            expect(view.modelled()).toEqual([]);
            expect(pictureShown(view, ring.instanceId)).toBe(false);
            expect(view.pieceObjects(ring.instanceId)).toEqual([]);
            expect(view.pieceObjects(blossom.instanceId)).toEqual([]);
            // A truly flat rug is its picture, as ever (it shows once its art is in).
            expect(view.group.getObjectByName(`home-3d-floor:${rug.instanceId}`)).toBeDefined();
            expect(((view.group.getObjectByName(`home-3d-floor:${rug.instanceId}`) as THREE.Mesh).material as THREE.Material).visible).toBe(true);
        } finally {
            view.dispose();
        }
    });

    it('stands a shipped model in the room and in the room\'s yard', async () => {
        const cushion = item('cushion', 1, 2);
        const room: RoomLayout = { id: 'main', w: 10, h: 8, placed: [cushion] };
        const weeds = item('weeds', 2, 2);
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 8, h: 8, placed: [weeds] };
        // The cushion stands its stand-in, the ember set's floor cushion (#6016).
        for (const [layout, piece, slot] of [[room, cushion, 'ember_floor_cushion'], [yard, weeds, 'scenery_grass_clump']] as const) {
            const view = buildRoom(layout);
            const source = roomSource([slot]);
            try {
                view.syncModels(home3dModelSpots(layout), source);
                await settle();
                expect(view.modelled(), slot).toEqual([piece.instanceId]);
                expect(pictureShown(view, piece.instanceId), slot).toBe(false);
                const holder = view.group.getObjectByName(`home-3d-model:${piece.instanceId}`)!;
                expect(sizeOf(holder).y, slot).toBeLessThanOrEqual(furniture3dFlatModelWorld({ id: piece.furnitureId })! * FURNITURE_3D_FIT.heightAllowance + 1e-9);
            } finally {
                view.dispose();
            }
        }
    });

    it('keeps a hidden row\'s cells: the empty-handed cursor finds it there to lift or store', () => {
        const blossom = item('carpet_blossom', 4, 2);
        const layout: RoomLayout = { id: 'main', w: 10, h: 8, placed: [blossom] };
        expect(home3dEmptyHandCursor(layout, { x: 4, y: 2 }).instanceId).toBe(blossom.instanceId);
    });
});

describe('Home3dCursor — a flat row in hand', () => {
    const layout: RoomLayout = { id: 'main', w: 10, h: 8, placed: [] };
    const noArt = { load: () => Promise.reject(new Error('no art in this spec')) };

    function holding(furnitureId: string): Home3dCursorState {
        const held: PlacedItem = { ...item(furnitureId, 2, 2), instanceId: 'home-3d-ghost' };
        const piece = home3dPiece(layout, held)!;
        const size = footprintSize(getFurnitureDef(furnitureId)!, held);
        return { rect: home3dCursorRect(layout, { x: 2, y: 2 }, size.w, size.h), valid: true, ghost: { piece, art: null, item: held } };
    }

    const pictures = (cursor: Home3dCursor): THREE.Object3D[] => {
        const out: THREE.Object3D[] = [];
        cursor.group.traverse(node => { if (node.name === 'home-3d-ghost') out.push(node); });
        return out;
    };

    it('shows the footprint\'s fill only while no model stands for it, with no model source or a placeholder slot', async () => {
        const none = new Home3dCursor(layout, noArt);
        none.set(holding('carpet_blossom'));
        expect(none.ghostKind).toBeNull();
        expect(pictures(none)).toEqual([]);
        expect(none.fillMesh).not.toBeNull();
        none.dispose();

        const placeholder: Home3dGhostModels = () => ({ key: 'picnic_blanket:0', stand: () => Promise.resolve(null), place: () => undefined });
        const cursor = new Home3dCursor(layout, noArt, placeholder);
        cursor.set(holding('picnic_blanket'));
        await settle();
        expect(cursor.ghostKind).toBeNull();
        expect(pictures(cursor)).toEqual([]);
        expect(cursor.fillMesh).not.toBeNull();
        cursor.dispose();
    });

    it('stands its model as the ghost once one comes, and a truly flat rug stays its picture', async () => {
        const model = file(1, 0.5);
        const models: Home3dGhostModels = () => ({ key: 'scenery_grass_clump:0', stand: () => Promise.resolve(model), place: () => undefined });
        const cursor = new Home3dCursor(layout, noArt, models);
        cursor.set(holding('weeds'));
        await settle();
        expect(cursor.ghostKind).toBe('model');
        cursor.dispose();

        const flat = new Home3dCursor(layout, noArt);
        flat.set(holding('rug_round'));
        expect(flat.ghostKind).toBe('picture');
        flat.dispose();
    });
});

describe('a truly flat rug drawn at the 2D view\'s slant, stretched to its footprint', () => {
    const layout: RoomLayout = { id: 'main', w: 10, h: 8, placed: [] };

    it('lays the round rug and the fiber mat over their whole footprints, square to it', () => {
        for (const id of ['rug_round', 'fiber_mat']) {
            const placed = item(id, 2, 3);
            const def = getFurnitureDef(id)!;
            const piece = home3dPiece(layout, placed)!;
            const centre = gridToWorld(homeGrid(layout), 2 + def.footprint.w / 2, 3 + def.footprint.h / 2);
            expect(piece, id).toMatchObject({ kind: 'floor', w: def.footprint.w * cell, h: def.footprint.h * cell });
            expect(piece.x, id).toBeCloseTo(centre.x, 12);
            expect(piece.z, id).toBeCloseTo(centre.z, 12);
            // The art is shallower than its footprint: that is the slant the stretch undoes.
            expect(def.art!.h * HOME_3D_WORLD_PER_PX, id).toBeLessThan(piece.h);
        }
    });

    it('leaves every other flat row at its art\'s own depth, its bottom edge on the footprint\'s front', () => {
        const placed = item('rug_long', 2, 3);
        const def = getFurnitureDef('rug_long')!;
        const piece = home3dPiece(layout, placed)!;
        expect(piece.h).toBeCloseTo(def.art!.h * HOME_3D_WORLD_PER_PX, 12);
        const front = gridToWorld(homeGrid(layout), 0, 3 + def.footprint.h).z;
        expect(piece.z + piece.h / 2).toBeCloseTo(front, 12);
    });
});

describe('the coverage list reads the flat rows as the views stand them', () => {
    const rows = new Map(furniture3dCoverage().map(row => [row.id, row]));

    it('names the slot each flat row stands as, its picture never drawn, and the hidden row\'s nothing', () => {
        expect(rows.get('picnic_blanket')!.yard).toMatchObject({ kind: 'model-pending', modelId: 'picnic_blanket', pictureless: true });
        expect(rows.get('fairy_ring')!.room).toMatchObject({ kind: 'model-pending', modelId: 'fairy_ring', slot: 'room', pictureless: true });
        expect(rows.get('cushion')!.room).toMatchObject({ kind: 'model', modelId: 'ember_floor_cushion', pictureless: true });
        expect(rows.get('yarn_cushion')!.room).toMatchObject({ kind: 'model', modelId: 'ember_floor_cushion', pictureless: true });
        expect(rows.get('pokeball_cushion')!.room).toMatchObject({ kind: 'model', modelId: 'burrow_floor_cushion', pictureless: true });
        expect(rows.get('weeds')!.yard).toMatchObject({ kind: 'model', modelId: 'scenery_grass_clump', pictureless: true });
        expect(rows.get('weeds_clover')!.yard).toMatchObject({ kind: 'model', modelId: 'scenery_grass_clump', pictureless: true });
        expect(rows.get('carpet_blossom')!.room).toEqual({ kind: 'floor-decal', slotless: false, pictureless: true });
        expect(rows.get('rug_round')!.room).toEqual({ kind: 'floor-decal', slotless: false });
    });

    it('names the blanket\'s own slot once it ships', () => {
        const [row] = furniture3dCoverage([getFurnitureDef('picnic_blanket')!], shipping('picnic_blanket'));
        expect(row.yard).toMatchObject({ kind: 'model', modelId: 'picnic_blanket', pictureless: true });
    });
});
