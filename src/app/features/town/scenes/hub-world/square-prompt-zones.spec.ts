import { describe, expect, it } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { exitPromptKey, exitPromptPoint, exitSigns } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import { nearestWithin, walkUpReach } from '../../../../core/scenes/district-kit/district-map';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { squareV5Layout } from './square-layout';
import { parseSquareV5Contract } from './square-v5-contract';
import { SQUARE_GATE_SIGN, squareGateSign } from './square-gate-sign';

/**
 * Every walk-up zone on the square every player stands in (v5, the LIVE
 * contract, `src/testing/fixtures/square-v5.json`), as the scene offers
 * them: each station's point at its own reach (`promptReachPx`, else the
 * map's `BALANCE.walkUpPromptRadiusPx`), the gate's station left out
 * (`HubWorldScene.promptTargets`: v5's gate opens by touch), and every way
 * out at its reach off its trigger (`exitPromptPoint`), the gate's touch
 * strip among them (`squareGateSign`).
 *
 * Owner playtest 2026-11-22: "it says press E to interact with the bulletin
 * board when I walk all the way to the right where the Set Out Exploring
 * section is." The board's zone was the map's 56 px round (864,298), which
 * reached x 920, the gate's posts; nothing else answered there. So:
 *
 * - no two zones overlap, bar the pairs below, which share one place;
 * - each zone stays at its own art (the board's inside the board's width);
 * - walking the east road to the edge names the board, then nothing for at
 *   least a walker's width, then Set Out Exploring, and never the board
 *   again.
 *
 * The shipped square (`SQUARE_LAYOUT`, 5327.png) is out of scope: it is
 * where an entry lands only when v5's art does not arrive, its gate is a
 * station with its own prompt, and nearest-wins names it there.
 */

const { contract } = parseSquareV5Contract(LIVE);
const LAYOUT = squareV5Layout(contract!, path => path);
const SIZE = { width: contract!.size.width, height: contract!.size.height };
const RADIUS = BALANCE.walkUpPromptRadiusPx;

/** A walk-up zone: every point within `reach` of `rect` (a point is a rect with no size). */
interface Zone {
    key: string;
    rect: MapRect;
    reach: number;
}

const GATE_SIGN = squareGateSign(LAYOUT.gateTrigger, SIZE)!;
const ROAD_SIGNS: ExitSign[] = exitSigns(
    LAYOUT.descriptor.exits,
    new Map(LAYOUT.roads.map(road => [road.name, road.exit.rect])),
    SIZE,
);
const SIGNS = [...ROAD_SIGNS, GATE_SIGN];

/** The stations as `DistrictScene.promptTargets` lists them, the daily visitor included. */
const STATIONS = [
    ...LAYOUT.stations
        .filter(station => !(LAYOUT.gateTrigger && station.key === 'gate'))
        .map(station => ({ key: station.key, x: station.x, y: station.y, reachPx: station.promptReachPx })),
    { key: 'visitor', ...LAYOUT.visitorPoint, reachPx: BALANCE.squarePromptReachPx.visitor },
];

const ZONES: Zone[] = [
    ...STATIONS.map(station => ({ key: station.key, rect: { x: station.x, y: station.y, w: 0, h: 0 }, reach: walkUpReach(station, RADIUS) })),
    ...SIGNS.map(sign => ({ key: exitPromptKey(sign.name), rect: sign.trigger, reach: walkUpReach(sign, RADIUS) })),
];

/**
 * The pairs that may overlap, because they are one place:
 * - the Kecleon brothers share one stall, and nearest-wins splits its
 *   frontage between them (`hub-station-reach.spec.ts`, the e2e
 *   `kecleon-brothers.spec.ts`);
 * - the west road's signpost stands at the road's own mouth and names
 *   where the road goes.
 */
const SHARED: readonly (readonly [string, string])[] = [
    ['shop', 'tmshop'],
    ['plot', exitPromptKey('plot')],
];

function rectGap(a: MapRect, b: MapRect): number {
    const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
    const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
    return Math.hypot(dx, dy);
}

/** What the prompt names with the walker at `at`: the scene's `updatePrompt`, stations and ways out in one list. */
function promptAt(at: MapPoint): string | null {
    const exit = nearestWithin(at.x, at.y, RADIUS, SIGNS.map(sign => ({
        key: exitPromptKey(sign.name),
        ...exitPromptPoint(sign, at.x, at.y),
        reachPx: sign.reachPx,
    })));
    return nearestWithin(at.x, at.y, RADIUS, exit ? [...STATIONS, exit] : STATIONS)?.key ?? null;
}

describe('square v5 walk-up zones (owner playtest 2026-11-22)', () => {
    it('lists every station and way out, the gate as a way out', () => {
        expect(ZONES.map(zone => zone.key).sort()).toEqual([
            'appraisal', 'bank', 'board', 'exit:gate', 'exit:north', 'exit:plot', 'exit:south', 'guild',
            'party', 'plot', 'shop', 'stairs', 'storage', 'swapshop', 'team', 'tmshop', 'visitor',
        ]);
    });

    it('no two zones overlap, bar the pairs that share one place', () => {
        const overlaps: string[] = [];
        for (let i = 0; i < ZONES.length; i++) {
            for (let j = i + 1; j < ZONES.length; j++) {
                const a = ZONES[i];
                const b = ZONES[j];
                if (SHARED.some(([p, q]) => (p === a.key && q === b.key) || (p === b.key && q === a.key))) continue;
                const gap = rectGap(a.rect, b.rect);
                if (gap < a.reach + b.reach) overlaps.push(`${a.key} (${a.reach}px) and ${b.key} (${b.reach}px) are ${gap.toFixed(1)}px apart`);
            }
        }
        expect(overlaps).toEqual([]);
    });

    it('the shared pairs still overlap, so the exception is still needed', () => {
        for (const [p, q] of SHARED) {
            const a = ZONES.find(zone => zone.key === p)!;
            const b = ZONES.find(zone => zone.key === q)!;
            expect(rectGap(a.rect, b.rect), `${p} / ${q}`).toBeLessThan(a.reach + b.reach);
        }
    });

    it("the board's zone is sized to the board: inside its art's width, at its front", () => {
        const board = contract!.objects.find(object => object.id === 'board')!;
        // `board.png` is 50×42 (measured off the CDN sheet, 2026-11-22).
        const art = { x: board.x, y: board.y, w: 50, h: 42 };
        expect(art).toEqual({ x: 839, y: 244, w: 50, h: 42 });
        const zone = ZONES.find(z => z.key === 'board')!;
        expect(zone.reach).toBe(BALANCE.squarePromptReachPx.board);
        expect(zone.rect.x - zone.reach).toBeGreaterThanOrEqual(art.x);
        expect(zone.rect.x + zone.reach).toBeLessThanOrEqual(art.x + art.w);
        // The zone reaches up onto the board's face: it is read from in front of it.
        expect(zone.rect.y - zone.reach).toBeLessThan(art.y + art.h);
    });

    it('every zone stays within the walk-up radius of its own art', () => {
        // A keeper's art stands on its point, and a way out's is its trigger
        // (`DistrictExitMarkers` outlines exactly that rect): no zone reaches
        // further than the map's radius from what is drawn for it.
        for (const zone of ZONES) expect(zone.reach, zone.key).toBeLessThanOrEqual(RADIUS);
    });

    it("the gate's way out is drawn where it is offered: its patch ends clear of the board's zone", () => {
        expect(GATE_SIGN.name).toBe(SQUARE_GATE_SIGN);
        expect(GATE_SIGN.dir).toBe('right');
        expect(GATE_SIGN.trigger).toEqual(LAYOUT.gateTrigger);
        expect(GATE_SIGN.path.x + GATE_SIGN.path.w).toBe(GATE_SIGN.trigger.x);
        const board = ZONES.find(z => z.key === 'board')!;
        expect(GATE_SIGN.path.x).toBeGreaterThan(board.rect.x + board.reach);
    });

    it('walking the east road to the edge: the board, a body of nothing, then Set Out Exploring, never the board again', () => {
        // The road's walkable rows in front of the board and the gate (`gate-step-in.spec.ts`).
        for (const y of [290, 298, 306, 314]) {
            const named: { x: number; key: string | null }[] = [];
            for (let x = 830; x <= SIZE.width - 8; x++) named.push({ x, key: promptAt({ x, y }) });
            const lastBoard = Math.max(...named.filter(n => n.key === 'board').map(n => n.x));
            const firstGate = Math.min(...named.filter(n => n.key === exitPromptKey(SQUARE_GATE_SIGN)).map(n => n.x));
            expect(Number.isFinite(firstGate), `y ${y}: the gate is named`).toBe(true);
            expect(firstGate - lastBoard, `y ${y}: walking room between the board and the gate`).toBeGreaterThan(16);
            expect(named.filter(n => n.x > lastBoard && n.x < firstGate).every(n => n.key === null), `y ${y}`).toBe(true);
            expect(named.filter(n => n.x >= firstGate).every(n => n.key === exitPromptKey(SQUARE_GATE_SIGN)), `y ${y}`).toBe(true);
        }
    });

    it('standing at the board names the board', () => {
        const board = STATIONS.find(station => station.key === 'board')!;
        expect(promptAt(board)).toBe('board');
        expect(promptAt({ x: board.x, y: board.y + 12 })).toBe('board');
    });
});
