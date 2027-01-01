import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { bellSwayAngle, bellSwayMs } from '../../lib/bell-sway';
import type { WalkEffectFrame } from '../../services/walk-frame';
import { home3dRingRocks } from './home-3d-effects';

/** A rung bell's rock, read from a 3D view's frame. */

function ring(id: number, instanceId: string, startedMs: number): WalkEffectFrame {
    return { id, kind: 'ring', instanceId, x: 0, y: 0, startedMs };
}

describe('home3dRingRocks — the ring\'s rock, 2D\'s sway in radians', () => {
    it('rocks each rung piece by bellSwayAngle, clockwise on screen, from its own start', () => {
        const rocks = home3dRingRocks([ring(1, 'bell', 1000), ring(2, 'box', 1200)], 1300, false, new Map());
        expect(rocks.get('bell')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(300)), 9);
        expect(rocks.get('box')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(100)), 9);
        expect(rocks.get('bell')).not.toBe(0);
    });

    it('restarts on a second ring: the frame lists the new ring, from its own start', () => {
        // `WalkEffectLog.endOn` takes the first ring off as the second starts.
        const second = home3dRingRocks([ring(7, 'bell', 2000)], 2050, false, new Map());
        expect(second.get('bell')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(50)), 9);
    });

    it('settles at rest once the sway is over, and rocks nothing under Reduce Motion', () => {
        expect(home3dRingRocks([ring(1, 'bell', 0)], bellSwayMs(), false, new Map()).get('bell')).toBe(0);
        expect(home3dRingRocks([ring(1, 'bell', 0)], 300, true, new Map()).size).toBe(0);
    });

    it('ignores a watering and a ring on no piece, and reuses the map it is given', () => {
        const out = new Map([['stale', 1]]);
        const effects: WalkEffectFrame[] = [{ id: 3, kind: 'water', instanceId: 'flower', x: 0, y: 0, startedMs: 0 }, { id: 4, kind: 'ring', x: 0, y: 0, startedMs: 0 }];
        expect(home3dRingRocks(effects, 100, false, out)).toBe(out);
        expect(out.size).toBe(0);
        expect(home3dRingRocks(undefined, 100, false, out).size).toBe(0);
    });
});
