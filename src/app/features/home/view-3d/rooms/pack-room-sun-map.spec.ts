import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { sunThrough } from './pack-room-light';
import { sunAt } from './pack-room-sun';
import { MOST_BODIES, MOST_SUNS, SunMap, sunWays } from './pack-room-sun-map';

const ROOM = new THREE.Box3(new THREE.Vector3(-3, -0.1, -3), new THREE.Vector3(3, 4, 3));
const NOON = sunAt({ nightStrength: 0, duskMix: 0 }).slant;
const DUSK = sunAt({ nightStrength: 0, duskMix: 1 }).slant;
const pane = (axis: 'x' | 'z', along: number, slant = NOON) => ({
    window: { toward: sunThrough(axis, 1, slant) },
    glass: [new THREE.PlaneGeometry(1, 1).rotateY(axis === 'x' ? Math.PI / 2 : 0).translate(axis === 'x' ? -3 : along, 1.8, axis === 'x' ? along : -3)],
});

describe('the room as the sun sees it', () => {
    it('is one picture for all the windows of a wall, and another for the next wall\'s', () => {
        expect(sunWays([pane('x', -1), pane('x', 1.5)], ROOM)).toHaveLength(1);
        expect(sunWays([pane('x', -1), pane('z', 1.5)], ROOM)).toHaveLength(2);
        expect(sunWays([], ROOM)).toEqual([]);
    });

    it('has a pane and what its light falls on at the same place, one further in than the other', () => {
        const [{ way }] = sunWays([pane('x', 0)], ROOM);
        const glass = new THREE.Vector3(-3, 1.8, 0);
        const seen = glass.clone().applyMatrix4(way.to);
        const floor = glass.clone().addScaledVector(way.toward, -1.8 / way.toward.y);
        const under = floor.clone().applyMatrix4(way.to);
        expect(floor.y).toBeCloseTo(0, 6);
        expect([under.x, under.y]).toEqual([expect.closeTo(seen.x, 6), expect.closeTo(seen.y, 6)]);
        expect((under.z - seen.z) * way.span.z).toBeCloseTo(floor.distanceTo(glass), 5);
        expect(new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)).containsPoint(seen)).toBe(true);
        expect(new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)).containsPoint(under)).toBe(true);
    });

    it('moves with the set, and lights nothing before it is drawn', () => {
        const map = new SunMap(ROOM);
        map.aim([pane('x', 0)]);
        const at = new THREE.Vector3(-3, 1.8, 0).applyMatrix4(map.ways[0].to);
        map.stand(new THREE.Vector3(10, 0, 5));
        const moved = new THREE.Vector3(7, 1.8, 5).applyMatrix4((map.uniforms.uSunTo.value as THREE.Matrix4[])[0]);
        expect(moved.distanceTo(at)).toBeLessThan(1e-6);
        expect(map.uniforms.uSunCount.value).toBe(0);
        expect(map.uniforms.uSunTo.value).toHaveLength(MOST_SUNS);
        map.dispose();
    });

    it('is counted and never drawn where no surface asks it (`plainLight`)', () => {
        const map = new SunMap(ROOM);
        map.aim([pane('x', 0)]);
        const things = vi.fn(() => []);
        // The renderer is not touched: there is none here to touch.
        map.step({} as THREE.WebGLRenderer, things, new THREE.Group(), true, true);
        expect(things).not.toHaveBeenCalled();
        expect(map.uniforms.uSunCount.value).toBe(1);
        map.dispose();
    });

    it('has a picture to compare with before one is drawn, as a room without windows never draws one', () => {
        const map = new SunMap(ROOM);
        map.aim([]);
        const first = map.uniforms.uSunFirst.value as THREE.DepthTexture;
        // Nothing here, or a picture of colors, and the graphics card refuses to draw the room at all.
        expect(first.isDepthTexture).toBe(true);
        expect(first.compareFunction).not.toBeNull();
        expect(first.version).toBeGreaterThan(0);
        map.dispose();
    });

    it('turns with the hour where the set stands, and is drawn anew', () => {
        const map = new SunMap(ROOM);
        map.aim([pane('x', 0), pane('z', 0)]);
        map.stand(new THREE.Vector3(10, 0, 5));
        map.stale = false;
        const noon = map.ways[0].toward.clone();
        const evening = [pane('x', 0, DUSK), pane('z', 0, DUSK)];
        map.aim(evening);
        expect(map.stale).toBe(true);
        expect(map.ways[0].toward.y).toBeLessThan(noon.y);
        expect(evening.map(({ window }) => map.wayOf(window))).toEqual([0, 1]);
        const at = new THREE.Vector3(-3, 1.8, 0);
        const moved = at.clone().add(new THREE.Vector3(10, 0, 5)).applyMatrix4((map.uniforms.uSunTo.value as THREE.Matrix4[])[0]);
        expect(moved.distanceTo(at.applyMatrix4(map.ways[0].to))).toBeLessThan(1e-6);
        map.dispose();
    });

    it('knows who stands in the light, and no more than it has room for', () => {
        const map = new SunMap(ROOM);
        map.stands(Array.from({ length: MOST_BODIES + 3 }, (_, i) => new THREE.Vector4(i, 0, 1, 0)));
        expect(map.uniforms.uSunBodyCount.value).toBe(MOST_BODIES);
        expect((map.uniforms.uSunBodies.value as THREE.Vector4[])[2].x).toBe(2);
        map.stands([]);
        expect(map.uniforms.uSunBodyCount.value).toBe(0);
    });
});
