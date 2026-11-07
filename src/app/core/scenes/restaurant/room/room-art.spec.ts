import ATLAS from '../../../../../../docs/design/cafe-art/cdn/feature/cafe/v1/cafe-art.json';
import { BLUEPRINTS } from '../../../../shared/config/restaurant/blueprints';
import { LOBBY_ANCHORS, recordsBoardWall, restaurantLayout, roomShape, lobbyWalkable } from '../restaurant-map';
import { KITCHEN_FLOOR, ROOM_PLANTS, backWallDecor, isKitchenFloor, plantCells, roomArt, thresholdRules } from './room-art';
import type { RoomPiece } from './room-art';
import { DECOR_FRAMES, decorClashes } from './decor-clearance';

/**
 * The owner's art bar for the café (2026-11-06: "no clipped sprites,
 * blocked doors or misalignment"), held for every launch layout: every
 * piece is a real atlas frame at its own size; nothing in a run overhangs
 * its cell sideways; the customers' path, the queue and the door carry only
 * the runner and the mat; and the plants stand where nobody needs to walk.
 */
const FRAMES = ATLAS.frames as Record<string, { frame: { w: number; h: number } }>;
const PX = 16;

/** Pieces allowed past their cell's sides: the dining table over its stools, the plant's leaves, the bunting along the wall. */
const WIDE = new Set(['table', 'table_flower', 'plant', 'wall_bunting']);

describe.each(BLUEPRINTS.map(b => [b.id] as const))('the %s room in the café art', id => {
    const layout = restaurantLayout(id);
    const shape = roomShape(layout);
    const pieces = roomArt(shape, layout.kinds);
    const at = (c: number) => pieces.filter(p => p.cell === c);

    it('draws only frames the atlas has, at the size the atlas has them', () => {
        for (const piece of pieces) {
            const frame = FRAMES[piece.frame];
            expect(frame, piece.frame).toBeDefined();
            expect({ w: frame.frame.w, h: frame.frame.h }, piece.frame).toEqual({ w: piece.w, h: piece.h });
        }
    });

    it('stands every piece inside its cell sideways, feet on the cell’s bottom edge', () => {
        for (const piece of pieces.filter(p => p.band === 'prop' && !WIDE.has(p.frame))) {
            const left = piece.x - piece.w * piece.originX;
            const cellLeft = (piece.cell % layout.w) * PX;
            expect(left, `${piece.frame} at ${piece.cell}`).toBeGreaterThanOrEqual(cellLeft);
            expect(left + piece.w, `${piece.frame} at ${piece.cell}`).toBeLessThanOrEqual(cellLeft + PX);
            expect(piece.feetY, piece.frame).toBe((Math.floor(piece.cell / layout.w) + 1) * PX);
        }
    });

    it('lays a floor under every cell that is not a wall, tiles in the kitchen and boards elsewhere', () => {
        layout.kinds.forEach((kind, c) => {
            if (kind === 'wall' || kind === 'partition') return;
            const floor = at(c).find(p => p.band === 'floor');
            expect(floor, `cell ${c} (${kind})`).toBeDefined();
            expect(floor!.frame, `cell ${c}`).toMatch(isKitchenFloor(shape, c) ? /^floor_kitchen$/ : /^floor_wood_[0-3]$/);
        });
    });

    it('keeps the kitchen rect inside the room', () => {
        const rect = KITCHEN_FLOOR[id];
        expect(rect).toBeDefined();
        expect(rect.x0).toBeGreaterThanOrEqual(1);
        expect(rect.y0).toBeGreaterThanOrEqual(1);
        expect(rect.x1).toBeLessThanOrEqual(layout.w - 2);
        expect(rect.y1).toBeLessThanOrEqual(layout.h - 2);
    });

    it('carries only the runner on the path and the queue, and only the mat in the doorway', () => {
        const queue = layout.blueprint.queue.map(([x, y]) => y * layout.w + x);
        layout.kinds.forEach((kind, c) => {
            if (kind !== 'path' && kind !== 'door' && !queue.includes(c)) return;
            const standing = pieces.filter(p => p.band === 'prop' && p.cell === c);
            expect(standing.map(p => p.frame), `cell ${c}`).toEqual([]);
            const top = at(c).find(p => p.band === 'rug');
            expect(top?.frame, `cell ${c}`).toMatch(kind === 'door' ? /^door_mat$/ : /^rug_\d+$/);
        });
    });

    it('joins the runner into one carpet: each piece opens exactly toward its runner neighbours', () => {
        const runner = (c: number) => layout.kinds[c] === 'path' || layout.kinds[c] === 'door';
        layout.kinds.forEach((kind, c) => {
            if (kind !== 'path') return;
            const x = c % layout.w;
            const mask = Number(at(c).find(p => p.band === 'rug')!.frame.slice(4));
            const expected =
                (c >= layout.w && runner(c - layout.w) ? 1 : 0) |
                (x < layout.w - 1 && runner(c + 1) ? 2 : 0) |
                (c + layout.w < layout.kinds.length && runner(c + layout.w) ? 4 : 0) |
                (x > 0 && runner(c - 1) ? 8 : 0);
            expect(mask, `cell ${c}`).toBe(expected);
        });
    });

    it('puts the plants where nobody needs to walk', () => {
        const anchors = LOBBY_ANCHORS[id];
        const busy = new Set<number>([
            ...[anchors.spinda, anchors.records, anchors.chefTable, [anchors.chefTable[0] + 1, anchors.chefTable[1]]].map(
                ([x, y]) => y * layout.w + x,
            ),
            ...layout.blueprint.chefSpawns.map(([x, y]) => y * layout.w + x),
            ...layout.blueprint.queue.map(([x, y]) => y * layout.w + x),
        ]);
        for (const c of plantCells(shape)) {
            expect(layout.kinds[c], `plant at ${c}`).toBe('floor');
            expect(busy.has(c), `plant at ${c} is on a walk-up, a spawn or the queue`).toBe(false);
            // Never next to the door either: the doorway's clearance is the queue's.
            const [dx, dy] = [layout.door % layout.w, Math.floor(layout.door / layout.w)];
            expect(Math.max(Math.abs((c % layout.w) - dx), Math.abs(Math.floor(c / layout.w) - dy)), `plant at ${c}`).toBeGreaterThan(1);
            expect(lobbyWalkable(layout, c), `plant at ${c}`).toBe(false);
        }
        expect(ROOM_PLANTS[id]).toBeDefined();
    });

    it('draws the back wall two cells tall: the plaster row above the grid, the wainscot on row 0', () => {
        for (let x = 1; x < layout.w - 1; x++) {
            const wall = at(x).find(p => p.frame === 'wall_back');
            expect(wall, `column ${x}`).toBeDefined();
            expect({ y: wall!.y, h: wall!.h }).toEqual({ y: -PX, h: PX * 2 });
        }
    });

    it('hangs the plaster row’s decor on the plaster, inside the room', () => {
        // `wall_back`'s plaster is its rows 5–21: world y −11…+6 (the chair rail starts at +6).
        for (const piece of backWallDecor(layout.w)) {
            const left = piece.x - piece.w * piece.originX;
            expect(left, piece.frame).toBeGreaterThanOrEqual(PX);
            expect(left + piece.w, piece.frame).toBeLessThanOrEqual((layout.w - 1) * PX);
            expect(piece.y, piece.frame).toBeGreaterThanOrEqual(-PX);
            expect(piece.y + piece.h * (1 - piece.originY), piece.frame).toBeLessThanOrEqual(6);
        }
    });

    it('frames the door with a post each side, in the wall', () => {
        const posts = pieces.filter((p: RoomPiece) => p.frame.startsWith('door_post'));
        expect(posts).toHaveLength(2);
        for (const post of posts) expect(layout.kinds[post.cell], `post at ${post.cell}`).toBe('wall');
    });

    it('runs the brass threshold only where open tile meets open board', () => {
        for (const rule of thresholdRules(shape)) {
            expect(rule.w === 1 || rule.h === 1).toBe(true);
            expect(rule.x).toBeGreaterThanOrEqual(PX - 1);
            expect(rule.y).toBeGreaterThanOrEqual(PX - 1);
        }
    });
});

describe('the Terrace’s pillars', () => {
    it('are walls between the table stacks: the walls’ dark top, no plant on them', () => {
        const layout = restaurantLayout('terrace');
        const pieces = roomArt(roomShape(layout), layout.kinds);
        const pillars = layout.kinds.flatMap((kind, c) => {
            const x = c % layout.w;
            const y = Math.floor(c / layout.w);
            return kind === 'wall' && x > 0 && y > 0 && x < layout.w - 1 && y < layout.h - 1 ? [c] : [];
        });
        expect(pillars.length).toBeGreaterThan(0);
        // The records plaque hangs on one of them, on the same top.
        expect(pillars).toContain(recordsBoardWall(layout));
        for (const c of pillars) {
            expect(pieces.some(p => p.cell === c && p.frame === 'wall_corner'), `pillar ${c}`).toBe(true);
            expect(pieces.some(p => p.cell === c && p.frame === 'plant'), `pillar ${c}`).toBe(false);
        }
    });
});

describe('the café’s decor (#1341’s review: plants on stools, customers over the radio)', () => {
    describe.each(BLUEPRINTS.map(b => [b.id] as const))('the %s room', id => {
        const layout = restaurantLayout(id);
        const shape = roomShape(layout);
        const room = {
            w: layout.w,
            h: layout.h,
            kinds: layout.kinds,
            door: layout.door,
            queue: layout.blueprint.queue.map(([x, y]) => y * layout.w + x),
        };

        it('stands every plant and the radio clear of every seat, table, runner, queue and door cell', () => {
            const pieces = roomArt(shape, layout.kinds);
            expect(pieces.filter(p => DECOR_FRAMES.has(p.frame)).length, 'the radio at least').toBeGreaterThan(0);
            expect(decorClashes(room, pieces)).toEqual([]);
        });

        it('still holds once every upgrade is in (a slot that became a stove)', () => {
            const kinds = layout.kinds.map(k => (k === 'stoveSlot' ? 'stove' : k === 'boardSlot' ? 'board' : k));
            expect(decorClashes(room, roomArt(shape, kinds))).toEqual([]);
        });
    });

    it('catches each way decor can break the bar', () => {
        // The Terrace's old radio over the queue, and a plant on a pillar between two stools.
        const layout = restaurantLayout('terrace');
        const w = layout.w;
        const room = { w, h: layout.h, kinds: layout.kinds, door: layout.door, queue: layout.blueprint.queue.map(([x, y]) => y * w + x) };
        const piece = (frame: string, x: number, y: number, pw: number, ph: number): RoomPiece => ({
            frame,
            x: x * PX + PX / 2,
            y: (y + 1) * PX,
            originX: 0.5,
            originY: 1,
            band: 'prop',
            feetY: (y + 1) * PX,
            cell: y * w + x,
            w: pw,
            h: ph,
        });
        const stool = piece('stool', 2, 3, 12, 14);
        const whys = (p: RoomPiece) => decorClashes(room, [p, stool]).map(c => c.why);
        expect(whys(piece('station_radio', 12, 11, 16, 20))).toContain('a customer standing in front of it rises over it');
        expect(whys(piece('plant', 2, 4, 18, 23)).some(why => why.startsWith('reaches up into'))).toBe(true);
        expect(whys(piece('plant', 2, 4, 18, 23)).some(why => why.startsWith('overlaps stool'))).toBe(true);
        expect(whys(piece('plant', 11, 12, 18, 23))).toContain('stands in the door lane');
        expect(whys(piece('plant', 3, 1, 18, 23))).toContain('a customer sits or queues beside it');
        expect(whys(piece('plant', 12, 12, 18, 23))).toContain('stands on a seat, a table, the runner, the door or the queue');
        expect(whys(piece('plant', 10, 9, 18, 23))).toEqual([]);
    });
});
