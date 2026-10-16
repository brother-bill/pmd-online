import { appendFileSync, readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES } from '../../../shared/config/house-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement } from '../../../shared/lib/home/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import { readDistrictMap } from '../district/district-map';
import type { MapPoint, MapRect, TiledMapJson } from '../district/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

// TEMPORARY probe (not committed): can the house, its tier-one yard and the
// friend-plot signs fit on each held map with the real helpers?
const HOUSE = HOUSES.find(h => h.id === 'house')!;
const TENT = HOUSES.find(h => h.id === 'tent')!;
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

function load(slug: string): ObstacleFixture {
    const map = readDistrictMap(JSON.parse(readFileSync(`/tmp/fh/held/zone-${slug}.json`, 'utf8')) as TiledMapJson);
    return { mapWidth: map.widthPx, mapHeight: map.heightPx, colliders: map.colliders };
}
function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function onGround(f: ObstacleFixture, r: MapRect): boolean {
    return r.x >= 0 && r.y >= 0 && r.x + r.w <= f.mapWidth && r.y + r.h <= f.mapHeight &&
        !f.colliders.some(c => c.kind === 'rect' && overlaps(r, c));
}
function yard(f: ObstacleFixture, door: MapPoint, reach: ReturnType<typeof mapReach>, box: { dx: number; dy: number }): number {
    const size = exteriorSize(1); const origin = yardOrigin(door, 1);
    const blockedGround = blockedYardCells({ size, origin, door, house: HOUSE, colliders: f.colliders, mapWidthPx: f.mapWidth, mapHeightPx: f.mapHeight });
    const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
    const flower = getFurnitureDef('flowers_town_3')!;
    for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w && room.placed.length < BALANCE.homeExteriorSlotsByTier[1]; x++) {
        const c = { x: origin.x + (x + 0.5) * CELL_PX - box.dx, y: origin.y + (y + 0.5) * CELL_PX - box.dy };
        if (!reach.standable(c)) continue;
        const item: PlacedItem = { instanceId: `f${x}${y}`, furnitureId: flower.id, layer: flower.layer, x, y, rot: 0 };
        if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length, blockedGround }, item).ok) room.placed.push(item);
    }
    return room.placed.length;
}

describe('fit probe', () => {
    for (const slug of (process.env.SLUGS ?? 'stratos-lookout,rainbow-peak,volcanic-pit').split(',')) {
        it(slug, () => {
            const f = load(slug);
            let widest = 0;
            for (let y = 0; y < f.mapHeight; y += 8) {
                let run = 0;
                for (let x = 0; x < f.mapWidth; x += 8) {
                    run = onGround(f, { x, y, w: 8, h: 8 }) ? run + 8 : 0;
                    widest = Math.max(widest, run);
                }
            }
            const lines: string[] = [`${slug}: widest walkable row ${widest}px; house solid ${houseSolidBox({ x: 0, y: 0 }, HOUSE).w}px`];
            let solidOk = 0, yardOk = 0, best = 0, signsBest = 0;
            for (let dy = 0; dy <= f.mapHeight; dy += 4) for (let dx = 0; dx <= f.mapWidth; dx += 4) {
                const door = { x: dx, y: dy };
                const art = houseArtBox(door, HOUSE);
                if (art.x < 0 || art.y < 0 || art.x + art.w > f.mapWidth || art.y + art.h > f.mapHeight) continue;
                const solid = houseSolidBox(door, HOUSE);
                if (!onGround(f, solid) || !onGround(f, houseSolidBox(door, TENT))) continue;
                solidOk++;
                const porch = { x: door.x, y: door.y + CELL_PX };
                let minYard = Infinity;
                for (const body of BODIES) {
                    let reach: ReturnType<typeof mapReach>;
                    try { reach = mapReach(f, porch, body.box, [solid]); } catch { minYard = 0; break; }
                    minYard = reach.standable(porch) ? Math.min(minYard, yard(f, door, reach, body.box)) : 0;
                }
                best = Math.max(best, minYard);
                if (minYard < 4) continue;
                yardOk++;
                // Friend-plot sign candidates: the friend-plot-reach rules, flooded from the porch.
                const reach = mapReach(f, porch, BODIES[0].box, [solid]);
                const size = exteriorSize(1); const origin = yardOrigin(door, 1);
                const strict: MapPoint[] = [], loose: MapPoint[] = [];
                for (let y = 28; y < f.mapHeight; y += 4) for (let x = 20; x <= f.mapWidth - 20; x += 4) {
                    const p = { x, y };
                    if (Math.hypot(p.x - door.x, p.y - door.y) < STATION_RADIUS) continue;
                    const inYard = p.x >= origin.x && p.x < origin.x + size.w * CELL_PX && p.y >= origin.y && p.y < origin.y + size.h * CELL_PX;
                    const behindHouse = p.x >= art.x && p.x < art.x + art.w && p.y >= art.y && p.y <= art.y + art.h;
                    if ((process.env.NO_OCCLUDE ? false : behindHouse) || reach.approach(p).octants.length === 0) continue;
                    if (!reach.standable(p) && !onGround(f, { x: p.x - 4, y: p.y - 4, w: 8, h: 8 })) continue;
                    loose.push(p);
                    if (!inYard && reach.standable({ x: p.x, y: p.y + CELL_PX })) strict.push(p);
                }
                const far = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y) >= STATION_RADIUS;
                let most = 0;
                for (let i = 0; i < strict.length && most < 4; i++) for (let j = i + 1; j < strict.length && most < 4; j++) {
                    if (!far(strict[i], strict[j])) continue;
                    most = Math.max(most, 2);
                    for (let k = j + 1; k < strict.length && most < 4; k++) {
                        if (!far(strict[i], strict[k]) || !far(strict[j], strict[k])) continue;
                        most = Math.max(most, 3);
                        if (loose.some(p => far(p, strict[i]) && far(p, strict[j]) && far(p, strict[k]))) most = 4;
                    }
                }
                signsBest = Math.max(signsBest, most);
                if (most >= 4) lines.push(`  door ${dx},${dy}: yard ${minYard}, friend signs + home sign fit`);
            }
            lines.push(`  doors with house+tent solid on painted ground: ${solidOk}; best tier-one yard there: ${best === -Infinity ? 0 : best}; doors with a 4-piece yard: ${yardOk}; most of (3 friend signs + home sign) placeable: ${signsBest}`);
            appendFileSync('/tmp/fh/probe.txt', lines.join('\n') + '\n');
        }, 600_000);
    }
});
