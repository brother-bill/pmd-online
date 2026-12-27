import { describe, expect, it } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import { DEFAULT_BODY, OCTANTS, STATION_RADIUS, mapReach, reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap, walkUpReach } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { squareV5Layout } from './square-layout';
import { v4TiledMap } from './square-v4-layout';
import { parseSquareV5Contract } from './square-v5-contract';
import { oldWellFootprint, OLD_WELL_POINT } from './square-old-well';
import {
    LANTERN_WALL_ART, LANTERN_WALL_KEY, LANTERN_WALL_PLACES, lanternWallFootprint, lanternWallPromptPoint,
    type LanternWallPlace,
} from './square-lantern-wall';
import { LANTERN_WALL_SHEET, lanternWallFrameAt } from './square-lantern-wall-crescent';
import {
    GUILD_STAIRS_DOWN, GUILD_STAIRS_EXIT, SQUARE_V5_GUILD_BANNER, SQUARE_V5_GUILD_HOLE, SQUARE_V5_GUILD_STAIRS, SQUARE_V5_GUILD_STEP,
    v5GuildStairsColliders, v5GuildStairsDrawn,
} from './square-guild-stairs';
import { Scenes } from '../../../../shared/enums/scenes';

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
 * `stall-back.png` (footY 449) and `stall-counter.png` (footY 472); since
 * the stall moved again, to the player's base on 2026-11-21, the square
 * drops all four as it reads them, `SQUARE_V5_RETIRED`), and
 * re-exported 2026-10-24 with the west bridge's deck open plank for plank
 * (the river's collider row under it was [120,328,56,8], a wall across the
 * deck's bottom three rows; it is now [120,331,56,5]). Re-copied on
 * 2026-12-18 after the H2 re-export (doc 87 §3.5, G-3 #6236): the guild's
 * stairwell dug where the stall stood, the Lampkeepers' banner at (908,400),
 * footY 449, with its post's foot collider [908,445,16,8], `layers.base`
 * named for its hash (`base-242b7070.png`), and the plants on the hole's
 * ground gone. A new export is a re-copy of that file, and this spec says
 * whether it still walks.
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

/** Each at its own walk-up reach (`promptReachPx`, `BALANCE.squarePromptReachPx`), as the scene offers it. */
const ALL_STATIONS: PromptTarget[] = [
    ...LAYOUT.stations.map(station => ({
        key: station.key,
        x: station.x,
        y: station.y,
        ...(station.promptReachPx !== undefined ? { reachPx: station.promptReachPx } : {}),
    })),
    { key: 'visitor', ...LAYOUT.visitorPoint, reachPx: BALANCE.squarePromptReachPx.visitor },
];

describe('square v5 (the live contract) walks', () => {
    it('reads whole, with every row', () => {
        expect(problems).toEqual([]);
        // Every object but Sudowoodo's stall's two (`SQUARE_V5_RETIRED`).
        expect(CONTRACT.objects.length).toBe(LIVE.objects.length - 2);
        expect(CONTRACT.windows.length).toBe(LIVE.windows.length);
        expect(CONTRACT.plants.length).toBe(LIVE.plants.length);
        expect(CONTRACT.lamps.length).toBe(LIVE.lamps.length);
    });

    it("Sudowoodo's stall left for the base: the live contract still carries it, the square reads none of it", () => {
        // What the export still stands there (owner playtest 2026-11-21 moved the stall to the base camp).
        expect(LIVE.stations.wareshop).toMatchObject({ x: 856, y: 454 });
        expect(LIVE.colliders).toContainEqual([832, 440, 48, 32]);
        expect(LIVE.objects.filter(object => object.id.startsWith('stall')).map(object => object.id)).toEqual(['stall-back', 'stall-counter']);
        // …and what the square reads (`SQUARE_V5_RETIRED`): no point, no box, no sheets.
        expect(CONTRACT.stations['wareshop']).toBeUndefined();
        expect(CONTRACT.colliders).not.toContainEqual({ x: 832, y: 440, w: 48, h: 32 });
        expect(CONTRACT.objects.filter(object => object.id.startsWith('stall'))).toEqual([]);
        expect(LAYOUT.stations.map(station => station.key as string)).not.toContain('wareshop');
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
            expect(closest, station.key).toBeLessThan(walkUpReach(station, STATION_RADIUS));
        },
    );

    it('the open-plaza stations are approachable from every side', () => {
        // The rest are keepers served across a counter or a desk, or posts
        // with their back to a wall, as on the shipped square. Ampharos left
        // this list on 2026-11-22 for his own counter (below): the crossroads
        // is open ground now.
        for (const key of ['party', 'visitor']) {
            const station = ALL_STATIONS.find(row => row.key === key)!;
            expect([...REACH.approach(station).octants].sort(), key).toEqual([...OCTANTS].sort());
        }
    });

    it('offers every station somewhere a player can stand', () => {
        for (const target of ALL_STATIONS) {
            expect(REACH.promptSpot(target.key, ALL_STATIONS), `nowhere reachable does the prompt name '${target.key}'`).not.toBeNull();
        }
    });

    it("Ampharos stands behind the counter of the house drawn for him, and nobody is on the crossroads (owner 2026-11-22)", () => {
        expect(CONTRACT.stations['guild']).toEqual({ x: 760, y: 479 });
        const guild = LAYOUT.stations.find(station => station.key === 'guild')!;
        expect(guild).toMatchObject({ x: 760, y: 479 });
        // Behind the counter, served across it: not walked into.
        expect(guild.swappable ?? false).toBe(false);
        expect(REACH.standable(guild)).toBe(false);
        // Between the house's foot row and the counter's top, on the door's centre line (x 760).
        const house = CONTRACT.objects.find(object => object.id === 'guild-ampharos')!;
        const counter = CONTRACT.objects.find(object => object.id === 'counter-lampkeepers')!;
        expect(guild.y).toBeGreaterThanOrEqual(house.footY);
        expect(guild.y).toBeLessThan(counter.y + 22);
        expect(Math.abs(guild.x - (counter.x + 29))).toBeLessThanOrEqual(1);
        // The crossroads he left: no station within a walker's body of it.
        for (const station of ALL_STATIONS) {
            expect(Math.hypot(station.x - 476, station.y - 340), station.key).toBeGreaterThan(16);
        }
    });

    it("where the stall stood is the guild's stairwell: the stair head stands and prompts the stairs, the hole does not (doc 87 §3.5.1)", () => {
        const { x, y, approach } = LIVE.stations.wareshop;
        // The H2 export dug the hole on the stall's grass: its point and the ground in front of it are inside.
        const hole = SQUARE_V5_GUILD_HOLE;
        for (const point of [{ x, y }, approach]) {
            expect(point.x).toBeGreaterThan(hole.x);
            expect(point.x).toBeLessThan(hole.x + hole.w);
            expect(point.y).toBeGreaterThan(hole.y);
            expect(point.y).toBeLessThan(hole.y + hole.h);
            expect(REACH.standable(point), `(${point.x},${point.y})`).toBe(false);
        }
        // The stair head, a step south of the rim, is where a player stands, and the stairs answer there.
        expect(REACH.standable(SQUARE_V5_GUILD_STAIRS)).toBe(true);
        expect(REACH.promptAt(SQUARE_V5_GUILD_STAIRS, ALL_STATIONS)).toBe('stairs');
        // No body stands anywhere in the hole above the bottom step: every sprite position whose body
        // center is inside the walls is unreachable from the spawn.
        for (const wall of v5GuildStairsColliders()) {
            for (let cx = wall.x; cx < wall.x + wall.w; cx += 2) {
                for (let cy = wall.y; cy < wall.y + wall.h; cy += 2) {
                    const at = { x: cx - DEFAULT_BODY.dx, y: cy - DEFAULT_BODY.dy };
                    expect(REACH.standable(at), `a body centered at (${cx},${cy}) stands in the hole`).toBe(false);
                }
            }
        }
    });

    it("stands the guild's stairs at their stair head, 64px or more from the desk, and lands coming up them there (doc 87 §3.2)", () => {
        const stairs = LAYOUT.stations.find(station => station.key === 'stairs')!;
        expect(stairs).toMatchObject(SQUARE_V5_GUILD_STAIRS);
        const desk = LAYOUT.stations.find(station => station.key === 'guild')!;
        expect(Math.hypot(stairs.x - desk.x, stairs.y - desk.y)).toBeGreaterThanOrEqual(64);
        expect(REACH.standable(stairs)).toBe(true);
        expect(LAYOUT.descriptor.spawnFallbacks?.[Scenes.GuildHall]).toEqual(SQUARE_V5_GUILD_STAIRS);
        expect(LAYOUT.descriptor.spawnFacings?.[Scenes.GuildHall]).toBe('down');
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
    { id: 'counter-lampkeepers', stations: ['guild'], front: 504, stop: 504, cols: [737, 782] },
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
        // After the contract's own: the two counter fronts, then the guild stairwell's walls (below).
        expect(GROUND.colliders.slice(CONTRACT.colliders.length)).toEqual([
            { x: 292, y: 496, w: 72, h: 13 },
            { x: 623, y: 520, w: 52, h: 4 },
            ...v5GuildStairsColliders(),
        ]);
        const raw = reachGrid({ ...FIXTURE, colliders: CONTRACT.colliders.map(rect => ({ kind: 'rect' as const, ...rect })) }, LAYOUT.descriptor.spawnDefault);
        expect(raw.blocked(328 + DEFAULT_BODY.dx, 500 + DEFAULT_BODY.dy), 'the contract alone lets a body into the storage counter').toBe(false);
        expect(raw.blocked(648 + DEFAULT_BODY.dx, 521 + DEFAULT_BODY.dy), 'the contract alone lets a body into the dome counter').toBe(false);
    });
});

/**
 * The guild's stairs on the live contract (doc 87 §3.2, G-3 #6236): the H2
 * re-export draws the stairwell and stands the Lampkeepers' banner at its
 * north-east corner, on a post whose foot is a contract collider. The banner
 * is how the square knows the hole is drawn (`v5GuildStairsDrawn`), so the
 * scene walls the hole in (`v5GuildStairsColliders`) and opens the walk-into
 * exit on the bottom step (`GUILD_STAIRS_DOWN`). Every station's reach above
 * is already walked with the post and the walls in.
 */
describe("square v5 (the live contract): the guild's stairs walk", () => {
    const hole = SQUARE_V5_GUILD_HOLE;
    /** Is the body at this sprite position in the hole above the bottom step (the walls' inside)? */
    const inWalls = (at: { x: number; y: number }) => {
        const cx = at.x + DEFAULT_BODY.dx;
        const cy = at.y + DEFAULT_BODY.dy;
        return v5GuildStairsColliders().some(wall =>
            cx + DEFAULT_BODY.halfWidth > wall.x && cx - DEFAULT_BODY.halfWidth < wall.x + wall.w &&
            cy + DEFAULT_BODY.halfHeight > wall.y && cy - DEFAULT_BODY.halfHeight < wall.y + wall.h);
    };

    it('draws the stairwell: the banner where the export put it, its post a collider, the walls and the exit down', () => {
        expect(CONTRACT.objects).toContainEqual(expect.objectContaining({ ...SQUARE_V5_GUILD_BANNER, sheet: 'objects/guild-portal-banner.png' }));
        expect(v5GuildStairsDrawn(CONTRACT)).toBe(true);
        expect(CONTRACT.colliders).toContainEqual({ x: 908, y: 445, w: 16, h: 8 });
        expect(GROUND.colliders).toEqual(expect.arrayContaining(v5GuildStairsColliders()));
        expect(LAYOUT.descriptor.exits[GUILD_STAIRS_EXIT]).toEqual(GUILD_STAIRS_DOWN);
    });

    it('from the stair head, holding up alone walks into the bottom step, which is the exit down', () => {
        const down = REACH.walkInto(SQUARE_V5_GUILD_STAIRS, LAYOUT.descriptor.exits[GUILD_STAIRS_EXIT].rect!, 'N');
        expect(down.arrived, `stopped at (${down.end.x},${down.end.y})`).toBe(true);
        expect(LAYOUT.descriptor.exits[GUILD_STAIRS_EXIT].rect).toEqual(SQUARE_V5_GUILD_STEP);
    });

    it.each([
        ['west', { x: hole.x - 16, y: hole.y + 24 }],
        ['north', { x: hole.x + hole.w / 2, y: hole.y - 24 }],
        ['east', { x: hole.x + hole.w + 8, y: hole.y + 40 }],
    ] as const)('from the grass %s of the hole, no walk reaches the inside of its walls', (side, from) => {
        expect(REACH.standable(from), `(${from.x},${from.y}) is not open grass`).toBe(true);
        for (const to of [{ x: hole.x + hole.w / 2, y: hole.y + hole.h / 2 }, { x: hole.x + 12, y: hole.y + 12 }, { x: hole.x + hole.w - 12, y: hole.y + 12 }]) {
            const walk = REACH.walk(from, to);
            expect(walk.arrived, `${side} → (${to.x},${to.y})`).toBe(false);
            expect(inWalls(walk.end), `${side} → (${to.x},${to.y}) stopped in the hole at (${walk.end.x},${walk.end.y})`).toBe(false);
        }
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

/**
 * The Old Well (`square-old-well.ts`) stands in the plaza's bottom-right
 * corner, off both roads (owner 2026-11-04: at (544,298) it sat on the
 * crossroads' east rim, across the east-west road everybody walks). Its rim
 * is a collider the scene adds at runtime (`oldWellFootprint`), so the
 * contract's fixture never carries it: these walks add it and walk again.
 */
describe('square v5 (the live contract): the Old Well keeps every road and station open', () => {
    /** `Well_Old.None` / `Well_Old_Gray.None`: one 42×52 frame. */
    const ART = { w: 42, h: 52 } as const;
    const rim = oldWellFootprint(ART.h);
    const WITH_WELL: ObstacleFixture = { ...FIXTURE, colliders: [...FIXTURE.colliders, { kind: 'rect' as const, ...rim }] };
    const WELL_REACH = mapReach(WITH_WELL, LAYOUT.descriptor.spawnDefault);
    /** base.png's plaza square, sand only: x 437..568, its south edge on row 379 (east of the south road). */
    const PLAZA = { x0: 437, x1: 568, y1: 379 } as const;

    it('stands in the plaza square, below the east-west road and east of the south road', () => {
        const art = { x0: OLD_WELL_POINT.x - ART.w / 2, x1: OLD_WELL_POINT.x + ART.w / 2, y1: OLD_WELL_POINT.y + ART.h / 2 };
        expect(art.x0).toBeGreaterThan(Math.max(...NS_COLS) + DEFAULT_BODY.halfWidth);
        expect(art.x1).toBeLessThanOrEqual(PLAZA.x1);
        expect(art.y1).toBeLessThanOrEqual(PLAZA.y1);
        // The rim, which is what a walker meets, is wholly south of the road.
        expect(rim.y).toBeGreaterThan(Math.max(...EW_ROWS) + DEFAULT_BODY.dy + DEFAULT_BODY.halfHeight);
        // On open ground: no painted collider under it.
        const overlaps = (a: { x: number; y: number; w: number; h: number }) =>
            a.x < rim.x + rim.w && rim.x < a.x + a.w && a.y < rim.y + rim.h && rim.y < a.y + a.h;
        expect(GROUND.colliders.filter(overlaps)).toEqual([]);
    });

    it('takes no station ground: every station is further than a prompt radius from its rim', () => {
        for (const station of ALL_STATIONS) {
            const dx = Math.max(rim.x - station.x, 0, station.x - (rim.x + rim.w));
            const dy = Math.max(rim.y - station.y, 0, station.y - (rim.y + rim.h));
            expect(Math.hypot(dx, dy), station.key).toBeGreaterThan(STATION_RADIUS);
        }
    });

    it.each(ALL_STATIONS.map(station => [station.key, station] as const))('%s can still be walked up to', (_key, station) => {
        const { octants, closest } = WELL_REACH.approach(station);
        expect(octants.length, station.key).toBeGreaterThan(0);
        expect(closest, station.key).toBeLessThan(STATION_RADIUS);
        expect(WELL_REACH.promptSpot(station.key, ALL_STATIONS), station.key).not.toBeNull();
    });

    it('every row of the east-west road and every column of the north-south road still walks edge to edge', () => {
        for (const y of EW_ROWS) {
            expect(WELL_REACH.walk({ x: 12, y }, { x: CONTRACT.size.width - 12, y }).arrived, `east along y ${y}`).toBe(true);
            expect(WELL_REACH.walk({ x: CONTRACT.size.width - 12, y }, { x: 12, y }).arrived, `west along y ${y}`).toBe(true);
        }
        const bottom = CONTRACT.size.height - 20;
        for (const x of NS_COLS) {
            expect(WELL_REACH.walk({ x, y: 4 }, { x, y: bottom }).arrived, `south along x ${x}`).toBe(true);
            expect(WELL_REACH.walk({ x, y: bottom }, { x, y: 4 }).arrived, `north along x ${x}`).toBe(true);
        }
    });

    it('a walker can stand beside it, on the plaza, west and north of the rim', () => {
        expect(WELL_REACH.standable({ x: rim.x - 12, y: rim.y + 2 })).toBe(true);
        expect(WELL_REACH.standable({ x: OLD_WELL_POINT.x, y: rim.y - 24 })).toBe(true);
    });
});

/**
 * The lantern wall (`square-lantern-wall.ts`, doc 92 §2.1) in each of the
 * places it can stand (`LANTERN_WALL_PLACES`) until the owner has picked one.
 * Its foot is a collider the scene adds at runtime, as the well's rim is, so
 * these walks add both and walk again.
 */
/** base.png's plaza square, sand only: x 437..568, its south edge on row 379. */
const PLAZA = { x0: 437, x1: 568, y0: 249, y1: 379 } as const;

describe('square v5 (the live contract): where each place of the lantern wall is', () => {
    const { moon } = LANTERN_WALL_SHEET;
    /** The crescent's own columns and rows on the map. */
    const artAt = (place: LanternWallPlace) => {
        const at = lanternWallFrameAt(LANTERN_WALL_PLACES[place]);
        return { x0: at.x + moon.x0, x1: at.x + moon.x1, y0: at.y, y1: LANTERN_WALL_PLACES[place].y };
    };

    it("plaza: in the plaza's south-west quarter, below the east-west road, west of the south road, sand showing beside the grass", () => {
        const at = LANTERN_WALL_PLACES.plaza;
        expect(at.x - LANTERN_WALL_ART.w / 2).toBeGreaterThanOrEqual(PLAZA.x0);
        expect(at.x + LANTERN_WALL_ART.w / 2).toBeLessThan(Math.min(...NS_COLS) - DEFAULT_BODY.halfWidth);
        expect(at.y).toBeLessThanOrEqual(PLAZA.y1);
        expect(lanternWallFootprint(at).y).toBeGreaterThan(Math.max(...EW_ROWS) + DEFAULT_BODY.dy + DEFAULT_BODY.halfHeight);
        expect(artAt('plaza').x0 - PLAZA.x0).toBeGreaterThanOrEqual(3);
        expect(artAt('plaza').x1).toBeLessThan(Math.min(...NS_COLS) - DEFAULT_BODY.halfWidth);
    });

    it('south-road: on the grass east of the south road, between the end of the hedge and the last street lamp', () => {
        const art = artAt('south-road');
        const road = 522;
        expect(art.x0).toBeGreaterThan(road);
        const hedge = CONTRACT.plants.filter(plant => plant.id.startsWith('bush-536-')).map(plant => plant.y + plant.pivot.y);
        expect(art.y0).toBeGreaterThan(Math.max(...hedge));
        const lamp = CONTRACT.objects.find(object => object.id.startsWith('lamp-s-forest-e'))!;
        expect(art.y1).toBeLessThan(lamp.y);
    });

    it("bank-corner: at the edge of the east-west road, clear of the street lamp and of the bank's wall", () => {
        const at = LANTERN_WALL_PLACES['bank-corner'];
        const art = artAt('bank-corner');
        const foot = lanternWallFootprint(at);
        expect(foot.y + foot.h).toBeLessThanOrEqual(Math.min(...EW_ROWS));
        const lamp = CONTRACT.lamps.find(row => row.id === 'n-plaza-e')!;
        expect(art.x0).toBeGreaterThan(lamp.x + 12);
        const bank = CONTRACT.colliders.filter(rect => rect.x >= 592 && rect.x < 690 && rect.y > 200 && rect.y < 290);
        expect(bank.length).toBeGreaterThan(0);
        for (const rect of bank) expect(foot.x + foot.w <= rect.x || foot.y >= rect.y + rect.h).toBe(true);
    });
});

describe.each(Object.entries(LANTERN_WALL_PLACES))('square v5 (the live contract): the lantern wall at %s keeps every road and station open', (_place, at) => {
    const WELL = { w: 42, h: 52 } as const;
    const foot = lanternWallFootprint(at);
    const prompt = lanternWallPromptPoint(at);
    const WITH_WALL: ObstacleFixture = {
        ...FIXTURE,
        colliders: [...FIXTURE.colliders, { kind: 'rect' as const, ...oldWellFootprint(WELL.h) }, { kind: 'rect' as const, ...foot }],
    };
    const WALL_REACH = mapReach(WITH_WALL, LAYOUT.descriptor.spawnDefault);
    const WITH_WALL_TARGETS: PromptTarget[] = [...ALL_STATIONS, { key: LANTERN_WALL_KEY, ...prompt }];

    it('stands on open ground: no painted collider under its foot, and the stone foot inside it', () => {
        const overlaps = (a: { x: number; y: number; w: number; h: number }) =>
            a.x < foot.x + foot.w && foot.x < a.x + a.w && a.y < foot.y + foot.h && foot.y < a.y + a.h;
        expect(GROUND.colliders.filter(overlaps)).toEqual([]);
        const left = lanternWallFrameAt(at).x;
        expect(left + LANTERN_WALL_SHEET.feet.x0).toBeGreaterThanOrEqual(foot.x);
        expect(left + LANTERN_WALL_SHEET.feet.x1 + 1).toBeLessThanOrEqual(foot.x + foot.w);
    });

    it('takes no station ground: every station is further than a prompt radius from its prompt', () => {
        for (const station of ALL_STATIONS) {
            expect(Math.hypot(station.x - prompt.x, station.y - prompt.y), station.key).toBeGreaterThan(STATION_RADIUS);
        }
        expect(Math.hypot(LAYOUT.jirachiStone.x - prompt.x, LAYOUT.jirachiStone.y - prompt.y)).toBeGreaterThan(STATION_RADIUS);
    });

    it('is offered by the walk-up prompt from ground a player can walk to', () => {
        const { octants, closest } = WALL_REACH.approach(prompt);
        expect(octants.length).toBeGreaterThan(0);
        expect(closest).toBeLessThan(STATION_RADIUS);
        expect(WALL_REACH.promptSpot(LANTERN_WALL_KEY, WITH_WALL_TARGETS)).not.toBeNull();
        // Right in front of the lanterns, or right behind them: somewhere a player looks at them from.
        expect([foot.y - 20, foot.y + 14].some(y => WALL_REACH.standable({ x: prompt.x, y }))).toBe(true);
    });

    it.each(ALL_STATIONS.map(station => [station.key, station] as const))('%s can still be walked up to, and keeps its prompt', (_key, station) => {
        const { octants, closest } = WALL_REACH.approach(station);
        expect(octants.length, station.key).toBeGreaterThan(0);
        expect(closest, station.key).toBeLessThan(STATION_RADIUS);
        expect(WALL_REACH.promptSpot(station.key, WITH_WALL_TARGETS), station.key).not.toBeNull();
    });

    it('every row of the east-west road and every column of the north-south road still walks edge to edge', () => {
        for (const y of EW_ROWS) {
            expect(WALL_REACH.walk({ x: 12, y }, { x: CONTRACT.size.width - 12, y }).arrived, `east along y ${y}`).toBe(true);
            expect(WALL_REACH.walk({ x: CONTRACT.size.width - 12, y }, { x: 12, y }).arrived, `west along y ${y}`).toBe(true);
        }
        const bottom = CONTRACT.size.height - 20;
        for (const x of NS_COLS) {
            expect(WALL_REACH.walk({ x, y: 4 }, { x, y: bottom }).arrived, `south along x ${x}`).toBe(true);
            expect(WALL_REACH.walk({ x, y: bottom }, { x, y: 4 }).arrived, `north along x ${x}`).toBe(true);
        }
    });
});
