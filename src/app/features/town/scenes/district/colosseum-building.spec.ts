import { describe, expect, it, vi } from 'vitest';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { STATION_RADIUS, mapReach } from '../../../../../testing/station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import {
    COLOSSEUM_BUILDING,
    COLOSSEUM_BUILDING_TEXTURE,
    ColosseumBuilding,
    colosseumBuildingLayout,
    standsBehindColosseum,
    underColosseum,
} from './colosseum-building';
import type { ColosseumBuildingHost } from './colosseum-building';
import { DISTRICT_LIGHTING_DEPTHS, WALKER_FEET_DY, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { walkerBodyBox } from '../../../../shared/class/walker-body';
import { Scenes } from '../../../../shared/enums/scenes';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';

/**
 * Marowak's Colosseum building on the Guild Grounds (doc 64 §7).
 *
 * The arena is the one building on this map whose footprint is solid, and
 * its colliders are added at run time, so `north-obstacles.json` never sees
 * them. `station-reach.ts`'s rule for that case is that the body arrives in
 * the spec in the same change: every flood here is the shipped map PLUS
 * `layout.solids` (`extra`), on the roster's largest and smallest walkers.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

function marker(name: string): { x: number; y: number } {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const ANCHOR = marker('colosseum');
const LAYOUT = colosseumBuildingLayout(ANCHOR);
const SPAWN = marker(NORTH_DESCRIPTOR.spawns!['hub']);

/** The fixture's own rect colliders, as map rects. */
const MAP_RECTS = FIXTURE.colliders.flatMap(c => (c.kind === 'rect' ? [{ x: c.x, y: c.y, w: c.w, h: c.h }] : []));

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

describe('the Colosseum building sits on the east lawn (doc 64 §7)', () => {
    it('stands its gate column on the station anchor and its ground line just behind it', () => {
        expect(LAYOUT.baseY).toBe(ANCHOR.y + COLOSSEUM_BUILDING.baseDy);
        expect(LAYOUT.image.x + COLOSSEUM_BUILDING.doorX).toBe(ANCHOR.x);
        expect(LAYOUT.image.y + COLOSSEUM_BUILDING.groundY).toBe(LAYOUT.baseY);
        expect(LAYOUT.image.w).toBe(COLOSSEUM_BUILDING_TEXTURE.width);
        expect(LAYOUT.image.h).toBe(COLOSSEUM_BUILDING_TEXTURE.height);
    });

    it('fits between the east road and the east tree line, clear of every painted collider', () => {
        // Read off north-v3.png: the road's east edge is x 688, the trees'
        // first collider column x 832. The solids may not stand on anything
        // the map already made solid (no double walls, no sealed slivers).
        expect(LAYOUT.image.x).toBeGreaterThan(688);
        expect(LAYOUT.image.x + LAYOUT.image.w).toBeLessThan(832);
        for (const solid of LAYOUT.solids) {
            for (const rect of MAP_RECTS) expect(overlaps(solid, rect), JSON.stringify(rect)).toBe(false);
        }
    });

    it('stops the solid short of the ground line, so a walker touching the front always draws in front', () => {
        // The walker's body is the 16px box over its feet; with its top on
        // the solid's front edge its feet are still below the ground line,
        // so the y-sort cannot put it behind the wall it is standing at.
        const front = Math.max(...LAYOUT.solids.map(r => r.y + r.h));
        expect(front).toBe(LAYOUT.baseY - COLOSSEUM_BUILDING.gateDepth);
        expect(front + WALKER_FEET_DY).toBeGreaterThan(LAYOUT.baseY);
    });

    it('leaves Hitmonchan’s post outside the solid, so the keeper swap lands on open ground', () => {
        const box = walkerBodyBox(32, 32);
        const body = {
            x: ANCHOR.x + box.dx - box.halfWidth,
            y: ANCHOR.y + box.dy - box.halfHeight,
            w: box.halfWidth * 2,
            h: box.halfHeight * 2,
        };
        for (const solid of LAYOUT.solids) expect(overlaps(body, solid)).toBe(false);
        expect(NORTH_STATIONS.find(s => s.key === 'colosseum')!.swappable).toBe(true);
    });

    it('hides the flower bed the drum stands on and keeps the one on the lawn in front', () => {
        expect(underColosseum({ x: 736, y: 312 }, LAYOUT)).toBe(true);
        expect(underColosseum({ x: 792, y: 384 }, LAYOUT)).toBe(false);
        // NPC_Treasure, west of the drum, is not under it.
        expect(underColosseum({ x: 704, y: 368 }, LAYOUT)).toBe(false);
    });

    it('fades for a walker behind the drum and not for one in front of it or beside it', () => {
        expect(standsBehindColosseum({ x: ANCHOR.x, y: 300 - WALKER_FEET_DY }, LAYOUT, WALKER_FEET_DY)).toBe(true);
        expect(standsBehindColosseum({ x: ANCHOR.x, y: ANCHOR.y }, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(standsBehindColosseum({ x: 700, y: 320 }, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(standsBehindColosseum(null, LAYOUT, WALKER_FEET_DY)).toBe(false);
    });
});

describe.each(BODIES.map(body => [body.label, body] as const))(
    'the Guild Grounds with the Colosseum standing, on the %s',
    (_label, body) => {
        const without = mapReach(FIXTURE, SPAWN, body.box);
        const withArena: MapReach = mapReach(FIXTURE, SPAWN, body.box, LAYOUT.solids);

        it('takes no station’s approach away (the arena blocks nothing but itself)', () => {
            for (const station of NORTH_STATIONS.filter(s => s.key !== 'colosseum')) {
                const point = marker(station.anchor);
                expect(withArena.approach(point).octants, station.key).toEqual(without.approach(point).octants);
            }
        });

        it('offers the gate from the lawn in front of it', () => {
            // The apron south of the gate is open ground on all three of its
            // southern octants. (Inside the radius the flood also finds the
            // lawn BEHIND the drum; the scene does not offer the gate there,
            // `GuildGroundsScene.promptTargets`.)
            const { octants } = withArena.approach(ANCHOR);
            for (const side of ['SE', 'S', 'SW']) expect(octants, side).toContain(side);
            const targets: PromptTarget[] = NORTH_STATIONS.map(s => ({ key: s.key, ...marker(s.anchor) }));
            const spot = withArena.promptSpot('colosseum', targets);
            expect(spot).not.toBeNull();
        });

        it('lets the walker stand on Hitmonchan’s post and on the way-out spawn', () => {
            expect(withArena.standable(ANCHOR)).toBe(true);
            const out = marker(NORTH_DESCRIPTOR.spawns![Scenes.Colosseum]);
            expect(withArena.standable(out)).toBe(true);
            // Outside the walk-up radius, so a press held from the arena does not walk straight back in.
            expect(Math.hypot(out.x - ANCHOR.x, out.y - ANCHOR.y)).toBeGreaterThan(STATION_RADIUS);
        });

        it('walks to the gate in a straight hold from the east road and from the way-out spawn', () => {
            // The road beside the lawn, level with the gate's apron: a player
            // coming up or down the east road turns in here. Holding the stick
            // at the gate arrives; nothing on the lawn makes them back off.
            for (const from of [{ x: 676, y: 380 }, { x: 676, y: 430 }, marker('colosseum-gate')]) {
                expect(withArena.standable(from), JSON.stringify(from)).toBe(true);
                const walk = withArena.walk(from, ANCHOR);
                expect(walk.reason, JSON.stringify(from)).toBe('arrives');
            }
        });

        it('slides the whole front of the drum without snagging', () => {
            // West to east along the wall's foot, and back.
            const west = { x: LAYOUT.image.x - 4, y: LAYOUT.baseY + 2 };
            const east = { x: LAYOUT.image.x + LAYOUT.image.w - 6, y: LAYOUT.baseY + 2 };
            expect(withArena.walk(west, east).reason).toBe('arrives');
            expect(withArena.walk(east, west).reason).toBe('arrives');
        });

        it('keeps the lawn behind the drum open from the north, not a pocket', () => {
            const behind = { x: ANCHOR.x, y: LAYOUT.solids[0].y - WALKER_FEET_DY - 2 };
            expect(withArena.standable(behind)).toBe(true);
            expect(withArena.walk(behind, { x: ANCHOR.x, y: 240 }).reason).toBe('arrives');
        });
    },
);

describe('ColosseumBuilding', () => {
    function fakeScene() {
        const images: Record<string, ReturnType<typeof fakeImage>> = {};
        function fakeImage(key: string) {
            const image = {
                key,
                x: 0, y: 0, alpha: 1, depth: 0, blend: 0, w: 0, h: 0,
                setOrigin: vi.fn(() => image),
                setDepth: vi.fn((d: number) => { image.depth = d; return image; }),
                setAlpha: vi.fn((a: number) => { image.alpha = a; return image; }),
                setDisplaySize: vi.fn((w: number, h: number) => { image.w = w; image.h = h; return image; }),
                setBlendMode: vi.fn((b: number) => { image.blend = b; return image; }),
                destroy: vi.fn(),
            };
            return image;
        }
        const scene = {
            add: {
                image: vi.fn((x: number, y: number, key: string) => {
                    const image = fakeImage(key);
                    image.x = x;
                    image.y = y;
                    images[key] = image;
                    return image;
                }),
            },
            cameras: {},
        };
        return { scene: scene as unknown as ColosseumBuildingHost, images };
    }
    const frame = (emissiveStrength: number) => ({ emissiveStrength }) as LightingFrame;

    it('draws the painting on its layout and sorts it on its ground line', () => {
        const { scene, images } = fakeScene();
        const building = new ColosseumBuilding(scene, ANCHOR, { reducedMotion: true });
        const painting = images[COLOSSEUM_BUILDING_TEXTURE.key];
        expect([painting.x, painting.y]).toEqual([LAYOUT.image.x, LAYOUT.image.y]);
        expect(painting.depth).toBeCloseTo(districtPropDepth(LAYOUT.baseY), 3);
        building.destroy();
        expect(painting.destroy).toHaveBeenCalled();
    });

    it('lights its pool at the town’s emissive strength, and none by day', () => {
        const { scene, images } = fakeScene();
        let strength = 0;
        const building = new ColosseumBuilding(scene, ANCHOR, {
            reducedMotion: true,
            glowTexture: 'glow',
            lighting: () => frame(strength),
        });
        const pool = images['glow'];
        expect(pool.depth).toBe(DISTRICT_LIGHTING_DEPTHS.groundLight);
        expect(pool.alpha).toBe(0);
        strength = 0.8;
        building.update();
        expect(pool.alpha).toBeCloseTo(0.8);
        building.destroy();
        expect(pool.destroy).toHaveBeenCalled();
    });

    it('fades while the walker is behind it and comes back when they step out', () => {
        const { scene, images } = fakeScene();
        let walker = { x: ANCHOR.x, y: 280 };
        const building = new ColosseumBuilding(scene, ANCHOR, { reducedMotion: true, walkerAt: () => walker });
        const painting = images[COLOSSEUM_BUILDING_TEXTURE.key];
        expect(painting.alpha).toBe(COLOSSEUM_BUILDING.occludedAlpha);
        walker = { x: ANCHOR.x, y: ANCHOR.y + 20 };
        building.update();
        expect(painting.alpha).toBe(1);
    });
});
