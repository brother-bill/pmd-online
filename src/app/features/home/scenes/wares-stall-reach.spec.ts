import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { STATION_RADIUS, campSolidBoxes, houseFootBoxes, mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import type { MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../shared/config/balance.config';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import { CAMPS, HOME_ZONES, terrainFor } from '../../../shared/config/terrain-registry';
import type { CampId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import { FRIEND_PLOT_SIGNS, friendPlotKey } from '../config/friend-plots';
import {
    WARES_STALLS,
    WARES_STALL_ART,
    waresStallApproach,
    waresStallBox,
    waresStallFor,
} from '../config/wares-stall';
import { yardOrigin } from './base-ground';

/**
 * Can you walk up to Sudowoodo's stall, and does it leave the camp as it
 * was? (Owner playtest 2026-11-21: "somewhere that has space outside the
 * players base (the west road area)".)
 *
 * The stall's points are not on the maps (`wares-stall.ts` holds one per
 * camp), so this is the spec that says they were picked against the shipped
 * collision and still stand on it, by the rules that file's header lists.
 * The flood is the other camp reach specs', from the arrival spawn, for the
 * default walker and the roster's largest and smallest, with the house's
 * foot box and the stall's own box in (`campSolidBoxes`).
 */

const CAMP_IDS = CAMPS.map(camp => camp.id as CampId);

function marker(id: CampId, name: string): MapPoint {
    const point = terrainObstacles(id).stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

/** Every walk-up on the camp, the stall's last: what the prompt chooses among. */
function targets(id: CampId): PromptTarget[] {
    return [
        { key: 'door', ...marker(id, 'house') },
        { key: 'sign', ...marker(id, 'sign') },
        ...(terrainFor(id).water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
        ...FRIEND_PLOT_SIGNS[id].map((point, slot) => ({ key: friendPlotKey(slot), ...point })),
        ...campPickupsFor(id).map(node => ({ key: `pickup:${node.id}`, x: node.x, y: node.y })),
        { key: 'wares', ...WARES_STALLS[id] },
    ];
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** The yard's rectangle at `tier`, its smallest size, on the camp's door. */
function yardRect(id: CampId, tier: number): MapRect {
    const size = exteriorSize(tier);
    const origin = yardOrigin(marker(id, 'house'), tier, size);
    return { x: origin.x, y: origin.y, w: size.w * CELL_PX, h: size.h * CELL_PX };
}

const TIERS = BALANCE.yardRadiusByTier.map((_, tier) => tier);
const BODIES = [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(body => body.box)];

describe("Sudowoodo's stall stands somewhere you can shop at it (owner playtest 2026-11-21)", () => {
    it('every camp a base stands on has one, and no home zone does', () => {
        for (const id of CAMP_IDS) expect(waresStallFor(id), id).toEqual(WARES_STALLS[id]);
        for (const zone of HOME_ZONES) expect(waresStallFor(zone.id), zone.id).toBeNull();
    });

    it.each(CAMP_IDS)('%s: on the map with its art, clear of the walls, the house, the spawn and the road home', id => {
        const fixture = terrainObstacles(id);
        const at = WARES_STALLS[id];
        const box = waresStallBox(at);
        // The awning's top and both sheets' sides on the painting.
        expect(at.y + WARES_STALL_ART.back.dy, `${id} top`).toBeGreaterThanOrEqual(0);
        expect(at.x + WARES_STALL_ART.back.dx, `${id} left`).toBeGreaterThanOrEqual(0);
        expect(at.x + WARES_STALL_ART.back.dx + 56, `${id} right`).toBeLessThanOrEqual(fixture.mapWidth);
        expect(box.y + box.h, `${id} bottom`).toBeLessThanOrEqual(fixture.mapHeight);
        for (const collider of fixture.colliders) {
            const hit = collider.kind === 'circle'
                ? Math.hypot(
                    Math.min(Math.max(collider.cx, box.x), box.x + box.w) - collider.cx,
                    Math.min(Math.max(collider.cy, box.y), box.y + box.h) - collider.cy,
                ) < collider.r
                : overlaps(collider, box);
            expect(hit, `${id}: the stall stands in a wall (${JSON.stringify(collider)})`).toBe(false);
        }
        for (const house of houseFootBoxes(marker(id, 'house'))) {
            expect(overlaps(house, box), `${id}: the stall overlaps the house`).toBe(false);
        }
        const exit = fixture.exits!.find(rect => rect.name === 'hub')!;
        expect(overlaps({ x: exit.x - 12, y: exit.y - 12, w: exit.w + 24, h: exit.h + 24 }, box), `${id}: on the road home`).toBe(false);
        const spawn = marker(id, 'spawn');
        expect(Math.hypot(spawn.x - at.x, spawn.y - at.y), `${id}: on the spawn`).toBeGreaterThanOrEqual(40);
    });

    it.each(CAMP_IDS)('%s: at least one walk-up radius from every other walk-up', id => {
        const at = WARES_STALLS[id];
        for (const other of targets(id)) {
            if (other.key === 'wares') continue;
            expect(
                Math.hypot(other.x - at.x, other.y - at.y),
                `${id}: the stall and '${other.key}' inside one walk-up radius`,
            ).toBeGreaterThanOrEqual(STATION_RADIUS);
        }
    });

    it.each(CAMP_IDS)('%s: served from the ground in front of its counter, and every walk-up still offered', id => {
        const all = targets(id);
        const fixture = terrainObstacles(id);
        const exit = fixture.exits!.find(rect => rect.name === 'hub')!;
        const front = waresStallApproach(WARES_STALLS[id]);
        for (const body of BODIES) {
            // The house's foot box and the stall's own box both standing (`campSolidBoxes`).
            const reach = mapReach(fixture, marker(id, 'spawn'), body, campSolidBoxes(id, marker(id, 'house')));
            expect(reach.standable(front), `${id}: the counter's front`).toBe(true);
            expect(reach.promptAt(front, all), `${id}: the prompt at the counter`).toBe('wares');
            for (const target of all) {
                expect(reach.approach(target).octants.length, `${id}: '${target.key}' walled off`).toBeGreaterThan(0);
                expect(reach.promptSpot(target.key, all), `${id}: '${target.key}' never offered`).not.toBeNull();
            }
            // The way home stays open: ground the walker can stand on at the road's mouth.
            let open = false;
            for (let y = exit.y - 24; y < exit.y + exit.h + 24 && !open; y += 4) {
                for (let x = exit.x - 24; x < exit.x + exit.w + 24 && !open; x += 4) open = reach.standable({ x, y });
            }
            expect(open, `${id}: the road home is cut off`).toBe(true);
        }
    });

    it('stands outside the yard at every tier, but Spring, whose meadow is its yard from tier 3', () => {
        for (const id of CAMP_IDS) {
            const box = waresStallBox(WARES_STALLS[id]);
            for (const tier of TIERS) {
                const inside = overlaps(yardRect(id, tier), box);
                // Spring's pond bank and trees leave no ground outside its tier-3 and
                // tier-4 yards; the plot refuses the cells under the stall there.
                const allowed = id === 'spring' && tier >= 3;
                if (!allowed) expect(inside, `${id}: the stall in the tier-${tier} yard`).toBe(false);
            }
        }
        expect(overlaps(yardRect('spring', 3), waresStallBox(WARES_STALLS.spring))).toBe(true);
    });
});
