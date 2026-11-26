/**
 * Invisible-collision audit for the outdoor maps.
 *
 * The complaint this answers: "some areas of the hub maps have invisible
 * collision." Half of that was the walker's own body sitting a frame-width
 * off its feet (fixed — `shared/class/walker-body.ts`), and the other half is
 * a question only the maps themselves can answer: is anything solid out there
 * that the painting does not draw?
 *
 * Fixing a map is operator-side (`rsground-to-tiled.py` and Tiled), so this
 * LISTS, in map pixels, and decides nothing. Four findings, each of which is
 * a different way a map can be wrong, and none of which is a guess:
 *
 * 1. **unpainted** — on a tile-layer map (the square), an obstacle cell where
 *    neither the collide layer nor the above-player layer has a tile. That is
 *    collision over bare ground: a wall with nothing drawn on it, which is
 *    exactly what "invisible hitbox" means. It cannot be asked of the painted
 *    districts, whose ground is a single image layer with no per-cell truth
 *    to compare against — so for those, 2–4 are the audit.
 * 2. **orphan** — a collider with flood-reachable ground all the way around
 *    it. Every free-standing rock and bush is one of these too, so this is a
 *    candidate list to walk with the painting open, not a defect list. It is
 *    the shape the one confirmed case had: an orphaned collider left on the
 *    Guild Grounds' west lawn by a station that had moved away (2026-09-20,
 *    deleted in `a9350bb`), which nothing was watching for.
 * 3. **pocket** — walkable ground the spawn cannot reach. A station that
 *    lands in one is unusable (Whiscash Pond, playtest 2026-09-12); a big one
 *    with no station in it is usually a wall that closed a gap it should not
 *    have.
 * 4. **degenerate** — a collider with no area, or one entirely outside the
 *    map. Invisible by construction and doing nothing, which makes it noise
 *    in every other tool that reads the layer.
 * 5. **duplicate** — the same rect declared twice. Harmless to walk into and
 *    a reliable fingerprint of a map re-cut by hand over a dump (canyon
 *    carries 21 of them), so it is worth knowing before anyone reads a
 *    collider count as a measure of anything.
 *
 * The geometry is the same flood the reach specs use (`station-reach.ts`), at
 * the same 2px resolution, with the real walker body — so a cell this calls
 * unreachable is a cell no player can stand on.
 *
 * Run:
 *   pnpm run audit:map-collision
 *   pnpm run audit:map-collision -- square north
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reachGrid } from '../src/testing/station-reach.ts';
import type { ObstacleFixture } from '../src/testing/station-reach.ts';
import type { ColliderSpec, MapPoint, TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
// The arrivals, not the descriptors: a descriptor module reaches Phaser's
// browser build (its lighting, its world art), which dies under Node on
// `window`. `town-arrivals.ts` is the data the descriptors read themselves.
import { NORTH_HUB_SPAWN, SOUTH_HUB_SPAWN, SQUARE_SPAWN_DEFAULT } from '../src/app/features/town/config/town-arrivals.ts';

const ROOT = join(import.meta.dirname, '..');

/**
 * Every map with a frozen obstacle fixture, and where a player starts on it.
 *
 * The spawn is the marker the game really puts the player on, because the
 * flood is only as honest as its start point: `pocket` means "unreachable
 * from where you arrive", and a made-up spawn would invent both the pockets
 * and the orphans.
 */
const MAPS: { name: string; fixture: string; map: string; spawn: string | MapPoint }[] = [
    // The square ships no Stations layer; its spawn is the descriptor's own
    // point rather than a marker name. The districts name theirs, and both
    // come off the constants the shipped descriptors read, so a re-pointed
    // arrival moves the flood.
    { name: 'square', fixture: 'hub', map: 'square.json', spawn: SQUARE_SPAWN_DEFAULT },
    { name: 'north', fixture: 'north', map: 'north.json', spawn: NORTH_HUB_SPAWN },
    { name: 'south', fixture: 'south', map: 'south.json', spawn: SOUTH_HUB_SPAWN },
    { name: 'forest', fixture: 'forest', map: 'forest.json', spawn: 'spawn' },
    { name: 'canyon', fixture: 'canyon', map: 'canyon.json', spawn: 'spawn' },
    { name: 'cliff', fixture: 'cliff', map: 'cliff.json', spawn: 'spawn' },
    { name: 'snow', fixture: 'snow', map: 'snow.json', spawn: 'spawn' },
    { name: 'garden', fixture: 'garden', map: 'garden.json', spawn: 'spawn' },
    { name: 'spring', fixture: 'spring', map: 'spring.json', spawn: 'spawn' },
    { name: 'cavestop', fixture: 'cavestop', map: 'cavestop.json', spawn: 'spawn' },
];

const wanted = process.argv.slice(2);
const runs = wanted.length ? MAPS.filter(m => wanted.includes(m.name)) : MAPS;
if (!runs.length) {
    console.error(`usage: audit-map-collision [${MAPS.map(m => m.name).join('|')}]`);
    process.exit(1);
}

const read = (path: string): any => JSON.parse(readFileSync(join(ROOT, path), 'utf-8'));

/** Cells an obstacle covers that the painting draws nothing on. */
function unpaintedCells(map: TiledMapJson): { x: number; y: number }[] {
    const tiles = map.layers.filter(layer => layer.type === 'tilelayer') as (typeof map.layers[number] & {
        data: number[];
    })[];
    // The GROUND layer is the one a player walks on; anything solid is drawn
    // on a layer above it. A map with only a ground layer has nothing to
    // compare against and is skipped (every painted district).
    const above = tiles.filter(layer => layer.name !== 'Below Player');
    if (!above.length) return [];
    const obstacles = map.layers.find(layer => layer.name === 'obstacles');
    const { tilewidth: tw, tileheight: th, width: cols, height: rows } = map;
    const out: { x: number; y: number }[] = [];
    const seen = new Set<number>();
    for (const object of obstacles?.objects ?? []) {
        const x0 = Math.floor((object.x ?? 0) / tw);
        const y0 = Math.floor((object.y ?? 0) / th);
        const x1 = Math.floor(((object.x ?? 0) + (object.width ?? 0) - 1) / tw);
        const y1 = Math.floor(((object.y ?? 0) + (object.height ?? 0) - 1) / th);
        for (let cy = Math.max(0, y0); cy <= Math.min(rows - 1, y1); cy++) {
            for (let cx = Math.max(0, x0); cx <= Math.min(cols - 1, x1); cx++) {
                const index = cy * cols + cx;
                if (seen.has(index)) continue;
                seen.add(index);
                if (above.some(layer => layer.data[index] !== 0)) continue;
                out.push({ x: cx * tw, y: cy * th });
            }
        }
    }
    return out;
}

/** A collider's bounding box in map px. */
function boundsOf(collider: ColliderSpec) {
    return collider.kind === 'rect'
        ? { x: collider.x, y: collider.y, w: collider.w, h: collider.h }
        : {
              x: collider.cx - collider.r,
              y: collider.cy - collider.r,
              w: collider.r * 2,
              h: collider.r * 2,
          };
}

interface Finding {
    kind: 'unpainted' | 'orphan' | 'pocket' | 'degenerate' | 'duplicate';
    where: string;
    detail: string;
}

for (const run of runs) {
    const fixture = read(`src/testing/fixtures/${run.fixture}-obstacles.json`) as ObstacleFixture;
    const map = read(`public/maps/${run.map}`) as TiledMapJson;
    const spawn =
        typeof run.spawn === 'string'
            ? fixture.stations?.find(station => station.name === run.spawn)
            : run.spawn;
    if (!spawn) throw new Error(`${run.name}: no '${run.spawn}' marker to flood from`);

    const grid = reachGrid(fixture, spawn);
    const { cols, rows, step, walkable, open } = grid;
    const findings: Finding[] = [];

    // 1. Collision the painting does not justify (tile-layer maps only).
    const unpainted = unpaintedCells(map);
    for (const cell of unpainted.slice(0, 40)) {
        findings.push({
            kind: 'unpainted',
            where: `(${cell.x},${cell.y})`,
            detail: `${map.tilewidth}×${map.tileheight}px cell is solid with no tile drawn on it`,
        });
    }
    if (unpainted.length > 40) {
        findings.push({
            kind: 'unpainted',
            where: '…',
            detail: `and ${unpainted.length - 40} more cells (truncated)`,
        });
    }

    // 2. Colliders standing in the open, and 4. colliders that do nothing.
    // Deduplicated first: a map re-cut from a dump can carry the same rect
    // twice (canyon does), which is invisible, does nothing a single one does
    // not, and would otherwise report every finding about it twice.
    const seenCollider = new Set<string>();
    const unique: ColliderSpec[] = [];
    for (const collider of fixture.colliders) {
        const key = JSON.stringify(collider);
        if (seenCollider.has(key)) {
            const box = boundsOf(collider);
            findings.push({
                kind: 'duplicate',
                where: `(${box.x},${box.y})`,
                detail: `${box.w}×${box.h}px collider is declared more than once`,
            });
            continue;
        }
        seenCollider.add(key);
        unique.push(collider);
    }
    for (const collider of unique) {
        const box = boundsOf(collider);
        if (box.w <= 0 || box.h <= 0) {
            findings.push({
                kind: 'degenerate',
                where: `(${box.x},${box.y})`,
                detail: `${box.w}×${box.h}px collider has no area`,
            });
            continue;
        }
        if (
            box.x + box.w <= 0 ||
            box.y + box.h <= 0 ||
            box.x >= fixture.mapWidth ||
            box.y >= fixture.mapHeight
        ) {
            findings.push({
                kind: 'degenerate',
                where: `(${box.x},${box.y})`,
                detail: `${box.w}×${box.h}px collider is outside the ${fixture.mapWidth}×${fixture.mapHeight}px map`,
            });
            continue;
        }
        // Reachable ground on all four sides, sampled along each edge: a
        // free-standing thing in the middle of somewhere a player walks.
        const samples: MapPoint[] = [];
        const pad = 12; // clear of the 16px body's own half-width
        for (let x = box.x; x <= box.x + box.w; x += step * 4) {
            samples.push({ x, y: box.y - pad }, { x, y: box.y + box.h + pad });
        }
        for (let y = box.y; y <= box.y + box.h; y += step * 4) {
            samples.push({ x: box.x - pad, y }, { x: box.x + box.w + pad, y });
        }
        const inside = samples.filter(
            point =>
                point.x >= 0 && point.y >= 0 && point.x < fixture.mapWidth && point.y < fixture.mapHeight,
        );
        const standable = inside.filter(point => {
            const gx = Math.floor(point.x / step);
            const gy = Math.floor(point.y / step);
            return !!open[gy * cols + gx];
        });
        if (inside.length && standable.length === inside.length) {
            findings.push({
                kind: 'orphan',
                where: `(${box.x},${box.y})`,
                detail:
                    `${box.w}×${box.h}px collider with walkable, reachable ground on every ` +
                    `side — a painted prop, or something left behind`,
            });
        }
    }

    // 3. Walkable ground the spawn cannot reach.
    const pocket = new Uint8Array(cols * rows);
    for (let cell = 0; cell < walkable.length; cell++) {
        if (!walkable[cell] || open[cell] || pocket[cell]) continue;
        // Flood this component so it is reported once, with its extent.
        let minX = cols;
        let minY = rows;
        let maxX = 0;
        let maxY = 0;
        let area = 0;
        const queue = [cell];
        pocket[cell] = 1;
        for (let head = 0; head < queue.length; head++) {
            const at = queue[head];
            const gx = at % cols;
            const gy = (at - gx) / cols;
            area++;
            minX = Math.min(minX, gx);
            maxX = Math.max(maxX, gx);
            minY = Math.min(minY, gy);
            maxY = Math.max(maxY, gy);
            for (const next of [
                gx > 0 ? at - 1 : -1,
                gx < cols - 1 ? at + 1 : -1,
                gy > 0 ? at - cols : -1,
                gy < rows - 1 ? at + cols : -1,
            ]) {
                if (next >= 0 && walkable[next] && !pocket[next]) {
                    pocket[next] = 1;
                    queue.push(next);
                }
            }
        }
        // One body's worth of cells is a corner the flood could not turn, not
        // a pocket. Two tiles square is the smallest thing a player could be
        // stranded in.
        if (area * step * step < 32 * 32) continue;
        // A station inside a pocket is the Whiscash Pond failure itself, and
        // the one finding here that is a bug on its own terms.
        const stranded = (fixture.stations ?? []).filter(station => {
            const gx = Math.floor(station.x / step);
            const gy = Math.floor((station.y + 8) / step);
            return gx >= minX && gx <= maxX && gy >= minY && gy <= maxY &&
                !!pocket[gy * cols + gx];
        });
        findings.push({
            kind: 'pocket',
            where: `(${minX * step},${minY * step})–(${maxX * step},${maxY * step})`,
            detail:
                `${Math.round(area * step * step)}px² of walkable ground no player can reach` +
                (stranded.length ? ` — STRANDS ${stranded.map(s => s.name).join(', ')}` : ''),
        });
    }

    const counts = findings.reduce<Record<string, number>>((acc, finding) => {
        acc[finding.kind] = (acc[finding.kind] ?? 0) + 1;
        return acc;
    }, {});
    const tileLayered = map.layers.some(
        layer => layer.type === 'tilelayer' && layer.name !== 'Below Player',
    );
    console.info(
        `\n${run.name} (${fixture.mapWidth}×${fixture.mapHeight}px, ${fixture.colliders.length} colliders, ` +
            `flooded from ${typeof run.spawn === 'string' ? run.spawn : 'the descriptor spawn'} ` +
            `at ${spawn.x},${spawn.y})` +
            (tileLayered ? '' : ' — image-layer map, `unpainted` cannot be asked of it'),
    );
    if (!findings.length) {
        console.info('  nothing to report');
        continue;
    }
    console.info(
        `  ${Object.entries(counts)
            .map(([kind, n]) => `${n} ${kind}`)
            .join(', ')}`,
    );
    for (const finding of findings) {
        console.info(`  ${finding.kind.padEnd(11)} ${finding.where.padEnd(24)} ${finding.detail}`);
    }
}
