import { BALANCE } from '../../../../shared/config/balance.config';
import { parseColour } from '../../lib/ambient/ambient-anims';
import type { LampLightDef } from '../../../../shared/lib/lighting/lamp-lights';
import { isRecord } from '../../../../shared/lib/util/is-record';
import type { Direction8 } from '../../../../shared/types/grid';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { parseSquareV4Contract } from './square-v4-contract';
import type { SquareV4Contract } from './square-v4-contract';

/**
 * Pokémon Square v5's art contract (owner 2026-10-23): v4's
 * (`square-v4-contract.ts`) plus what the owner asked v5 to fix.
 *
 *     { ...v4,
 *       "layers": { "base": "base.png" },            // no flat "above" layer
 *       "objects": [ { "id", "sheet": "objects/<id>.png", "x", "y", "footY" } ],
 *       "windows": [ { "id", "building", "sheet": "windows/<id>.png", "x", "y",
 *                      "color": "#rrggbb", "light": [lx, ly], "radius", "footY"? } ],
 *       "plants":  [ { "id", "kind": "flower|bush|tuft", "sheet": "plants/<id>.png",
 *                      "x", "y", "pivot": [px, py], "seed", "footY"? } ],
 *       "lamps":   [ { "id", "x", "y", "light": [lx, ly], "radius", "color" } ],
 *       "ambient"?: [ { "id", "x", "y", "facing"? } ] }
 *
 * `objects` replace v4's single above painting: every building, tree and
 * prop that a walker can pass behind is its own sprite, and its `footY` (the
 * row it stands on) sorts it against the walkers exactly as the shipped
 * square's feet sort (`districtPropDepth`). `windows` are lit openings that
 * switch on at dusk and light what is near them; `lamps` gain a light radius
 * and colour; `plants` are single plants swaying on their own, around
 * `pivot` (the plant's base, in its own sheet's px); `ambient` optionally
 * stands named townsfolk (`square-pois.ts` ids) somewhere chosen by the art.
 *
 * Same rules as v4: strict on what the square cannot stand without (v4's
 * list), tolerant by row for everything here. A broken object, window or
 * plant is dropped with the reason in `problems`.
 */

export interface SquareV5Object {
    readonly id: string;
    readonly sheet: string;
    /** Top-left, world px. */
    readonly x: number;
    readonly y: number;
    /** The world row it stands on: walkers whose feet are below it draw in front. */
    readonly footY: number;
}

export interface SquareV5Window {
    readonly id: string;
    /** The building it belongs to (an `objects` id, or a name the art uses). */
    readonly building: string;
    readonly sheet: string;
    readonly x: number;
    readonly y: number;
    /** Its light's colour, 0xrrggbb. */
    readonly color: number;
    /** Where its light comes from, world px. */
    readonly light: MapPoint;
    /** How far its light reaches, world px. */
    readonly radius: number;
    /** The row it sorts on (its building's), when the art says; else its building's. */
    readonly footY?: number;
}

export const SQUARE_V5_PLANT_KINDS = ['flower', 'bush', 'tuft'] as const;
export type SquareV5PlantKind = (typeof SQUARE_V5_PLANT_KINDS)[number];

export interface SquareV5Plant {
    readonly id: string;
    readonly kind: SquareV5PlantKind;
    readonly sheet: string;
    /** Top-left, world px. */
    readonly x: number;
    readonly y: number;
    /** The plant's base in its sheet's px: the point that never moves. */
    readonly pivot: MapPoint;
    /** Its own motion's seed (phase, amplitude, period). */
    readonly seed: number;
    /** The row it sorts on; absent, its base's (`y + pivot.y`). */
    readonly footY?: number;
}

export interface SquareV5Lamp extends LampLightDef {
    readonly radius: number;
    readonly color: number;
}

export interface SquareV5Ambient {
    /** A townsfolk id (`SQUARE_TOWNSFOLK`). */
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly facing?: Direction8;
}

export interface SquareV5Contract extends SquareV4Contract {
    readonly lamps: readonly SquareV5Lamp[];
    readonly objects: readonly SquareV5Object[];
    readonly windows: readonly SquareV5Window[];
    readonly plants: readonly SquareV5Plant[];
    /** Null when the art names no spots: the shipped square's are remapped. */
    readonly ambient: readonly SquareV5Ambient[] | null;
}

export interface SquareV5Parse {
    readonly contract: SquareV5Contract | null;
    readonly problems: readonly string[];
}

/** How far past the painting's top-left edge a sprite's corner may sit, px. */
const SPRITE_OVERHANG = 64;

/** A lamp with no radius or colour of its own. */
export const SQUARE_V5_LAMP_DEFAULTS = { radius: 56, color: 0xffd27f } as const;

const DIRECTIONS: readonly Direction8[] = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function pair(value: unknown): MapPoint | null {
    if (Array.isArray(value) && value.length === 2 && finite(value[0]) && finite(value[1])) return { x: value[0], y: value[1] };
    if (isRecord(value) && finite(value['x']) && finite(value['y'])) return { x: value['x'], y: value['y'] };
    return null;
}

function inside(p: MapPoint, size: { width: number; height: number }): boolean {
    return p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;
}

function sheetOf(row: Record<string, unknown>): string | null {
    const sheet = row['sheet'];
    return typeof sheet === 'string' && sheet && !sheet.includes('..') ? sheet : null;
}

/**
 * Read a list of rows: each through `read` (null + a reason drops it), ids
 * unique (the first is kept). Not an array is no rows, and says so.
 */
function rows<T extends { id: string }>(
    raw: unknown,
    name: string,
    problems: string[],
    read: (row: Record<string, unknown>, where: string) => T | string,
): T[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) {
        problems.push(`${name}: not an array; none`);
        return [];
    }
    const out: T[] = [];
    const ids = new Set<string>();
    for (const [index, row] of raw.entries()) {
        const where = `${name}[${index}]`;
        if (!isRecord(row) || typeof row['id'] !== 'string' || !row['id']) {
            problems.push(`${where}: needs an id`);
            continue;
        }
        const id = row['id'];
        const parsed = read(row, `${where} (${id})`);
        if (typeof parsed === 'string') {
            problems.push(parsed);
            continue;
        }
        if (ids.has(id)) {
            problems.push(`${where} (${id}): duplicate id, the first one is kept`);
            continue;
        }
        ids.add(id);
        out.push(parsed);
    }
    return out;
}

/**
 * What the live contract still carries for Sudowoodo's stall, which left the
 * square for the player's own base (owner playtest 2026-11-21: "can we move
 * sudowoodo from the plaza to the player's own base camp?",
 * `features/home/config/wares-stall.ts`). The export stood it at the east
 * road's south verge: his point, the stall's back and counter sheets, and
 * the box round them. The painting under all three is plain grass (the stall
 * was only ever these objects, never part of `base.png`), so dropping them
 * leaves open ground, with no empty stall and no dead walk-up. Dropped here,
 * where the contract is read, so every reader of the square (the stations,
 * the map's obstacles, the depth sort, the lights) sees one square without
 * it, and a re-export that leaves them out changes nothing.
 */
export const SQUARE_V5_RETIRED = {
    station: 'wareshop',
    objects: ['stall-back', 'stall-counter'],
    colliders: [{ x: 832, y: 440, w: 48, h: 32 }],
} as const;

function retiredCollider(rect: MapRect): boolean {
    return SQUARE_V5_RETIRED.colliders.some(r => r.x === rect.x && r.y === rect.y && r.w === rect.w && r.h === rect.h);
}

/** Read a v5 contract (see the file's note for what is strict and what is not). */
export function parseSquareV5Contract(raw: unknown): SquareV5Parse {
    const parsed = parseSquareV4Contract(raw);
    if (!parsed.contract || !isRecord(raw)) return { contract: null, problems: parsed.problems };
    const { [SQUARE_V5_RETIRED.station]: _retired, ...stations } = parsed.contract.stations;
    const v4 = {
        ...parsed,
        contract: { ...parsed.contract, stations, colliders: parsed.contract.colliders.filter(rect => !retiredCollider(rect)) },
    };
    const problems = [...v4.problems];
    const size = v4.contract.size;
    // A sprite's top-left may overhang the painting's edge (the r5 export's
    // west forest starts at x -1), but not by more than a sheet could.
    const at = (row: Record<string, unknown>): MapPoint | null => {
        const p = finite(row['x']) && finite(row['y']) ? { x: row['x'], y: row['y'] } : null;
        return p && p.x >= -SPRITE_OVERHANG && p.y >= -SPRITE_OVERHANG && p.x <= size.width && p.y <= size.height ? p : null;
    };

    const objects = rows<SquareV5Object>(raw['objects'], 'objects', problems, (row, where) => {
        const p = at(row);
        const sheet = sheetOf(row);
        const footY = row['footY'];
        if (!p || !sheet || !finite(footY)) return `${where}: needs a sheet, an x and y on the painting, and a footY`;
        return { id: row['id'] as string, sheet, x: p.x, y: p.y, footY };
    }).filter(object => !(SQUARE_V5_RETIRED.objects as readonly string[]).includes(object.id));

    const windows = rows<SquareV5Window>(raw['windows'], 'windows', problems, (row, where) => {
        const p = at(row);
        const sheet = sheetOf(row);
        const light = pair(row['light']);
        const color = parseColour(row['color'] ?? row['colour']);
        const radius = row['radius'];
        if (!p || !sheet || !light || !inside(light, size)) return `${where}: needs a sheet, an x and y, and light [lx, ly] on the painting`;
        if (color === null) return `${where}: color must be #rrggbb`;
        if (!finite(radius) || radius <= 0) return `${where}: radius must be a positive number`;
        const building = typeof row['building'] === 'string' ? row['building'] : '';
        const footY = finite(row['footY']) ? { footY: row['footY'] } : {};
        return { id: row['id'] as string, building, sheet, x: p.x, y: p.y, color, light, radius, ...footY };
    });

    const plants = rows<SquareV5Plant>(raw['plants'], 'plants', problems, (row, where) => {
        const p = at(row);
        const sheet = sheetOf(row);
        const pivot = pair(row['pivot']);
        const kind = row['kind'] as SquareV5PlantKind;
        if (!p || !sheet || !pivot) return `${where}: needs a sheet, an x and y on the painting, and pivot [px, py]`;
        if (!SQUARE_V5_PLANT_KINDS.includes(kind)) return `${where}: kind must be flower, bush or tuft`;
        const seed = finite(row['seed']) ? row['seed'] >>> 0 : 0;
        const footY = finite(row['footY']) ? { footY: row['footY'] } : {};
        return { id: row['id'] as string, kind, sheet, x: p.x, y: p.y, pivot, seed, ...footY };
    });

    // v4 has read the lamps' positions; v5 adds each one's reach and colour.
    const lampRows = new Map<string, Record<string, unknown>>();
    if (Array.isArray(raw['lamps'])) {
        for (const row of raw['lamps']) if (isRecord(row) && typeof row['id'] === 'string') lampRows.set(row['id'], row);
    }
    const lamps: SquareV5Lamp[] = v4.contract.lamps.map(lamp => {
        const row = lampRows.get(lamp.id) ?? {};
        const radius = finite(row['radius']) && row['radius'] > 0 ? row['radius'] : SQUARE_V5_LAMP_DEFAULTS.radius;
        const color = parseColour(row['color'] ?? row['colour']) ?? BALANCE.lampLights.colour;
        return { ...lamp, radius, color };
    });

    let ambient: SquareV5Ambient[] | null = null;
    if (raw['ambient'] !== undefined) {
        ambient = rows<SquareV5Ambient>(raw['ambient'], 'ambient', problems, (row, where) => {
            const p = at(row);
            if (!p) return `${where}: needs an x and y on the painting`;
            const facing = DIRECTIONS.includes(row['facing'] as Direction8) ? (row['facing'] as Direction8) : undefined;
            return { id: row['id'] as string, x: p.x, y: p.y, ...(facing ? { facing } : {}) };
        });
    }

    return {
        contract: { ...v4.contract, lamps, objects, windows, plants, ambient },
        problems,
    };
}
