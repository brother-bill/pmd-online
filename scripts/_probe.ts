import { readFileSync } from 'node:fs';
import { mapReach } from '../src/testing/station-reach.ts';
const slug = process.argv[2];
const root = '/workspace/.claude/worktrees/fleet-job-3549/apps/pmd-online/';
const fx = JSON.parse(readFileSync(root + `src/testing/fixtures/zone-${slug}-obstacles.json`, 'utf8'));
const st = (n: string) => fx.stations.find((s: any) => s.name === n);
const spawn = st('spawn');
const body = { dx: 0, dy: 8, halfWidth: 8, halfHeight: 8 };
const door = st('house');
const extra = process.env.HOUSE ? [{ x: door.x - 40, y: door.y - 40, w: 80, h: 32 }] : [];
const r = mapReach(fx, spawn, body, extra);
const W = fx.mapWidth, H = fx.mapHeight;
let out = '';
for (let y = 0; y < H; y += 8) {
  let line = String(y).padStart(4) + ' ';
  for (let x = 0; x < W; x += 8) line += (extra.length && x + 4 >= extra[0].x && x + 4 < extra[0].x + 80 && y + 4 >= extra[0].y && y + 4 < extra[0].y + 32) ? 'H' : r.standable({ x: x + 4, y: y + 4 - 8 }) ? 'o' : '.';
  out += line + '\n';
}
console.log(out);
for (const n of ['house', 'sign', 'pond']) { const p = st(n); if (p) console.log(n, p, 'approach', JSON.stringify(r.approach(p))); }
if (process.argv[3]) {
  for (const a of process.argv.slice(3)) { const [x, y] = a.split(',').map(Number); console.log(a, 'standable', r.standable({ x, y }), 'walk', JSON.stringify(r.walk(spawn, { x, y }))); }
}
