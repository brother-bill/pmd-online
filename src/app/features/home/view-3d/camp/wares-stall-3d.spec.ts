import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import {
    WARES_KEEPER_3D_OFFSET,
    WARES_STALLS,
    WARES_STALL_MODEL_HALF_DEPTH,
    waresKeeper3dPoint,
    waresStallApproach,
    waresStallBox,
    waresStandPoint,
} from '../../config/wares-stall';
import { WARES_STALL_MODEL } from '../../lib/camp-model-ids';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { STAGE_SET_MAX_AZIMUTH } from '../../../../shared/config/stage-set-camera.config';
import { PMD_BILLBOARD_DEPTH_NUDGE, PMD_BILLBOARD_SET_FRONT } from '../../../../shared/lib/three/pmd-billboard';
import { billboardCornerDepth } from '../../../../shared/lib/three/pmd-billboard-depth-twin';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';

/**
 * Sudowoodo stands behind his 3D stand, not in it (owner 2026-11-23:
 * "sudowodoo needs to be further back, he is clipping into his stall").
 *
 * A billboard sorts as one upright plane through its feet nudged
 * `PMD_BILLBOARD_DEPTH_NUDGE` towards the camera (`BILLBOARD_VERTEX`), so a
 * keeper whose feet stand less than that nudge behind the counter's back
 * edge is drawn in front of the counter's back half and behind its front:
 * the counter top cuts through his body. Two checks, on every camp's stall:
 *
 * 1. **The footprint.** His 3D ground point is behind the counter's back
 *    edge by the nudge and a margin, level with the counter, and inside the
 *    stall's solid box (no walker stands there).
 * 2. **The depth, through the real camera.** At every stop of the camp's
 *    camera and every angle a turn passes through, and the nearest,
 *    starting and farthest zoom, every point of his card that the counter
 *    covers on screen sorts behind the counter (the shader's CPU twin,
 *    `billboardCornerDepth`, with the camp's upright depth). His feet at
 *    the 2D point fail the same check, so the check can see the bug.
 */

/** Map px to world units on the camp (`CAMP_3D.worldPerPx`). */
const K = CAMP_3D.worldPerPx;
/** Clear space between his feet's nudged plane and the counter's back edge, map px. */
const MARGIN_PX = 3;
/**
 * The counter's half width and height, world units, off the same file
 * (desktop tier, 2026-11-23): x ±0.443 and the counter top at y -0.1 of a
 * 1.0-wide file whose foot is at -0.483, at the row's size.
 */
const STAND = MODEL_REGISTRY[WARES_STALL_MODEL];
const COUNTER_HALF_W = 0.443 * STAND.scale;
const COUNTER_TOP = (0.483 - 0.1) * STAND.scale;
const NUDGE_PX = PMD_BILLBOARD_DEPTH_NUDGE / K;

function counterBackPx(at: MapPoint): number {
    return waresStandPoint(at).y - WARES_STALL_MODEL_HALF_DEPTH;
}

/**
 * Every point of a keeper's card at `feet` (map px) that the counter covers
 * on screen, as [card depth, counter depth] in NDC, for one camera pose.
 * The counter is taken as its box: a sight line that crosses the box's
 * back face inside it meets the counter there or nearer.
 */
function covered(at: MapPoint, feet: MapPoint, az: number, dist: number): [number, number][] {
    const camera = new THREE.PerspectiveCamera(CAMP_3D.view.cameraFovDeg, 16 / 9, CAMP_3D.view.cameraNear, CAMP_3D.view.cameraFar);
    // The walker in front of the counter, where the Wares prompt is read: the camera follows them.
    const walker = waresStallApproach(at);
    placeOrbitCamera(camera, new THREE.Vector3(walker.x * K, 0.5, walker.y * K), { az, polar: CAMP_3D.camera.pitch, dist });
    camera.updateProjectionMatrix();
    const anchor = new THREE.Vector3(feet.x * K, 0, feet.y * K);
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const back = new THREE.Vector3();
    camera.matrixWorld.extractBasis(right, up, back);
    const standX = waresStandPoint(at).x * K;
    const backZ = counterBackPx(at) * K;
    const out: [number, number][] = [];
    for (let ox = -0.6; ox <= 0.6001; ox += 0.1) {
        for (let oy = 0; oy <= 1.6001; oy += 0.1) {
            const point = anchor.clone().addScaledVector(right, ox).addScaledVector(up, oy);
            const sight = point.clone().sub(camera.position);
            if (Math.abs(sight.z) < 1e-9) continue;
            const t = (backZ - camera.position.z) / sight.z;
            if (t <= 0) continue;
            const crossing = camera.position.clone().addScaledVector(sight, t);
            if (Math.abs(crossing.x - standX) > COUNTER_HALF_W || crossing.y < 0 || crossing.y > COUNTER_TOP) continue;
            const card = billboardCornerDepth(camera, anchor, { x: ox, y: oy }, PMD_BILLBOARD_DEPTH_NUDGE, PMD_BILLBOARD_SET_FRONT);
            out.push([card, crossing.project(camera).z]);
        }
    }
    return out;
}

const STALLS = Object.entries(WARES_STALLS);
/**
 * Every azimuth the camp's camera shows: each stop, and every twentieth of
 * the way between two (a turn eases through them). The stage set's own
 * bound (±π/4) is wider than any camp stop, and is not a camp turn.
 */
const AZIMUTHS = (() => {
    const stops = [...CAMP_3D.camera.stops].sort((a, b) => a - b);
    const out = new Set<number>(stops);
    for (let i = 1; i < stops.length; i++) {
        for (let k = 1; k < 20; k++) out.add(stops[i - 1] + ((stops[i] - stops[i - 1]) * k) / 20);
    }
    return [...out];
})();
const DISTANCES = [CAMP_3D.camera.minDistance, CAMP_3D.camera.startDistance, CAMP_3D.camera.maxDistance];

describe("Sudowoodo behind his 3D stand (owner 2026-11-23: 'he is clipping into his stall')", () => {
    it.each(STALLS)('%s: his ground point is behind the counter by the billboard nudge and a margin, inside the stall box', (_camp, at) => {
        const feet = waresKeeper3dPoint(at);
        const back = counterBackPx(at);
        // Behind (north of) the counter's back edge, by more than the card's own nudge towards the camera.
        expect(back - feet.y).toBeGreaterThanOrEqual(NUDGE_PX + MARGIN_PX);
        // Level with the counter, never beside it.
        expect(Math.abs(feet.x - waresStandPoint(at).x) * K).toBeLessThan(COUNTER_HALF_W);
        // Still inside the stall's solid box, so no walker stands on him.
        const box = waresStallBox(at);
        expect(feet.y).toBeGreaterThan(box.y);
        expect(feet.y).toBeLessThan(box.y + box.h);
        expect(feet.x).toBeGreaterThan(box.x);
        expect(feet.x).toBeLessThan(box.x + box.w);
    });

    it('the camp turns no wider than the stage set allows, so the sampled turns are every turn', () => {
        expect(Math.max(...CAMP_3D.camera.stops.map(Math.abs))).toBeLessThanOrEqual(STAGE_SET_MAX_AZIMUTH);
        expect(AZIMUTHS).toContain(Math.min(...CAMP_3D.camera.stops));
        expect(AZIMUTHS).toContain(Math.max(...CAMP_3D.camera.stops));
    });

    it('the stand stays where the 2D counter is, and the walk-up spot in front of it', () => {
        const at = WARES_STALLS.forest;
        // The counter's front is on the 2D counter's foot row (18 px), the walk-up spot past it.
        expect(waresStandPoint(at).y + WARES_STALL_MODEL_HALF_DEPTH).toBeCloseTo(at.y + 17.5, 5);
        expect(waresStallApproach(at).y).toBeGreaterThan(waresStandPoint(at).y + WARES_STALL_MODEL_HALF_DEPTH);
        expect(WARES_KEEPER_3D_OFFSET.dx).toBe(0);
    });

    it.each(STALLS)('%s: wherever the counter covers his card on screen, at every camera turn and zoom, the counter is nearer', (_camp, at) => {
        const feet = waresKeeper3dPoint(at);
        let overlaps = 0;
        for (const az of AZIMUTHS) {
            for (const dist of DISTANCES) {
                for (const [card, counter] of covered(at, feet, az, dist)) {
                    overlaps++;
                    expect(card, `card in front of the counter at az ${az}, distance ${dist}`).toBeGreaterThan(counter);
                }
            }
        }
        // The counter really is in front of his legs, so the check checked something.
        expect(overlaps).toBeGreaterThan(0);
    });

    it('his feet at the 2D point fail that check: the counter top cut through him (the bug)', () => {
        const at = WARES_STALLS.forest;
        const pairs = covered(at, at, 0, CAMP_3D.camera.startDistance);
        expect(pairs.some(([card, counter]) => card < counter)).toBe(true);
    });
});
