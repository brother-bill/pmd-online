import type * as THREE from 'three';

import { CAMP_3D_LIGHTS, CAMP_LIGHT_POOL_MAX } from '../../config/camp-3d-lights.config';
import { furnitureLightStrength } from '../../lib/furniture-light-3d';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { Home3dLamps, home3dLampSources, type Home3dLampMode, type Home3dLampSource, type Home3dLampState } from '../home/home-3d-lamps';
import type { Home3dDefLookup, Home3dPiece } from '../home/home-3d-layout';
import { campFireAlive } from './camp-3d-fire-host';
import { mixByTime, type CampTimeBlend } from './camp-time-of-day';

/**
 * The camp's furniture lights (the camp 3D furniture lights ticket): every
 * yard piece whose row declares `emissive` lights the camp as the night
 * comes, by the room's own rules (`furniture-light-3d.ts`) and the room's
 * own pool (`Home3dLamps`), every number in `CAMP_3D_LIGHTS`.
 *
 * - On a tier with point lights (`campLightPool`: High and Ultra), a FIXED
 *   pool of `CAMP_LIGHT_POOL_MAX`, built with the scene; the tier's share
 *   are in the light count, handed to the pieces nearest the camera's pivot,
 *   the rest hidden. Only a change of setting moves the count.
 * - Below them (the phone model tier, and any row where the campfire does
 *   not light), no point light: a soft pool on the ground under each piece,
 *   all one instanced draw, and an actor in a piece's reach takes its
 *   colour through its tint.
 * - A piece that burns (`CampFire`) gives its light once: where its fire
 *   lights (`campFireAlive`) it is the fire's alone, and below that its
 *   ground glow stands in for it.
 * - Strength rises with the look's night (`campLightStrength`); a flame
 *   flickers, and Reduce Motion holds it steady.
 */

/** A yard piece's light on the camp: the room's source, on the ground under it, and whether a `CampFire` burns on it. */
export interface Camp3dLampSource extends Home3dLampSource {
    readonly ground: number;
    readonly fire: boolean;
}

/** Does a placed row burn as the dressing's campfire does (`CAMP_3D_LIGHTS.campFirePieces`)? */
export function burnsAsCampFire(furnitureId: string): boolean {
    return CAMP_3D_LIGHTS.campFirePieces.includes(furnitureId);
}

/**
 * The pool's point lights a setting hands out: its model tier's share, on
 * the settings where the campfire lights; none otherwise (a glow tier).
 */
export function campLightPool(settings: Pick<GraphicsSettings, 'modelTier' | 'foliageDensity'>): number {
    if (!campFireAlive(settings)) return 0;
    return Math.min(CAMP_LIGHT_POOL_MAX, CAMP_3D_LIGHTS.pointLights[settings.modelTier]);
}

/** The lights' strength at the look's blend, 0 (noon) to 1 (night): rising with the night. */
export function campLightStrength(blend: CampTimeBlend): number {
    return furnitureLightStrength(mixByTime(CAMP_3D_LIGHTS.daylight, blend));
}

/** The yard pieces that give light, each on its own ground, a burning one (`fires`, by instance id) marked. */
export function camp3dLampSources(
    yard: readonly { readonly piece: Home3dPiece; readonly ground: number }[],
    fires: ReadonlySet<string>,
    defs?: Home3dDefLookup,
): Camp3dLampSource[] {
    const out: Camp3dLampSource[] = [];
    for (const { piece, ground } of yard) {
        for (const source of home3dLampSources([piece], defs)) out.push({ ...source, ground, fire: fires.has(source.id) });
    }
    return out;
}

/** The camp's lamps: the room's pool, sized for the camp's tiers and glowing on its ground. */
export class Camp3dLights {
    private readonly lamps = new Home3dLamps(CAMP_LIGHT_POOL_MAX, CAMP_3D_LIGHTS.glow.max, CAMP_3D_LIGHTS.glow);
    private sources: readonly Camp3dLampSource[] = [];
    /** The lamps among the packs' pieces in the yard (`CampYard`), which a restage leaves standing. */
    private yard: readonly Camp3dLampSource[] = [];
    private fireLit = true;

    get group(): THREE.Group {
        return this.lamps.group;
    }

    /** The glow's one mesh: not a surface, so GTAO's normal pass must not see it. */
    get glowMesh(): THREE.InstancedMesh {
        return this.lamps.glowMesh;
    }

    /** The video setting: the tier's lights, or the glow. True when the scene's light count changed. */
    applyGraphics(settings: Pick<GraphicsSettings, 'modelTier' | 'foliageDensity'>): boolean {
        const pool = campLightPool(settings);
        const mode: Home3dLampMode = pool > 0 ? 'lights' : 'glow';
        // Both always run: one may change the count and the other not.
        const moded = this.lamps.setMode(mode);
        const sized = this.lamps.setActive(pool);
        this.fireLit = campFireAlive(settings);
        this.handOut();
        return moded || sized;
    }

    /** The yard's lit pieces (`Camp3dProps.lampSources`), again after a restage. */
    setSources(sources: readonly Camp3dLampSource[]): void {
        this.sources = sources;
        this.handOut();
    }

    setYard(yard: readonly Camp3dLampSource[]): void {
        this.yard = yard;
        this.handOut();
    }

    setTime(blend: CampTimeBlend): void {
        this.lamps.setStrength(campLightStrength(blend));
    }

    /** This draw's lights round `focus` (the camera's pivot); before the scene's lights are collected. */
    step(nowMs: number, reducedMotion: boolean, focus: { readonly x: number; readonly z: number }): void {
        this.lamps.step(nowMs, reducedMotion, focus);
    }

    /** An actor's tint at (`x`, `z`) this draw: the glows' colour near it, white on a lit tier. */
    actorTint(x: number, z: number, out: THREE.Color): THREE.Color {
        return this.lamps.glowTintAt(x, z, CAMP_3D_LIGHTS.actorTint.gain, out);
    }

    state(): Home3dLampState {
        return this.lamps.state();
    }

    /** The pool's lights, in pool order: for a spec. */
    poolLights(): readonly THREE.PointLight[] {
        return this.lamps.poolLights();
    }

    dispose(): void {
        this.lamps.dispose();
        this.sources = [];
    }

    /** A burning piece's light is its fire's wherever the fire lights; below that its glow stands in. */
    private handOut(): void {
        this.lamps.setSources([...this.sources, ...this.yard].filter(source => !this.fireLit || !source.fire));
    }
}
