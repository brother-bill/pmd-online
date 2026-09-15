/**
 * Emit an outdoor map's collision fixture (doc 08 / doc 32 §6 H1 companion to
 * `station-reach.ts`).
 *
 * "Can a player actually walk to this station?" is a question only the map's
 * real geometry can answer, and a spec must not read `public/` at runtime, so
 * each map's `obstacles` object layer is frozen next to the spec and re-emitted
 * whenever the map is re-cut. Same deal as `sprite-load-meter.spec.ts` and its
 * real-byte fixture.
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
 * Where each map's JSON lives. Every one of them is in-repo since W1 brought
 * the square's map home off the CDN's hand-managed `feature/` prefix; `url`
 * is kept for a map that has to be read off the CDN again.
 */
const MAPS: Record<string, { url?: string; local?: string }> = {
    hub: { local: 'public/maps/square.json' },
    north: { local: 'public/maps/north.json' },
    south: { local: 'public/maps/south.json' },
    // The seven base terrains (doc 33 §2, W5a). `peak` is deliberately absent:
    // the dump ships it with no collision at all, so a fixture emitted from it
    // would say "every point is walkable" and the reach spec would pass for
    // the one map where nothing is true.
    forest: { local: 'public/maps/forest.json' },
    canyon: { local: 'public/maps/canyon.json' },
    cliff: { local: 'public/maps/cliff.json' },
    snow: { local: 'public/maps/snow.json' },
    garden: { local: 'public/maps/garden.json' },
    spring: { local: 'public/maps/spring.json' },
    cavestop: { local: 'public/maps/cavestop.json' },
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
