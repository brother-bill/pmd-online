/**
 * Holds the title crowd to the square's colliders:
 *
 *   node scripts/title-film/page/variants/town-r3/check-crowd.mjs
 *
 * Every standing spot and every ground path (sampled every 2 px, inside the
 * visible map x 180–850, y 150–530) must keep a 10×5 feet box clear of the
 * `obstacles` and `canopy` layers of public/maps/square.json, and stand
 * clear of the shopkeepers. Exits non-zero with a list when anything fails.
 */

import { OBSTACLES, CANOPY } from './square-collide.js';
import { STANDING, WALKERS, KEEPERS_EXTRA } from './crowd-data.js';

const KEEPERS = [[280, 237], [304, 237], [388, 264], [653, 259], [773, 260], [324, 484], [653, 476], [476, 340], [494, 389], [547, 389], [520, 390], [404, 323], [432, 318], ...KEEPERS_EXTRA.map(k => [k[1], k[2]])];
const R = [...OBSTACLES, ...CANOPY];
const hit = (x, y) => R.some(([rx, ry, rw, rh]) => x - 5 < rx + rw && x + 5 > rx && y - 3 < ry + rh && y + 2 > ry);
const visible = (x, y) => x > 180 && x < 850 && y > 150 && y < 530;

const bad = [];
for (const [name, x, y] of STANDING) {
    if (hit(x, y)) bad.push(`${name} stands in a collider at ${x},${y}`);
    for (const [kx, ky] of KEEPERS) if (Math.hypot(kx - x, ky - y) < 16) bad.push(`${name} stands on a keeper at ${kx},${ky}`);
}
for (const w of WALKERS) {
    for (let i = 0; i < w.path.length - 1; i++) {
        const [ax, ay] = w.path[i];
        const [bx, by] = w.path[i + 1];
        const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2);
        for (let k = 0; k <= n; k++) {
            const x = ax + ((bx - ax) * k) / n;
            const y = ay + ((by - ay) * k) / n;
            if (visible(x, y) && hit(x, y)) {
                bad.push(`${w.name} walks through a collider at ${x.toFixed(0)},${y.toFixed(0)}`);
                break;
            }
        }
    }
}
if (bad.length) {
    console.error(bad.join('\n'));
    process.exit(1);
}
console.log(`crowd clear: ${STANDING.length} standing, ${WALKERS.length} walkers`);
