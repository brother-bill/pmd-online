/**
 * Emit the hub's collision fixture (doc 08 companion to hub-station-reach).
 *
 * Pokémon Square's tilemap lives on the asset CDN, not in this repo, so the
 * only honest way for an offline spec to answer "can a player actually walk
 * to this station?" is to freeze the map's `obstacles` object layer next to
 * the spec and re-emit it whenever the map is re-cut.
 *
 * Every number written here is read off the shipped map — nothing is
 * modelled, rounded or hand-typed.
 *
 * Run:
 *   node --experimental-strip-types scripts/emit-hub-obstacles.ts
 *   pnpm run emit:hub-obstacles
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAP_URL = 'https://assets.tahatime.com/feature/hub-world/pokemon-square-final.json';
const OUT = join(import.meta.dirname, '../src/testing/fixtures/hub-obstacles.json');

interface TiledObject {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    ellipse?: boolean;
}

interface TiledMap {
    width: number;
    height: number;
    tilewidth: number;
    tileheight: number;
    layers: { name: string; type: string; objects?: TiledObject[] }[];
}

const map: TiledMap = await fetch(MAP_URL).then(res => {
    if (!res.ok) throw new Error(`${MAP_URL} → HTTP ${res.status}`);
    return res.json() as Promise<TiledMap>;
});

const layer = map.layers.find(l => l.name === 'obstacles' && l.type === 'objectgroup');
if (!layer?.objects?.length) throw new Error('map has no populated `obstacles` object layer');

// The same two shapes HubWorldScene.createColliders builds: a Tiled ellipse
// becomes an Arcade circle body (setCircle), everything else an AABB.
const colliders = layer.objects.map(o => {
    const x = o.x ?? 0;
    const y = o.y ?? 0;
    const width = o.width ?? 0;
    const height = o.height ?? 0;
    if (o.ellipse) {
        const r = width ? width / 2 : 32;
        return { kind: 'circle' as const, cx: x + r, cy: y + r, r };
    }
    return { kind: 'rect' as const, x, y, w: width, h: height };
});

const fixture = {
    source: MAP_URL,
    mapWidth: map.width * map.tilewidth,
    mapHeight: map.height * map.tileheight,
    colliders,
};

writeFileSync(OUT, `${JSON.stringify(fixture, null, 4)}\n`);
console.info(
    `hub-obstacles.json: ${colliders.length} colliders ` +
        `(${colliders.filter(c => c.kind === 'circle').length} circles) ` +
        `over ${fixture.mapWidth}×${fixture.mapHeight}px → ${OUT}`,
);
