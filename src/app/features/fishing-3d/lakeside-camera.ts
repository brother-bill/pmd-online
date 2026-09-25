/**
 * Compatibility name for the lake. The implementation is shared with Café
 * 3D so orbit, zoom, pointer, pad and reduced-motion behaviour cannot drift.
 */
export {
    LAKE_KEYS,
    PmdOrbitCamera as LakesideCamera,
    type OrbitPose,
    type PullVector,
} from '../../shared/lib/three/pmd-orbit-camera';
