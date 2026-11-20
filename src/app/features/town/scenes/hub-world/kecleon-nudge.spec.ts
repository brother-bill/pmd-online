import { describe, expect, it } from 'vitest';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';
import { SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import { parseSquareV5Contract } from './square-v5-contract';
import type { SquareV5Contract } from './square-v5-contract';
import { SQUARE_V5_STATION_NUDGES, contractRosterGround, v5Stations } from './square-v5-layout';

/**
 * Owner playtest 2026-11-20: "the kecleons in the shop in the pokemon square,
 * should both be moved 1 pixel to the right." A station's point is where its
 * keeper's sprite and shadow stand and where its walk-up prompt is anchored,
 * so pinning the two points pins all of it, on both squares.
 */

function contract(edit?: (raw: Record<string, unknown>) => void): SquareV5Contract {
    const raw = squareV5ContractJson();
    edit?.(raw);
    const parsed = parseSquareV5Contract(raw).contract;
    if (!parsed) throw new Error('fixture contract did not parse');
    return parsed;
}

const url = (path: string) => `http://art.test/${path}`;

function keepers(stations: readonly { key: string; x: number; y: number }[]) {
    const at = (key: string) => {
        const station = stations.find(row => row.key === key);
        return station ? { x: station.x, y: station.y } : null;
    };
    return { shop: at('shop'), tmshop: at('tmshop') };
}

describe('the Kecleon brothers, one pixel right (owner playtest 2026-11-20)', () => {
    it('stand at x 284 and 300 on square v5, a pixel right of the contract\'s 283 and 299', () => {
        const raw = contract();
        expect(raw.stations['shop']).toEqual({ x: 283, y: 237 });
        expect(raw.stations['tmshop']).toEqual({ x: 299, y: 237 });

        const layout = squareV5Layout(raw, url);
        expect(keepers(layout.stations)).toEqual({ shop: { x: 284, y: 237 }, tmshop: { x: 300, y: 237 } });
        // Every reader of the layout's contract sees the same points.
        expect(layout.v5?.contract.stations['shop']).toEqual({ x: 284, y: 237 });
        expect(layout.v5?.contract.stations['tmshop']).toEqual({ x: 300, y: 237 });
        expect(contractRosterGround(layout.v5!.contract).stations).toContainEqual({ x: 284, y: 237 });
        expect(contractRosterGround(layout.v5!.contract).stations).toContainEqual({ x: 300, y: 237 });
    });

    it('stand at x 281 and 305 on the shipped square, a pixel right of 280 and 304', () => {
        expect(keepers(SQUARE_LAYOUT.stations)).toEqual({ shop: { x: 281, y: 237 }, tmshop: { x: 305, y: 237 } });
    });

    it('keep the presence mapping between the squares: each brother on v5 is the same brother on the wire', () => {
        const layout = squareV5Layout(contract(), url);
        expect(layout.presence.toWire({ x: 284, y: 237 })).toEqual({ x: 281, y: 237 });
        expect(layout.presence.toWire({ x: 300, y: 237 })).toEqual({ x: 305, y: 237 });
    });

    it('move nobody else', () => {
        const raw = contract();
        const nudged = v5Stations(raw);
        const moved = Object.keys(raw.stations).filter(key => nudged[key].x !== raw.stations[key].x || nudged[key].y !== raw.stations[key].y);
        expect(moved.sort()).toEqual(['shop', 'tmshop']);
        expect(SQUARE_V5_STATION_NUDGES.map(nudge => nudge.to.x - nudge.at.x)).toEqual([1, 1]);
        expect(SQUARE_V5_STATION_NUDGES.every(nudge => nudge.to.y === nudge.at.y)).toBe(true);
    });

    it('drop the pixel when a re-export has moved them, rather than adding a second', () => {
        const moved = contract(raw => {
            const stations = raw['stations'] as Record<string, { x: number; y: number }>;
            stations['shop'] = { x: 284, y: 237 };
            stations['tmshop'] = { x: 300, y: 237 };
        });
        expect(keepers(squareV5Layout(moved, url).stations)).toEqual({ shop: { x: 284, y: 237 }, tmshop: { x: 300, y: 237 } });
    });
});
