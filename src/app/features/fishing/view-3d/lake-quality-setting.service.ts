/**
 * Compatibility names for the lake's existing UI. The setting itself is
 * shared (with the home's 3D view) so a player's explicit presentation choice
 * applies to every optional Three.js view.
 */
export {
    autoThreeQuality as autoLakeQuality,
    THREE_QUALITY_MODES as LAKE_QUALITY_MODES,
    ThreeQualitySettingService as LakeQualitySettingService,
} from '../../../shared/lib/three/three-quality.service';
export type {
    ThreeQuality as LakeQuality,
    ThreeQualityBench,
    ThreeQualityMode as LakeQualityMode,
} from '../../../shared/lib/three/three-quality.service';
