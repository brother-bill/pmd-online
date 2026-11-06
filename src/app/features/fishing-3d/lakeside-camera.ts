import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import { PmdOrbitCamera } from '../../shared/lib/three/pmd-orbit-camera';

/**
 * The lake's camera: the shared orbit with the lake's numbers
 * (`FISHING_3D.orbit`) bound in. The implementation is shared with the
 * home's 3D view so orbit, zoom, pointer, pad and reduced-motion behaviour
 * cannot drift.
 */
export class LakesideCamera extends PmdOrbitCamera {
    constructor(options: { reducedMotion: boolean; onPinch?: () => void }) {
        super({ reducedMotion: options.reducedMotion, orbit: FISHING_3D.orbit, onPinch: options.onPinch });
    }
}

export { LAKE_KEYS, type OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';
