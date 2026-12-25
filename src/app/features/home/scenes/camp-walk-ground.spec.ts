import { describe, expect, it } from 'vitest';

import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { campTrunks, campWalkGround, insideOutline, LAID_CAMPS, laidStage, laidWalkGround, pieceTop, reachedPx, WALK_CAMPS, walkFixture, walkGroundFile } from '../../../../testing/camp-walk-ground';
import { terrainMapJson, terrainObstacles } from '../../../../testing/home-zone-maps';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { campSolidBoxes, mapReach, reachGrid } from '../../../../testing/station-reach';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { CAMP_3D } from '../config/camp-3d.config';
import { SCENERY_FOOTPRINT } from '../config/camp-scenery.config';
import { deckAt } from '../config/camp-layout';
import { CAMP_WALK, campPieceSolid } from '../config/camp-walk.config';
import { CAMP_LAID_SOLIDS, CAMP_WALK_SOLIDS } from '../config/camp-walk-ground.generated';
import { LEADER_WORLD } from '../config/model-scale.config';
import { waresStallFor } from '../config/wares-stall';
import { footprintPoints } from '../view-3d/camp/camp-3d-scenery';
import { campWalls } from './camp-walls';

/**
 * What a walker bumps into on the seven camps in 3D (owner 2026-12-21:
 * "walk through shrubs/bushes or step over rocks"; `CAMP_WALK`, doc 67 §5.4).
 *
 * The frozen boxes are the rule's own answer, and against the map's walls
 * the ground they leave only GROWS: every way a walker had it still has. It
 * grows onto level, dry lawn, and up the foot of a wooded camp's bank, never the water, the drop, the
 * painting's edge or past a strip that borders the camp.
 */

/** Each camp's ground as measured, square px of body centres reached from the arrival, the house and the stall in. */
const GROWN: Record<(typeof WALK_CAMPS)[number], { readonly before: number; readonly after: number }> = {
    forest: { before: 61_880, after: 114_560 },
    cavestop: { before: 78_592, after: 82_336 },
    spring: { before: 29_132, after: 92_400 },
    snow: { before: 179_248, after: 202_416 },
    garden: { before: 18_516, after: 89_464 },
    cliff: { before: 95_088, after: 129_632 },
    canyon: { before: 187_976, after: 204_604 },
};

describe('CAMP_WALK\'s rule', () => {
    it('answers the frozen file (`pnpm run emit:camp-walk-ground` writes it)', async () => {
        await expect(walkGroundFile(WALK_CAMPS.map(camp => [camp, campWalkGround(camp).solids] as const), LAID_CAMPS.map(camp => [camp, laidWalkGround(camp)] as const)))
            .toMatchFileSnapshot('../config/camp-walk-ground.generated.ts');
    });

    it('is the drawn height, with plants walked through and fences kept', () => {
        const limit = CAMP_WALK.solidAboveL * LEADER_WORLD;
        expect(limit).toBeCloseTo(0.375);
        expect(campPieceSolid('snow_rock', limit)).toBe(false);
        expect(campPieceSolid('snow_rock', limit + 0.01)).toBe(true);
        expect(campPieceSolid('bush_round', 1)).toBe(false);
        expect(campPieceSolid('rail_fence', 0.2)).toBe(true);
    });

    it('steps over the small rocks and keeps the big ones, the trees and the fences', () => {
        const props = Object.fromEntries(WALK_CAMPS.map(camp => {
            const { stepped, standing } = campWalkGround(camp);
            return [camp, { stepped: [...stepped], standing: standing.map(s => s.id) }];
        }));
        expect(props['snow']).toEqual({
            stepped: ['lump-nw', 'lump-west', 'lump-southwest', 'lump-east', 'lump-southeast'],
            standing: ['lump-west-big', 'lump-east-big'],
        });
        expect(props['canyon'].stepped).toEqual(['red-rock-east', 'red-rock-road']);
        expect(props['canyon'].standing).toHaveLength(11);
        expect(props['cliff'].stepped).toEqual([]);
        expect(props['cliff'].standing).toHaveLength(5);
    });

    it('answers the map\'s own walls off the seven camps', () => {
        expect(campWalls('zone-none' as never)).toBeUndefined();
    });
});

describe.each(WALK_CAMPS)('%s: the walked ground', camp => {
    const ground = campWalkGround(camp);
    const { world, spawn, placements, standing } = ground;
    const { worldPerPx } = world.field;
    const map = readDistrictMap(terrainMapJson(camp));
    const door = map.anchors.get('house')!;
    const extra = campSolidBoxes(camp, door);
    const before = reachGrid(terrainObstacles(camp), spawn, undefined, extra);
    const fixture = walkFixture(camp, CAMP_WALK_SOLIDS[camp].map(([x, y, w, h]) => ({ x, y, w, h })));
    const after = reachGrid(fixture, spawn, undefined, extra);
    /** The body centres newly reached, px. */
    const opened: { x: number; y: number }[] = [];
    after.open.forEach((cell, i) => {
        if (cell && !before.open[i]) opened.push({ x: (i % after.cols + 0.5) * after.step, y: (Math.floor(i / after.cols) + 0.5) * after.step });
    });
    /** Does a body stood at a reached centre overlap a circle, px? */
    const treads = (x: number, y: number, r: number): boolean => {
        const reach = Math.ceil((r + 8) / after.step);
        const [cx, cy] = [Math.floor(x / after.step), Math.floor(y / after.step)];
        for (let gy = Math.max(0, cy - reach); gy <= Math.min(after.rows - 1, cy + reach); gy++) {
            for (let gx = Math.max(0, cx - reach); gx <= Math.min(after.cols - 1, cx + reach); gx++) {
                if (!after.open[gy * after.cols + gx]) continue;
                const dx = Math.max(0, Math.abs((gx + 0.5) * after.step - x) - 8);
                const dy = Math.max(0, Math.abs((gy + 0.5) * after.step - y) - 8);
                if (Math.hypot(dx, dy) < r) return true;
            }
        }
        return false;
    };

    it('only grows, by what was measured', () => {
        expect(before.open.some((cell, i) => cell && !after.open[i])).toBe(false);
        expect({ before: reachedPx(before), after: reachedPx(after) }).toEqual(GROWN[camp]);
    });

    it('grows onto dry lawn, and up the foot of a wooded camp\'s bank, alone: off the water, the drop and the painting\'s edge', () => {
        const bankPx = CAMP_WALK.bank.px[camp];
        const walls = terrainObstacles(camp).colliders.flatMap(c => (c.kind === 'rect' ? [c] : []));
        // Ground no wall ever held, only cut off, is as the map left it.
        const given = opened.filter(({ x, y }) => walls.some(c => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h));
        expect(given.length).toBeGreaterThan(0);
        const bad = given.filter(({ x, y }) => {
            const [wx, wz] = [x * worldPerPx, y * worldPerPx];
            return x < CAMP_WALK.edgePx || y < CAMP_WALK.edgePx || x > fixture.mapWidth - CAMP_WALK.edgePx || y > fixture.mapHeight - CAMP_WALK.edgePx
                || (bankPx === undefined && world.onBank(wx, wz)) || world.pondField(wx, wz) < 1 || world.riverCutAt(wx, wz) > 0 || world.fallAt(wx, wz) > 0
                || world.field.slopeAt(x, y) > (bankPx === undefined ? CAMP_3D.maxWalkSlope : CAMP_WALK.bank.slope);
        });
        expect(bad).toEqual([]);
    });

    it('stays inside the strips that border the camp', () => {
        const strips = terrainObstacles(camp).colliders.flatMap(c => (c.kind === 'rect' && (c.w >= fixture.mapWidth || c.h >= fixture.mapHeight) ? [c] : []));
        for (const s of strips) {
            const across = s.w >= fixture.mapWidth;
            const side = (p: { x: number; y: number }) => Math.sign(across ? p.y - s.y : p.x - s.x);
            const home = side(spawn);
            expect(opened.every(p => side(p) === home), `(${s.x},${s.y})`).toBe(true);
        }
    });

    it('keeps the door, the sign, the pond, the stall, the pickups and the road home in reach, for every size of walker', () => {
        const point = (name: string) => map.anchors.get(name)!;
        const spots = [
            door, point('sign'), ...(terrainFor(camp).water ? [point('pond')] : []), waresStallFor(camp)!, ...campPickupsFor(camp),
        ];
        const hub = map.exits.get('hub')!;
        for (const body of [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(b => b.box)]) {
            const reach = mapReach(fixture, spawn, body, extra);
            for (const spot of spots) expect(reach.approach(spot).octants.length, `(${spot.x},${spot.y})`).toBeGreaterThan(0);
            expect(reach.standable(door)).toBe(true);
        }
        expect(after.open.some((cell, i) => {
            const [x, y] = [(i % after.cols + 0.5) * after.step, (Math.floor(i / after.cols) + 0.5) * after.step];
            return !!cell && x + 8 > hub.x && x - 8 < hub.x + hub.w && y + 8 > hub.y && y - 8 < hub.y + hub.h;
        })).toBe(true);
    });

    it('holds a tall prop by its drawn foot: inside the box it had, never wider', () => {
        for (const { id, was, now } of standing) {
            expect(now.w > 0 && now.h > 0, id).toBe(true);
            expect(now.x >= was.x && now.y >= was.y && now.x + now.w <= was.x + was.w && now.y + now.h <= was.y + was.h, id).toBe(true);
            // Solid still: nobody stands on its middle.
            expect(after.blocked(now.x + now.w / 2, now.y + now.h / 2), id).toBe(true);
        }
    });

    it('never puts a walker in anything drawn tall: a landscape piece, a trunk, a boulder', () => {
        const px = (v: number) => v / worldPerPx;
        const tall = placements.filter(p => p.walkOver === undefined && campPieceSolid(p.kind, pieceTop(p, world)));
        const inPiece = tall.filter(p => footprintPoints(p, SCENERY_FOOTPRINT[p.kind].base * 0.7, 4).some(at => treads(px(at.x), px(at.z), 0.5)));
        expect(inPiece.map(p => p.id)).toEqual([]);

        // Seeded, but a bigger yard's bare ground can move a tree: the smallest yard and a large one.
        const trunks = [...campTrunks(camp), ...campTrunks(camp, 3)];
        expect(trunks.length).toBeGreaterThan(0);
        const inTall = trunks.filter(({ x, y, r }) => treads(x, y, r)).map(({ x, y }) => `(${x.toFixed(0)},${y.toFixed(0)})`);
        expect(inTall).toEqual([]);
    });
});

describe.each(LAID_CAMPS)('%s laid out by hand: the walked ground', camp => {
    const { layout, world } = laidStage(camp);
    laidWalkGround(camp);
    const { worldPerPx } = world.field;
    const map = readDistrictMap(terrainMapJson(camp));
    const spawn = map.anchors.get('spawn')!;
    const door = map.anchors.get('house')!;
    const extra = campSolidBoxes(camp, door);
    const fixture = walkFixture(camp, CAMP_LAID_SOLIDS[camp]!.map(([x, y, w, h]) => ({ x, y, w, h })));
    const grid = reachGrid(fixture, spawn, undefined, extra);
    const stood: { x: number; y: number }[] = [];
    grid.open.forEach((cell, i) => {
        if (cell) stood.push({ x: (i % grid.cols + 0.5) * grid.step, y: (Math.floor(i / grid.cols) + 0.5) * grid.step });
    });

    it('keeps the door, the sign, the stall, the pickups and the road home in reach, for every size of walker', () => {
        const spots = [door, map.anchors.get('sign')!, waresStallFor(camp)!, ...campPickupsFor(camp)];
        const hub = map.exits.get('hub')!;
        for (const body of [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(b => b.box)]) {
            const reach = mapReach(fixture, spawn, body, extra);
            for (const spot of spots) expect(reach.approach(spot).octants.length, `(${spot.x},${spot.y})`).toBeGreaterThan(0);
            expect(reach.standable(door)).toBe(true);
        }
        expect(stood.some(({ x, y }) => x + 8 > hub.x && x - 8 < hub.x + hub.w && y + 8 > hub.y && y - 8 < hub.y + hub.h)).toBe(true);
    });

    it('stands nobody in a laid piece, nor in water off a bridge', () => {
        const wrong = stood.filter(({ x, y }) => {
            if (layout.solids!.some(outline => insideOutline(outline, x, y))) return true;
            const onDeck = (layout.decks ?? []).some(d => x > d.x && x < d.x + d.w && y > d.y && y < d.y + d.h);
            return !onDeck && (world.pondField(x * worldPerPx, y * worldPerPx) < 1 || world.riverCutAt(x * worldPerPx, y * worldPerPx) > 0.06);
        });
        expect(wrong).toEqual([]);
    });
});

it('the Cliff\'s bridge carries a walker over its river, on its planks', () => {
    const { layout, world } = laidStage('cliff');
    const { x, y, w, h } = layout.decks![0];
    const map = readDistrictMap(terrainMapJson('cliff'));
    const fixture = walkFixture('cliff', CAMP_LAID_SOLIDS.cliff!.map(([sx, sy, sw, sh]) => ({ x: sx, y: sy, w: sw, h: sh })));
    const reach = mapReach(fixture, map.anchors.get('spawn')!, undefined, []);
    const deck = deckAt(layout, world.heightAt);
    for (let px = x; px <= x + w; px += 8) {
        // A body's box hangs from its sprite's middle.
        expect(reach.standable({ x: px, y: y + h / 2 - 8 }), `${px}`).toBe(true);
        expect(deck(px, y + h / 2)!).toBeGreaterThan(world.heightAt(px * world.field.worldPerPx, (y + h / 2) * world.field.worldPerPx) - 0.12);
    }
    expect(deck(x - 4, y)).toBeNull();
});
