import * as THREE from 'three';

import { bellSwayAngle } from '../../lib/bell-sway';
import type { WalkEffectFrame } from '../../services/walk-frame';

/**
 * Every rung piece's rock this draw, radians CLOCKWISE on screen (2D's
 * sprite angle: `bellSwayAngle`, about the piece's feet), by instance id,
 * filled into `out`. A ring is listed for its whole `bellSwayMs()` and a
 * second ring on the same bell replaces the first in the frame, so the
 * rock restarts with no bookkeeping here. Reduced Motion rocks nothing:
 * 2D keeps the sound and drops the rock, and so does this view.
 */
export function home3dRingRocks(
    effects: readonly WalkEffectFrame[] | undefined,
    nowMs: number,
    reducedMotion: boolean,
    out: Map<string, number>,
): Map<string, number> {
    out.clear();
    if (reducedMotion || !effects) return out;
    for (const effect of effects) {
        if (effect.kind !== 'ring' || effect.instanceId === undefined) continue;
        out.set(effect.instanceId, THREE.MathUtils.degToRad(bellSwayAngle(nowMs - effect.startedMs)));
    }
    return out;
}
