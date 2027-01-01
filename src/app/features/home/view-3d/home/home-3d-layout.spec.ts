import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Home3dCursor } from './home-3d-cursor';
import { Home3dRoom, home3dPieceMesh } from './home-3d-room';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';

import { flatPanelDepth } from '../../../../shared/config/flat-furniture-3d.config';
import { FURNITURE_REGISTRY, getFurnitureDef, rotatedFootprint, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_STYLES } from '../../../../shared/config/home/home-style.config';
import { furniture3dKind } from '../../../../shared/lib/home-layout/furniture-3d-kind';
import { CELL_PX, propDrawBox } from '../../../../shared/lib/home-draw/furniture-draw';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { yardGroundCut } from '../../../../shared/lib/home-draw/yard-ground';
import { decorOnHost } from '../../../../../testing/decor-on-host';
import { home3dFurnitureArt, home3dTurnaroundArt, home3dSurfaceArt, type Home3dSheetLookup, type Home3dArt } from './home-3d-art';
import {
    HOME_3D_WORLD_PER_PX,
    home3dBoxFaces,
    home3dCursorRect,
    home3dEmptyHandCursor,
    home3dFreePoint,
    home3dPickCell,
    home3dPiecesOn,
    home3dPiece,
    home3dPieceCorners,
    home3dPieceTop,
    home3dPieces,
    home3dShell,
    home3dYardShell,
    type Home3dBox,
    type Home3dBoxFace,
    type Home3dCard,
    type Home3dDefLookup,
    type Home3dPiece,
} from './home-3d-layout';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The 3D room is the 2D room in world units (ticket #1583, step 2): these
 * pin that every piece stands where `propDrawBox` says it does in 2D, and
 * that the shell's wall, floor and front are the 2D room's.
 */

const CELL = HOME_3D.cellWorld;
/** Yaws inside a turnaround's ±22.5° view: the camera's is always 0, and a card faces whatever it is given. */
const ANY_YAWS = [-0.35, 0, 0.35];

// Keep the real host id for surfaceHostAt, but pin the art and kind under test.
const CARD_TABLE: FurnitureDef = {
    ...getFurnitureDef('table')!,
    footprint: { w: 2, h: 2 },
    art: { w: 32, h: 32 },
    feet: 0,
    artRot: undefined,
    view3d: 'card',
    boxTop: undefined,
    turnaround: undefined,
};
const cardDefs: Home3dDefLookup = id => (id === CARD_TABLE.id ? CARD_TABLE : getFurnitureDef(id));

function firstDef(match: (def: FurnitureDef) => boolean): FurnitureDef {
    const def = Object.values(FURNITURE_REGISTRY).find(match);
    if (!def) throw new Error('no registry row matches');
    return def;
}

let counter = 0;
function item(furnitureId: string, x: number, y: number, rot: PlacedItem['rot'] = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot, layer: def.layer };
}

function room(placed: PlacedItem[], w = 8, h = 6): RoomLayout {
    return { id: 'main', w, h, placed };
}

/** World x/z of a 2D room point given in px from the room's corner. */
function world(room: RoomLayout, px: number, py: number): { x: number; z: number } {
    return { x: (px / CELL_PX - room.w / 2) * CELL, z: (py / CELL_PX - room.h / 2) * CELL };
}

describe('home 3D shell', () => {
    it('stands the wall face on the line between the wall row and the floor, and opens the front', () => {
        const r = room([], 8, 6);
        const shell = home3dShell(r);
        // Row 0 is the wall (`isWallCell`); its bottom edge is the wall line.
        expect(shell.wallZ).toBeCloseTo(world(r, 0, CELL_PX).z, 12);
        // The floor is rows 1..h-1, one repeat per cell.
        expect(shell.floor.d).toBeCloseTo((r.h - 1) * CELL, 12);
        expect(shell.floor.w).toBeCloseTo(r.w * CELL, 12);
        expect(shell.floor.cells).toEqual({ w: 8, h: 5 });
        expect(shell.floor.z - shell.floor.d / 2).toBeCloseTo(shell.wallZ, 12);
        // The face is the 2D face: two cells.
        expect(shell.faceHeight).toBeCloseTo(2 * CELL, 12);
        // The door is on the front row, where the camera stands.
        expect(shell.door.z).toBeGreaterThan(shell.floor.z);
        expect(shell.span).toBeCloseTo(8 * CELL, 12);
    });
});

describe('home 3D pieces', () => {
    it('stands an object card on its footprint bottom-centre with propDrawBox art size and feet', () => {
        const chair = firstDef(d => d.layer === 'object' && furniture3dKind(d) === 'card' && !d.placeholder);
        const placed = item(chair.id, 3, 2);
        const r = room([placed]);
        const card = home3dPiece(r, placed, cardDefs) as Home3dCard;
        const box = propDrawBox(chair, placed, { x: 0, y: 0 });
        expect(card.kind).toBe('card');
        expect(card.surface).toBe(false);
        // Bottom-centre: the middle of the footprint's width, its front edge.
        const feet = world(r, (placed.x + chair.footprint.w / 2) * CELL_PX, (placed.y + chair.footprint.h) * CELL_PX);
        expect(card.x).toBeCloseTo(feet.x, 12);
        expect(card.z).toBeCloseTo(feet.z, 12);
        // The art's own size, never the footprint's.
        expect(card.w).toBeCloseTo(box.w * HOME_3D_WORLD_PER_PX, 12);
        expect(card.h).toBeCloseTo(box.h * HOME_3D_WORLD_PER_PX, 12);
        expect(card.y).toBeCloseTo(-box.feet * HOME_3D_WORLD_PER_PX, 12);
        // Its drawn footprint (#4819): the picture across, no wider than its footprint, reaching back from its feet.
        const deep = chair.footprint.h * HOME_3D.cellWorld;
        expect(card.shadow).toEqual({
            x: card.x, z: expect.closeTo(card.z - deep / 2, 12), w: expect.closeTo(Math.min(card.w, chair.footprint.w * HOME_3D.cellWorld), 12), d: deep,
        });
    });

    it('drops a card by its feet, so the feet and not the padding meet the floor', () => {
        const def = firstDef(d => d.layer === 'object' && furniture3dKind(d) === 'card' && (d.feet ?? 0) > 0 && !d.artRot);
        const placed = item(def.id, 1, 2);
        const card = home3dPiece(room([placed]), placed) as Home3dCard;
        expect(card.y).toBeCloseTo(-def.feet! * HOME_3D_WORLD_PER_PX, 12);
        expect(card.y).toBeLessThan(0);
    });

    it('hangs a wall piece on the face, centred as the 2D room hangs it', () => {
        const def = firstDef(d => d.layer === 'wall' && !d.placeholder);
        const placed = item(def.id, 2, 0);
        const r = room([placed]);
        const decal = home3dPiece(r, placed)!;
        const shell = home3dShell(r);
        expect(decal.kind).toBe('wall');
        expect(decal.z).toBeGreaterThan(shell.wallZ);
        // A wall panel (#4720): its picture stands its depth class proud of the face.
        const depth = flatPanelDepth(def);
        expect(depth, def.id).not.toBeNull();
        expect(decal).toMatchObject({ panel: { kind: depth, depth: HOME_3D.wallPanel.depth[depth!] } });
        expect(decal.z - shell.wallZ).toBeCloseTo(HOME_3D.wallPanel.depth[depth!], 12);
        const box = propDrawBox(def, placed, { x: 0, y: 0 });
        if (box.h <= 32) expect(decal.y).toBeCloseTo(shell.faceHeight / 2, 12);
        expect(decal.y - decal.h / 2).toBeGreaterThanOrEqual(-1e-9);
    });

    it('lays a rug flat inside its footprint, its picture reaching back from the front edge', () => {
        const def = firstDef(d => d.layer === 'rug');
        const placed = item(def.id, 1, 1);
        const r = room([placed]);
        const decal = home3dPiece(r, placed)!;
        const box = propDrawBox(def, placed, { x: 0, y: 0 });
        expect(decal.kind).toBe('floor');
        expect(decal.y).toBe(HOME_3D.floorLift.rug);
        expect(decal.z + decal.h / 2).toBeCloseTo(world(r, 0, box.y).z, 12);
        expect(decal.x).toBeCloseTo(world(r, box.x, 0).x, 12);
    });

    it('puts floor pieces under rugs', () => {
        expect(HOME_3D.floorLift.floor).toBeLessThan(HOME_3D.floorLift.rug);
        const def = firstDef(d => d.layer === 'floor');
        const placed = item(def.id, 1, 1);
        expect(home3dPiece(room([placed]), placed)!.y).toBe(HOME_3D.floorLift.floor);
    });

    it("stands a surface item on its host's top, in front of the host's card", () => {
        const def = firstDef(d => d.layer === 'surface' && !d.yardOnly);
        const host = item('table', 2, 2);
        const vase = item(def.id, 2, 2);
        const r = room([host, vase]);
        const hostCard = home3dPiece(r, host, cardDefs) as Home3dCard;
        const card = home3dPiece(r, vase, cardDefs) as Home3dCard;
        expect(card.kind).toBe('card');
        expect(card.surface).toBe(true);
        expect(card.y).toBeGreaterThan(0);
        expect(card.y).toBeLessThan(hostCard.h);
        expect(card.z).toBeCloseTo(hostCard.z + HOME_3D.surfaceNudge, 12);
        // Its blob lies on the top it stands on (#4819), under its feet, a flat picture's depth deep.
        const across = Math.min(card.w, def.footprint.w * HOME_3D.cellWorld);
        expect(card.shadow).toEqual({
            x: card.x, y: hostCard.h * HOME_3D.surfaceTopFraction, z: card.z, w: across, d: across * HOME_3D.contactShadow.flatDepthShare,
        });
    });

    it('skips an id the registry does not know, as the 2D room does', () => {
        const r = room([
            item('chair_wood', 1, 2),
            { instanceId: 'ghost-1', furnitureId: 'not-a-piece', x: 3, y: 3, rot: 0, layer: 'object' },
        ]);
        expect(home3dPieces(r).map(piece => piece.furnitureId)).toEqual(['chair_wood']);
    });
});

/**
 * Boxes (doc 58 §2.3, ticket H58-F2). Fixture rows pin the art and cuts
 * independently of registry updates: a `table` with a cut (still a host to
 * `surfaceHostAt`), and a 2×1 cupboard with feet, which the turn tests need.
 */
describe('home 3D boxes (doc 58 §2.3)', () => {
    const PX = HOME_3D_WORLD_PER_PX;
    const TABLE: FurnitureDef = { ...CARD_TABLE, view3d: undefined, boxTop: 10 };
    const CUPBOARD: FurnitureDef = {
        ...TABLE,
        id: 'fixture_cupboard',
        footprint: { w: 2, h: 1 },
        art: { w: 30, h: 28 },
        feet: 2,
        boxTop: 6,
        rotations: 4,
        surfaceSlots: undefined,
    };
    const FIXTURES: Record<string, FurnitureDef> = { table: TABLE, fixture_cupboard: CUPBOARD };
    const defs: Home3dDefLookup = id => FIXTURES[id] ?? getFurnitureDef(id);

    function fixture(furnitureId: string, x: number, y: number, rot: PlacedItem['rot'] = 0): PlacedItem {
        return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot, layer: 'object' };
    }

    function boxAt(placed: PlacedItem, r = room([placed])): Home3dBox {
        const piece = home3dPiece(r, placed, defs)!;
        expect(piece.kind).toBe('box');
        return piece as Home3dBox;
    }

    function face(box: Home3dBox, name: Home3dBoxFace['face']): Home3dBoxFace {
        return home3dBoxFaces(box).find(f => f.face === name)!;
    }

    /** The faces' extent on each axis, pivot-relative. */
    function bounds(box: Home3dBox) {
        const corners = home3dBoxFaces(box).flatMap(f => f.corners);
        const span = (axis: 'x' | 'y' | 'z') => {
            const values = corners.map(c => c[axis]);
            return { min: Math.min(...values), max: Math.max(...values) };
        };
        return { x: span('x'), y: span('y'), z: span('z') };
    }

    it('draws every cut standing registry row as a box and the other standing rows as cards', () => {
        for (const def of Object.values(FURNITURE_REGISTRY).filter(d => d.layer === 'object')) {
            const placed = item(def.id, 2, 2);
            expect(home3dPiece(room([placed]), placed)!.kind, def.id).toBe(furniture3dKind(def));
        }
    });

    it('draws the same fixture as a card without a cut and a box with one', () => {
        const placed = fixture('table', 2, 2);
        const r = room([placed]);
        expect(home3dPiece(r, placed, cardDefs)!.kind).toBe('card');
        expect(home3dPiece(r, placed, defs)!.kind).toBe('box');
    });

    it("is the art's width, the footprint's depth and the front strip's height, standing on the footprint", () => {
        const placed = fixture('table', 2, 2);
        const r = room([placed]);
        const box = boxAt(placed, r);
        // The art is 32×32 (a 2×2 row with no `art`), the cut at 10 px, no feet.
        expect(box.w).toBeCloseTo(32 * PX, 12);
        expect(box.depth).toBeCloseTo(2 * CELL, 12);
        expect(box.height).toBeCloseTo((32 - 10) * PX, 12);
        expect(box.cut).toEqual({ top: 10, bottom: 32 });
        // The pivot is the footprint's centre, on the floor.
        const centre = world(r, (2 + 1) * CELL_PX, (2 + 1) * CELL_PX);
        expect(box.x).toBeCloseTo(centre.x, 12);
        expect(box.z).toBeCloseTo(centre.z, 12);
        expect(box.y).toBe(0);
        const b = bounds(box);
        expect(b.x.max - b.x.min).toBeCloseTo(box.w, 12);
        expect(b.z.max - b.z.min).toBeCloseTo(box.depth, 12);
        expect(b.y).toEqual({ min: 0, max: box.height });
        // The front stands where the card stood: on the footprint's front edge.
        const card = home3dPiece(r, placed, cardDefs) as Home3dCard;
        expect(box.z + face(box, 'front').corners[0].z).toBeCloseTo(card.z, 12);
        expect(box.shadow).not.toBeNull();
    });

    it('stops the front at the feet, so the padding under them is never drawn', () => {
        const box = boxAt(fixture('fixture_cupboard', 1, 2));
        expect(box.w).toBeCloseTo(30 * PX, 12);
        expect(box.depth).toBeCloseTo(1 * CELL, 12);
        expect(box.height).toBeCloseTo((28 - 6 - 2) * PX, 12);
        expect(box.cut).toEqual({ top: 6, bottom: 26 });
    });

    it('cuts the top from rows [0, boxTop) and the front and both sides from [boxTop, art.h − feet)', () => {
        const box = boxAt(fixture('fixture_cupboard', 1, 2));
        const vCut = 1 - 6 / 28;
        const vFoot = 1 - 26 / 28;
        const top = face(box, 'top');
        // Front-left, front-right, back-right, back-left: the picture's top row is the back edge.
        expect(top.uv.map(uv => uv.u)).toEqual([0, 1, 1, 0]);
        expect(top.uv[0].v).toBeCloseTo(vCut, 12);
        expect(top.uv[2].v).toBe(1);
        expect(top.corners[0].z).toBeGreaterThan(top.corners[3].z);
        for (const name of ['front', 'left', 'right'] as const) {
            const strip = face(box, name);
            expect(strip.uv.map(uv => uv.u)).toEqual([0, 1, 1, 0]);
            expect(strip.uv[0].v).toBeCloseTo(vFoot, 12);
            expect(strip.uv[2].v).toBeCloseTo(vCut, 12);
        }
        // The sides are the front strip squeezed to the depth.
        const right = face(box, 'right');
        expect(Math.abs(right.corners[1].z - right.corners[0].z)).toBeCloseTo(box.depth, 12);
        // Seen from outside, each side reads left to right: the right side starts at the front.
        expect(right.corners[0].z).toBeGreaterThan(right.corners[1].z);
        const left = face(box, 'left');
        expect(left.corners[0].z).toBeLessThan(left.corners[1].z);
    });

    it('has four faces and no back, the side away from the top-left light 20% darker', () => {
        const faces = home3dBoxFaces(boxAt(fixture('table', 2, 2)));
        expect(faces.map(f => f.face)).toEqual(['top', 'front', 'left', 'right']);
        expect(faces.every(f => f.normal.z >= 0)).toBe(true);
        expect(Object.fromEntries(faces.map(f => [f.face, f.shade]))).toEqual({ top: 1, front: 1, left: 1, right: HOME_3D.boxShade });
        expect(HOME_3D.boxShade).toBeCloseTo(0.8, 12);
    });

    it('turns with the footprint, never towards the camera: rot 1 and 3 swap width and depth', () => {
        const flat = boxAt(fixture('fixture_cupboard', 2, 1, 0));
        const turned = boxAt(fixture('fixture_cupboard', 2, 1, 1));
        const r = room([]);
        // Rot 1 stands on a 1×2 footprint, and the pivot is its centre.
        const centre = world(r, (2 + 0.5) * CELL_PX, (1 + 1) * CELL_PX);
        expect(turned.x).toBeCloseTo(centre.x, 12);
        expect(turned.z).toBeCloseTo(centre.z, 12);
        const a = bounds(flat);
        const b = bounds(turned);
        expect(b.x.max - b.x.min).toBeCloseTo(a.z.max - a.z.min, 12);
        expect(b.z.max - b.z.min).toBeCloseTo(a.x.max - a.x.min, 12);
        expect(b.x.max - b.x.min).toBeCloseTo(1 * CELL, 12);
        // A quarter clockwise on the plan: the front faces -x, the right side the camera.
        expect(face(turned, 'front').normal).toEqual({ x: -1, y: 0, z: 0 });
        expect(face(turned, 'right').normal).toEqual({ x: 0, y: 0, z: 1 });
        // The cut does not change with the turn.
        expect(turned.cut).toEqual(flat.cut);
        expect(turned.w).toBeCloseTo(flat.w, 12);
        // Rot 3 swaps them back the other way.
        const back = bounds(boxAt(fixture('fixture_cupboard', 2, 1, 3)));
        expect(back.x.max - back.x.min).toBeCloseTo(1 * CELL, 12);
        expect(face(boxAt(fixture('fixture_cupboard', 2, 1, 3)), 'front').normal).toEqual({ x: 1, y: 0, z: 0 });
    });

    it('shades whichever face the turn puts away from the light, and never mirrors', () => {
        const half = home3dBoxFaces(boxAt(fixture('table', 2, 2, 2)));
        expect(Object.fromEntries(half.map(f => [f.face, f.shade]))).toEqual({ top: 1, front: 1, left: HOME_3D.boxShade, right: 1 });
        expect(boxAt(fixture('table', 2, 2, 2)).flipX).toBe(false);
        const quarter = home3dBoxFaces(boxAt(fixture('table', 2, 2, 1)));
        expect(quarter.every(f => f.shade === 1)).toBe(true);
    });

    it.each([2, 3])('stands an implicit box surface item at its own row %s centre and real top', y => {
        const host = item('bookcase_wide', 2, 2, 1);
        const hostDef = getFurnitureDef(host.furnitureId)!;
        expect(hostDef.surfaceSlots).toBeUndefined();
        expect(furniture3dKind(hostDef)).toBe('box');
        // Geometry can be injected, but recognition must use a real registry host.
        const vaseDef: FurnitureDef = { ...getFurnitureDef('vase')!, feet: 2 };
        const implicitDefs: Home3dDefLookup = id => id === vaseDef.id ? vaseDef : getFurnitureDef(id);
        const vase = item(vaseDef.id, 2, y);
        const r = room([host, vase]);
        const box = home3dPiece(r, host, implicitDefs) as Home3dBox;
        const card = home3dPiece(r, vase, implicitDefs) as Home3dCard;
        expect(box.kind).toBe('box');
        expect(card.kind).toBe('card');
        expect(card.surface).toBe(true);
        // Its blob on the box's real top, over its own cell (#4819).
        expect(card.shadow).toMatchObject({ x: card.x, y: expect.closeTo(box.height, 12), z: card.z, d: HOME_3D.cellWorld });
        expect(card.y).toBeCloseTo(box.height - propDrawBox(vaseDef, vase, { x: 0, y: 0 }).feet * PX, 12);
        const centre = world(r, 2.5 * CELL_PX, (y + 0.5) * CELL_PX);
        expect(card.x).toBeCloseTo(centre.x, 12);
        expect(card.z).toBeCloseTo(centre.z, 12);
    });

    it("stands a surface item on a box's real top, on its own cell", () => {
        const vaseDef = firstDef(d => d.layer === 'surface' && !d.yardOnly);
        const host = fixture('table', 2, 2);
        const vase = item(vaseDef.id, 3, 3);
        const r = room([host, vase]);
        const box = boxAt(host, r);
        const card = home3dPiece(r, vase, defs) as Home3dCard;
        expect(card.kind).toBe('card');
        expect(card.surface).toBe(true);
        expect(card.y).toBeCloseTo(box.height - (vaseDef.feet ?? 0) * PX, 12);
        const cell = world(r, 3.5 * CELL_PX, 3.5 * CELL_PX);
        expect(card.x).toBeCloseTo(cell.x, 12);
        expect(card.z).toBeCloseTo(cell.z, 12);
        // A card host still guesses its top from its picture's height.
        const onCard = home3dPiece(r, vase, cardDefs) as Home3dCard;
        expect(onCard.y).toBeCloseTo(32 * PX * HOME_3D.surfaceTopFraction - (vaseDef.feet ?? 0) * PX, 12);
    });
});

/**
 * A piece on a host's top is a surface piece by its placement (`item.layer`),
 * never its row (#4859): an object-layer row placed there stands as a card on
 * the host's real top, on its own cell, as a surface row does.
 */
describe('home 3D card pieces on a host', () => {
    const PX = HOME_3D_WORLD_PER_PX;

    it("stands an object-layer row placed on a table's top as a surface card on the box's real top", () => {
        const { room: r, host, decor, floor } = decorOnHost();
        const def = getFurnitureDef(decor.furnitureId)!;
        expect(def.layer).toBe('object');
        expect(furniture3dKind(def)).toBe('card');
        const box = home3dPiece(r, host) as Home3dBox;
        expect(box.kind).toBe('box');
        const card = home3dPiece(r, decor) as Home3dCard;
        // Its blob on the box's real top (#4819), never on the floor under it.
        expect(card).toMatchObject({ kind: 'card', surface: true, shadow: { x: card.x, y: expect.closeTo(box.height, 12), z: card.z } });
        expect(card.y).toBeCloseTo(box.height - propDrawBox(def, decor, { x: 0, y: 0 }).feet * PX, 12);
        const cell = world(r, (decor.x + 0.5) * CELL_PX, (decor.y + 0.5) * CELL_PX);
        expect(card.x).toBeCloseTo(cell.x, 12);
        expect(card.z).toBeCloseTo(cell.z, 12);
        // The same row on the floor is a standing card of its own.
        expect(home3dPiece(r, floor)).toMatchObject({ kind: 'card', surface: false });
    });

    it('stands a box row placed on a host as a card on its top, never a box of its own', () => {
        const { room: r, decor } = decorOnHost({ decor: 'chest' });
        expect(furniture3dKind(getFurnitureDef('chest')!)).toBe('box');
        expect(home3dPiece(r, decor)).toMatchObject({ kind: 'card', surface: true, shadow: { y: expect.any(Number) } });
    });
});

describe('home 3D art', () => {
    const entry = { image: 'Floor_Home_House.None.png', frame_width: 24, frame_height: 24, rows: 2 };
    const listed: Home3dSheetLookup = key => (key === HOME_STYLES.house.floor.sheet || key === HOME_STYLES.house.wall.sheet ? entry : undefined);
    const empty: Home3dSheetLookup = () => undefined;

    it("draws the style's sheet when the live manifest lists it, one cell a repeat", () => {
        expect(home3dSurfaceArt(HOME_STYLES.house.floor, 'floor', false, listed)).toEqual({
            art: { kind: 'image', image: 'objects/Floor_Home_House.None.png', region: { x: 0, y: 0, w: 24, h: 24 } },
            repeatY: 1,
        });
    });

    it("stacks the style wall's row frames into one column of the face", () => {
        const wall = home3dSurfaceArt(HOME_STYLES.house.wall, 'wall', true, listed);
        expect(wall.art).toMatchObject({ kind: 'image', region: { w: 24, h: 48 } });
        expect(wall.repeatY).toBe(1);
    });

    it("weaves a dungeon swatch from its atlas, its one-tile fallback the solid middle (7), a fill stacking twice up the face", () => {
        expect(home3dSurfaceArt(HOME_STYLES.house.wall, 'wall', false, empty)).toEqual({
            art: { kind: 'atlas', base: 'tilesets/DarknightRelic/dungeon-atlas', frame: 'tileset_0_wall_7' },
            repeatY: 2,
            weave: { base: 'tilesets/DarknightRelic/dungeon-atlas', section: 'wall', variant: '0' },
        });
        expect(home3dSurfaceArt({ tileset: 'TinyWoods', variant: '1' }, 'floor', false, empty)).toEqual({
            art: { kind: 'atlas', base: 'tilesets/TinyWoods/dungeon-atlas', frame: 'tileset_1_floor_7' },
            repeatY: 1,
            weave: { base: 'tilesets/TinyWoods/dungeon-atlas', section: 'floor', variant: '1' },
        });
    });

    it('keeps the sheet path for a listed sheet: no weave', () => {
        expect(home3dSurfaceArt(HOME_STYLES.house.floor, 'floor', false, listed).weave).toBeUndefined();
        expect(home3dSurfaceArt({ tileset: '', variant: '' }, 'floor', false, empty)).toEqual({ art: null, repeatY: 1 });
    });

    it("draws a piece from the 2D room's own file, and an animated one from its strip's first frame", () => {
        expect(home3dFurnitureArt('Chair_Wood.None', false, empty)).toEqual({
            kind: 'image',
            image: 'objects/Chair_Wood.None.png',
            region: null,
        });
        expect(home3dFurnitureArt('Flowers_Town_1.Flip', true, empty)).toBeNull();
        expect(home3dFurnitureArt('Flowers_Town_1.Flip', true, () => ({ image: 'f.png', frame_width: 32, frame_height: 32, rows: 1 })))
            .toEqual({ kind: 'image', image: 'objects/f.png', region: { x: 0, y: 0, w: 32, h: 32 } });
        expect(home3dFurnitureArt(null, false, empty)).toBeNull();
    });
});

describe('the yard in 3D is outdoors (owner playtest 2026-10-07)', () => {
    const YARD: RoomLayout = { id: EXTERIOR_ID, w: 5, h: 5, placed: [] };
    const MARGIN = BALANCE.homeYard.marginPx;

    it('has ground on every row, row 0 included, and no wall face', () => {
        const shell = home3dShell(YARD);
        expect(shell.outdoors).toBe(true);
        expect(shell.faceHeight).toBe(0);
        expect(shell.floor.cells).toEqual({ w: 5, h: 5 });
        expect(shell.floor.d).toBeCloseTo(5 * CELL, 12);
        // A room still has its wall row.
        expect(home3dShell({ ...YARD, id: 'main' }).outdoors).toBe(false);
        expect(home3dShell({ w: 5, h: 5 }).outdoors).toBe(false);
    });

    it('aims at row 0 on the ground and outlines it there — the yard has no wall to hang on', () => {
        const rect = home3dCursorRect(YARD, { x: 1, y: 0 }, 1, 1);
        expect(rect.surface).toBe('floor');
        // A ray straight down through row 0's centre is row 0, not "the wall".
        const at = { x: (1.5 - 2.5) * CELL, z: (0.5 - 2.5) * CELL };
        expect(home3dPickCell(YARD, { origin: { x: at.x, y: 5, z: at.z }, direction: { x: 0, y: -1, z: 0 } })).toEqual({ x: 1, y: 0 });
        expect(home3dCursorRect({ ...YARD, id: 'main' }, { x: 1, y: 0 }, 1, 1).surface).toBe('wall');
    });

    it('lays the camp painting where the 2D yard pane draws it, the grass and the veil round it', () => {
        const cut = yardGroundCut({ x: 180, y: 156 }, YARD, { w: 504, h: 552 })!;
        const shell = home3dYardShell(YARD, cut, null);
        const side = (5 * CELL_PX + 2 * MARGIN) * HOME_3D_WORLD_PER_PX;
        // Grid and margin both centred on the yard's middle.
        expect(shell.pane).toEqual({ x: 0, z: 0, w: side, d: side });
        expect(shell.ground!.x).toBeCloseTo(0, 12);
        expect(shell.ground!.z).toBeCloseTo(0, 12);
        expect(shell.ground!.w).toBeCloseTo(side, 12);
        expect(shell.bands).toHaveLength(4);
        expect(shell.house).toBeNull();
        expect(home3dYardShell(YARD, null, null).ground).toBeNull();
    });

    it("stands the structure's facade on its door point, at its art size", () => {
        const shell = home3dYardShell(YARD, null, { w: 112, h: 112, door: { x: 40, y: 40 } });
        expect(shell.house).toEqual({ x: 0, z: 0, w: 112 * HOME_3D_WORLD_PER_PX, h: 112 * HOME_3D_WORLD_PER_PX });
    });

    it('centres the facade so a doorway drawn off the middle stands on the door point', () => {
        const middle = home3dYardShell(YARD, null, { w: 112, h: 112, door: { x: 40, y: 40 } }).house!;
        const dome = home3dYardShell(YARD, null, { w: 112, h: 112, door: { x: 40, y: 40 }, doorX: 67 }).house!;
        expect(dome.x).toBeCloseTo(middle.x - 11 * HOME_3D_WORLD_PER_PX, 12);
        expect(dome.z).toBe(middle.z);
    });
});

describe('home 3D turnaround cards (doc 58 §2.5)', () => {
    const def: FurnitureDef = {
        ...getFurnitureDef('driftwood_table')!,
        footprint: { w: 2, h: 1 },
        turnaround: { sheet: 'Turn4_fixture', art: { w: 32, h: 24 }, feet: 1, frames: ['S', 'E', 'N', 'W'] },
    };
    it.each([0, 1, 2, 3] as const)('swaps the art with the 2D footprint at rotation %s', rot => {
        const placed = item(def.id, 2, 2, rot);
        const r = room([placed]);
        const piece = home3dPiece(r, placed, () => def)!;
        expect(piece.kind).toBe('turnaround');
        if (piece.kind !== 'turnaround') throw new Error('expected turnaround');
        const fp = rotatedFootprint(def, rot);
        expect(fp).toEqual(rot % 2 ? { w: 1, h: 2 } : { w: 2, h: 1 });
        expect(piece.w).toBe((rot % 2 ? 24 : 32) * HOME_3D_WORLD_PER_PX);
        expect(piece.h).toBe((rot % 2 ? 32 : 24) * HOME_3D_WORLD_PER_PX);
        expect(piece.x).toBeCloseTo(world(r, (placed.x + fp.w / 2) * CELL_PX, 0).x, 12);
        expect(piece.z).toBeCloseTo(world(r, 0, (placed.y + fp.h) * CELL_PX).z, 12);
        expect(piece.y).toBe(-HOME_3D_WORLD_PER_PX);
        expect(piece.rot).toBe(rot);
        expect(piece.sheet).toBe('Turn4_fixture');
        expect(piece.flipX).toBe(false); // Every way has a view of its own in a four-frame strip.
        // The frame facing where the model faces: S, W, N, E by rotation, in a strip declared S, E, N, W.
        expect(piece.frame).toBe([0, 3, 2, 1][rot]);
    });
    it.each([8, 4, 2])('cuts exactly one frame from a %s-frame manifest strip', frames => {
        const art = home3dFurnitureArt('strip', true, () => ({
            image: 'strip.png', frame_width: 68, frame_height: 68, rows: 1, frames_per_row: frames,
        }))!;
        for (let frame = 0; frame < frames; frame++) {
            expect(home3dTurnaroundArt(art, frame).region).toEqual({ x: frame * 68, y: 0, w: 68, h: 68 });
            expect(art.region!.x).toBe(0); // Shared source art stays untouched.
        }
        expect(() => home3dTurnaroundArt(art, frames)).toThrow('outside');
        expect(() => home3dTurnaroundArt(art, -1)).toThrow('outside');
    });
    it('keeps the pilot box override local to the comparison', () => {
        const pilot = getFurnitureDef('driftwood_table')!;
        const placed = item(pilot.id, 2, 2, 1);
        expect(home3dPiece(room([placed]), placed)!.kind).toBe('turnaround');
        expect(home3dPiece(room([placed]), placed, () => ({ ...pilot, view3d: 'box' }))!.kind).toBe('box');
        expect(pilot.view3d).toBeUndefined();
    });
});

describe('turnaround meshes', () => {
    const pilot = getFurnitureDef('driftwood_table')!;
    const source = (frames: number) => home3dFurnitureArt(pilot.turnaround!.sheet, true, () => ({
        image: 'pilot.png', frame_width: 68, frame_height: 68, rows: 1, frames_per_row: frames,
    }))!;
    it('mirrors a two-view N card and anchors its bottom at its feet', async () => {
        const placed = item(pilot.id, 2, 2, 2);
        // A two-view strip (front and west side): its back is the front mirrored.
        const twoView = { ...pilot, turnaround: { ...pilot.turnaround!, frames: ['S', 'W'] as const } };
        const piece = home3dPiece(room([placed]), placed, () => twoView)!;
        const texture = new THREE.Texture();
        const load = vi.fn<(art: Home3dArt) => Promise<THREE.Texture>>().mockResolvedValue(texture);
        const mesh = home3dPieceMesh(piece, source(2), { load }, () => true);
        await Promise.resolve();
        expect(load.mock.calls[0][0]).toMatchObject({ region: { x: 0, y: 0, w: 68, h: 68 } });
        expect(mesh.scale.x).toBe(-1);
        mesh.geometry.computeBoundingBox();
        expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 6);
        expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(piece.h, 6);
        disposeObject(mesh);
        texture.dispose();
    });
    it('faces the view plane at any yaw without selecting another frame, then reloads on rotation', async () => {
        const placed = item(pilot.id, 2, 2);
        const r = room([placed]);
        const piece = home3dPiece(r, placed)!;
        const texture = new THREE.Texture();
        const load = vi.fn<(art: Home3dArt) => Promise<THREE.Texture>>().mockResolvedValue(texture);
        const view = new Home3dRoom(home3dShell(r), [piece], {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0,
            furniture: () => source(4),
        }, { load });
        await Promise.resolve();
        const mesh = view.cardMeshes()[0];
        for (const yaw of ANY_YAWS) {
            view.faceView(yaw);
            expect(mesh.rotation.y).toBe(yaw);
        }
        expect(load).toHaveBeenCalledTimes(1);
        view.sync([home3dPiece(r, { ...placed, rot: 1 })!]);
        await Promise.resolve();
        expect(load).toHaveBeenCalledTimes(2);
        expect(load.mock.calls[1][0]).toMatchObject({ region: { x: 68, y: 0, w: 68, h: 68 } }); // Declared S, W, N, E: rot 1 faces W, frame 1.
        view.dispose();
        texture.dispose();
    });
});

describe('turnaround cursor regression', () => {
    it('turns the real cursor ghost to the view plane without changing frames, then selects the rotated view', async () => {
        const pilot = getFurnitureDef('driftwood_table')!;
        const placed = item(pilot.id, 2, 2);
        const r = room([placed]);
        const piece = home3dPiece(r, placed)!;
        expect(piece.kind).toBe('turnaround');
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => ({
            image: 'pilot.png', frame_width: 68, frame_height: 68, rows: 1, frames_per_row: 4,
        }))!;
        const texture = new THREE.Texture();
        const load = vi.fn<(art: Home3dArt) => Promise<THREE.Texture>>().mockResolvedValue(texture);
        const cursor = new Home3dCursor(r, { load });
        const rect = home3dCursorRect(r, placed, 2, 2);
        cursor.set({ rect, valid: true, ghost: { piece, art } });
        await Promise.resolve();
        const ghost = cursor.ghostMesh!;
        for (const yaw of ANY_YAWS) {
            cursor.frame(0.01, yaw);
            expect(cursor.ghostMesh).toBe(ghost);
            expect(ghost.rotation.y).toBe(yaw);
        }
        expect(load).toHaveBeenCalledTimes(1);
        expect(load.mock.calls[0][0]).toMatchObject({ region: { x: 0, y: 0, w: 68, h: 68 } });
        const rotated = home3dPiece(r, { ...placed, rot: 1 })!;
        expect(rotated.w).toBe(piece.w); // Square pilot still needs a new frame.
        cursor.set({ rect, valid: true, ghost: { piece: rotated, art } });
        await Promise.resolve();
        const turnedGhost = cursor.ghostMesh!;
        expect(turnedGhost).not.toBe(ghost);
        expect(ghost.parent).toBeNull();
        expect(load).toHaveBeenCalledTimes(2);
        expect(load.mock.calls[1][0]).toMatchObject({ region: { x: 68, y: 0, w: 68, h: 68 } }); // Declared S, W, N, E: rot 1 faces W, frame 1.
        // The view plane is one yaw for the whole room: the ghost's own spot never turns it.
        cursor.frame(0.01, ANY_YAWS[2]);
        expect(turnedGhost.rotation.y).toBe(ANY_YAWS[2]);
        cursor.dispose();
        texture.dispose();
    });
});

describe('opt-in box source metadata stays local to 3D layout', () => {
    it('carries a request but preserves the exact legacy shape for absent or zero metadata', () => {
        for (const rot of [0, 1, 2, 3] as const) {
            const def = FURNITURE_REGISTRY['table'];
            const item: PlacedItem = { instanceId: 'meta', furnitureId: def.id, x: 2, y: 2, rot, layer: 'object' };
            const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [item] };
            const legacy = home3dPiece(room, item, () => def);
            expect(home3dPiece(room, item, () => ({ ...def, boxTopSourceInset: 0 }))).toStrictEqual(legacy);
            expect(home3dPiece(room, item, () => ({ ...def, boxTopSourceInset: 10 }))).toStrictEqual({ ...legacy, boxTopSourceInset: 10 });
            expect(legacy).not.toHaveProperty('boxTopSourceInset');
        }
    });
});

/**
 * Doc 73 §5, H3: the 3D room draws the truth. A box and its shadow turn by
 * the placement's heading at its float anchor; a picture with quarter-turn
 * art stands as its nearest quarter-turn, centred on the true footprint;
 * a pick and the cursor take float cells under §6's Free mode. Every
 * integer layout draws exactly what it drew before.
 */
describe('home 3D on float anchors and true headings (doc 73 H3)', () => {
    const PX = HOME_3D_WORLD_PER_PX;
    const BOX: FurnitureDef = {
        ...CARD_TABLE,
        id: 'fixture_cupboard',
        view3d: undefined,
        footprint: { w: 2, h: 1 },
        art: { w: 30, h: 28 },
        feet: 2,
        boxTop: 6,
        rotations: 4,
        surfaceSlots: undefined,
    };
    const CARD: FurnitureDef = { ...CARD_TABLE, id: 'fixture_card', footprint: { w: 2, h: 1 }, art: { w: 32, h: 24 }, rotations: 4, surfaceSlots: undefined };
    const FIXTURES: Record<string, FurnitureDef> = { [BOX.id]: BOX, [CARD.id]: CARD };
    const defs: Home3dDefLookup = id => FIXTURES[id] ?? getFurnitureDef(id);

    function placed(furnitureId: string, x: number, y: number, rot: PlacedItem['rot'], heading?: number): PlacedItem {
        return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot, layer: 'object', ...(heading === undefined ? {} : { heading }) };
    }

    /** The turn every box used before doc 73: `rot` quarters of `[x, z] = [-z, x]`. */
    function quarterLoop(x: number, z: number, rot: number): { x: number; z: number } {
        let px = x;
        let pz = z;
        for (let i = 0; i < rot; i++) [px, pz] = [-pz, px];
        return { x: px + 0, z: pz + 0 };
    }

    it('draws every registry row on whole tiles and quarter-turns exactly as it did, with a heading or without', () => {
        const r = room([], 12, 12);
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            for (let rot = 0; rot < def.rotations; rot++) {
                const turn = rot as PlacedItem['rot'];
                const bare: PlacedItem = { instanceId: 'p', furnitureId: def.id, x: 3, y: 4, rot: turn, layer: def.layer };
                const piece = home3dPiece(r, bare)!;
                // A heading of `rot × 90` is the same pose, to the bit.
                expect(home3dPiece(r, { ...bare, heading: rot * 90 }), `${def.id} r${rot}`).toStrictEqual(piece);
                if (piece.kind === 'box') {
                    expect(piece.heading).toBe(rot * 90);
                    expect(piece.shadow && 'yaw' in piece.shadow).toBe(false);
                    // The faces are the old quarter-turn loop's, corner for corner.
                    const flat = home3dBoxFaces({ ...piece, rot: 0, heading: 0 });
                    home3dBoxFaces(piece).forEach((face, f) => face.corners.forEach((corner, c) => {
                        const was = quarterLoop(flat[f].corners[c].x, flat[f].corners[c].z, rot);
                        expect(corner).toStrictEqual({ x: was.x, y: flat[f].corners[c].y, z: was.z });
                    }));
                }
                if (piece.kind === 'card' || piece.kind === 'turnaround') {
                    // A picture's stand is its own anchor: `propDrawBox` on the placement itself.
                    const box = propDrawBox(def, bare, { x: 0, y: 0 });
                    if (piece.kind === 'card' && !piece.surface) expect(piece.x).toBeCloseTo(world(r, box.x, 0).x, 12);
                }
            }
        }
    });

    it('stands a box at its float anchor, on the middle of its turned box', () => {
        const r = room([]);
        // 30° turns the 2×1 box out to 2.25 × 1.875 tiles (`footprintSize`).
        const box = home3dPiece(r, placed(BOX.id, 2.5, 1.25, 0, 30), defs) as Home3dBox;
        expect(box.kind).toBe('box');
        const centre = world(r, (2.5 + 2.25 / 2) * CELL_PX, (1.25 + 1.875 / 2) * CELL_PX);
        expect(box.x).toBeCloseTo(centre.x, 12);
        expect(box.z).toBeCloseTo(centre.z, 12);
        expect(box.heading).toBe(30);
        expect(box.rot).toBe(0);
    });

    it('turns a box by its heading, not its quarter-turn: the front faces down and to the left at 45°', () => {
        const box = home3dPiece(room([]), placed(BOX.id, 2, 2, 1, 45), defs) as Home3dBox;
        const front = home3dBoxFaces(box).find(f => f.face === 'front')!;
        // Clockwise on the plan from facing +z: (−sin 45°, cos 45°).
        expect(front.normal.x).toBeCloseTo(-Math.SQRT1_2, 12);
        expect(front.normal.z).toBeCloseTo(Math.SQRT1_2, 12);
        // The cut is the unturned picture's at any heading.
        const flat = home3dPiece(room([]), placed(BOX.id, 2, 2, 0), defs) as Home3dBox;
        expect(box.cut).toEqual(flat.cut);
        expect(box.w).toBeCloseTo(flat.w, 12);
        expect(box.depth).toBeCloseTo(flat.depth, 12);
    });

    it('turns its contact shadow with it off the quarter-turns, and leaves it square to the grid on them', () => {
        const free = home3dPiece(room([]), placed(BOX.id, 2, 2, 0, 30), defs) as Home3dBox;
        expect(free.shadow).toEqual({ x: free.x, z: free.z, w: 30 * PX, d: CELL, yaw: -Math.PI / 6 });
        const quarter = home3dPiece(room([]), placed(BOX.id, 2, 2, 1, 90), defs) as Home3dBox;
        expect(quarter.shadow).toStrictEqual({ x: quarter.x, z: quarter.z, w: CELL, d: 30 * PX });
    });

    it('stands a card as its nearest quarter-turn, centred on the true footprint', () => {
        const r = room([]);
        const free = placed(CARD.id, 2.5, 2, 0, 30);
        const card = home3dPiece(r, free, defs) as Home3dCard;
        // Its 2×1 picture is centred on the 2.25 × 1.875 box: shifted 1/8 right and 7/16 down.
        const stood = home3dPiece(r, { ...placed(CARD.id, 2.5 + 0.125, 2 + 0.4375, 0) }, defs) as Home3dCard;
        expect(card.kind).toBe('card');
        expect(card.x).toBeCloseTo(stood.x, 12);
        expect(card.z).toBeCloseTo(stood.z, 12);
        expect(card.w).toBeCloseTo(stood.w, 12);
        // The middle is the true footprint's.
        expect(card.x).toBeCloseTo(world(r, (2.5 + 2.25 / 2) * CELL_PX, 0).x, 12);
    });

    it('picks a float cell under Free placement and the cell it is in under Snap', () => {
        const r = room([]);
        // Straight down on the floor at column 3.3, row 4.6.
        const at = gridToWorld(home3dShell(r).grid, 3.3, 4.6);
        const ray = { origin: { x: at.x, y: 5, z: at.z }, direction: { x: 0, y: -1, z: 0 } };
        expect(home3dPickCell(r, ray)).toEqual({ x: 3, y: 4 });
        expect(home3dPickCell(r, ray, 'snap')).toEqual({ x: 3, y: 4 });
        // The 1/16 step the point is in: 3.25 and 4.5625.
        expect(home3dPickCell(r, ray, 'free')).toEqual({ x: 3.25, y: 4.5625 });
    });

    it('picks the wall row, row 0, at a float column under Free placement', () => {
        const r = room([]);
        const shell = home3dShell(r);
        const at = gridToWorld(shell.grid, 2.7, 0);
        const ray = { origin: { x: at.x, y: shell.faceHeight / 2, z: 5 }, direction: { x: 0, y: 0, z: -1 } };
        expect(home3dPickCell(r, ray, 'snap')).toEqual({ x: 2, y: 0 });
        expect(home3dPickCell(r, ray, 'free')).toEqual({ x: 2.6875, y: 0 });
    });

    it('aims a Free piece half a tile up and left of the point, as PlotScene.editorPoint does; the wall row stays row 0', () => {
        const r = room([]);
        expect(home3dFreePoint(r, { x: 3.25, y: 4.5625 })).toEqual({ x: 2.75, y: 4.0625 });
        // The wall face is a row, not a depth: only its column moves.
        expect(home3dFreePoint(r, { x: 2.6875, y: 0 })).toEqual({ x: 2.1875, y: 0 });
        // Outdoors every row is ground, row 0 included.
        expect(home3dFreePoint({ id: EXTERIOR_ID, w: 5, h: 5 }, { x: 2, y: 0.75 })).toEqual({ x: 1.5, y: 0.25 });
    });

    it('outlines a float cell where it is, on the wall face anywhere above row 1', () => {
        const r = room([]);
        const rect = home3dCursorRect(r, { x: 2.5, y: 3.25 }, 2.25, 1.875);
        const from = gridToWorld(home3dShell(r).grid, 2.5, 3.25);
        const to = gridToWorld(home3dShell(r).grid, 4.75, 5.125);
        expect(rect).toEqual({ surface: 'floor', u0: from.x, u1: to.x, v0: from.z, v1: to.z });
        expect(home3dCursorRect(r, { x: 2.5, y: 0.5 }, 1, 1).surface).toBe('wall');
        expect(home3dCursorRect(r, { x: 2, y: 1 }, 1, 1).surface).toBe('floor');
    });

    it('outlines a piece off the grid by its true footprint box, from a float cursor inside it', () => {
        const chair = firstDef(d => d.layer === 'object' && d.rotations === 4 && d.footprint.w === 1 && d.footprint.h === 1 && !d.yardOnly);
        const free: PlacedItem = { instanceId: 'free-1', furnitureId: chair.id, x: 2.5, y: 2.5, rot: 0, heading: 30, layer: 'object' };
        const r = room([free]);
        const cursor = home3dEmptyHandCursor(r, { x: 2.75, y: 2.6 });
        expect(cursor.instanceId).toBe('free-1');
        // 1×1 at 30°: cos + sin = 1.366, rounded out to 1.375.
        expect(cursor.cells).toEqual({ x: 2.5, y: 2.5, w: 1.375, h: 1.375 });
        expect(home3dPiecesOn(r, { x: 3, y: 3, w: 1, h: 1 }).has('free-1')).toBe(true);
        expect(home3dPiecesOn(r, { x: 4, y: 3, w: 1, h: 1 }).has('free-1')).toBe(false);
    });
});

describe('home3dPieceCorners (the piece toolbar\'s box, #4474)', () => {
    const base = { instanceId: 'p', furnitureId: 'p', sheet: null, animated: false, flipX: false, tint: 0, w: 2, h: 3 };
    const span = (piece: Home3dPiece, axis: 'x' | 'y' | 'z') => {
        const values = home3dPieceCorners(piece).map(c => c[axis]);
        return [Math.min(...values), Math.max(...values)];
    };

    it('a card is its picture upright on its bottom-centre, topped where the name chip stands', () => {
        const card = { ...base, kind: 'card', x: 5, y: 0.5, z: 4, surface: false, shadow: null } as Home3dPiece;
        expect(home3dPieceCorners(card)).toHaveLength(4);
        expect(span(card, 'x')).toEqual([4, 6]);
        expect(span(card, 'y')).toEqual([0.5, 3.5]);
        expect(span(card, 'z')).toEqual([4, 4]);
        expect(span(card, 'y')[1]).toBe(home3dPieceTop(card).y);
    });

    it('a box is its eight corners, turned with its heading about its pivot', () => {
        const box = {
            ...base, kind: 'box', x: 5, y: 0, z: 4, depth: 1, height: 1.5, rot: 0, heading: 0,
            cut: { top: 6, bottom: 20 }, shadow: null,
        } as Home3dPiece;
        expect(home3dPieceCorners(box)).toHaveLength(8);
        expect(span(box, 'x')).toEqual([4, 6]);
        expect(span(box, 'y')).toEqual([0, 1.5]);
        expect(span(box, 'z')).toEqual([3.5, 4.5]);
        // A quarter turn swaps its width and depth on the plan.
        const turned = { ...box, rot: 1, heading: 90 } as Home3dPiece;
        const [x0, x1] = span(turned, 'x');
        const [z0, z1] = span(turned, 'z');
        expect(x1 - x0).toBeCloseTo(1);
        expect(z1 - z0).toBeCloseTo(2);
        expect((x0 + x1) / 2).toBeCloseTo(5);
    });

    it('a wall decal is its rectangle on the wall, a floor decal its rectangle on the floor', () => {
        const wall = { ...base, kind: 'wall', x: 5, y: 2, z: -1 } as Home3dPiece;
        expect(span(wall, 'x')).toEqual([4, 6]);
        expect(span(wall, 'y')).toEqual([0.5, 3.5]);
        expect(span(wall, 'z')).toEqual([-1, -1]);
        const floor = { ...base, kind: 'floor', x: 5, y: 0.01, z: 4 } as Home3dPiece;
        expect(span(floor, 'x')).toEqual([4, 6]);
        expect(span(floor, 'y')).toEqual([0.01, 0.01]);
        expect(span(floor, 'z')).toEqual([2.5, 5.5]);
    });
});
