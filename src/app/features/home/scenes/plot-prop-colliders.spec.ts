import { describe, expect, it } from 'vitest';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { INTENT_FACING, campHouse, campSolidBoxes, mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { WALKER_BODY_PX, walkerBodyBox } from '../../../shared/class/walker-body';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    PLOT_PROP_COLLIDER_TERRAINS,
    hasPlotPropColliders,
} from '../../../shared/config/camp-3d-pilot.config';
import { campDressingItems } from '../config/camp-dressing.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES, getHouse } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { CAMP_IDS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { HOME_TIER_COUNT } from '../../../shared/config/home.config';
import { cellKey, exteriorSize, yardDoorCell } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { ColliderSpec, MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseSolidBox, yardOrigin } from './base-ground';
import {
    fitHouseModel,
    houseColliderBoxes,
    isStandingPiece,
    liesFlat,
    plotPropColliders,
    reachesDoor,
    scaleHouseModel,
    yardPieceBox,
} from './plot-prop-colliders';
import type { PlotPropColliderInput } from './plot-prop-colliders';
import {
    houseModelCentreX,
    houseModelFootprintPx,
    houseModelSetbackWorld,
    withHouseModel,
} from '../lib/house-model-footprint';
import { camp3dHouseModelId } from '../lib/camp-model-ids';
import { PACK_HOUSES } from '../config/pack-houses.config';
import { waresStallCollider, waresStallFor } from '../config/wares-stall';
import { HOUSE_MODEL_HALF_EXTENTS } from '../config/house-model-bounds.generated';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, houseModelId } from '../../../shared/config/model-registry';

/**
 * The pilot camp's prop colliders (ticket #3303 step 3): the box maths, the
 * door gap, which pieces stand, and the guard that keeps a yard from ever
 * sealing the camp — proved with `station-reach.ts`'s own 2px flood, not the
 * module's 4px one, so the guard is checked by something it does not share.
 */

const { doorGapPx, pieceInsetPx } = BALANCE.plotPropColliders;
const BODY = walkerBodyBox(WALKER_BODY_PX, WALKER_BODY_PX);

function marker(id: TerrainId, name: string): MapPoint {
    const point = terrainObstacles(id).stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** The walker's 16px feet box at a sprite position. */
function bodyAt(point: MapPoint): MapRect {
    return {
        x: point.x + BODY.dx - BODY.halfWidth,
        y: point.y + BODY.dy - BODY.halfHeight,
        w: WALKER_BODY_PX,
        h: WALKER_BODY_PX,
    };
}

/**
 * What `PlotScene.refreshPropColliders` hands the module on this camp: the
 * structure with its own model's ground at the size it stands at here
 * (`campHouse`: `withHouseModel`, fitted by `fitHouseModel`), as the plot
 * hands it whenever the owner's structure is the one drawn.
 */
function campInput(id: TerrainId, house: HouseDef | null, placed: PlacedItem[], tier: number): PlotPropColliderInput {
    const fixture = terrainObstacles(id);
    const door = marker(id, 'house');
    const terrain = terrainFor(id);
    return {
        door,
        house: house ? campHouse(id, door, house) : null,
        placed,
        origin: yardOrigin(door, tier),
        map: { colliders: fixture.colliders, widthPx: fixture.mapWidth, heightPx: fixture.mapHeight },
        spawn: marker(id, 'spawn'),
        stations: [
            marker(id, 'sign'),
            ...(terrain.water ? [marker(id, 'pond')] : []),
        ],
        exit: fixture.exits?.find(rect => rect.name === 'hub'),
    };
}

function crate(x: number, y: number, furnitureId = 'crate', rot: PlacedItem['rot'] = 0): PlacedItem {
    return { instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot, layer: getFurnitureDef(furnitureId)!.layer };
}

describe('the house foot box without a model (#3303 step 3, the fallback)', () => {
    const door = { x: 228, y: 204 };
    const house = getHouse('house')!;

    it('is the rows above the doorway, and the doorway band either side of the gap, down to the art\'s feet', () => {
        // 5×3 footprint, 112px art: 80px wide, the doorway row from y 196
        // (half a cell above the door point) to 204 (the feet).
        expect(house.footprint).toEqual({ w: 5, h: 3 });
        expect(houseColliderBoxes(door, house)).toEqual([
            { x: 188, y: 164, w: 80, h: 32 },
            { x: 188, y: 196, w: 40 - doorGapPx / 2, h: 8 },
            { x: 228 + doorGapPx / 2, y: 196, w: 40 - doorGapPx / 2, h: 8 },
        ]);
        // The top box IS what the yard refuses to pieces.
        expect(houseColliderBoxes(door, house)[0]).toEqual(houseSolidBox(door, house));
    });

    it('never reaches below the art\'s feet, nor wider than the footprint or the art', () => {
        for (const def of HOUSES) {
            const boxes = houseColliderBoxes(door, def);
            const width = Math.min(def.footprint.w * CELL_PX, def.art.w);
            for (const box of boxes) {
                expect(box.y + box.h, def.id).toBeLessThanOrEqual(door.y);
                expect(box.x, def.id).toBeGreaterThanOrEqual(door.x - width / 2);
                expect(box.x + box.w, def.id).toBeLessThanOrEqual(door.x + width / 2);
            }
        }
        // Art narrower than its footprint narrows the box with it.
        const narrow = houseColliderBoxes(door, { art: { w: 40, h: 64 }, footprint: { w: 5, h: 3 } });
        expect(narrow[0]).toEqual({ x: 208, y: 164, w: 40, h: 32 });
    });

    it('leaves a door-width gap the walker steps into, and only there', () => {
        for (const def of HOUSES) {
            const boxes = houseColliderBoxes(door, def);
            // Standing on the door point, and stepping half a cell up into the doorway.
            for (const at of [door, { x: door.x, y: door.y - CELL_PX / 2 }]) {
                expect(boxes.some(box => overlaps(bodyAt(at), box)), `${def.id} at (${at.x},${at.y})`).toBe(false);
            }
            // Half a gap to either side, the body meets a jamb.
            const off = doorGapPx / 2;
            for (const x of [door.x - off, door.x + off]) {
                expect(boxes.some(box => overlaps(bodyAt({ x, y: door.y - CELL_PX / 2 }), box)), `${def.id} x=${x}`).toBe(true);
            }
            // And no further: the row above the doorway is wall all the way across.
            expect(boxes.some(box => overlaps(bodyAt({ x: door.x, y: door.y - CELL_PX }), box)), def.id).toBe(true);
        }
    });

    it('is a gap wider than the walker, so stepping in is not a squeeze', () => {
        expect(doorGapPx).toBeGreaterThan(WALKER_BODY_PX);
    });
});

describe('the house is the ground its 3D model stands on (owner playtest 2026-11-21)', () => {
    const door = { x: 228, y: 204 };
    const worldPerPx = HOME_3D.cellWorld / CELL_PX;

    it('every structure ships a model with a measured footprint', () => {
        for (const def of HOUSES) {
            const id = houseModelId(def.id);
            expect(MODEL_REGISTRY[id as keyof typeof MODEL_REGISTRY]?.status, id).toBe('shipped');
            expect(HOUSE_MODEL_HALF_EXTENTS[id], id).toBeDefined();
            expect(withHouseModel(def).model, id).not.toBeNull();
        }
        // …and no measured row is for a model nothing stands.
        for (const id of Object.keys(HOUSE_MODEL_HALF_EXTENTS)) {
            expect(HOUSES.some(def => houseModelId(def.id) === id), id).toBe(true);
        }
    });

    it('is one box, the model\'s width on its middle column, from the door line back by its depth', () => {
        for (const def of HOUSES) {
            const house = withHouseModel(def);
            const model = house.model!;
            const boxes = houseColliderBoxes(door, house);
            expect(boxes, def.id).toEqual([{
                x: houseModelCentreX(door, def) - model.halfW,
                y: door.y - model.depth,
                w: model.halfW * 2,
                h: model.depth,
            }]);
            // The 3D view stands the model's front on that same line: its
            // origin set back by half the depth the box is deep.
            expect(houseModelSetbackWorld(houseModelId(def.id)) * 2, def.id).toBeCloseTo(model.depth * worldPerPx, 9);
        }
        // The plain house: its file is 0.428 x 0.487 at 3 world units, with
        // the door on the file's +X, so it stands a quarter turn round
        // (`frontYaw`, owner 2026-11-24): 94 px wide on the door, 82 px deep.
        const plain = houseModelFootprintPx('house_house')!;
        expect(plain.halfW * 2).toBeCloseTo(0.487 * 2 * 3 * 32, 6);
        expect(plain.depth).toBeCloseTo(0.428 * 2 * 3 * 32, 6);
        expect(houseModelSetbackWorld('house_house')).toBeCloseTo(0.428 * 3, 9);
        // An unturned row reads the file's own axes.
        const dome = houseModelFootprintPx('house_dome')!;
        expect(dome.halfW * worldPerPx).toBeCloseTo(HOUSE_MODEL_HALF_EXTENTS['house_dome'].x * MODEL_REGISTRY.house_dome.scale, 9);
        expect(dome.depth * worldPerPx).toBeCloseTo(HOUSE_MODEL_HALF_EXTENTS['house_dome'].z * 2 * MODEL_REGISTRY.house_dome.scale, 9);
        // The dome and the hut stand their art's middle, not the door, on the model's middle.
        expect(houseModelCentreX(door, getHouse('dome')!)).toBe(door.x + 56 - 67);
    });

    it('stops the walker on the doorstep: no step into the doorway, the door point and the porch open', () => {
        for (const def of HOUSES) {
            const boxes = houseColliderBoxes(door, withHouseModel(def));
            const hits = (at: MapPoint) => boxes.some(box => overlaps(bodyAt(at), box));
            expect(hits(door), `${def.id}: the door point`).toBe(false);
            expect(hits({ x: door.x, y: door.y + CELL_PX }), `${def.id}: the porch`).toBe(false);
            // A single px into the doorway, the body is in the house.
            expect(hits({ x: door.x, y: door.y - 1 }), `${def.id}: into the doorway`).toBe(true);
            expect(hits({ x: door.x, y: door.y - CELL_PX / 2 }), `${def.id}: half a cell in`).toBe(true);
        }
    });

    it('collides with the model the camp will stand: the owner\'s own structure first, then the one drawn', () => {
        // A hero house whose sheets are not up yet is drawn as the plain house but stands its own model.
        const hero = HOUSES.find(def => def.id.startsWith('h1s'))!;
        expect(camp3dHouseModelId({ structure: 'house', intended: hero.id })).toBe(houseModelId(hero.id));
        expect(camp3dHouseModelId({ structure: 'house' })).toBe('house_house');
    });
});

describe('the house model fits the camp it stands on (owner 2026-11-21)', () => {
    const scaleOf = (id: TerrainId, house: HouseDef) => {
        const door = marker(id, 'house');
        const fittedModel = campHouse(id, door, house).model!;
        return fittedModel.halfW / withHouseModel(house).model!.halfW;
    };

    it('stands full size wherever the full model keeps every route open', () => {
        // Spring's road sign stood just behind the house until it moved off
        // the 15×15 yard (#4606); with it gone the full model fits there too.
        for (const id of ['forest', 'spring'] as const) {
            for (const house of HOUSES) expect(scaleOf(id, house), `${id} ${house.id}`).toBe(1);
        }
    });

    it('stands smaller where full size would cut a route, never below the last rung, and keeps its box', () => {
        const rungs = BALANCE.plotPropColliders.houseFitScales;
        // No camp is this narrow today: the Forest with a wall either side of its house, and somewhere to go behind it.
        const house = withHouseModel(getHouse('house')!);
        const bare = campInput('forest', null, [], 1);
        const { door } = bare;
        const depth = house.model!.depth;
        const inGap = (gap: number) => {
            const wall = { y: door.y - depth, h: depth, w: 200 };
            const walls = [{ ...wall, kind: 'rect' as const, x: door.x - gap - wall.w }, { ...wall, kind: 'rect' as const, x: door.x + gap }];
            return { ...bare, house, map: { ...bare.map, colliders: [...bare.map.colliders, ...walls] }, stations: [...bare.stations, { x: door.x, y: door.y - depth - 3 * CELL_PX }] };
        };
        const { halfW } = house.model!;
        const fits = Array.from({ length: 30 }, (_, i) => inGap(halfW + i * 2)).map(input => ({ input, scale: fitHouseModel(input) }));
        const smaller = fits.filter(({ scale }) => scale < 1);
        expect(smaller.length).toBeGreaterThan(0);
        expect(fits.at(-1)!.scale).toBe(1);
        for (const { input, scale } of smaller) {
            expect(rungs.some(rung => Math.abs(rung - scale) < 1e-9)).toBe(true);
            expect(plotPropColliders({ ...input, house: scaleHouseModel(house, scale) }).house).not.toEqual([]);
        }
    });

    it('stands every farmhouse of the packs solid on every camp, each wider than the last', () => {
        for (const id of CAMP_IDS) {
            const stall = waresStallFor(id);
            const widths = Object.keys(PACK_HOUSES).map(model => {
                const bare = campInput(id, null, [], 4);
                const house = { ...getHouse('house')!, model: houseModelFootprintPx(model) };
                const input = {
                    ...bare, house,
                    map: { ...bare.map, colliders: [...bare.map.colliders, ...(stall ? [waresStallCollider(stall)] : [])] },
                    stations: [...bare.stations, ...(stall ? [stall] : [])],
                };
                const fitted = scaleHouseModel(house, fitHouseModel(input));
                expect(plotPropColliders({ ...input, house: fitted }).house.length, `${id} ${model}`).toBeGreaterThan(0);
                return fitted.model!.halfW / 32;
            });
            expect(widths, id).toEqual(Object.values(PACK_HOUSES).map(({ halfX }) => halfX));
        }
    });

    it('is 1 for a structure with no model, and scaling scales the ground the walker meets', () => {
        const tent = getHouse('tent')!;
        expect(fitHouseModel({ ...campInput('forest', null, [], 1), house: tent })).toBe(1);
        const model = withHouseModel(tent);
        expect(scaleHouseModel(model, 0.5).model).toEqual({ halfW: model.model!.halfW / 2, depth: model.model!.depth / 2 });
        expect(scaleHouseModel(model, 1)).toBe(model);
    });
});

describe('which yard pieces stand, and their boxes', () => {
    const origin = { x: 100, y: 200 };

    it('a standing piece is its footprint inset on every side', () => {
        expect(yardPieceBox(crate(2, 3), origin)).toEqual({
            x: 100 + 2 * CELL_PX + pieceInsetPx,
            y: 200 + 3 * CELL_PX + pieceInsetPx,
            w: CELL_PX - pieceInsetPx * 2,
            h: CELL_PX - pieceInsetPx * 2,
        });
        // A 2×1 bench turned a quarter stands on 1×2 cells.
        expect(yardPieceBox(crate(0, 0, 'bench', 1), origin)).toEqual({
            x: 100 + pieceInsetPx,
            y: 200 + pieceInsetPx,
            w: CELL_PX - pieceInsetPx * 2,
            h: CELL_PX * 2 - pieceInsetPx * 2,
        });
        expect(yardPieceBox(crate(0, 0, 'bench', 0), origin)).toMatchObject({ w: CELL_PX * 2 - pieceInsetPx * 2, h: CELL_PX - pieceInsetPx * 2 });
        expect(yardPieceBox(crate(0, 0, 'tree_town', 0), origin)).toMatchObject({ w: 4 * CELL_PX - pieceInsetPx * 2, h: 3 * CELL_PX - pieceInsetPx * 2 });
    });

    it('stands a piece off the grid where it is, sized by its heading (doc 73 H1)', () => {
        expect(yardPieceBox(crate(2.5, 3.25), origin)).toMatchObject({
            x: 100 + 2.5 * CELL_PX + pieceInsetPx,
            y: 200 + 3.25 * CELL_PX + pieceInsetPx,
        });
        // The bench's heading is the pose: 90° is the quarter-turn whatever rot says.
        expect(yardPieceBox({ ...crate(0, 0, 'bench', 1), heading: 90 }, origin))
            .toMatchObject({ w: CELL_PX - pieceInsetPx * 2, h: CELL_PX * 2 - pieceInsetPx * 2 });
    });

    it('never a floor tile, a rug, a flower bed or a crop bed', () => {
        for (const id of ['flowers_town_1', 'flowers_daisy_wild', 'flowerbed', 'crop_bed_reviver', 'weeds', 'tile_wonder', 'picnic_blanket', 'fiber_mat']) {
            const def = getFurnitureDef(id);
            expect(def, id).toBeDefined();
            expect(isStandingPiece(def!), id).toBe(false);
            expect(yardPieceBox(crate(0, 0, id), origin), id).toBeNull();
        }
        for (const id of ['crate', 'well', 'bench', 'hedge', 'garden_scarecrow', 'statue_guild']) {
            expect(isStandingPiece(getFurnitureDef(id)!), id).toBe(true);
        }
    });

    it('never a flower or a crop moved onto the object layer, nor a walkable object', () => {
        const flower = getFurnitureDef('flowers_town_3')!;
        const bed = getFurnitureDef('crop_bed_reviver')!;
        const crateDef = getFurnitureDef('crate')!;
        expect(isStandingPiece({ ...flower, layer: 'object', walkable: false })).toBe(false);
        expect(isStandingPiece({ ...bed, layer: 'object', walkable: false })).toBe(false);
        expect(isStandingPiece({ ...crateDef, walkable: true })).toBe(false);
        expect(isStandingPiece({ ...crateDef, layer: 'wall' })).toBe(false);
        expect(isStandingPiece({ ...crateDef, layer: 'surface' })).toBe(false);
    });

    it('an unknown piece stands nowhere', () => {
        expect(yardPieceBox({ furnitureId: 'no-such-piece', x: 0, y: 0, rot: 0 }, origin)).toBeNull();
    });
});

describe('the route guard', () => {
    const id: TerrainId = 'forest';
    const house = getHouse('house')!;
    const tier = 1;
    const door = marker(id, 'house');
    const origin = yardOrigin(door, tier);
    const doorCell = yardDoorCell(exteriorSize(tier));

    it('keeps the house and every piece clear of the routes, in one pass', () => {
        // Two corners of a tier-1 yard, nowhere near the porch.
        const result = plotPropColliders(campInput(id, house, [crate(0, 4), crate(4, 4)], tier));
        expect(result.house).toEqual(houseColliderBoxes(door, campHouse(id, door, house)));
        expect(result.pieces.map(piece => piece.instanceId)).toEqual(['crate-0-4', 'crate-4-4']);
        expect(result.skipped).toEqual([]);
        expect(result.colliders).toEqual([
            ...result.house.map(box => ({ kind: 'rect', ...box })),
            ...result.pieces.map(piece => ({ kind: 'rect', ...piece.box })),
        ]);
    });

    it('draws no house box for a structure that is not drawn', () => {
        const result = plotPropColliders(campInput(id, null, [crate(0, 4)], tier));
        expect(result.house).toEqual([]);
        expect(result.colliders).toHaveLength(1);
    });

    it('a piece in the doorway or on the porch yields; the rest of the yard stays solid', () => {
        const placed = [
            crate(0, 4),
            crate(doorCell.x, doorCell.y),
            crate(doorCell.x, doorCell.y + 1),
            crate(4, 4),
        ];
        const result = plotPropColliders(campInput(id, house, placed, tier));
        expect(result.skipped).toEqual([`crate-${doorCell.x}-${doorCell.y}`, `crate-${doorCell.x}-${doorCell.y + 1}`]);
        expect(result.pieces.map(piece => piece.instanceId)).toEqual(['crate-0-4', 'crate-4-4']);
        expect(result.house).not.toEqual([]);
        // The cells the yielding pieces stand on are where the walker goes in and out.
        expect(overlaps(bodyAt(door), yardPieceBox(placed[1], origin)!)).toBe(true);
        expect(overlaps(bodyAt({ x: door.x, y: door.y + CELL_PX }), yardPieceBox(placed[2], origin)!)).toBe(true);
    });

    it('what stands there besides is solid by the same rule', () => {
        const input = campInput(id, house, [crate(0, 4)], tier);
        const free = yardPieceBox(crate(4, 4), origin)!;
        const porch = yardPieceBox(crate(doorCell.x, doorCell.y + 1), origin)!;
        const result = plotPropColliders({ ...input, besides: [porch, free] });
        expect(result.skipped).toEqual(['besides:0']);
        expect(result.pieces.map(piece => piece.box)).toEqual([yardPieceBox(crate(0, 4), origin), free]);
        expect(liesFlat(crate(0, 4).furnitureId)).toBe(false);
    });

    it('tells a walker with a way to the door from one walled in between overlapping pieces', () => {
        const spot = { x: door.x, y: door.y + CELL_PX * 7 };
        const around = (w: number): MapRect[] => [
            { x: spot.x - 40, y: spot.y - 44, w: 80, h: 16 }, { x: spot.x - 40, y: spot.y + 22, w: 80, h: 16 },
            { x: spot.x - 40, y: spot.y - 44, w: 16, h: 82 }, { x: spot.x + 24, y: spot.y - 44, w: 16, h: w },
        ];
        const input = campInput(id, house, [], tier);
        const reaches = (besides: MapRect[]): boolean => reachesDoor(input, { colliders: besides.map(box => ({ kind: 'rect', ...box })) }, spot);
        expect(reaches([])).toBe(true);
        expect(reaches(around(30))).toBe(true);
        expect(reaches(around(82))).toBe(false);
    });

    it('save order decides which of two pieces yields when either alone would be fine', () => {
        // A wall of crates across the porch row, one cell open: whichever of
        // the two last cells comes FIRST in the save stands; the second, which
        // would close the row, yields. A visitor reading the same save gets
        // the same answer.
        const size = exteriorSize(4);
        const bigOrigin = yardOrigin(door, 4);
        const row = yardDoorCell(size).y + 2;
        const refused = blockedYardCells({
            size, origin: bigOrigin, door, house,
            colliders: terrainObstacles(id).colliders,
            mapWidthPx: terrainObstacles(id).mapWidth,
            mapHeightPx: terrainObstacles(id).mapHeight,
        });
        const wall: PlacedItem[] = [];
        for (let x = 0; x < size.w; x++) if (!refused.has(cellKey(x, row))) wall.push(crate(x, row));
        const forward = plotPropColliders(campInput(id, house, wall, 4));
        const backward = plotPropColliders(campInput(id, house, [...wall].reverse(), 4));
        expect(plotPropColliders(campInput(id, house, wall, 4))).toEqual(forward);
        expect(forward.skipped.length).toBeGreaterThan(0);
        expect(backward.skipped.length).toBeGreaterThan(0);
        expect(forward.pieces.length + forward.skipped.length).toBe(wall.length);
    });

    it('drops the house box too, when the house itself would cut a route', () => {
        // The door put just below the spawn: the foot box would stand on the
        // arrival point, so the house goes without one.
        const spawn = marker(id, 'spawn');
        const input = { ...campInput(id, house, [], tier), door: { x: spawn.x, y: spawn.y + 24 } };
        expect(houseColliderBoxes(input.door, withHouseModel(house)).some(box => overlaps(bodyAt(spawn), box))).toBe(true);
        expect(plotPropColliders(input).house).toEqual([]);
    });
});

describe.each(PLOT_PROP_COLLIDER_TERRAINS.map(id => [id] as const))(
    '%s: a full largest-tier yard never seals the camp',
    id => {
        const tier = HOME_TIER_COUNT - 1;
        const size = exteriorSize(tier);
        const door = marker(id, 'house');
        const origin = yardOrigin(door, tier);
        const fixture = terrainObstacles(id);
        const terrain = terrainFor(id);
        const spawn = marker(id, 'spawn');
        const exit = fixture.exits!.find(rect => rect.name === 'hub')!;
        const signs = [marker(id, 'sign')];
        const targets: PromptTarget[] = [
            { key: 'door', ...door },
            { key: 'sign', ...signs[0] },
            ...(terrain.water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
        ];

        it.each(HOUSES.map(house => [house.id, house] as const))('with the %s standing', (_name, house) => {
            // Every cell the yard lets a piece stand on, a crate: more than any
            // tier's slot cap, so whatever the owner builds is a subset.
            const blocked = blockedYardCells({
                size, origin, door, house,
                colliders: fixture.colliders,
                mapWidthPx: fixture.mapWidth,
                mapHeightPx: fixture.mapHeight,
            });
            const placed: PlacedItem[] = [];
            for (let y = 0; y < size.h; y++) {
                for (let x = 0; x < size.w; x++) if (!blocked.has(cellKey(x, y))) placed.push(crate(x, y));
            }
            expect(placed.length).toBeGreaterThan(BALANCE.homeExteriorSlotsByTier[tier]);

            const result = plotPropColliders(campInput(id, house, placed, tier));
            expect(result.house, 'the house keeps its box on the pilot camp').toEqual(houseColliderBoxes(door, campHouse(id, door, house)));
            // A wide camp keeps most of a full yard solid. A one-path camp
            // (the Garden: its yard IS the 72-88 px path) must yield most of it
            // to the route, yet still stands at least a full tier's worth.
            expect(result.pieces.length, 'most of a full yard still stands').toBeGreaterThan(placed.length / 2);
            expect(result.skipped.length, 'a yard that full has to yield somewhere').toBeGreaterThan(0);

            // The independent 2px flood, with exactly the boxes the scene stands up.
            const reach = mapReach(fixture, spawn, undefined, result.colliders);
            expect(reach.standable(spawn), 'spawn').toBe(true);
            expect(reach.standable(door), 'the door point').toBe(true);
            expect(reach.standable({ x: door.x, y: door.y + CELL_PX }), 'the porch').toBe(true);
            expect(reach.approach(door).octants, 'the door, from the front').toContain('S');
            // The spot below each sign wherever the bare camp has it: the plot
            // sign's own is in Forest's scenery band before any yard exists.
            const bare = mapReach(fixture, spawn);
            for (const sign of signs) {
                const below = { x: sign.x, y: sign.y + CELL_PX };
                expect(reach.approach(sign).octants.length, `sign (${sign.x},${sign.y})`).toBeGreaterThan(0);
                expect(reach.standable(below), `below sign (${sign.x},${sign.y})`).toBe(bare.standable(below));
            }
            for (const target of targets) {
                expect(reach.promptSpot(target.key, targets), `'${target.key}' never offered`).not.toBeNull();
            }
            const walked = reach.walkInto(spawn, exit, INTENT_FACING[terrain.descriptor.exits['hub']!.intent!]);
            expect(walked.arrived, `the road home stopped at (${walked.end.x},${walked.end.y})`).toBe(true);
        });

        it('is a pilot terrain, and the house boxes are what the reach specs flood with', () => {
            expect(hasPlotPropColliders(id)).toBe(true);
            for (const house of HOUSES) {
                for (const box of houseColliderBoxes(door, campHouse(id, door, house))) expect(campSolidBoxes(id, door)).toContainEqual(box);
            }
        });
    },
);

describe('the camp\'s campfire (owner 2026-11-04)', () => {
    const id: TerrainId = 'forest';

    function withDressing(tier: number, placed: PlacedItem[] = []): PlotPropColliderInput {
        const house = tier === 0 ? getHouse('tent')! : getHouse('house')!;
        return { ...campInput(id, house, placed, tier), dressing: campDressingItems(id, exteriorSize(tier)) };
    }

    it.each(Array.from({ length: HOME_TIER_COUNT }, (_, tier) => tier))('stands solid by the tent at tier %i, routes open', tier => {
        const input = withDressing(tier);
        const result = plotPropColliders(input);
        expect(result.dressing.map(piece => piece.instanceId)).toEqual(['dressing:campfire']);
        const box = yardPieceBox(input.dressing![0], input.origin)!;
        expect(result.dressing[0].box).toEqual(box);
        expect(result.colliders).toContainEqual({ kind: 'rect', ...box });
    });

    it('yields to a piece the owner already put on its cells', () => {
        const fire = campDressingItems(id, exteriorSize(1))[0];
        const result = plotPropColliders(withDressing(1, [crate(fire.x, fire.y)]));
        expect(result.dressing).toEqual([]);
        expect(result.pieces.map(piece => piece.instanceId)).toEqual([`crate-${fire.x}-${fire.y}`]);
    });

    it('is the pilot\'s alone: a ground without solid props has none', () => {
        // Every camp is on the pilot (2026-11-05); an id off it (a stored
        // friend area from before then) dresses nothing.
        const off: TerrainId[] = ['sacred-field' as TerrainId, ...(CAMP_IDS as readonly TerrainId[]).filter(terrain => !hasPlotPropColliders(terrain))];
        for (const terrain of off) expect(campDressingItems(terrain, exteriorSize(1))).toEqual([]);
    });
});

describe('a round wall on the map', () => {
    it('closes the ground it covers, and not the corners of the square around it', () => {
        const wall = { cx: 100, cy: 100, r: 40 };
        const walks = (collider: ColliderSpec, spot: MapPoint): boolean => reachesDoor({
            door: { x: 20, y: 20 }, house: null, placed: [], origin: { x: 0, y: 0 }, spawn: { x: 20, y: 36 }, stations: [],
            map: { colliders: [collider], widthPx: 200, heightPx: 200 },
        }, { colliders: [] }, spot);
        const corner = { x: 62, y: 54 };
        expect(walks({ kind: 'circle', ...wall }, corner)).toBe(true);
        expect(walks({ kind: 'rect', x: 60, y: 60, w: 80, h: 80 }, corner)).toBe(false);
        expect(walks({ kind: 'circle', ...wall }, { x: 100, y: 92 })).toBe(false);
        // Its edge, on the side.
        expect(walks({ kind: 'circle', ...wall }, { x: 60, y: 92 })).toBe(false);
        expect(walks({ kind: 'circle', ...wall }, { x: 48, y: 92 })).toBe(true);
    });
});

describe('the pilot list', () => {
    it('is every camp, and a ground off it has no prop colliders', () => {
        expect(PLOT_PROP_COLLIDER_TERRAINS).toEqual(['forest', 'cavestop', 'spring', 'cliff']);
        expect(hasPlotPropColliders('cliff', ['forest'])).toBe(false);
        expect(hasPlotPropColliders('cliff', ['cliff'])).toBe(true);
    });
});
