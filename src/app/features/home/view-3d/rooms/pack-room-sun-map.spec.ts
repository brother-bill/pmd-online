import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { sunThrough } from './pack-room-light';
import { MOST_SUNS, SunMap, sunWays } from './pack-room-sun-map';

const ROOM = new THREE.Box3(new THREE.Vector3(-3, -0.1, -3), new THREE.Vector3(3, 4, 3));
const pane = (axis: 'x' | 'z', along: number) => ({
    window: { toward: sunThrough(axis, 1) },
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
        const map = new SunMap([pane('x', 0)], ROOM);
        const at = new THREE.Vector3(-3, 1.8, 0).applyMatrix4(map.ways[0].to);
        map.stand(new THREE.Vector3(10, 0, 5));
        const moved = new THREE.Vector3(7, 1.8, 5).applyMatrix4((map.uniforms.uSunTo.value as THREE.Matrix4[])[0]);
        expect(moved.distanceTo(at)).toBeLessThan(1e-6);
        expect(map.uniforms.uSunCount.value).toBe(0);
        expect(map.uniforms.uSunTo.value).toHaveLength(MOST_SUNS);
        map.dispose();
    });
});
