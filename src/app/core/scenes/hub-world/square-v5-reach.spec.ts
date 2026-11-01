import { describe, expect, it } from 'vitest';
import LIVE from '../../../../testing/fixtures/square-v5.json';
import { DEFAULT_BODY, OCTANTS, STATION_RADIUS, mapReach, reachGrid } from '../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { arrivalPoint } from '../district/district-descriptor';
import { readDistrictMap } from '../district/district-map';
import { squareV5Layout } from './square-layout';
import { v4TiledMap } from './square-v4-layout';
import { parseSquareV5Contract } from './square-v5-contract';

/**
 * Square v5 is every player's square (owner 2026-10-23), so its stations get
 * the walk-up bar the shipped square's do (`hub-station-reach.spec.ts`):
 * every keeper can be walked to from the spawn, and the prompt names each
 * one somewhere a player can stand.
 *
 * The fixture is the LIVE contract, byte for byte: what
 * `https://assets.tahatime.com/feature/hub-world/square-v5/square-v5.json`
 * served on 2026-10-23, after Sudowoodo's stall moved (the keeper at
 * (856,454) behind the counter, `approach` (856,480) in front of it, the
 * stall's collider [832,440,48,32], and `stall.png` split into
 * `stall-back.png` (footY 449) and `stall-counter.png` (footY 472)), and
 * re-exported 2026-10-24 with the west bridge's deck open plank for plank
 * (the river's collider row under it was [120,328,56,8], a wall across the
 * deck's bottom three rows; it is now [120,331,56,5]). A new export is a
 * re-copy of that file, and this spec says whether it still walks.
 */

const { contract, problems } = parseSquareV5Contract(LIVE);
const CONTRACT = contract!;
const LAYOUT = squareV5Layout(CONTRACT, path => path);

/** What the scene's map is built from (`v4TiledMap`): the contract, with v5's counter fronts (`v5Colliders`). */
const GROUND = LAYOUT.v4!.contract;

/** The square's collision as the scene builds it. */
const FIXTURE: ObstacleFixture = {
    source: 'feature/hub-world/square-v5/square-v5.json',
    mapWidth: CONTRACT.size.width,
    mapHeight: CONTRACT.size.height,
    colliders: GROUND.colliders.map(rect => ({ kind: 'rect' as const, ...rect })),
};

const REACH = mapReach(FIXTURE, LAYOUT.descriptor.spawnDefault);
const GRID = reachGrid(FIXTURE, LAYOUT.descriptor.spawnDefault);
/** Is the walker's body, standing at this SPRITE position, inside a collider? */
const blockedAt = (x: number, y: number) => GRID.blocked(x + DEFAULT_BODY.dx, y + DEFAULT_BODY.dy);

/** The map as the scene reads it (`v4TiledMap` → `readDistrictMap`), for where an arrival lands. */
const MAP = readDistrictMap(v4TiledMap(GROUND, ''));

/**
 * The west bridge's deck as base.png draws it: the plank rows 296..330 (log
 * outlines included) over x 104..196, the river under it x 120..175.
 */
const DECK = { x0: 104, x1: 196, y0: 296, y1: 330 } as const;
const RIVER = { x0: 120, x1: 175 } as const;
/** Sprite rows whose 16 px body (y..y+15) lies on the deck. */
const DECK_ROWS = Array.from({ length: DECK.y1 - 15 - DECK.y0 + 1 }, (_, i) => DECK.y0 + i);
/** The drawn roads: the E-W road's sand rows 294..331, the N/S legs' columns 485..522 (`compose4.py`). */
const EW_ROWS = DECK_ROWS;
const NS_COLS = Array.from({ length: 522 - 8 - (485 + 8) + 1 }, (_, i) => 485 + 8 + i);

const ALL_STATIONS: PromptTarget[] = [
    ...LAYOUT.stations.map(station => ({ key: station.key, x: station.x, y: station.y })),
    { key: 'visitor', ...LAYOUT.visitorPoint },
];

describe('square v5 (the live contract) walks', () => {
    it('reads whole, with every row', () => {
        expect(problems).toEqual([]);
        expect(CONTRACT.objects.length).toBe(LIVE.objects.length);
        expect(CONTRACT.windows.length).toBe(LIVE.windows.length);
        expect(CONTRACT.plants.length).toBe(LIVE.plants.length);
        expect(CONTRACT.lamps.length).toBe(LIVE.lamps.length);
    });

    it("Sudowoodo's stall as it moved: keeper behind the counter, back and counter as two objects", () => {
        expect(CONTRACT.stations['wareshop']).toEqual({ x: 856, y: 454 });
        expect(CONTRACT.colliders).toContainEqual({ x: 832, y: 440, w: 48, h: 32 });
        expect(CONTRACT.colliders).not.toContainEqual({ x: 832, y: 456, w: 48, h: 16 });
        const stall = CONTRACT.objects.filter(object => object.id.startsWith('stall'));
        expect(stall.map(object => [object.id, object.sheet, object.footY])).toEqual([
            ['stall-back', 'objects/stall-back.png', 449],
            ['stall-counter', 'objects/stall-counter.png', 472],
        ]);
        expect(LAYOUT.stations.find(station => station.key === 'wareshop')).toMatchObject({ x: 856, y: 454 });
    });

    it.each(ALL_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the spawn',
        (_key, station) => {
            const { octants, closest } = REACH.approach(station);
            expect(
                octants.length,
                `station '${station.key}' at (${station.x},${station.y}) is walled off: ` +
                    `the nearest a player can stand is ${closest.toFixed(0)}px, and the prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
        },
    );

    it('the open-plaza stations are approachable from every side', () => {
        // The rest are keepers served across a counter or a desk, or posts
        // with their back to a wall, as on the shipped square.
        for (const key of ['guild', 'party', 'visitor']) {
            const station = ALL_STATIONS.find(row => row.key === key)!;
            expect([...REACH.approach(station).octants].sort(), key).toEqual([...OCTANTS].sort());
        }
    });

    it('offers every station somewhere a player can stand', () => {
        for (const target of ALL_STATIONS) {
            expect(REACH.promptSpot(target.key, ALL_STATIONS), `nowhere reachable does the prompt name '${target.key}'`).not.toBeNull();
        }
    });

    it("the stall's approach is open ground in front of the counter, and the prompt there names Sudowoodo", () => {
        const approach = LIVE.stations.wareshop.approach;
        expect(REACH.standable(approach)).toBe(true);
        expect(REACH.promptAt(approach, ALL_STATIONS)).toBe('wareshop');
    });
});

/**
 * Every counter on the square, as its sheet draws it: the rows of its front
 * face end on `front` (the object's `footY`; Kecleon's is the yard piece
 * `yard-256-248`'s), and `cols` are the sprite x's of its bottom row (of
 * Kecleon's, the gap between the yard's posts a 16 px body fits). A
 * walker coming up from the south stops with its feet box's top edge on
 * `stop`: never above the counter's front edge (owner 2026-10-28: the player
 * walked up into Kangaskhan Storage's counter), and at the counter itself
 * on every counter but Kecleon's, whose collider has always reached 4 px
 * further than its art.
 */
const COUNTERS = [
    { id: 'storage-counter', stations: ['storage'], front: 509, stop: 509, cols: [297, 358] },
    { id: 'dome-counter', stations: ['appraisal'], front: 524, stop: 524, cols: [623, 674] },
    { id: 'counter-bank', stations: ['bank'], front: 288, stop: 288, cols: [617, 662] },
    { id: 'counter-team', stations: ['team'], front: 288, stop: 288, cols: [761, 806] },
    { id: 'counter-lampkeepers', stations: [], front: 504, stop: 504, cols: [737, 782] },
    { id: 'stall-counter', stations: ['wareshop'], front: 472, stop: 472, cols: [833, 880] },
    { id: 'yard-256-248', stations: ['shop', 'tmshop'], front: 260, stop: 264, cols: [280, 304] },
] as const;

describe('square v5 (the live contract): a walker stops at a counter, not in it', () => {
    it.each(COUNTERS.map(counter => [counter.id, counter] as const))('%s', (id, counter) => {
        expect(CONTRACT.objects.find(object => object.id === id)?.footY, `${id}'s footY`).toBe(counter.front);
        expect(counter.stop).toBeGreaterThanOrEqual(counter.front);
        const [x0, x1] = counter.cols;
        for (let x = x0; x <= x1; x++) {
            expect(blockedAt(x, counter.stop - 1), `${id}: a body at (${x},${counter.stop - 1}) is in the counter`).toBe(true);
            expect(blockedAt(x, counter.stop), `${id}: a body at (${x},${counter.stop}) stands in front of it`).toBe(false);
        }
        // Held up from the south, the walk stops there…
        const mid = Math.round((x0 + x1) / 2);
        const up = REACH.walk({ x: mid, y: counter.stop + 40 }, { x: mid, y: counter.stop - 40 });
        expect(up.arrived).toBe(false);
        expect(up.end.y, `${id}: walking up stopped at (${up.end.x},${up.end.y})`).toBeGreaterThanOrEqual(counter.stop);
        expect(up.end.y).toBeLessThan(counter.stop + 2);
        // …and the keeper across it still answers there (either Kecleon, at his).
        if (counter.stations.length) expect(counter.stations).toContain(REACH.promptAt(up.end, ALL_STATIONS));
    });

    it("v5's counter fronts are what moves the storage and dome counters' stops", () => {
        expect(GROUND.colliders.slice(CONTRACT.colliders.length)).toEqual([
            { x: 292, y: 496, w: 72, h: 13 },
            { x: 623, y: 520, w: 52, h: 4 },
        ]);
        const raw = reachGrid({ ...FIXTURE, colliders: CONTRACT.colliders.map(rect => ({ kind: 'rect' as const, ...rect })) }, LAYOUT.descriptor.spawnDefault);
        expect(raw.blocked(328 + DEFAULT_BODY.dx, 500 + DEFAULT_BODY.dy), 'the contract alone lets a body into the storage counter').toBe(false);
        expect(raw.blocked(648 + DEFAULT_BODY.dx, 521 + DEFAULT_BODY.dy), 'the contract alone lets a body into the dome counter').toBe(false);
    });
});

/**
 * Straight walks along the drawn paths (owner 2026-10-24: coming from base
 * camp on the west exit and walking right, the bridge stopped him and he had
 * to nudge up to cross). A held direction, no other input, must go wherever
 * the painted road goes; branching is fine, an invisible snag is not.
 * `walk` aimed along one axis cannot slide (there is no other axis to slide
 * on), so a collider the art does not draw stops it dead.
 */
describe('square v5 (the live contract): straight walks along the drawn paths', () => {
    const west = arrivalPoint(LAYOUT.descriptor, MAP, 'plot');

    it('the west exit lands on the road, facing the bridge', () => {
        expect(west.facing).toBe('right');
        expect(west.spawn).toEqual({ x: 36, y: 314 });
        expect(REACH.standable(west.spawn)).toBe(true);
        // On the deck's rows: its body clears the planks' last row.
        expect(DECK_ROWS).toContain(west.spawn.y);
    });

    it('from the west exit, holding right alone crosses the west bridge and keeps going to the plaza', () => {
        const across = REACH.walk(west.spawn, { x: DECK.x1 + 40, y: west.spawn.y });
        expect(across, `stopped at (${across.end.x},${across.end.y})`).toMatchObject({ arrived: true, end: { y: west.spawn.y } });
        const plaza = REACH.walk(west.spawn, { x: 440, y: west.spawn.y });
        expect(plaza.arrived, `stopped at (${plaza.end.x},${plaza.end.y})`).toBe(true);
    });

    it('the bridge deck walks plank for plank, and the river beside it does not', () => {
        for (const y of DECK_ROWS) {
            for (let x = DECK.x0; x <= DECK.x1; x += 2) expect(blockedAt(x, y), `deck at (${x},${y})`).toBe(false);
        }
        // A body hanging a row over the water, above or below the deck, is in the river.
        for (let x = RIVER.x0 + 8; x <= RIVER.x1 - 8; x += 2) {
            expect(blockedAt(x, DECK.y0 - 1), `over the water north of the deck at x ${x}`).toBe(true);
            expect(blockedAt(x, DECK.y1 - 14), `over the water south of the deck at x ${x}`).toBe(true);
        }
    });

    it('every row of the east-west road walks edge to edge, both ways', () => {
        for (const y of EW_ROWS) {
            const east = REACH.walk({ x: 12, y }, { x: CONTRACT.size.width - 12, y });
            expect(east.arrived, `east along y ${y} stopped at x ${east.end.x}`).toBe(true);
            const back = REACH.walk({ x: CONTRACT.size.width - 12, y }, { x: 12, y });
            expect(back.arrived, `west along y ${y} stopped at x ${back.end.x}`).toBe(true);
        }
    });

    it('every column of the north-south road walks edge to edge, through the plaza', () => {
        const bottom = CONTRACT.size.height - 20;
        for (const x of NS_COLS) {
            const south = REACH.walk({ x, y: 4 }, { x, y: bottom });
            expect(south.arrived, `south along x ${x} stopped at y ${south.end.y}`).toBe(true);
            const north = REACH.walk({ x, y: bottom }, { x, y: 4 });
            expect(north.arrived, `north along x ${x} stopped at y ${north.end.y}`).toBe(true);
        }
    });

    it('back over the bridge, holding left alone reaches the west exit', () => {
        const home = REACH.walkInto({ x: 300, y: west.spawn.y }, CONTRACT.exits.plot, 'W');
        expect(home.arrived, `stopped at (${home.end.x},${home.end.y})`).toBe(true);
    });

    it("from the plaza spawn, where a returning player's Play lands, holding left alone reaches the plot's road", () => {
        // Owner 2026-11-01: Play starts every returning player here, so the plot is one road away, not a search.
        const plaza = arrivalPoint(LAYOUT.descriptor, MAP, 'plaza');
        expect(REACH.standable(plaza.spawn)).toBe(true);
        const home = REACH.walkInto(plaza.spawn, CONTRACT.exits.plot, 'W');
        expect(home.arrived, `stopped at (${home.end.x},${home.end.y})`).toBe(true);
    });
});
