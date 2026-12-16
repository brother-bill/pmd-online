import { Scenes } from '../../../../shared/enums/scenes';

/**
 * The scene key of every region map (`RegionDef.mapSceneKey`, and
 * Evensong's, a story place with no `REGIONS` row). The gate's
 * **Visit [region]** hands the square one of these, and the square goes
 * there behind the curtain (`BaseScene.transitionToLazy`); the classes are
 * in the scene catalog (`shell/game-scenes.ts`), each a lazy chunk.
 */
export const REGION_SCENE_KEYS: ReadonlySet<string> = new Set<string>([
    Scenes.RegionSaltlight,
    Scenes.RegionSkyreach,
    Scenes.RegionHalfturn,
    Scenes.RegionObservatory,
    Scenes.RegionHarrowfield,
    Scenes.RegionLastlight,
    Scenes.RegionEvensong,
]);

/** True for a key that names a region map's scene. */
export function isRegionSceneKey(key: string): key is Scenes {
    return REGION_SCENE_KEYS.has(key);
}

/**
 * Walk into a region map from whatever scene is live: the body of the
 * dev-only `__pmdTestApi.enterRegion` hook (dev and e2e builds only, the
 * zone browser's gate). False for a key with no region map, a shut gate or
 * no scene to leave from.
 */
export async function enterRegion(
    currentScene: () => { transitionToLazy?: (key: Scenes, data?: object) => Promise<void> } | undefined,
    key: string,
    devToolsOpen: boolean,
): Promise<boolean> {
    if (!devToolsOpen) return false;
    const scene = currentScene();
    if (!isRegionSceneKey(key) || !scene?.transitionToLazy) return false;
    await scene.transitionToLazy(key, { from: 'gate' });
    return true;
}
