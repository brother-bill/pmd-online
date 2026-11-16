import { describe, expect, it } from 'vitest';
import { squareV4ContractJson } from '../../../../../testing/square-v4-contract.fixture';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';
import { SQUARE_TOWNSFOLK } from './square-pois';
import { IDENTITY_PRESENCE } from './square-presence';
import { SQUARE_LAYOUT, squareV4Layout, squareV5Layout } from './square-layout';
import { ROSTER_CLEARANCE, nearestFreeSpot, rosterSpotFree, rosterTownsfolk } from './square-roster';
import type { RosterGround } from './square-roster';
import { parseSquareV4Contract } from './square-v4-contract';
import { parseSquareV5Contract } from './square-v5-contract';
import { contractRosterGround } from './square-v5-layout';

/**
 * The cast on a contract square (owner 2026-10-23: "there used to be much
 * more pokemon in the hub world plaza like the blue psyduck"): the shipped
 * square's every townsfolk, carried over and kept off what they must not
 * stand on.
 */

const url = (path: string) => `http://art.test/${path}`;
const v4 = parseSquareV4Contract(squareV4ContractJson()).contract!;
const v5 = parseSquareV5Contract(squareV5ContractJson()).contract!;

describe('the roster on v4 and v5', () => {
    const shipped = SQUARE_LAYOUT.townsfolk(SQUARE_TOWNSFOLK);
    const onV4 = squareV4Layout(v4, url).townsfolk(SQUARE_TOWNSFOLK);
    const onV5 = squareV5Layout(v5, url).townsfolk(SQUARE_TOWNSFOLK);

    it('is the same cast as the shipped square, row for row, on both', () => {
        expect(onV4.map(row => row.id)).toEqual(shipped.map(row => row.id));
        expect(onV5.map(row => row.id)).toEqual(shipped.map(row => row.id));
        expect(onV5).toHaveLength(SQUARE_TOWNSFOLK.length);
        // Only where they stand moves: lines, species and coats are the rows'.
        for (const [index, row] of onV5.entries()) {
            expect({ ...row, x: 0, y: 0 }).toEqual({ ...shipped[index], x: 0, y: 0 });
        }
    });

    it('nobody stands on a collider, a keeper, a road mouth, the edge or a neighbour', () => {
        for (const [name, contract, rows] of [['v4', v4, onV4], ['v5', v5, onV5]] as const) {
            const ground = contractRosterGround(contract);
            const taken: { x: number; y: number }[] = [];
            for (const row of rows) {
                expect(rosterSpotFree(row, ground, taken), `${name} ${row.id} at ${row.x},${row.y}`).toBe(true);
                taken.push(row);
            }
        }
    });

    it('is the same every time: every client stands them on the same ground', () => {
        expect(squareV5Layout(v5, url).townsfolk(SQUARE_TOWNSFOLK)).toEqual(onV5);
    });
});

describe('rosterTownsfolk', () => {
    const ground: RosterGround = {
        size: { width: 200, height: 200 },
        colliders: [{ x: 90, y: 90, w: 20, h: 20 }],
        stations: [{ x: 50, y: 50 }],
        exits: [{ x: 0, y: 90, w: 8, h: 20 }],
    };
    const row = SQUARE_TOWNSFOLK[0];

    it('keeps a free spot as it is', () => {
        expect(rosterTownsfolk([{ ...row, x: 150, y: 150 }], ground, IDENTITY_PRESENCE)[0]).toMatchObject({ x: 150, y: 150 });
    });

    it('nudges a spot on a collider to the nearest free ground just past its edge', () => {
        const [moved] = rosterTownsfolk([{ ...row, x: 100, y: 100 }], ground, IDENTITY_PRESENCE);
        expect(rosterSpotFree(moved, ground, [])).toBe(true);
        const outside = Math.max(90 - ROSTER_CLEARANCE.collider - moved.x, moved.x - (110 + ROSTER_CLEARANCE.collider),
            90 - ROSTER_CLEARANCE.collider - moved.y, moved.y - (110 + ROSTER_CLEARANCE.collider));
        expect(outside).toBeGreaterThan(0);
        expect(Math.hypot(moved.x - 100, moved.y - 100)).toBeLessThanOrEqual(28);
    });

    it('keeps two neighbours apart and off a keeper', () => {
        const rows = rosterTownsfolk([{ ...row, id: 'a', x: 150, y: 150 }, { ...row, id: 'b', x: 151, y: 150 }, { ...row, id: 'c', x: 52, y: 50 }], ground, IDENTITY_PRESENCE);
        expect(Math.hypot(rows[0].x - rows[1].x, rows[0].y - rows[1].y)).toBeGreaterThanOrEqual(ROSTER_CLEARANCE.neighbour);
        expect(Math.hypot(rows[2].x - 50, rows[2].y - 50)).toBeGreaterThanOrEqual(ROSTER_CLEARANCE.station);
    });

    it('a placed spot is taken as given, and nobody nudged lands on it', () => {
        const rows = rosterTownsfolk(
            [{ ...row, id: 'a', x: 150, y: 150 }, { ...row, id: 'b', x: 10, y: 10 }],
            ground,
            IDENTITY_PRESENCE,
            { b: { x: 150, y: 152, facing: 'left' } },
        );
        expect(rows[1]).toMatchObject({ x: 150, y: 152, facing: 'left' });
        expect(Math.hypot(rows[0].x - 150, rows[0].y - 152)).toBeGreaterThanOrEqual(ROSTER_CLEARANCE.neighbour);
    });

    it('no free ground near: the mapped spot rather than nobody', () => {
        const walled: RosterGround = { ...ground, colliders: [{ x: 0, y: 0, w: 200, h: 200 }] };
        expect(nearestFreeSpot({ x: 100, y: 100 }, walled, [])).toBeNull();
        expect(rosterTownsfolk([{ ...row, x: 100, y: 100 }], walled, IDENTITY_PRESENCE)[0]).toMatchObject({ x: 100, y: 100 });
    });
});
