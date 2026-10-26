import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDistrictMap, type TiledMapJson } from '../../../core/scenes/district/district-map';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../core/scenes/district/district-ground-surfaces';
import { BALANCE } from '../../config/balance.config';
import { CAMP_SLUGS, CAMPS_WITHOUT_MAP, campVisitable } from '../../config/camps.config';
import {
    CAMP_CLEARANCE,
    bodyFits,
    campGroundOf,
    campRandom,
    campReach,
    campSpotAllowed,
    campSpots,
    campWalkClear,
    campWanderTarget,
    type CampGround,
} from './camp-layout';

function ground(slug: string): CampGround {
    const json = JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
    const map = readDistrictMap(json);
    const spawn = map.anchors.get('spawn');
    expect(spawn, `${slug} has a spawn`).toBeDefined();
    // The geometry a visit walks on once its bridges and stepping stones
    // render (the scene reads the same `map.colliders` after mounting them).
    const surfaces = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const colliders = supportedGroundColliders(map.rawColliders, surfaces, map.supportableWater);
    return campGroundOf({ ...map, colliders }, spawn!);
}

const VISITABLE = CAMP_SLUGS.filter(campVisitable);

describe('camp layout over every shipped camp map (doc 65 §5, the owner\'s art bar)', () => {
    it('knows exactly which camps have a map', () => {
        for (const slug of CAMP_SLUGS) {
            expect(existsSync(`public/maps/zone-${slug}.json`), slug).toBe(!CAMPS_WITHOUT_MAP.has(slug));
        }
    });

    it.each(VISITABLE)('%s: the arrival stands clear and the way back out is walkable', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        expect(reach.size, `${slug} floods from its arrival`).toBeGreaterThan(40);
        // Some reachable body overlaps an exit: the road home has no snag.
        const touchesExit = [...reach].some(id => {
            const [x, y] = id.split(',').map(Number);
            return g.exits.some(r => x + 8 > r.x && x - 8 < r.x + r.w && y + 16 > r.y && y < r.y + r.h);
        });
        expect(touchesExit, `${slug} can walk into an exit`).toBe(true);
    });

    it.each(VISITABLE)('%s: a full camp stands apart, on open ground the player can reach', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const spots = campSpots(g, BALANCE.camps.residentsShown, 7);
        // Some camps are mostly water or cliff (Waterfall Lake is a shore
        // strip): they show fewer residents, never residents in the water.
        expect(spots.length, `${slug} has room for somebody`).toBeGreaterThanOrEqual(1);
        for (const p of spots) {
            expect(campSpotAllowed(p, g, reach), `${slug} ${p.x},${p.y}`).toBe(true);
            expect(bodyFits(p, g)).toBe(true);
            expect(p.y).toBeGreaterThanOrEqual(CAMP_CLEARANCE.top);
        }
        for (let i = 0; i < spots.length; i++) {
            for (let j = i + 1; j < spots.length; j++) {
                expect(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y)).toBeGreaterThanOrEqual(CAMP_CLEARANCE.neighbour);
            }
        }
        // Deterministic: the same seed stands the same camp.
        expect(campSpots(g, BALANCE.camps.residentsShown, 7)).toEqual(spots);
    });

    it('stands a full crowd in nearly every camp', () => {
        const full = VISITABLE.filter(slug => campSpots(ground(slug), BALANCE.camps.residentsShown, 7).length === BALANCE.camps.residentsShown);
        expect(full.length / VISITABLE.length).toBeGreaterThanOrEqual(0.85);
    });

    it.each(VISITABLE)('%s: a stroll never leaves walkable ground', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const [home] = campSpots(g, 1, 3);
        const rand = campRandom(11);
        let at = home;
        for (let beat = 0; beat < 20; beat++) {
            const next = campWanderTarget(at, home, BALANCE.camps.wanderRadiusPx, g, reach, [], rand);
            if (!next) continue;
            expect(campSpotAllowed(next, g, reach)).toBe(true);
            expect(campWalkClear(at, next, reach)).toBe(true);
            expect(Math.hypot(next.x - home.x, next.y - home.y)).toBeLessThanOrEqual(BALANCE.camps.wanderRadiusPx + 4);
            at = next;
        }
    });
});

describe('camp layout rules', () => {
    const open: CampGround = { width: 200, height: 160, colliders: [], exits: [{ x: 190, y: 60, w: 10, h: 40 }], stations: [{ x: 40, y: 80 }], spawn: { x: 170, y: 80 } };

    it('keeps residents off walls, exits, stations, the arrival and the painting\'s top edge', () => {
        const walled: CampGround = { ...open, colliders: [{ kind: 'rect', x: 80, y: 0, w: 8, h: 160 }] };
        const reach = campReach(walled);
        // The wall cuts the west half off: nobody stands where the player cannot walk.
        expect(campSpotAllowed({ x: 40, y: 120 }, walled, reach)).toBe(false);
        const free = campReach(open);
        expect(campSpotAllowed({ x: 120, y: 120 }, open, free)).toBe(true);
        expect(campSpotAllowed({ x: 120, y: 20 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 172, y: 84 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 44, y: 84 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 176, y: 108 }, open, free)).toBe(false);
    });

    it('never walks through a wall', () => {
        const walled: CampGround = { ...open, colliders: [{ kind: 'rect', x: 100, y: 40, w: 8, h: 80 }] };
        const reach = campReach(walled);
        expect(campWalkClear({ x: 80, y: 80 }, { x: 128, y: 80 }, reach)).toBe(false);
        expect(campWalkClear({ x: 80, y: 128 }, { x: 128, y: 128 }, reach)).toBe(true);
    });
});
