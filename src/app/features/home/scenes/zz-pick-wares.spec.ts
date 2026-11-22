import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { STATION_RADIUS, campSolidBoxes, mapReach, reachGrid } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { campYardSquare } from '../view-3d/camp/camp-heightfield';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import { FRIEND_PLOT_SIGNS, friendPlotKey } from '../config/friend-plots';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import { yardOrigin } from './base-ground';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';

function marker(id: TerrainId, name: string) {
    const p = terrainObstacles(id).stations?.find(s => s.name === name)!;
    return { x: p.x, y: p.y };
}
const box = (at: { x: number; y: number }) => ({ x: at.x - 24, y: at.y - 14, w: 48, h: 32 });
const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

it('picks', () => {
    const out: Record<string, unknown> = {};
    const bodies = [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(b => b.box)];
    for (const terrain of TERRAINS.filter(t => ['forest','cliff','cavestop','snow','canyon','spring','garden'].includes(t.id))) {
        const id = terrain.id;
        const fx = terrainObstacles(id);
        const door = marker(id, 'house');
        const spawn = marker(id, 'spawn');
        const sign = marker(id, 'sign');
        const exit = fx.exits!.find(r => r.name === 'hub')!;
        const solids = campSolidBoxes(id, door);
        const targets: PromptTarget[] = [
            { key: 'door', ...door }, { key: 'sign', ...sign },
            ...(terrain.water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
            ...FRIEND_PLOT_SIGNS[id].map((p, s) => ({ key: friendPlotKey(s), ...p })),
            ...campPickupsFor(id).map(n => ({ key: `pickup:${n.id}`, x: n.x, y: n.y })),
        ];
        const yards = [4, 3, 2, 1].map(tier => {
            const size = exteriorSize(tier); const o = yardOrigin(door, tier, size);
            return { tier, rect: { x: o.x, y: o.y, w: size.w * CELL_PX, h: size.h * CELL_PX } };
        });
        const big = campYardSquare(door);
        const base = reachGrid(fx, spawn, undefined, solids);
        const baseOpen = base.open.reduce((a, b) => a + b, 0);
        const exitCells = (r: ReturnType<typeof mapReach>) => {
            let n = 0;
            for (let yy = exit.y - 24; yy < exit.y + exit.h + 24; yy += 4) for (let xx = exit.x - 24; xx < exit.x + exit.w + 24; xx += 4) if (r.standable({ x: xx, y: yy })) n++;
            return n;
        };
        const exitBase = bodies.map(body => exitCells(mapReach(fx, spawn, body, solids)));
        const colliders = fx.colliders.filter((c: any) => c.kind !== 'circle' || true) as any[];
        let pick: unknown = null;
        const pre: Record<string, number> = {};
        const why: Record<string, number> = {};
        for (let mode = 0; mode < 3 && !pick; mode++) {
        const sep = mode < 2 ? STATION_RADIUS : 36;
        const skip = (k: string) => { pre[k] = (pre[k] ?? 0) + 1; };
        const cands: { at: { x: number; y: number }; score: number; tier: number }[] = [];
        for (let y = 40; y < fx.mapHeight - 40; y += 4) {
            for (let x = 40; x < fx.mapWidth - 40; x += 4) {
                const at = { x, y };
                const b = box(at);
                // Approach spot in front, on the road side.
                const front = { x, y: y + 26 };
                if (!base.open[base.cellAt(front)]) { skip('front'); continue; }
                const cb = mode === 0 ? b : { x: b.x, y: b.y + 18, w: b.w, h: b.h - 18 };
                const overlaps = (fx.colliders as any[]).some(c => c.kind === 'circle'
                    ? Math.hypot(Math.min(Math.max(c.cx, cb.x), cb.x + cb.w) - c.cx, Math.min(Math.max(c.cy, cb.y), cb.y + cb.h) - c.cy) < c.r
                    : hit(c, cb));
                if (overlaps) { skip('collider'); continue; }
                if (solids.some(s => hit(s, b))) { skip('house'); continue; }
                if (hit(mode < 2 ? { x: exit.x - 12, y: exit.y - 12, w: exit.w + 24, h: exit.h + 24 } : exit, b)) { skip('exit'); continue; }
                if ((mode < 2 ? Math.hypot(spawn.x - x, spawn.y - y) < 40 : hit({ x: b.x - 16, y: b.y - 24, w: b.w + 32, h: b.h + 40 }, { x: spawn.x, y: spawn.y, w: 1, h: 1 }))) { skip('spawn'); continue; }
                const near = targets.find(t => Math.hypot(t.x - x, t.y - y) < sep); if (near) { skip('near:' + near.key); continue; }
                // Art on the map
                if (y - 32 < 0 || x - 28 < 0 || x + 28 > fx.mapWidth) continue;
                const yardTier = yards.find(t => !hit(t.rect, { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 }))?.tier ?? 0;
                const outBig = !hit(big, b);
                const score = Math.hypot(sign.x - x, sign.y - y) + (outBig ? 0 : 400) + (4 - yardTier) * 400;
                cands.push({ at, score, tier: outBig ? 5 : yardTier });
            }
        }
        cands.sort((a, b) => a.score - b.score);
        (out as any)[id + ':t5'] = cands.filter(c => c.tier === 5).length;
        let tried = 0;
        const no = (k: string) => { why[k] = (why[k] ?? 0) + 1; return false; };
        for (const c of cands) {
            if (tried++ > 2000) break;
            const extra = [...solids, box(c.at)];
            const all = [...targets, { key: 'wares', ...c.at }];
            let ok = true;
            const g = reachGrid(fx, spawn, undefined, extra);
            const lost = baseOpen - g.open.reduce((a, b) => a + b, 0);
            // the box + default body (approx 16x? ) area in 2px cells
            if (lost > ((48 + 20) * (32 + 20)) / 4) ok = no('lost');
            for (const body of bodies) {
                if (!ok) break;
                const r = mapReach(fx, spawn, body, extra);
                for (const t of all) if (r.approach(t).octants.length === 0) { ok = no('reach:' + t.key + (body ? 'b' : '')); break; } else if (r.promptSpot(t.key, all) === null) { ok = no('spot:' + t.key); break; }
                if (!ok) break;
                if (ok && r.promptAt({ x: c.at.x, y: c.at.y + 26 }, all) !== 'wares') ok = no('front');
                const exitOk = exitCells(r) >= Math.min(1, exitBase[bodies.indexOf(body)]);
                if (ok && !exitOk) ok = no('exit');
            }
            if (ok) { pick = { ...c, lost, mode }; break; }
        }
        }
        out[id] = { big, exit, colliders: fx.colliders, pre, exitBase, why, pick, map: [fx.mapWidth, fx.mapHeight], sign, spawn, door };
        console.log(id, JSON.stringify(out[id]));
    }
    writeFileSync('/tmp/picker/picks.json', JSON.stringify(out, null, 1));
}, 1_800_000);
