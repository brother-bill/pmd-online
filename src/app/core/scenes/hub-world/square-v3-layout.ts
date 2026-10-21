import { HUB_DESCRIPTOR } from './square-stations';
import type { RoadSignpost, SignpostFace, SquareRoad, SquareStationKey } from './square-stations';
import type { SquarePoi, SquareTownsfolk } from './square-pois';
import { SQUARE_WINDOW_PALETTE } from './square-lighting';
import type { SquareBuilding } from './square-lighting';
import type { HubAmbientProp } from './hub-ambient-props';
import { anchoredPresence } from './square-presence';
import type { PresenceAnchor } from './square-presence';
import { belowTextureKey } from '../district/district-descriptor';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { MapPoint, MapRect } from '../district/district-map';
import type { DistrictStationDef } from '../district/district-stations';
import type { PaintedWaterSpec } from '../district/district-painted-water';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { LightingProfile } from '../../../shared/lib/lighting/lighting.types';
import { DISTRICT_LIGHTING_DEPTHS } from '../district/district-plumbing';
import {
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
    SQUARE_V3_SIZE,
} from '../../../shared/config/square-painting.config';

/**
 * Pokémon Square v3's own tables (owner-approved concept 2026-10-21, style A).
 *
 * v3 is authored, not derived: its art was composed from
 * `~/pokemon-assets/custom/maps/square-v3-20261021/layout-v3.json` on a 60×44
 * grid of 16 px cells, and every number here is read off that layout or off
 * the composer's own output (`out/square-v3-meta.json`: building rects,
 * counters, the sign faces, the gate; `out/square-v3-lighting.json`: windows,
 * door pools, wall footprints). The colliders are `public/maps/square-v3.json`,
 * emitted by the same composer, and `hub-v3-obstacles.json` is that map
 * through `pnpm run emit:map-obstacles hub-v3`. `square-v3-layout.spec.ts`
 * holds the invariants: every station walkable-to, no two prompts fighting,
 * roads open, nothing standing in a wall.
 *
 * What keeps the SHIPPED tables' meaning: station keys, keepers and their
 * casts, the roads' destinations, beats and lines, the POIs' ids and lines,
 * the townsfolk's ids and talk. Only where things stand changes.
 */

/** A 16 px layout cell's centre, as the layout names it (`[col, row]` × 16). */
const cell = (col: number, row: number): MapPoint => ({ x: Math.round(col * 16), y: Math.round(row * 16) });

// ─── stations ───

/**
 * Where each station's keeper stands on v3. Behind a counter for the seven
 * indoor keepers (the composer drew one counter per keeper, four px south of
 * them, and made keeper and counter solid), out in the open for the gate,
 * board, guild, visitor and plot.
 */
export const V3_STATION_POINTS: Readonly<Record<SquareStationKey, MapPoint>> = {
    shop: cell(15.5, 16.5),
    tmshop: cell(20.5, 16.5),
    storage: cell(22.5, 8),
    party: cell(20.5, 32.5),
    bank: cell(39.5, 16.5),
    team: cell(48.5, 16.5),
    // On the painted notice board's face (props.board in the meta: 856, 274).
    board: { x: 856, y: 280 },
    // The east gate is a touch trigger on v3 (`V3_GATE_TRIGGER`); this point
    // is where presence and the station table still name it.
    gate: { x: 936, y: 344 },
    guild: cell(27, 25),
    appraisal: cell(39.5, 34.5),
    // Behind the wares stall's own counter (the stall is the counter).
    wareshop: { x: 792, y: 446 },
    visitor: cell(33.5, 17.5),
    // West of the river, on the road home, clear of the exit strip.
    plot: { x: 36, y: 344 },
};

/** Keepers standing on ground a player walks over (`swappable`'s rule). */
const V3_SWAPPABLE: ReadonlySet<SquareStationKey> = new Set(['guild']);

/** The shipped table, re-stood on v3: same keepers, same casts, new posts. */
export function v3Stations(
    shipped: readonly DistrictStationDef<SquareStationKey>[],
): DistrictStationDef<SquareStationKey>[] {
    return shipped.map(station => {
        const { swappable: _shipped, ...rest } = station;
        const point = V3_STATION_POINTS[station.key];
        return {
            ...rest,
            x: point.x,
            y: point.y,
            ...(V3_SWAPPABLE.has(station.key) ? { swappable: true } : {}),
        };
    });
}

export const V3_VISITOR_POINT: MapPoint = V3_STATION_POINTS.visitor;

/** The evening hill: the open grass north-west, between river and storage. */
export const V3_HILL_POINT: MapPoint = { x: 200, y: 96 };

// ─── the east gate ───

/**
 * The dungeon gate on v3 is the east road's mouth, between the stone
 * pillars, and it opens on TOUCH: walking into this strip opens the Dungeon
 * Gate dialog once, and it will not open again until the player has stepped
 * out of the strip (`HubWorldScene.watchGateTrigger`). x 944–960 is the
 * last cell column; the road runs y 311–362 there.
 */
export const V3_GATE_TRIGGER: MapRect = { x: 944, y: 320, w: 16, h: 48 };

/**
 * Where Team Alakazam appears in the act-1 cutscene (`storyWaypoint('gate')`):
 * on the grass east of the notice board, so their walk "into the square"
 * (120 px south) ends on the east road with both flankers on it too.
 */
export const V3_STAGE_GATE: MapPoint = { x: 900, y: 230 };

// ─── roads ───

/**
 * v3's painted signs are pale planks: dark text, outlined in the plank's own
 * cream so the strokes never run together (world text's default outline is
 * a dark navy, which on dark letters is a blot).
 */
export const V3_SIGN_FACE: SignpostFace = {
    titlePx: 12,
    linePx: 9,
    lineStepPx: 12,
    titleColour: '#5a2e0e',
    lineColour: '#3b2412',
    lockedColour: '#7a4a2a',
    stroke: { colour: '#fbe9c4', thickness: 2 },
};

/**
 * The faces the composer painted (meta.signs: north [531, 12, 138, 42],
 * south [307, 612, 138, 42], the planks heightened for three lines): the
 * title's baseline 14 px into the face, the two lines 12 px apart under it,
 * all inside it.
 */
export const V3_SIGN_FACES = {
    north: { x: 531, y: 12, w: 138, h: 42 },
    south: { x: 307, y: 612, w: 138, h: 42 },
} as const;
const NORTH_SIGN: Pick<RoadSignpost, 'x' | 'y'> = { x: 600, y: 26 };
const SOUTH_SIGN: Pick<RoadSignpost, 'x' | 'y'> = { x: 376, y: 626 };

/** Each road's mouth on v3: the exit strip and where coming back lands. */
const V3_ROAD_GEOMETRY: Readonly<Record<string, { rect: MapRect; returnSpawn: MapPoint }>> = {
    // The west road crosses the bridge; its mouth is the map's west edge.
    plot: { rect: { x: 0, y: 320, w: 12, h: 48 }, returnSpawn: { x: 24, y: 344 } },
    north: { rect: { x: 452, y: 0, w: 56, h: 16 }, returnSpawn: { x: 480, y: 40 } },
    south: { rect: { x: 452, y: 688, w: 56, h: 16 }, returnSpawn: { x: 480, y: 664 } },
};

/** The shipped roads (beats, lines, destinations), on v3's mouths and signs. */
export function v3Roads(shipped: readonly SquareRoad[]): SquareRoad[] {
    return shipped.map(road => {
        const geometry = V3_ROAD_GEOMETRY[road.name];
        if (!geometry) throw new Error(`square v3: no mouth for road ${road.name}`);
        const signAt = road.name === 'north' ? NORTH_SIGN : road.name === 'south' ? SOUTH_SIGN : null;
        return {
            ...road,
            exit: { ...road.exit, rect: geometry.rect },
            returnSpawn: geometry.returnSpawn,
            ...(road.signpost && signAt
                ? {
                      signpost: {
                          ...road.signpost,
                          ...signAt,
                          // v3's north sign names what the Guild Grounds
                          // hold today, with the café where the yard was.
                          ...(road.name === 'north' ? { bodyKey: 'story.district.north.sign.bodyV3' } : {}),
                          face: V3_SIGN_FACE,
                      },
                  }
                : {}),
        };
    });
}

// ─── points of interest and townsfolk ───

/** Each POI's spot on v3, by id (layout-v3.json `pois`). */
export const V3_POI_POINTS: Readonly<Record<string, MapPoint>> = {
    crossroads: cell(30.5, 21.5),
    grove: cell(48.5, 9.75),
    moat: cell(55, 6),
    mailbox: cell(43, 17.5),
    stone: cell(11.5, 28.5),
    stump: cell(34, 40),
    river: cell(8, 28),
};

export function v3Pois(shipped: readonly SquarePoi[]): SquarePoi[] {
    return shipped.map(poi => {
        const point = V3_POI_POINTS[poi.id];
        if (!point) throw new Error(`square v3: no spot for POI ${poi.id}`);
        return { ...poi, ...point };
    });
}

/** Each townsfolk's spot (and, where the new spot needs it, facing) on v3. */
export const V3_TOWNSFOLK_POINTS: Readonly<Record<string, MapPoint & { facing?: Direction8 }>> = {
    // The cultivator teaches in the garden plot, his students around him.
    cultivator: { ...cell(12.5, 35), facing: 'right' },
    'cultivator-student-a': { ...cell(16, 35), facing: 'left' },
    'cultivator-student-b': { ...cell(12.5, 38), facing: 'up' },
    'cultivator-student-shiny': { ...cell(16, 38), facing: 'up-left' },
    'anthony-hater': cell(35.5, 25),
    lotad: cell(6.5, 15.5),
    sentret: cell(11, 18.5),
    starly: cell(27.5, 4),
    pachirisu: cell(33, 9.5),
    buizel: cell(43.5, 24.5),
    smeargle: cell(52.5, 40),
    jigglypuff: cell(33.5, 33),
    shroomish: cell(22.5, 37.5),
};

/**
 * The townsfolk rows, re-stood on v3. A function over the rows rather than a
 * table, because the scene's rows are a field a spec may replace; a row
 * this table does not know (a spec's own) stays where it was.
 */
export function v3Townsfolk(rows: readonly SquareTownsfolk[]): readonly SquareTownsfolk[] {
    return rows.map(row => {
        const point = V3_TOWNSFOLK_POINTS[row.id];
        return point ? { ...row, ...point } : row;
    });
}

/**
 * v3's ambient props. Its lamps and flower beds are the decor manifest's
 * (`square-v3-decor.json`), so only two PMDO strips stay: the updraft that
 * marks the gate, and the assembly signpost by Chimecho's party post.
 */
export const V3_AMBIENT_PROPS: readonly HubAmbientProp[] = [
    { sheet: 'Updraft.None', x: 912, y: 344, over: 'ground', alpha: 0.75, marks: 'gate' },
    { sheet: 'Assembly.Flip', x: 376, y: 552, over: 'ground' },
];

// ─── evening light ───

const groundLight = DISTRICT_LIGHTING_DEPTHS.groundLight;
const groundShadow = DISTRICT_LIGHTING_DEPTHS.groundShadow;
/** The shipped rims, with each window's own dark threshold (the art's panes differ). */
const V3_WINDOW_PALETTE = { rims: SQUARE_WINDOW_PALETTE.rims };

/**
 * The seven houses' doors, lit panes and wall footprints, measured on the
 * composed below layer (`lighting.py` beside the art: each seed is the
 * darkest pixel inside its hand-picked opening, its threshold that pixel's
 * luminance + 0.12). The wares stall is an open counter, like the shipped
 * Kecleon stall was, so it has none.
 */
export const V3_BUILDINGS: readonly SquareBuilding[] = [
    {
        id: 'kecleon', stations: ['shop', 'tmshop'], door: { x: 288, y: 238 },
        windows: [
            { x: 264, y: 213, opening: { x: 245, y: 210, width: 25, height: 19 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.4 },
            { x: 328, y: 213, opening: { x: 325, y: 210, width: 25, height: 19 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.4 },
            { x: 283, y: 224, opening: { x: 280, y: 213, width: 17, height: 24 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.4 },
        ],
        pool: { x: 288, y: 252, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 228, y: 193 }, { x: 347, y: 193 }, { x: 349, y: 197 }, { x: 340, y: 201 }, { x: 340, y: 233 }, { x: 353, y: 237 },
            { x: 353, y: 240 }, { x: 222, y: 240 }, { x: 222, y: 237 }, { x: 235, y: 233 }, { x: 235, y: 201 }, { x: 226, y: 197 },
        ] },
    },
    {
        id: 'storage', stations: ['storage'], door: { x: 350, y: 110 },
        windows: [
            { x: 337, y: 83, opening: { x: 335, y: 75, width: 9, height: 12 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.35 },
            { x: 369, y: 87, opening: { x: 364, y: 84, width: 11, height: 12 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
            { x: 346, y: 91, opening: { x: 341, y: 88, width: 16, height: 23 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
        ],
        pool: { x: 350, y: 124, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 323, y: 82 }, { x: 396, y: 82 }, { x: 396, y: 86 }, { x: 397, y: 90 }, { x: 397, y: 94 }, { x: 396, y: 98 },
            { x: 393, y: 102 }, { x: 387, y: 106 }, { x: 377, y: 110 }, { x: 377, y: 112 }, { x: 350, y: 112 }, { x: 350, y: 110 },
            { x: 346, y: 106 }, { x: 331, y: 102 }, { x: 325, y: 98 }, { x: 322, y: 94 }, { x: 322, y: 86 },
        ] },
    },
    {
        id: 'teal', stations: ['party'], door: { x: 320, y: 506 },
        windows: [
            { x: 337, y: 490, opening: { x: 336, y: 489, width: 6, height: 6 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.5 },
            { x: 321, y: 488, opening: { x: 313, y: 480, width: 13, height: 26 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
        ],
        pool: { x: 320, y: 520, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 299, y: 476 }, { x: 358, y: 476 }, { x: 358, y: 488 }, { x: 356, y: 496 }, { x: 354, y: 500 }, { x: 351, y: 504 },
            { x: 345, y: 508 }, { x: 345, y: 512 }, { x: 311, y: 512 }, { x: 311, y: 508 }, { x: 305, y: 504 }, { x: 302, y: 500 },
            { x: 301, y: 496 }, { x: 299, y: 492 },
        ] },
    },
    {
        id: 'green', stations: ['bank'], door: { x: 631, y: 232 },
        windows: [
            { x: 608, y: 205, opening: { x: 605, y: 202, width: 11, height: 16 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.12 },
            { x: 655, y: 205, opening: { x: 649, y: 202, width: 11, height: 16 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.12 },
            { x: 629, y: 212, opening: { x: 620, y: 209, width: 22, height: 24 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.2 },
        ],
        pool: { x: 631, y: 246, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 602, y: 199 }, { x: 662, y: 199 }, { x: 662, y: 203 }, { x: 667, y: 207 }, { x: 670, y: 211 }, { x: 671, y: 215 },
            { x: 671, y: 219 }, { x: 670, y: 223 }, { x: 668, y: 227 }, { x: 663, y: 231 }, { x: 655, y: 235 }, { x: 635, y: 239 },
            { x: 635, y: 240 }, { x: 629, y: 240 }, { x: 629, y: 239 }, { x: 608, y: 235 }, { x: 601, y: 231 }, { x: 596, y: 227 },
            { x: 594, y: 223 }, { x: 593, y: 219 }, { x: 593, y: 215 }, { x: 594, y: 211 }, { x: 597, y: 207 }, { x: 602, y: 203 },
        ] },
    },
    {
        id: 'orangeNE', stations: ['team'], door: { x: 775, y: 232 },
        windows: [
            { x: 752, y: 206, opening: { x: 747, y: 202, width: 12, height: 14 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.25 },
            { x: 796, y: 212, opening: { x: 792, y: 202, width: 12, height: 14 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.2 },
            { x: 775, y: 213, opening: { x: 765, y: 210, width: 19, height: 23 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.2 },
        ],
        pool: { x: 775, y: 246, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 746, y: 209 }, { x: 805, y: 209 }, { x: 805, y: 217 }, { x: 804, y: 221 }, { x: 800, y: 229 }, { x: 803, y: 233 },
            { x: 794, y: 237 }, { x: 794, y: 240 }, { x: 756, y: 240 }, { x: 756, y: 237 }, { x: 747, y: 233 }, { x: 751, y: 229 },
            { x: 747, y: 221 }, { x: 746, y: 217 },
        ] },
    },
    {
        id: 'dome', stations: ['appraisal'], door: { x: 637, y: 526 },
        windows: [
            { x: 615, y: 498, opening: { x: 608, y: 493, width: 14, height: 14 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.28 },
            { x: 660, y: 500, opening: { x: 651, y: 493, width: 14, height: 14 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.2 },
            { x: 633, y: 520, opening: { x: 625, y: 493, width: 24, height: 33 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.12 },
        ],
        pool: { x: 637, y: 540, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 599, y: 501 }, { x: 665, y: 501 }, { x: 666, y: 505 }, { x: 666, y: 509 }, { x: 668, y: 513 }, { x: 673, y: 517 },
            { x: 676, y: 521 }, { x: 676, y: 525 }, { x: 675, y: 529 }, { x: 671, y: 533 }, { x: 665, y: 537 }, { x: 654, y: 541 },
            { x: 654, y: 544 }, { x: 610, y: 544 }, { x: 610, y: 541 }, { x: 599, y: 537 }, { x: 593, y: 533 }, { x: 589, y: 529 },
            { x: 588, y: 525 }, { x: 588, y: 521 }, { x: 591, y: 517 }, { x: 596, y: 513 }, { x: 598, y: 509 }, { x: 598, y: 505 },
        ] },
    },
    {
        id: 'orangeSE', stations: [], door: { x: 796, y: 622 },
        windows: [
            { x: 768, y: 592, opening: { x: 765, y: 589, width: 15, height: 19 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
            { x: 805, y: 592, opening: { x: 802, y: 589, width: 15, height: 19 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
            { x: 791, y: 593, opening: { x: 788, y: 586, width: 16, height: 36 }, ...V3_WINDOW_PALETTE, darkLuminance: 0.32 },
        ],
        pool: { x: 796, y: 636, width: 32, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 760, y: 591 }, { x: 824, y: 591 }, { x: 824, y: 611 }, { x: 826, y: 615 }, { x: 826, y: 624 }, { x: 758, y: 624 },
            { x: 758, y: 615 }, { x: 760, y: 611 },
        ] },
    },
];

export const V3_LIGHTING: LightingProfile = {
    pools: V3_BUILDINGS.map(building => building.pool),
    buildingShadows: V3_BUILDINGS.flatMap(building => (building.footprint ? [building.footprint] : [])),
    windows: V3_BUILDINGS.flatMap(building => building.windows),
};

// ─── descriptor and river ───

/**
 * v3's loader prefix. Phaser's loader is keyed, not versioned (the plot's
 * note on `cacheKey`): under the square's own key `HubWorldScene-below`
 * already holds `5327.png` from an earlier visit. The scene KEY is unchanged,
 * so interactable ids, presence and every transition still name
 * `HubWorldScene`.
 */
export const SQUARE_V3_CACHE_KEY = `${HUB_DESCRIPTOR.key}-v3`;

export const V3_SPAWN: MapPoint = { x: 480, y: 420 };

export function v3Descriptor(roads: readonly SquareRoad[]): DistrictDescriptor {
    return {
        ...HUB_DESCRIPTOR,
        cacheKey: SQUARE_V3_CACHE_KEY,
        mapJson: 'maps/square-v3.json',
        image: SQUARE_V3_PAINTING,
        imageAbove: SQUARE_V3_PAINTING_ABOVE,
        lighting: V3_LIGHTING,
        spawnDefault: V3_SPAWN,
        spawnFallbacks: Object.fromEntries(roads.map(road => [road.name, road.returnSpawn])),
        exits: Object.fromEntries(roads.map(road => [road.name, road.exit])),
    };
}

/**
 * The river, read off v3's below layer with the shipped mask (its water was
 * snapped to the old square's river palette, so the same hue band and
 * surface colour find it). Only the river shimmers: `region` keeps the
 * north-east moat out, which is still water (its POI says so) and which,
 * shimmered too, would stretch the baked strip across the whole map
 * (`WaterMaskSpec.region`). The bridge is the one thing over the water.
 */
export const V3_RIVER_REGION: MapRect = { x: 0, y: 0, w: 176, h: 704 };

export function v3River(descriptor: DistrictDescriptor, shipped: PaintedWaterSpec): PaintedWaterSpec {
    return {
        ...shipped,
        textureKey: belowTextureKey(descriptor),
        imageUrl: SQUARE_V3_PAINTING,
        mask: { ...shipped.mask, region: V3_RIVER_REGION },
        above: [{ x: 58, y: 317, w: 91, h: 53 }],
    };
}

// ─── presence ───

/**
 * The places both squares have, for the presence field (`square-presence.ts`):
 * every station, each road's mouth and landing, and the corners. Not the
 * spawn: where a fresh entry lands is not a place anybody stands to be seen,
 * and on v3 it sits 50 px from the guild, which it would drag off true.
 * `wire` is the shipped square's own px — read from the shipped tables by
 * the caller, so a counter moved there moves here.
 */
export function v3PresenceAnchors(shipped: {
    stations: readonly DistrictStationDef<SquareStationKey>[];
    visitor: MapPoint;
    roads: readonly SquareRoad[];
    wireSize: { width: number; height: number };
}): PresenceAnchor[] {
    const anchors: PresenceAnchor[] = [];
    for (const station of shipped.stations) {
        anchors.push({ name: station.key, wire: { x: station.x, y: station.y }, here: V3_STATION_POINTS[station.key] });
    }
    anchors.push({ name: 'visitor', wire: shipped.visitor, here: V3_VISITOR_POINT });
    for (const road of shipped.roads) {
        const geometry = V3_ROAD_GEOMETRY[road.name];
        if (!geometry) continue;
        const centre = (rect: MapRect): MapPoint => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
        anchors.push({ name: `${road.name}-mouth`, wire: centre(road.exit.rect), here: centre(geometry.rect) });
        anchors.push({ name: `${road.name}-landing`, wire: road.returnSpawn, here: geometry.returnSpawn });
    }
    const { width: ww, height: wh } = shipped.wireSize;
    const { width: hw, height: hh } = SQUARE_V3_SIZE;
    anchors.push(
        { name: 'nw', wire: { x: 0, y: 0 }, here: { x: 0, y: 0 } },
        { name: 'ne', wire: { x: ww, y: 0 }, here: { x: hw, y: 0 } },
        { name: 'sw', wire: { x: 0, y: wh }, here: { x: 0, y: hh } },
        { name: 'se', wire: { x: ww, y: wh }, here: { x: hw, y: hh } },
    );
    return anchors;
}

export function v3Presence(anchors: readonly PresenceAnchor[], wireSize: { width: number; height: number }) {
    return anchoredPresence(anchors, { wire: wireSize, here: SQUARE_V3_SIZE });
}
