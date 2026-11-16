import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TiledMapJson } from '../app/features/town/scenes/district/district-map';
import { isHomeZone } from '../app/shared/config/terrain-registry';
import type { TerrainId } from '../app/shared/config/terrain-registry';
import type { ObstacleFixture } from './station-reach';

/**
 * A home's committed map and obstacle fixture, read BY SLUG (#2613).
 *
 * Four spec files each carried a hand-written table of twenty-seven JSON
 * imports — one line per terrain, per file — so registering one home zone
 * meant editing all four. They read through here now, and a batch that adds
 * a row to `home-zones/` adds nothing to a spec.
 *
 * - `public/maps/zone-<slug>.json` is the map a home zone mounts, and
 *   `public/maps/<id>.json` a camp's (the descriptor's `mapJson`);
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

/** The map file's name, without `.json`: `zone-<slug>` for a home zone, the id for a camp. */
function mapName(id: TerrainId): string {
    return isHomeZone(id) ? `zone-${id}` : id;
}

/** `public/maps/zone-<slug>.json`, for any zone slug with a committed map. */
export function zoneMapJson(slug: string): TiledMapJson {
    return readJson<TiledMapJson>(`public/maps/zone-${slug}.json`);
}

/** `src/testing/fixtures/zone-<slug>-obstacles.json`. */
export function zoneObstacles(slug: string): ObstacleFixture {
    return readJson<ObstacleFixture>(`src/testing/fixtures/zone-${slug}-obstacles.json`);
}

/** The map any terrain mounts — a camp's or a home zone's. */
export function terrainMapJson(id: TerrainId): TiledMapJson {
    return readJson<TiledMapJson>(`public/maps/${mapName(id)}.json`);
}

/** The obstacle fixture of any terrain — a camp's or a home zone's. */
export function terrainObstacles(id: TerrainId): ObstacleFixture {
    return readJson<ObstacleFixture>(`src/testing/fixtures/${mapName(id)}-obstacles.json`);
}

/**
 * Every zone slug with a committed `public/maps/zone-*.json`, offered or not,
 * sorted. Matched on the whole file name, because `public/maps` holds more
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
