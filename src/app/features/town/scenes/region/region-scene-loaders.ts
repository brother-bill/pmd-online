import type Phaser from 'phaser';
import { Scenes } from '../../../../shared/enums/scenes';

/**
 * Scene key → its lazily loaded class, for every region map
 * (`RegionDef.mapSceneKey`): the gate's **Visit [region]** hands the square a
 * key, and the square loads the chunk behind the curtain
 * (`BaseScene.transitionToLazy`).
 */
export const REGION_SCENE_LOADERS: Readonly<Partial<Record<Scenes, () => Promise<new (...args: any[]) => Phaser.Scene>>>> = {
    [Scenes.RegionSaltlight]: () => import('./region.scene').then(m => m.SaltlightScene),
    [Scenes.RegionSkyreach]: () => import('./region.scene').then(m => m.SkyreachStepsScene),
    [Scenes.RegionHalfturn]: () => import('./region.scene').then(m => m.HalfturnScene),
    [Scenes.RegionObservatory]: () => import('./region.scene').then(m => m.ObservatoryScene),
    [Scenes.RegionHarrowfield]: () => import('./region.scene').then(m => m.HarrowfieldScene),
    [Scenes.RegionLastlight]: () => import('./region.scene').then(m => m.LastlightScene),
};

/** The loader for a region map's scene key, or null for a key with none. */
export function regionSceneLoader(key: string): (() => Promise<new (...args: any[]) => Phaser.Scene>) | null {
    return REGION_SCENE_LOADERS[key as Scenes] ?? null;
}

/**
 * Walk into a region map from whatever scene is live: the body of the
 * dev-only `__pmdTestApi.enterRegion` hook (dev and e2e builds only, the
 * zone browser's gate). False for a key with no region map, a shut gate or
 * no scene to leave from.
 */
export async function enterRegion(
    currentScene: () => { transitionToLazy?: (key: Scenes, load: () => Promise<new (...args: any[]) => Phaser.Scene>, data?: object) => Promise<void> } | undefined,
    key: string,
    devToolsOpen: boolean,
): Promise<boolean> {
    if (!devToolsOpen) return false;
    const load = regionSceneLoader(key);
    const scene = currentScene();
    if (!load || !scene?.transitionToLazy) return false;
    await scene.transitionToLazy(key as Scenes, load, { from: 'gate' });
    return true;
}
