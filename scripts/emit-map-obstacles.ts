/**
 * Emit an outdoor map's collision fixture (doc 08 / doc 32 §6 H1 companion to
 * `station-reach.ts`).
 *
 * "Can a player actually walk to this station?" is a question only the map's
 * real geometry can answer, and the maps are not all in this repo — Pokémon
 * Square lives on the asset CDN — so the honest arrangement is to freeze each
 * map's `obstacles` object layer next to the spec and re-emit it whenever the
 * map is re-cut. Same deal as `sprite-load-meter.spec.ts` and its real-byte
 * fixture.
 *
 * Every number written here is read off the shipped map — nothing is
 * modelled, rounded or hand-typed. `Stations` points and `Exits` rects ride
 * along so a district's reach spec needs no second source for its station
 * list (the square has no Stations layer yet; see MAPS below).
 *
 * Run:
 *   pnpm run emit:map-obstacles hub
 *   pnpm run emit:map-obstacles north
 *   node --experimental-strip-types scripts/emit-map-obstacles.ts south
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    collidersFrom,
    exitRectsFrom,
    objectsFrom,
    type TiledMapJson,
} from '../src/app/core/scenes/district/district-map.ts';

/**
 * Where each map's JSON lives. `local` paths are in-repo (the converter wrote
 * them there — agents cannot upload to the CDN's hand-managed `feature/`
 * prefix); `url` maps are on the asset CDN.
 */
const MAPS: Record<string, { url?: string; local?: string }> = {
    hub: { url: 'https://assets.tahatime.com/feature/hub-world/pokemon-square-final.json' },
    plot: { local: 'public/maps/plot.json' },
    north: { local: 'public/maps/north.json' },
    south: { local: 'public/maps/south.json' },
};

const ROOT = join(import.meta.dirname, '..');

const name = process.argv[2];
if (!name || !MAPS[name]) {
    console.error(
        `usage: emit-map-obstacles <${Object.keys(MAPS).join('|')}>\n` +
            'Add a row to MAPS in this script for a new map.',
    );
    process.exit(1);
}

const source = MAPS[name];
const where = source.url ?? join(ROOT, source.local!);

const map: TiledMapJson = source.url
    ? await fetch(source.url).then(res => {
          if (!res.ok) throw new Error(`${source.url} → HTTP ${res.status}`);
          return res.json() as Promise<TiledMapJson>;
      })
    : (JSON.parse(readFileSync(where, 'utf-8')) as TiledMapJson);

function layer(layerName: string) {
    return map.layers.find(l => l.name === layerName && l.type === 'objectgroup');
}

const obstacles = layer('obstacles');
if (!obstacles?.objects?.length) {
    throw new Error(`${name}: map has no populated \`obstacles\` object layer`);
}

// The SAME reader the scenes use (`district-map.ts`), so a fixture can never
// disagree with the colliders the game builds — including the ellipse→circle
// rule, which is the one shape a hand-written emitter got wrong.
const colliders = collidersFrom(obstacles);
const stations = objectsFrom(layer('Stations')).map(({ name: station, x, y }) => ({
    name: station,
    x,
    y,
}));
const exits = [...exitRectsFrom(layer('Exits'))].map(([exit, rect]) => ({ name: exit, ...rect }));

const fixture = {
    source: source.url ?? source.local,
    mapWidth: map.width * map.tilewidth,
    mapHeight: map.height * map.tileheight,
    tileWidth: map.tilewidth,
    colliders,
    stations,
    exits,
};

const out = join(ROOT, 'src/testing/fixtures', `${name}-obstacles.json`);
writeFileSync(out, `${JSON.stringify(fixture, null, 4)}\n`);
console.info(
    `${name}-obstacles.json: ${colliders.length} colliders ` +
        `(${colliders.filter(c => c.kind === 'circle').length} circles), ` +
        `${stations.length} stations, ${exits.length} exits ` +
        `over ${fixture.mapWidth}×${fixture.mapHeight}px → ${out}`,
);
