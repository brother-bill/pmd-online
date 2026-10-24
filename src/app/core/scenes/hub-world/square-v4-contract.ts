import { parseAmbientAnim } from '../../../shared/lib/ambient/ambient-anims';
import type { AmbientAnimDef } from '../../../shared/lib/ambient/ambient-anims';
import type { LampLightDef } from '../../../shared/lib/lighting/lamp-lights';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { MapPoint, MapRect } from '../district/district-map';
import type { SquareStationKey } from './square-stations';

/**
 * Pokémon Square v4's art contract (owner 2026-10-22): one JSON beside the
 * layers, written by the art pipeline, that says everything the game needs
 * to stand the square up. Nothing about v4's geometry is hand-copied into
 * the app; `square-v4-layout.ts` builds the square from this.
 *
 *     { "size": [944, 704],
 *       "layers": { "base": "base.png", "above": "above.png" },
 *       "lamps": [ { "id", "x", "y", "light": [lx, ly] } ],
 *       "anims": [ { "id", "kind": "water|flowers|bush|tree", "rect": [x, y, w, h],
 *                    "sheet": "anims/<id>.png", "frames": n, "frameMs": n,
 *                    "mask"?: "anims/<id>-mask.png", "palette"?: { "colours": [...], "stepMs": n } } ],
 *       "colliders": [ [x, y, w, h], ... ],
 *       "stations": { "<id>": { "x", "y" } },
 *       "exits": { "<id>": [x, y, w, h] },
 *       "sleeper": { "species": "0143", "x", "y", "facing" } }
 *
 * Paths are relative to the contract's own folder. v5's contract extends
 * this one (`square-v5-contract.ts`) and is what ships, from
 * `feature/hub-world/square-v5/` (or an admin's local `?square-v5-base=`).
 * A station point may carry more than `x`/`y` (v5's `wareshop.approach`, the
 * art's advisory walk-up spot); only the point is read.
 * `stations` holds every station key, and MAY hold a point of interest's or
 * a townsfolk's id (`square-pois.ts`) to stand them on v4 too; one it does
 * not name is left off this square rather than guessed into a wall.
 *
 * Strict where the square cannot stand without it (size, base layer, every
 * station, the four exits): a contract missing one is no contract, and the
 * shipped square loads instead. Tolerant by row everywhere else: a broken
 * lamp, anim or collider is dropped with the reason in `problems`.
 */

export interface SquareSleeperDef {
    /** Dex id, four digits (`0143`). */
    readonly species: string;
    readonly x: number;
    readonly y: number;
    readonly facing: Direction8;
}

export interface SquareV4Contract {
    readonly size: { readonly width: number; readonly height: number };
    readonly layers: { readonly base: string; readonly above?: string };
    readonly lamps: readonly LampLightDef[];
    readonly anims: readonly AmbientAnimDef[];
    readonly colliders: readonly MapRect[];
    readonly stations: Readonly<Record<string, MapPoint>>;
    readonly exits: Readonly<Record<SquareV4Exit, MapRect>>;
    readonly sleeper: SquareSleeperDef | null;
    /** Where a fresh entry lands; absent, the crossroads of the four exits. */
    readonly spawn?: MapPoint;
}

export interface SquareV4Parse {
    readonly contract: SquareV4Contract | null;
    readonly problems: readonly string[];
}

/** The stations every square has (`SquareStationKey`), all required. */
export const SQUARE_V4_STATION_KEYS: readonly SquareStationKey[] = [
    'gate', 'shop', 'tmshop', 'storage', 'board', 'party', 'team', 'bank', 'guild', 'plot', 'appraisal', 'wareshop', 'visitor',
];

/** The gate's touch strip, and the three roads' mouths. */
export const SQUARE_V4_EXITS = ['gate', 'plot', 'north', 'south'] as const;
export type SquareV4Exit = (typeof SQUARE_V4_EXITS)[number];

const DIRECTIONS: readonly Direction8[] = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function point(value: unknown): MapPoint | null {
    if (isRecord(value) && finite(value['x']) && finite(value['y'])) return { x: value['x'], y: value['y'] };
    if (Array.isArray(value) && value.length === 2 && finite(value[0]) && finite(value[1])) return { x: value[0], y: value[1] };
    return null;
}

function rect(value: unknown): MapRect | null {
    if (!Array.isArray(value) || value.length !== 4 || !value.every(finite)) return null;
    const [x, y, w, h] = value as number[];
    return w > 0 && h > 0 ? { x, y, w, h } : null;
}

function inside(p: MapPoint, size: { width: number; height: number }): boolean {
    return p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;
}

function parseLamps(raw: unknown, size: { width: number; height: number }, problems: string[]): LampLightDef[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) {
        problems.push('lamps: not an array; no lamps');
        return [];
    }
    const lamps: LampLightDef[] = [];
    const ids = new Set<string>();
    for (const [index, row] of raw.entries()) {
        const where = `lamps[${index}]`;
        const at = point(row);
        const light = isRecord(row) ? point(row['light']) : null;
        const id = isRecord(row) ? row['id'] : undefined;
        if (typeof id !== 'string' || !id || !at || !light) {
            problems.push(`${where}: needs an id, an x and y, and light [lx, ly]`);
            continue;
        }
        if (ids.has(id)) {
            problems.push(`${where} (${id}): duplicate id, the first one is kept`);
            continue;
        }
        if (!inside(at, size) || !inside(light, size)) {
            problems.push(`${where} (${id}): off the ${size.width}×${size.height} painting`);
            continue;
        }
        ids.add(id);
        lamps.push({ id, x: at.x, y: at.y, light });
    }
    return lamps;
}

function parseSleeper(raw: unknown, size: { width: number; height: number }, problems: string[]): SquareSleeperDef | null {
    if (raw === undefined || raw === null) return null;
    const at = point(raw);
    const species = isRecord(raw) ? raw['species'] : undefined;
    if (!isRecord(raw) || !at || typeof species !== 'string' || !/^\d{4}$/.test(species) || !inside(at, size)) {
        problems.push('sleeper: needs a four-digit species and an x and y on the painting; no sleeper');
        return null;
    }
    const facing = DIRECTIONS.includes(raw['facing'] as Direction8) ? (raw['facing'] as Direction8) : 'down';
    return { species, x: at.x, y: at.y, facing };
}

/** Read a v4 contract (see the file's note for what is strict and what is not). */
export function parseSquareV4Contract(raw: unknown): SquareV4Parse {
    const problems: string[] = [];
    const fail = (why: string): SquareV4Parse => ({ contract: null, problems: [...problems, why] });
    if (!isRecord(raw)) return fail('not a square-v4 contract: not an object');
    const sizeRaw = raw['size'];
    if (!Array.isArray(sizeRaw) || sizeRaw.length !== 2 || !sizeRaw.every(v => finite(v) && v > 0)) {
        return fail('size must be [width, height]');
    }
    const size = { width: sizeRaw[0] as number, height: sizeRaw[1] as number };
    const layersRaw = raw['layers'];
    const base = isRecord(layersRaw) ? layersRaw['base'] : undefined;
    if (typeof base !== 'string' || !base) return fail('layers.base is required');
    const above = isRecord(layersRaw) && typeof layersRaw['above'] === 'string' && layersRaw['above'] ? layersRaw['above'] : undefined;

    const stationsRaw = raw['stations'];
    if (!isRecord(stationsRaw)) return fail('stations must be an object');
    const stations: Record<string, MapPoint> = {};
    for (const [id, value] of Object.entries(stationsRaw)) {
        const at = point(value);
        if (!at || !inside(at, size)) {
            problems.push(`stations.${id}: needs an x and y on the painting`);
            continue;
        }
        stations[id] = at;
    }
    const missing = SQUARE_V4_STATION_KEYS.filter(key => !stations[key]);
    if (missing.length) return fail(`stations: missing ${missing.join(', ')}`);

    const exitsRaw = raw['exits'];
    if (!isRecord(exitsRaw)) return fail('exits must be an object');
    const exits: Partial<Record<SquareV4Exit, MapRect>> = {};
    for (const name of SQUARE_V4_EXITS) {
        const r = rect(exitsRaw[name]);
        if (!r) return fail(`exits.${name} must be [x, y, w, h]`);
        exits[name] = r;
    }

    const colliders: MapRect[] = [];
    if (Array.isArray(raw['colliders'])) {
        for (const [index, row] of raw['colliders'].entries()) {
            const r = rect(row);
            if (r) colliders.push(r);
            else problems.push(`colliders[${index}]: must be [x, y, w, h] with a positive size`);
        }
    } else if (raw['colliders'] !== undefined) {
        problems.push('colliders: not an array; no colliders');
    }

    const anims: AmbientAnimDef[] = [];
    if (Array.isArray(raw['anims'])) {
        const ids = new Set<string>();
        for (const [index, row] of raw['anims'].entries()) {
            const anim = parseAmbientAnim(row, `anims[${index}]`, size, problems);
            if (!anim) continue;
            if (ids.has(anim.id)) {
                problems.push(`anims[${index}] (${anim.id}): duplicate id, the first one is kept`);
                continue;
            }
            ids.add(anim.id);
            anims.push(anim);
        }
    } else if (raw['anims'] !== undefined) {
        problems.push('anims: not an array; no anims');
    }

    const spawn = point(raw['spawn']);
    return {
        contract: {
            size,
            layers: { base, ...(above ? { above } : {}) },
            lamps: parseLamps(raw['lamps'], size, problems),
            anims,
            colliders,
            stations,
            exits: exits as Record<SquareV4Exit, MapRect>,
            sleeper: parseSleeper(raw['sleeper'], size, problems),
            ...(spawn && inside(spawn, size) ? { spawn } : {}),
        },
        problems,
    };
}
