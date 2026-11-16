import { isDevMode } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { ZONE_REGISTRY } from '../../config/zone-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import type { BaseScene } from '../../../../core/scenes/base/base.scene';
import { zoneMapAvailable } from './zone-content';

/**
 * Dev builds and the e2e build only. The F3 menu's own gate also admits an
 * admin under `?debug` in PRODUCTION; this one does not, so neither the
 * `__pmdTestApi.enterZone` hook nor the F3 zone browser reaches a live player.
 */
export function zoneDevToolsOpen(): boolean {
    return isDevMode() || environment.debugHooks;
}

/**
 * Walk into a registry zone from whatever scene is live — the body of
 * `__pmdTestApi.enterZone` and the F3 zone browser's Enter, so the two
 * cannot drift. False when the gate is shut, the slug is not a registry row,
 * its map is missing or unplayable (`zoneMapAvailable`), or there is no
 * scene to transition from. The scene is a getter, read AFTER the map
 * fetch: the live scene can change while that request is out.
 */
export async function enterZone(
    currentScene: () => BaseScene | undefined,
    slug: string,
    fetchMap: typeof fetch = fetch,
): Promise<boolean> {
    if (!zoneDevToolsOpen()) return false;
    if (!ZONE_REGISTRY.some(row => row.slug === slug)) return false;
    if (!await zoneMapAvailable(slug, fetchMap)) return false;
    const scene = currentScene();
    if (!scene?.transitionTo) return false;
    const { ZoneScene } = await import('./zone.scene');
    await scene.transitionTo(Scenes.Zone, ZoneScene, { slug });
    return true;
}

/**
 * Back to the square the way a zone's own `square` exit goes. A home map
 * carries a `hub` exit, and a reviewer should not have to find it by walking
 * the painting's edge. False when the gate is shut, there is no scene, or the
 * square is already the live scene.
 */
export async function returnToSquare(scene: BaseScene | undefined): Promise<boolean> {
    if (!zoneDevToolsOpen()) return false;
    if (!scene?.transitionTo || scene.scene.key === Scenes.HubWorld) return false;
    const { HubWorldScene } = await import('../hub-world/hub-world.scene');
    await scene.transitionTo(Scenes.HubWorld, HubWorldScene, { from: 'zone' });
    return true;
}
