import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TiledMapJson } from '../app/core/scenes/district-kit/district-map';
import type { TerrainId } from '../app/shared/config/terrain-registry';
import type { ObstacleFixture } from './station-reach';

/**
 * A map's committed JSON and obstacle fixture, read BY NAME (#2613): a base
 * camp's by its id, a friend area's (`zone-<slug>`) by its slug.
 *
 * Four spec files each carried a hand-written table of twenty-seven JSON
 * imports — one line per terrain, per file — so registering one map
 * meant editing all four. They read through here now.
 *
 * - `public/maps/zone-<slug>.json` is the map a friend area mounts, and
 *   `public/maps/<id>.json` a base camp's (the descriptor's `mapJson`);
 * - `src/testing/fixtures/<same name>-obstacles.json` is its geometry, frozen
 *   by `pnpm run emit:map-obstacles <map>`;
 * - `src/testing/fixtures/zone-manifest.json` is the CDN's record of each
 *   painting's native size.
 *
 * Paths are tried from the app root (`ng test`, `test:dir`) and the repo root
 * (a superproject run), as `en-pack.ts` does. One parse per file per worker,
 * shared by every spec file in it (`isolate: false`), exactly as the static
 * imports these replace were — so a spec never mutates what it reads.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(base => join(process.cwd(), base))
    .find(root => existsSync(join(root, 'public/maps')));
if (!APP_ROOT) throw new Error(`public/maps not found from ${process.cwd()}`);
const ROOT: string = APP_ROOT;

const parsed = new Map<string, unknown>();

function readJson<T>(relative: string): T {
    let value = parsed.get(relative);
    if (value === undefined) {
        const path = join(ROOT, relative);
        if (!existsSync(path)) throw new Error(`${relative} does not exist`);
        value = JSON.parse(readFileSync(path, 'utf-8')) as unknown;
        parsed.set(relative, value);
    }
    return value as T;
}

/** `public/maps/zone-<slug>.json`, for any zone slug with a committed map. */
export function zoneMapJson(slug: string): TiledMapJson {
    return readJson<TiledMapJson>(`public/maps/zone-${slug}.json`);
}

/** `src/testing/fixtures/zone-<slug>-obstacles.json`. */
export function zoneObstacles(slug: string): ObstacleFixture {
    return readJson<ObstacleFixture>(`src/testing/fixtures/zone-${slug}-obstacles.json`);
}

/** The map a base camp mounts (`public/maps/<id>.json`). */
export function terrainMapJson(id: TerrainId): TiledMapJson {
    return readJson<TiledMapJson>(`public/maps/${id}.json`);
}

/** A base camp's obstacle fixture. */
export function terrainObstacles(id: TerrainId): ObstacleFixture {
    return readJson<ObstacleFixture>(`src/testing/fixtures/${id}-obstacles.json`);
}

/**
 * Every zone slug with a committed `public/maps/zone-*.json` (the friend
 * areas, `map-kinds.ts`), sorted. Matched on the whole file name, because `public/maps` holds more
 * than maps: `heightmaps/` is the camps' ground (#3303).
 */
export function committedZoneMaps(): string[] {
    return readdirSync(join(ROOT, 'public/maps'))
        .map(file => /^zone-(.+)\.json$/.exec(file)?.[1])
        .filter((slug): slug is string => !!slug)
        .sort();
}

export interface ZonePainting {
    readonly slug: string;
    readonly image: string;
    readonly width: number;
    readonly height: number;
    readonly sha256: string;
}

/** A zone's painting as the CDN manifest records it, or `undefined` if it has none. */
export function zonePainting(slug: string): ZonePainting | undefined {
    const manifest = readJson<{ zones: ZonePainting[] }>('src/testing/fixtures/zone-manifest.json');
    return manifest.zones.find(zone => zone.slug === slug);
}
