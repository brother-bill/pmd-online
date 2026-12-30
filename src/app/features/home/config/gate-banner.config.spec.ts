import { describe, expect, it } from 'vitest';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import { yardPlotsUpTo, campYardLimit } from '../../../shared/config/home/yard-plots.config';
import { CAMPS } from '../../../shared/config/terrain-registry';
import type { CampId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { yardOrigin } from '../scenes/base-ground';
import { GATE_BANNER_SPOTS } from './gate-banner.config';
import { PLOT_SIGN_ART } from './road-sign';
import { WARES_STALLS, waresStallBox } from './wares-stall';

/** Where the Guild's banner stands on each camp, against the maps' own collision (doc 102 §4 idea 6). */

interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
/** The picture (`GUILD_GATE_BANNER_SIZE`, the town's) over its foot, and the post on the ground. */
const pictureAt = ({ x, y }: { x: number; y: number }): Box => ({ x: x - 15.5, y: y - 62, w: 31, h: 62 });
const postAt = ({ x, y }: { x: number; y: number }): Box => ({ x: x - 3, y: y - 3, w: 6, h: 4 });

describe.each(CAMPS.map(camp => camp.id as CampId))('the Guild\'s banner on %s', id => {
    const map = terrainObstacles(id);
    const at = GATE_BANNER_SPOTS[id];
    const point = (name: string) => map.stations!.find(station => station.name === name)!;

    it('stands whole on the painting, on open ground, beside the road in', () => {
        const picture = pictureAt(at);
        expect(picture.x).toBeGreaterThanOrEqual(0);
        expect(picture.y).toBeGreaterThanOrEqual(0);
        expect(picture.x + picture.w).toBeLessThanOrEqual(map.mapWidth);
        for (const wall of map.colliders) {
            if (wall.kind === 'rect') expect(overlaps(wall, postAt(at)), JSON.stringify(wall)).toBe(false);
            else expect(Math.hypot(wall.cx - at.x, wall.cy - at.y), JSON.stringify(wall)).toBeGreaterThan(wall.r + 3);
        }
        const sign = point('sign');
        expect(Math.hypot(sign.x - at.x, sign.y - at.y)).toBeLessThanOrEqual(70);
    });

    it('covers neither the sign, the stall, a pickup nor whoever arrives, and no yard reaches its post', () => {
        const picture = pictureAt(at);
        const sign = point('sign');
        expect(overlaps(picture, { x: sign.x - PLOT_SIGN_ART.w / 2, y: sign.y - PLOT_SIGN_ART.feetRow, w: PLOT_SIGN_ART.w, h: PLOT_SIGN_ART.feetRow })).toBe(false);
        expect(overlaps(picture, waresStallBox(WARES_STALLS[id]))).toBe(false);
        for (const { x, y } of campPickupsFor(id)) expect(overlaps(picture, { x: x - 8, y: y - 8, w: 16, h: 16 })).toBe(false);
        // Drawn over a walker only when they stand above its foot.
        const spawn = point('spawn');
        expect(at.y < spawn.y || !overlaps(picture, { x: spawn.x - 12, y: spawn.y - 24, w: 24, h: 24 })).toBe(true);
        for (const { w, h } of yardPlotsUpTo(campYardLimit(id))) {
            const origin = yardOrigin(point('house'), 0, { w, h });
            expect(overlaps(postAt(at), { ...origin, w: w * CELL_PX, h: h * CELL_PX }), `${w}×${h}`).toBe(false);
        }
    });
});
