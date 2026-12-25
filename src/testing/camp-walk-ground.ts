import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';

import { readDistrictMap, type MapPoint, type MapRect } from '../app/core/scenes/district-kit/district-map';
import type { CampId } from '../app/shared/config/camp-id';
import { terrainFor } from '../app/shared/config/terrain-registry';
import { graphicsPreset } from '../app/shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../app/shared/lib/home-layout/placement';
import { CAMP_3D } from '../app/features/home/config/camp-3d.config';
import { campBiome } from '../app/features/home/config/camp-biome.config';
import { layoutBiome, type CampLayout } from '../app/features/home/config/camp-layout';
import { layoutLook } from '../app/features/home/config/camp-layout-look.config';
import { campSceneryFor, SCENERY_FOOTPRINT } from '../app/features/home/config/camp-scenery.config';
import { CAMP_WALK, campPieceSolid } from '../app/features/home/config/camp-walk.config';
import { LEADER_WORLD } from '../app/features/home/config/model-scale.config';
import { yardOrigin } from '../app/features/home/scenes/base-ground';
import { campGround, campPlotFacts } from '../app/features/home/scenes/yard-camp-view';
import { CAMP_CROWNS } from '../app/features/home/view-3d/camp/camp-3d-crowns';
import { CampFoliage, FULL_FOLIAGE } from '../app/features/home/view-3d/camp/camp-3d-foliage';
import { campCoverKeepOut } from '../app/features/home/view-3d/camp/camp-3d-grass';
import { foliageUniforms } from '../app/features/home/view-3d/camp/camp-3d-materials';
import { campSceneryPlacements, footprintPoints, type SceneryPlacement } from '../app/features/home/view-3d/camp/camp-3d-scenery';
import { decodeCampHeightfield } from '../app/features/home/view-3d/camp/camp-heightfield';
import { campWorld, type CampWorld } from '../app/features/home/view-3d/camp/camp-world';
import { readGrayPng } from './gray-png';
import { terrainMapJson, terrainObstacles } from './home-zone-maps';
import { type ObstacleFixture, type ReachGrid } from './station-reach';

/**
 * The ground a walker has on a base camp in 3D (`CAMP_WALK`, doc 67 §5.4),
 * worked out from what the camp DRAWS: the map's walls, less every part of
 * them that is level dry lawn with nothing tall on it, and less every
 * standing prop low enough to step on.
 *
 * Never game code: `camp-walk-ground.spec.ts` works it out and holds
 * `camp-walk-ground.generated.ts` to it as a file snapshot, which
 * `pnpm run emit:camp-walk-ground` writes.
 */

/** The seven base camps. */
export const WALK_CAMPS: readonly CampId[] = ['forest', 'cavestop', 'spring', 'snow', 'garden', 'cliff', 'canyon'];

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** The grid the ground is worked out on, px: the reach flood's own. */
const STEP = 2;
/** The walker's box, px. */
const BODY = 16;

export interface CampWalkGround {
    /** Every solid box a walker meets, in place of the map's own. */
    readonly solids: MapRect[];
    /** The camp's world, for a spec that asks about the ground. */
    readonly world: CampWorld;
    readonly placements: readonly SceneryPlacement[];
    readonly spawn: MapPoint;
    /** The low props that were solid and are stepped on. */
    readonly stepped: readonly string[];
    /** The standing props that stay solid, with the box each has now. */
    readonly standing: readonly { readonly id: string; readonly was: MapRect; readonly now: MapRect }[];
}

/** A camp's world as its view builds it, a bare yard of `tier`'s size on it. */
function campStage(camp: CampId, tier: number, biome = campBiome(camp)) {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`)));
    const ground = campGround(terrainFor(camp), readDistrictMap(terrainMapJson(camp)));
    if (!ground) throw new Error(`${camp}.json has no house point`);
    const size = exteriorSize(tier);
    const facts = campPlotFacts(ground, { origin: yardOrigin(ground.door, 0, size), size, room: { id: EXTERIOR_ID, ...size, placed: [] }, dressing: [] }, null);
    return { facts, world: campWorld(field, facts, biome.world) };
}

/** A trunk or a boulder of the forest inside the camp: its middle and its foot's radius, painting px. */
export interface CampTrunk {
    readonly x: number;
    readonly y: number;
    readonly r: number;
}

/**
 * Every tree and every rock over the height rule that the forest draws inside
 * a camp, at its full setting: seeded, so the same on every client. A plant
 * is not here: it is walked through.
 */
export function campTrunks(camp: CampId, tier = 0, biome = campBiome(camp)): CampTrunk[] {
    const { facts, world } = campStage(camp, tier, biome);
    const px = (v: number) => v / world.field.worldPerPx;
    const foliage = new CampFoliage(world, foliageUniforms(), FULL_FOLIAGE, biome, [], { seed: camp, keepOut: campCoverKeepOut(facts, world), crowns: CAMP_CROWNS });
    foliage.applyGraphics(graphicsPreset('ultra'));
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const v = new THREE.Vector3();
    const out: CampTrunk[] = [];
    for (const mesh of foliage.group.children) {
        if (!(mesh instanceof THREE.InstancedMesh) || !/tree-bark|rock/.test(mesh.name)) continue;
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            m.decompose(at, turn, scale);
            if (world.campDistance(at.x, at.z) > 0) continue;
            // Its reach up to a walker's head, and its top.
            let r = 0;
            let top = 0;
            for (let k = 0; k < position.count; k++) {
                v.fromBufferAttribute(position, k);
                if (v.y * scale.y < LEADER_WORLD) r = Math.max(r, Math.hypot(v.x, v.z) * scale.x);
                top = Math.max(top, v.y * scale.y);
            }
            if (at.y + top - world.heightAt(at.x, at.z) > CAMP_WALK.solidAboveL * LEADER_WORLD) out.push({ x: px(at.x), y: px(at.z), r: px(r) * CAMP_WALK.trunkFoot });
        }
    }
    foliage.dispose();
    return out;
}

/** A piece's highest point over the ground at its middle, world units. */
export function pieceTop(p: SceneryPlacement, world: CampWorld): number {
    return p.y + p.height - world.heightAt(p.x, p.z);
}

/** The box round a piece's ground contact, painting px, on even px. */
function footBox(pieces: readonly SceneryPlacement[], worldPerPx: number): MapRect {
    const at = pieces.flatMap(p => footprintPoints(p, SCENERY_FOOTPRINT[p.kind].base, 1)).map(q => ({ x: q.x / worldPerPx, y: q.z / worldPerPx }));
    const x = Math.floor(Math.min(...at.map(q => q.x)) / STEP) * STEP;
    const y = Math.floor(Math.min(...at.map(q => q.y)) / STEP) * STEP;
    return {
        x, y,
        w: Math.ceil(Math.max(...at.map(q => q.x)) / STEP) * STEP - x,
        h: Math.ceil(Math.max(...at.map(q => q.y)) / STEP) * STEP - y,
    };
}

function within(a: MapRect, b: MapRect): MapRect {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

const sameBox = (a: MapRect, b: MapRect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Each camp's answer, worked out once: a second or so of flooding, which several specs read. */
const grounds = new Map<CampId, CampWalkGround>();
export function campWalkGround(camp: CampId): CampWalkGround {
    const known = grounds.get(camp) ?? workOutGround(camp);
    grounds.set(camp, known);
    return known;
}

function workOutGround(camp: CampId): CampWalkGround {
    const fixture = terrainObstacles(camp);
    const { mapWidth: width, mapHeight: height } = fixture;
    const walls = fixture.colliders.map(c => {
        if (c.kind !== 'rect') throw new Error(`${camp}: a wall that is not a rect`);
        return { x: c.x, y: c.y, w: c.w, h: c.h };
    });
    const spawn = readDistrictMap(terrainMapJson(camp)).anchors.get('spawn')!;
    const { world } = campStage(camp, 0);
    const { worldPerPx } = world.field;
    const placements = campSceneryPlacements(campSceneryFor(camp), world);
    const solid = (p: SceneryPlacement) => campPieceSolid(p.kind, pieceTop(p, world));

    // The props on a map box of their own: a low one's box goes, a tall one's shrinks to its drawn foot.
    const props = new Map<MapRect, SceneryPlacement[]>();
    for (const p of placements) if (p.solid) props.set(p.solid, [...props.get(p.solid) ?? [], p]);
    const standing: { id: string; was: MapRect; now: MapRect }[] = [];
    const stepped: string[] = [];
    for (const [was, pieces] of props) {
        const id = pieces[0].id.split(':')[0];
        if (pieces.some(solid)) standing.push({ id, was, now: within(was, footBox(pieces, worldPerPx)) });
        else stepped.push(id);
    }
    const isProp = (wall: MapRect) => [...props.keys()].some(box => sameBox(box, wall));
    // A strip across the whole painting is the camp's border.
    const border = walls.filter(w => w.w >= width || w.h >= height);
    const kept = [...border, ...standing.map(s => s.now)];
    // Ground a wall holds and keeps: a named stretch of the camp's edge, and what is drawn tall
    // there (a boulder in the meadow, a bridge's rails). Only ever inside a wall, so nothing the map left open closes.
    const held = [
        ...(CAMP_WALK.closed[camp] ?? []),
        ...campTrunks(camp).map(({ x, y, r }) => ({ x: x - r, y: y - r, w: r * 2, h: r * 2 })),
        // The painting's own trees, each on its trunk's map box.
        ...(campBiome(camp).forest.anchors ?? []).map(at => ({ x: at.x - BODY / 2, y: at.y - BODY / 2, w: BODY, h: BODY })),
        ...placements.filter(p => !p.solid && (p.walkOver === undefined ? solid(p) : SCENERY_FOOTPRINT[p.kind].walkOver!.deck !== undefined))
            .flatMap(p => (p.walkOver === undefined ? [footBox([p], worldPerPx)] : railBoxes(p, worldPerPx))),
    ];
    const inWall = walls.filter(w => !isProp(w));

    const cols = Math.ceil(width / STEP);
    const rows = Math.ceil(height / STEP);
    const covered = (rects: readonly MapRect[], x: number, y: number) => rects.some(r => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
    // Ground a wall may give up: level, dry, off the bank and off the painting's edge.
    const wetAt = (x: number, y: number) => {
        const [wx, wz] = [x * worldPerPx, y * worldPerPx];
        return world.pondField(wx, wz) < 1 || world.riverCutAt(wx, wz) > 0 || world.fallAt(wx, wz) > 0;
    };
    const { edgePx, shorePx } = CAMP_WALK;
    const shore = [[0, 0], [shorePx, 0], [-shorePx, 0], [0, shorePx], [0, -shorePx], [shorePx, shorePx], [-shorePx, shorePx], [shorePx, -shorePx], [-shorePx, -shorePx]] as const;
    const bankAt = (x: number, y: number) => world.onBank(x * worldPerPx, y * worldPerPx);
    const dryAt = (x: number, y: number, slope: number) => x > edgePx && y > edgePx && x < width - edgePx && y < height - edgePx
        && world.field.slopeAt(x, y) <= slope
        && !shore.some(([dx, dy]) => wetAt(x + dx, y + dy));
    // Asked once a heightmap texel, of its corners and its middle: the wall keeps whole texels, so its edge runs in long lines.
    const { texelPx } = world.field;
    const byTexel = (ask: (x: number, y: number) => boolean) => {
        const known = new Map<number, boolean>();
        return (x: number, y: number): boolean => {
            const [i, j] = [Math.floor(x / texelPx), Math.floor(y / texelPx)];
            const key = j * cols + i;
            let open = known.get(key);
            if (open === undefined) {
                open = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].every(([u, v]) => ask((i + u) * texelPx, (j + v) * texelPx));
                known.set(key, open);
            }
            return open;
        };
    };
    // Everything the walker's box can sweep from the arrival point is ground; all the rest is wall.
    const sweptOver = (opens: (x: number, y: number) => boolean) => {
        const shut = new Uint8Array(cols * rows);
        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const x = gx * STEP + STEP / 2;
                const y = gy * STEP + STEP / 2;
                if (covered(kept, x, y) || (covered(inWall, x, y) && (covered(held, x, y) || !opens(x, y)))) shut[gy * cols + gx] = 1;
            }
        }
        return sweep(shut, cols, rows, spawn);
    };
    const lawn = byTexel((x, y) => !bankAt(x, y) && dryAt(x, y, CAMP_3D.maxWalkSlope));
    let swept = sweptOver(lawn);
    const bankPx = CAMP_WALK.bank.px[camp];
    if (bankPx !== undefined) {
        const level = swept;
        const reach = Math.ceil(bankPx / STEP);
        const beside = (x: number, y: number) => {
            const [cx, cy] = [Math.floor(x / STEP), Math.floor(y / STEP)];
            for (let gy = Math.max(0, cy - reach); gy <= Math.min(rows - 1, cy + reach); gy++) {
                for (let gx = Math.max(0, cx - reach); gx <= Math.min(cols - 1, cx + reach); gx++) {
                    if (level[gy * cols + gx] && Math.hypot(gx - cx, gy - cy) <= reach) return true;
                }
            }
            return false;
        };
        const foot = byTexel((x, y) => dryAt(x, y, CAMP_WALK.bank.slope) && beside(x, y));
        swept = sweptOver((x, y) => lawn(x, y) || foot(x, y));
    }
    return { solids: boxes(swept, cols, rows), world, placements, spawn, stepped, standing };
}

/** The camps laid out by hand (`camp-layouts/`), which the game draws wherever it has the packs. */
export const LAID_CAMPS = ['forest', 'cavestop', 'cliff'] as const satisfies readonly CampId[];

export function campLayout(camp: (typeof LAID_CAMPS)[number]): CampLayout {
    return JSON.parse(readFileSync(join(APP_ROOT, `src/app/features/home/config/camp-layouts/${camp}.json`), 'utf8')) as CampLayout;
}

/** A laid-out camp's biome and its world, as its view builds them; the ground is the same in every season. */
export function laidStage(camp: (typeof LAID_CAMPS)[number]) {
    const layout = campLayout(camp);
    const biome = layoutBiome(layoutLook(camp, 'summer', campBiome(camp)), layout);
    return { layout, biome, ...campStage(camp, 0, biome) };
}

/** Is (x, y) inside a polygon of flat px pairs? */
export function insideOutline(outline: readonly number[], x: number, y: number): boolean {
    let inside = false;
    for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
        const [ax, ay, bx, by] = [outline[i], outline[i + 1], outline[j], outline[j + 1]];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
}

/** The share of a bridge's width that is planks; the rest is its two rails. */
const DECK_SHARE = 0.72;

/**
 * The walked ground of a camp laid out by hand: open where the map left it
 * open or the layout draws level, dry ground, never through a laid piece a
 * walker bumps into, a trunk of the wood behind, water or a steep bank; and
 * over a bridge between its rails.
 */
export function laidWalkGround(camp: (typeof LAID_CAMPS)[number]): MapRect[] {
    const known = laidGrounds.get(camp) ?? workOutLaid(camp);
    laidGrounds.set(camp, known);
    return known;
}
const laidGrounds = new Map<CampId, MapRect[]>();

function workOutLaid(camp: (typeof LAID_CAMPS)[number]): MapRect[] {
    const { layout, biome, world } = laidStage(camp);
    const { worldPerPx } = world.field;
    const fixture = terrainObstacles(camp);
    const { mapWidth: width, mapHeight: height } = fixture;
    const walls = fixture.colliders.flatMap(c => (c.kind === 'rect' ? [{ x: c.x, y: c.y, w: c.w, h: c.h }] : []));
    const spawn = readDistrictMap(terrainMapJson(camp)).anchors.get('spawn')!;
    // The old props' own boxes go with them; the layout's outlines stand instead.
    const props = campSceneryPlacements(campSceneryFor(camp), campStage(camp, 0).world).flatMap(p => (p.solid ? [p.solid] : []));
    const inWall = walls.filter(w => !props.some(box => sameBox(box, w)));
    const border = walls.filter(w => w.w >= width || w.h >= height);
    const solids = (layout.solids ?? []).map(outline => {
        const xs = outline.filter((_, i) => i % 2 === 0);
        const ys = outline.filter((_, i) => i % 2 === 1);
        return { outline, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const trunks = campTrunks(camp, 0, biome);
    const decks = (layout.decks ?? []).map(d => {
        const rail = ((1 - DECK_SHARE) / 2) * (d.along === 'x' ? d.h : d.w);
        return { ...d, on: d.along === 'x' ? { x: d.x, y: d.y + rail, w: d.w, h: d.h - rail * 2 } : { x: d.x + rail, y: d.y, w: d.w - rail * 2, h: d.h } };
    });
    const on = (r: MapRect, x: number, y: number) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
    const { edgePx, shorePx } = CAMP_WALK;
    const wet = (x: number, y: number) => {
        const [wx, wz] = [x * worldPerPx, y * worldPerPx];
        return world.pondField(wx, wz) < 1 || world.riverCutAt(wx, wz) > 0.06 || world.fallAt(wx, wz) > 0;
    };
    const high = (x: number, y: number) => world.heightAt(x * worldPerPx, y * worldPerPx);
    const slope = (x: number, y: number) => Math.hypot(high(x + 4, y) - high(x - 4, y), high(x, y + 4) - high(x, y - 4)) / (8 * worldPerPx);
    const steepest = CAMP_WALK.bank.px[camp] === undefined ? CAMP_3D.maxWalkSlope : CAMP_WALK.bank.slope;
    const cols = Math.ceil(width / STEP);
    const rows = Math.ceil(height / STEP);
    const shut = new Uint8Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
            const x = gx * STEP + STEP / 2;
            const y = gy * STEP + STEP / 2;
            const deck = decks.find(d => on(d, x, y));
            const open = deck ? on(deck.on, x, y)
                : !border.some(r => on(r, x, y))
                    && !solids.some(s => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 && insideOutline(s.outline, x, y))
                    && !trunks.some(t => Math.hypot(t.x - x, t.y - y) < t.r)
                    && !wet(x, y)
                    && (!inWall.some(r => on(r, x, y)) || (x > edgePx && y > edgePx && x < width - edgePx && y < height - edgePx
                        && ![[shorePx, 0], [-shorePx, 0], [0, shorePx], [0, -shorePx]].some(([dx, dy]) => wet(x + dx, y + dy))
                        && slope(x, y) <= steepest));
            if (!open) shut[gy * cols + gx] = 1;
        }
    }
    return boxes(sweep(shut, cols, rows, spawn), cols, rows);
}

/** A bridge's two rail bands: its footprint outside its deck, end to end. */
function railBoxes(p: SceneryPlacement, worldPerPx: number): MapRect[] {
    const deck = p.hz * SCENERY_FOOTPRINT[p.kind].walkOver!.deck!;
    const px = (v: number) => Math.round(v / worldPerPx / STEP) * STEP;
    const x = px(p.x - p.hx);
    const w = px(p.x + p.hx) - x;
    return [
        { x, y: px(p.z - p.hz), w, h: px(p.z - deck) - px(p.z - p.hz) },
        { x, y: px(p.z + deck), w, h: px(p.z + p.hz) - px(p.z + deck) },
    ];
}

/** 1 on every cell the walker's box covers from somewhere it can walk to. */
function sweep(shut: Uint8Array, cols: number, rows: number, spawn: MapPoint): Uint8Array {
    const n = BODY / STEP;
    // Summed shut cells, so a box's fit is four reads.
    const sum = new Uint32Array((cols + 1) * (rows + 1));
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            sum[(y + 1) * (cols + 1) + x + 1] = shut[y * cols + x] + sum[y * (cols + 1) + x + 1] + sum[(y + 1) * (cols + 1) + x] - sum[y * (cols + 1) + x];
        }
    }
    const fits = (x: number, y: number) => x >= 0 && y >= 0 && x + n <= cols && y + n <= rows
        && sum[(y + n) * (cols + 1) + x + n] - sum[y * (cols + 1) + x + n] - sum[(y + n) * (cols + 1) + x] + sum[y * (cols + 1) + x] === 0;
    // The sprite's box is 16 px square, its top on the sprite's y (`walker-body.ts`).
    const start = Math.round((spawn.y) / STEP) * cols + Math.round((spawn.x - BODY / 2) / STEP);
    const seen = new Uint8Array(cols * rows);
    const queue = [start];
    seen[start] = 1;
    const out = new Uint8Array(cols * rows);
    for (let head = 0; head < queue.length; head++) {
        const x = queue[head] % cols;
        const y = (queue[head] - x) / cols;
        for (let dy = 0; dy < n; dy++) out.fill(1, (y + dy) * cols + x, (y + dy) * cols + x + n);
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            if (!fits(nx, ny) || seen[ny * cols + nx]) continue;
            seen[ny * cols + nx] = 1;
            queue.push(ny * cols + nx);
        }
    }
    return out;
}

/** The cells that are not ground as few rects as a greedy cut makes of them, px. */
function boxes(ground: Uint8Array, cols: number, rows: number): MapRect[] {
    const done = ground.slice();
    const out: MapRect[] = [];
    // A rect may lie over wall already covered, so the pieces run long; it may never lie on ground.
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            if (done[y * cols + x]) continue;
            let best = { w: 0, h: 0 };
            let widest = cols - x;
            for (let h = 1; y + h <= rows && widest > 0; h++) {
                let w = 0;
                while (w < widest && !ground[(y + h - 1) * cols + x + w]) w++;
                widest = w;
                if (w * h > best.w * best.h) best = { w, h };
            }
            for (let dy = 0; dy < best.h; dy++) done.fill(1, (y + dy) * cols + x, (y + dy) * cols + x + best.w);
            out.push({ x: x * STEP, y: y * STEP, w: best.w * STEP, h: best.h * STEP });
        }
    }
    return out;
}

/** A camp's obstacle fixture with the walker's own solids in place of the map's walls. */
export function walkFixture(camp: CampId, solids: readonly MapRect[]): ObstacleFixture {
    return { ...terrainObstacles(camp), colliders: solids.map(box => ({ kind: 'rect' as const, ...box })) };
}

/** Square px of cells a flood reached. */
export function reachedPx(grid: ReachGrid): number {
    return grid.open.reduce((sum, cell) => sum + cell, 0) * grid.step * grid.step;
}


/** `camp-walk-ground.generated.ts`'s text. */
export function walkGroundFile(camps: readonly (readonly [CampId, readonly MapRect[]])[], laid: readonly (readonly [CampId, readonly MapRect[]])[]): string {
    const table = (rows: typeof camps) => rows.map(([camp, solids]) => {
        const quads = solids.map(({ x, y, w, h }) => `[${x}, ${y}, ${w}, ${h}]`);
        const lines: string[] = [];
        for (let i = 0; i < quads.length; i += 6) lines.push(`        ${quads.slice(i, i + 6).join(', ')},`);
        return `    ${camp}: [\n${lines.join('\n')}\n    ],`;
    }).join('\n');
    return `// AUTO-GENERATED from the maps, the heightmaps, the forest, the scenery rows and the camps' layouts (src/testing/camp-walk-ground.ts).
// Do not edit: run \`pnpm run emit:camp-walk-ground\`.

import type { CampId } from '../../../shared/config/camp-id';

/** Solid boxes, painting px: x, y, w, h. */
type Solids = readonly (readonly [number, number, number, number])[];

/**
 * Every solid box a walker meets on each base camp in 3D: \`CAMP_WALK\`'s
 * rule on what the camp draws, in place of the map's own walls (doc 67 §5.4).
 */
export const CAMP_WALK_SOLIDS: Readonly<Record<CampId, Solids>> = {
${table(camps)}
};

/** The same on a camp laid out by hand (\`camp-layouts/\`), which is drawn wherever the game has the packs. */
export const CAMP_LAID_SOLIDS: Readonly<Partial<Record<CampId, Solids>>> = {
${table(laid)}
};
`;
}
