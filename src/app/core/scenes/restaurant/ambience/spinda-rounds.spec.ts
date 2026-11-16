import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BLUEPRINTS } from '../../../../shared/config/restaurant/blueprints';
import type { MapPoint } from '../../../../features/town/scenes/district/district-map';
import { ROOM_CELL_PX, cellCentre, lobbyWalkable, restaurantLayout, restaurantStations } from '../restaurant-map';
import { SpindaRounds, cellAt, nextSpot, spindaRoute, spindaSpots, spindaWalkable } from './spinda-rounds';
import type { SpindaHost } from './spinda-rounds';
import { HUB_NPC_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';

/**
 * Spinda's rounds (owner 2026-11-06): her post and the kitchen's appliances,
 * walked on the lobby's own floor, the walk-up going with her, and holding
 * still whenever the walker is near or the room is busy.
 */

const RADIUS = BALANCE.walkUpPromptRadiusPx;

/** A body the rounds can move, with a sort the district plumbing would call. */
function fakeBody(at: MapPoint) {
    const point = { x: at.x, y: at.y };
    const sprite = {
        get x() { return point.x; },
        get y() { return point.y; },
        setPosition(x: number, y: number) { point.x = x; point.y = y; return sprite; },
        setDepth() { return sprite; },
        depth: 0,
    };
    const shadow = { setPosition: () => shadow, setDepth: () => shadow, x: 0, y: 0, depth: 0 };
    const driver = { playWalk: vi.fn(), setIdle: vi.fn() };
    return { sprite, shadow, driver, point };
}

function rounds(id: string, held: () => boolean = () => false) {
    const layout = restaurantLayout(id);
    const body = fakeBody(layout.anchors.spinda);
    const station: MapPoint[] = [];
    const host: SpindaHost = {
        body: () => body as unknown as ReturnType<SpindaHost['body']>,
        moveStation: point => station.push({ ...point }),
        held,
    };
    return { layout, body, station, spinda: new SpindaRounds(layout, host, mulberry32(45_1106)) };
}

describe("Spinda's rounds", () => {
    it('loads her walk with her keeper sheet (she is the one keeper who walks)', () => {
        const row = restaurantStations(restaurantLayout('open')).find(station => station.key === 'spinda');
        expect(row?.keeperAnimations).toEqual(HUB_NPC_ANIMATIONS);
    });

    for (const blueprint of BLUEPRINTS) {
        describe(blueprint.id, () => {
            const layout = restaurantLayout(blueprint.id);
            const spots = spindaSpots(layout);

            it('starts at her post and has somewhere behind the counter to go', () => {
                expect(spots[0].cell).toBe(cellAt(layout, layout.anchors.spinda));
                expect(spots.length).toBeGreaterThan(3);
            });

            it('stops only on kitchen floor, clear of the spawn and the other two walk-ups', () => {
                for (const spot of spots.slice(1)) {
                    expect(layout.kinds[spot.cell]).toBe('floor');
                    expect(spindaWalkable(layout, spot.cell)).toBe(true);
                    const at = cellCentre(layout.w, spot.cell);
                    for (const other of [layout.spawn, layout.anchors['chef-table'], layout.anchors.records]) {
                        expect(Math.hypot(other.x - at.x, other.y - at.y)).toBeGreaterThanOrEqual(RADIUS);
                    }
                }
            });

            it('walks between any two stops on the lobby floor, never a seat, never the doorway', () => {
                for (const a of spots) {
                    for (const b of spots) {
                        if (a === b) continue;
                        const route = spindaRoute(layout, a.cell, b.cell);
                        expect(route, `${a.cell}→${b.cell}`).not.toBeNull();
                        let prev = a.cell;
                        for (const cell of route!) {
                            expect(lobbyWalkable(layout, cell)).toBe(true);
                            expect(layout.kinds[cell]).not.toBe('seat');
                            expect(cell).not.toBe(layout.door);
                            // One orthogonal step at a time: no corner cut through furniture.
                            const step = Math.abs((cell % layout.w) - (prev % layout.w)) + Math.abs(Math.floor(cell / layout.w) - Math.floor(prev / layout.w));
                            expect(step).toBe(1);
                            prev = cell;
                        }
                    }
                }
            });

            it('never stands anywhere but her floor, and her walk-up follows her', () => {
                const { body, station, spinda } = rounds(blueprint.id);
                for (let frame = 0; frame < 60 * 180; frame++) {
                    spinda.update(1000 / 60);
                    expect(spindaWalkable(layout, cellAt(layout, body.point)), `frame ${frame}`).toBe(true);
                }
                expect(station.length).toBeGreaterThan(0);
                // The station point is wherever she last stood.
                expect(station[station.length - 1]).toEqual({ x: body.point.x, y: body.point.y });
                // Three minutes is several stops, the kitchen among them.
                const visited = new Set(station.map(point => cellAt(layout, point)));
                expect([...visited].some(cell => spots.slice(1).some(spot => spot.cell === cell))).toBe(true);
            });
        });
    }

    it('holds still while held, and is home at once when a shift starts', () => {
        let held = false;
        const { layout, body, spinda, station } = rounds('open', () => held);
        // Walk until she is away from her post.
        for (let frame = 0; frame < 60 * 60 && cellAt(layout, body.point) === cellAt(layout, layout.anchors.spinda); frame++) {
            spinda.update(1000 / 60);
        }
        held = true;
        const at = { ...body.point };
        const moves = station.length;
        for (let frame = 0; frame < 600; frame++) spinda.update(1000 / 60);
        expect(body.point).toEqual(at);
        expect(station.length).toBe(moves);
        spinda.home();
        expect(body.point).toEqual(layout.anchors.spinda);
        expect(station[station.length - 1]).toEqual(layout.anchors.spinda);
        expect(body.driver.setIdle).toHaveBeenLastCalledWith('down');
    });

    it('goes home now and then, and never to where she already is', () => {
        const spots = spindaSpots(restaurantLayout('open'));
        const rng = mulberry32(3);
        let home = 0;
        for (let i = 0; i < 500; i++) {
            const from = 1 + (i % (spots.length - 1));
            const next = nextSpot(spots, from, rng);
            expect(next).not.toBe(from);
            if (next === 0) home++;
        }
        expect(home).toBeGreaterThan(100);
        expect(home).toBeLessThan(400);
    });

    it('cell maths: a cell centre is in its own cell', () => {
        const layout = restaurantLayout('diner');
        for (let c = 0; c < layout.kinds.length; c++) expect(cellAt(layout, cellCentre(layout.w, c))).toBe(c);
        expect(ROOM_CELL_PX).toBe(16);
    });
});
