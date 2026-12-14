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
 *   pnpm run emit:map-obstacles guild-hall
 *   pnpm run emit:map-obstacles postoffice
 *   node --experimental-strip-types scripts/emit-map-obstacles.ts south
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import type { TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
// The shared yard contract reaches native enums. Keep the existing strip-only CLI
// working: transform app TS at this script boundary, never alter app compiler options.
const appSource = new URL('../src/', import.meta.url).href;
registerHooks({
    load(url, context, next) {
        if (!url.startsWith(appSource) || !url.endsWith('.ts')) return next(url, context);
        return { format: 'module', shortCircuit: true,
            source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform', sourceUrl: url }) };
    },
});
// This reader now shares the support contract with the app's extensionless imports.
await import(new URL('./ts-extension-resolver.mjs', import.meta.url).href);
const { collidersFrom, edgeFacing, exitRectsFrom, objectsFrom, readDistrictMap } =
    await import('../src/app/core/scenes/district-kit/district-map.ts');
const { safeGroundSurfaces, supportedGroundColliders } = await import('../src/app/core/scenes/district-kit/district-ground-surfaces.ts');

/**
 * Where each map's JSON lives. Every one of them is in-repo since W1 brought
 * the square's map home off the CDN's hand-managed `feature/` prefix; `url`
 * is kept for a map that has to be read off the CDN again.
 */
const MAPS: Record<string, { url?: string; local?: string }> = {
    hub: { local: 'public/maps/square.json' },
    north: { local: 'public/maps/north.json' },
    south: { local: 'public/maps/south.json' },
    // The Lampkeepers' Guild's hall, below the Guild Grounds' tree-hut door
    // (R83): Explorers' guild-middle painting, collision from a hand-drawn
    // mask (`author:zone-collision`).
    'guild-hall': { local: 'public/maps/guild-hall.json' },
    // The Pelipper Post Office, behind the Guild Grounds' Pelipper door
    // (doc 87 §2.4): the owner's Rescue Team painting, collision from a floor
    // mask (`author:zone-collision`). No scene loads it until G-5.
    postoffice: { local: 'public/maps/postoffice.json' },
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

// Content zones need no hand-maintained row in this tool.
for (const file of readdirSync(join(ROOT, 'public/maps'))) {
    if (/^zone-[a-z0-9-]+\.json$/.test(file)) {
        MAPS[file.slice(0, -5)] = { local: `public/maps/${file}` };
    }
}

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
if (!obstacles || (!name.startsWith('zone-') && !obstacles.objects?.length)) {
    throw new Error(`${name}: map has no populated \`obstacles\` object layer`);
}

// The SAME reader the scenes use (`district-map.ts`), so a fixture can never
// disagree with the colliders the game builds — including the ellipse→circle
// rule, which is the one shape a hand-written emitter got wrong.
const data = readDistrictMap(map);
const rawColliders = collidersFrom(obstacles);
// Offline fixtures describe successful native rendering. Runtime remains closed on art failure.
const colliders = supportedGroundColliders(rawColliders, safeGroundSurfaces(rawColliders, data.groundSurfaces, data.supportableWater), data.supportableWater);
const stations = objectsFrom(layer('Stations')).map(({ name: station, x, y }) => ({
    name: station,
    x,
    y,
}));
const exits = [...exitRectsFrom(layer('Exits'))].map(([exit, rect]) => ({ name: exit, ...rect }));

const mapWidth = map.width * map.tilewidth;
const mapHeight = map.height * map.tileheight;

/**
 * The doors, each with the direction a player is walking when they come in —
 * what `station-reach.ts`'s lane oracle needs and no layer carries.
 *
 * The candidates are the Stations layer's `entrance_*` / `spawn*` markers,
 * because a door is a POINT a player stands on. The Exits rects are not in
 * here and it is worth saying why: an exit is where you LEAVE, the arrival on
 * the far side is the other map's own spawn marker, and the rects themselves
 * are boundary strips that span a whole edge — `north_exit` is 912×4 at the
 * origin, touching the west, east and north edges at once, so "which edge is
 * it on" has no answer for it. Points do not have that problem.
 *
 * `edgeFacing` returns null for anything that is not on a map edge; see its
 * doc for the two kinds of marker that correctly get one.
 */
const entrances = stations
    .filter(station => /^(entrance_|spawn)/.test(station.name))
    .map(station => ({
        name: station.name,
        x: station.x,
        y: station.y,
        into: edgeFacing(station, mapWidth, mapHeight),
    }))
    .filter((door): door is typeof door & { into: NonNullable<typeof door.into> } => !!door.into);

const fixture = {
    source: source.url ?? source.local,
    mapWidth,
    mapHeight,
    tileWidth: map.tilewidth,
    colliders,
    ...(data.groundSurfaces.length ? { rawColliders, groundSurfaces: data.groundSurfaces } : {}),
    stations,
    exits,
    entrances,
};

const out = join(ROOT, 'src/testing/fixtures', `${name}-obstacles.json`);
writeFileSync(out, `${JSON.stringify(fixture, null, 4)}\n`);
console.info(
    `${name}-obstacles.json: ${colliders.length} colliders ` +
        `(${colliders.filter(c => c.kind === 'circle').length} circles), ` +
        `${stations.length} stations, ${exits.length} exits, ` +
        `${entrances.length} entrances (${entrances.map(e => `${e.name}→${e.into}`).join(' ')}) ` +
        `over ${fixture.mapWidth}×${fixture.mapHeight}px → ${out}`,
);
