import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { colosseumBuildingLayout } from './colosseum-building';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { GUILD_GROUNDS_LAMPS, GUILD_GROUNDS_LAMP_LAYOUTS, GUILD_LAMP_SHEETS } from './guild-grounds-lamps';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';

/**
 * The Guild Grounds' street lamps (`guild-grounds-lamps.ts`). Their solids
 * are added at run time, so `north-obstacles.json` never sees them: every
 * flood here is the shipped map PLUS the lamps' solids (`extra`), on the
 * roster's largest and smallest walkers, as `colosseum-building.spec.ts`
 * does for the arena.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);
const SOLIDS = GUILD_GROUNDS_LAMP_LAYOUTS.map(lamp => lamp.solid);

function marker(name: string): { x: number; y: number } {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const SPAWN = marker(NORTH_DESCRIPTOR.spawns!['hub']);
const MAP_RECTS = FIXTURE.colliders.flatMap(c => (c.kind === 'rect' ? [{ x: c.x, y: c.y, w: c.w, h: c.h }] : []));

interface Rect { x: number; y: number; w: number; h: number }
function overlaps(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

describe('the Guild Grounds street lamps (owner 2026-10-27)', () => {
    it('stand each post on its foot, the lantern on the sheet, the solid round the foot', () => {
        for (const lamp of GUILD_GROUNDS_LAMP_LAYOUTS) {
            // The base's last painted row sits one row above the foot.
            expect(lamp.image.y + lamp.sheet.footRow, lamp.spot.id).toBe(lamp.spot.y);
            expect(lamp.image.x + lamp.sheet.footX, lamp.spot.id).toBe(lamp.spot.x);
            // The lantern is on the post's sheet, above the foot.
            expect(lamp.light.light.x).toBeGreaterThan(lamp.image.x);
            expect(lamp.light.light.x).toBeLessThan(lamp.image.x + lamp.image.w);
            expect(lamp.light.light.y).toBeLessThan(lamp.spot.y);
            // The square's collider: 16×8 straddling the foot.
            expect(lamp.solid).toEqual({ x: lamp.spot.x - 8, y: lamp.spot.y - 4, w: 16, h: 8 });
        }
    });

    it('hang each sheet\'s lantern on the side it is named for', () => {
        expect(GUILD_LAMP_SHEETS.right.light.x).toBeGreaterThan(GUILD_LAMP_SHEETS.right.footX);
        expect(GUILD_LAMP_SHEETS.left.light.x).toBeLessThan(GUILD_LAMP_SHEETS.left.footX);
    });

    it('have unique ids and sort on their foot like every other prop', () => {
        expect(new Set(GUILD_GROUNDS_LAMPS.map(lamp => lamp.id)).size).toBe(GUILD_GROUNDS_LAMPS.length);
        // A walker whose feet are below a post's foot draws in front of it, and one above it behind.
        for (const lamp of GUILD_GROUNDS_LAMPS) {
            expect(districtPropDepth(lamp.y + 1)).toBeGreaterThan(districtPropDepth(lamp.y));
            expect(districtPropDepth(lamp.y - 1)).toBeLessThan(districtPropDepth(lamp.y));
        }
    });

    it('stand clear of every painted collider, station and the Colosseum\'s lawn', () => {
        const arena = colosseumBuildingLayout(marker('colosseum'));
        for (const lamp of GUILD_GROUNDS_LAMP_LAYOUTS) {
            for (const rect of MAP_RECTS) expect(overlaps(lamp.solid, rect), `${lamp.spot.id} vs ${JSON.stringify(rect)}`).toBe(false);
            // The arena's painting, so an open Colosseum never draws over a post.
            expect(overlaps(lamp.image, arena.bounds), lamp.spot.id).toBe(false);
            for (const station of FIXTURE.stations ?? []) {
                expect(Math.hypot(station.x - lamp.spot.x, station.y - lamp.spot.y), `${lamp.spot.id} vs ${station.name}`).toBeGreaterThan(20);
            }
        }
    });
});

describe.each(BODIES.map(body => [body.label, body] as const))(
    'the Guild Grounds with its street lamps standing, on the %s',
    (_label, body) => {
        const without = mapReach(FIXTURE, SPAWN, body.box);
        const withLamps = mapReach(FIXTURE, SPAWN, body.box, SOLIDS);

        it('takes no station\'s approach away', () => {
            for (const station of NORTH_STATIONS) {
                const point = marker(station.anchor);
                expect(withLamps.approach(point).octants, station.key).toEqual(without.approach(point).octants);
            }
        });

        it('walks the roads past them in a straight hold', () => {
            const legs: [string, { x: number; y: number }, { x: number; y: number }][] = [
                // Up and down the west road between its two lamps.
                ['west road', { x: 162, y: 420 }, { x: 162, y: 190 }],
                ['west road back', { x: 162, y: 190 }, { x: 162, y: 420 }],
                // Through the plaza's north mouth between its pair.
                ['plaza mouth', { x: 414, y: 340 }, { x: 414, y: 250 }],
                ['plaza mouth back', { x: 414, y: 250 }, { x: 414, y: 340 }],
                // Along the south road under the Stadium and the garden gate.
                ['south road', { x: 60, y: 576 }, { x: 330, y: 576 }],
                ['south road back', { x: 330, y: 576 }, { x: 60, y: 576 }],
                // To the Stadium's door from the road, between its pair.
                ['stadium door', { x: 106, y: 590 }, marker('stadium-door')],
            ];
            for (const [label, from, to] of legs) {
                expect(withLamps.standable(from), label).toBe(true);
                expect(withLamps.walk(from, to).reason, label).toBe('arrives');
            }
        });
    },
);
