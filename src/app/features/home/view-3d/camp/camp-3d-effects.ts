import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { DIG_MARKER_COLOUR } from '../../lib/garden-verbs';
import { WATERING, wateringPlays } from '../../lib/watering';
import type { WalkDigFrame, WalkEffectFrame } from '../../services/walk-frame';
import {
    particleFlipbookMs,
    type ParticleFlipbookSheet,
    type ParticleFlipbookSpot,
} from '../../../../shared/lib/three/particle-flipbook';
import { ParticleSheetPlayer } from '../../../../shared/lib/three/particle-sheet-player';
import { HOME_3D_WORLD_PER_PX } from '../shared/home-3d-layout';
import type { CampHeightfield } from './camp-heightfield';

/**
 * What the 2D plot plays over the yard, drawn in the camp's 3D view (the
 * camp parity ticket, after the frame contract #1532): the dig-up carry's
 * target outline (`PlotFrame.dig`) and a watering's drops and splash (a
 * `water` entry in `PlotFrame.effects`). A rung bell's rock is the room's
 * `home3dRingRocks`, handed to `Camp3dProps.setRocks`. Presentation only:
 * the 2D plot keeps every rule.
 */

/** The ground under a plot-world px, world units: what the outline and the splash lie on. */
type Ground = Pick<CampHeightfield, 'toWorld'>;

/**
 * The dig-up target's outline as triangles on the ground (THREE-free, for a
 * spec): four bars inside the frame's rectangle (plot-world px),
 * `CAMP_3D.effects.digLinePx` wide and meeting without overlap so the
 * see-through gold is even all round, each cut every `digStepPx` along its
 * length and every vertex `digLift` over the heightfield there. Empty for a
 * rectangle with no inside.
 */
export function camp3dDigStrip(field: Ground, dig: WalkDigFrame): { positions: number[]; indices: number[] } {
    const positions: number[] = [];
    const indices: number[] = [];
    const x0 = Math.min(dig.x, dig.x + dig.w);
    const x1 = Math.max(dig.x, dig.x + dig.w);
    const y0 = Math.min(dig.y, dig.y + dig.h);
    const y1 = Math.max(dig.y, dig.y + dig.h);
    const t = Math.min(CAMP_3D.effects.digLinePx, (x1 - x0) / 2, (y1 - y0) / 2);
    if (!(t > 0)) return { positions, indices };
    const { digLift, digStepPx } = CAMP_3D.effects;
    const vertex = (px: number, py: number): void => {
        const at = field.toWorld(px, py);
        positions.push(at.x, at.y + digLift, at.z);
    };
    // One bar: `along` its length from a to b, `across` its width from c to d.
    const bar = (horizontal: boolean, a: number, b: number, c: number, d: number): void => {
        if (!(b > a)) return;
        const steps = Math.max(1, Math.ceil((b - a) / digStepPx));
        const first = positions.length / 3;
        for (let i = 0; i <= steps; i++) {
            const s = a + ((b - a) * i) / steps;
            if (horizontal) {
                vertex(s, c);
                vertex(s, d);
            } else {
                vertex(c, s);
                vertex(d, s);
            }
        }
        for (let i = 0; i < steps; i++) {
            const at = first + i * 2;
            indices.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
        }
    };
    bar(true, x0, x1, y0, y0 + t);
    bar(true, x0, x1, y1 - t, y1);
    bar(false, y0 + t, y1 - t, x0, x0 + t);
    bar(false, y0 + t, y1 - t, x1 - t, x1);
    return { positions, indices };
}

/**
 * The dig-up target's outline on the camp: ONE mesh (`camp3dDigStrip`) in
 * 2D's gold (`DIG_MARKER_COLOUR`) at the 2D stroke's 0.95, unlit (2D draws
 * it over the camp's grade, as the room's is), depth-tested over a floor
 * decal and under the contact shadows, so whoever stands on it stands over
 * it. Rebuilt only when the rectangle moves; with no target it is hidden,
 * and draws nothing.
 */
export class Camp3dDigOutline {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    private key = '';

    constructor(private readonly field: Ground) {
        this.mesh = new THREE.Mesh(
            new THREE.BufferGeometry(),
            new THREE.MeshBasicMaterial({
                color: DIG_MARKER_COLOUR,
                transparent: true,
                opacity: CAMP_3D.effects.digOpacity,
                depthWrite: false,
                side: THREE.DoubleSide,
                toneMapped: false,
            }),
        );
        this.mesh.name = 'camp-3d-dig-target';
        this.mesh.visible = false;
    }

    /** The target this frame (plot-world px), or none. */
    set(dig: WalkDigFrame | undefined): void {
        if (!dig) {
            this.mesh.visible = false;
            return;
        }
        const key = `${dig.x},${dig.y},${dig.w},${dig.h}`;
        if (key !== this.key) {
            this.key = key;
            const { positions, indices } = camp3dDigStrip(this.field, dig);
            this.mesh.geometry.dispose();
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setIndex(indices);
            this.mesh.geometry = geometry;
        }
        this.mesh.visible = (this.mesh.geometry.index?.count ?? 0) > 0;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}

/** A watering's sheet, by its part in `wateringPlays`. */
export type Camp3dWaterSheet = 'drop' | 'splash';

/** One sheet's play in the camp: where its quad's centre is, when it starts, and when its last frame is over. */
export interface Camp3dWaterSpot extends ParticleFlipbookSpot {
    readonly sheet: Camp3dWaterSheet;
    readonly endMs: number;
}

/** How long a one-shot sheet plays, ms: its row at the 2D loader's rate. */
export { particleFlipbookMs as particleSheetMs } from '../../../../shared/lib/three/particle-flipbook';

/**
 * One watering's plays on the camp (THREE-free numbers, for a spec): the 2D
 * timeline (`wateringPlays`) at the frame's splash point, each drop at its
 * 2D spread across the bed, on the heightfield. A frame stands on the
 * ground: its centre half a frame up, and a drop 2D's own lift higher
 * (2D draws it that far up the screen, over the bed). Without a drop sheet
 * the splash plays at once, as 2D's does; without a splash sheet only the
 * drops play.
 */
export function camp3dWaterSpots(
    effect: Pick<WalkEffectFrame, 'x' | 'y' | 'startedMs'>,
    field: Ground,
    sheets: { readonly drop: ParticleFlipbookSheet | null; readonly splash: ParticleFlipbookSheet | null },
): Camp3dWaterSpot[] {
    const spots: Camp3dWaterSpot[] = [];
    for (const play of wateringPlays(sheets.drop !== null)) {
        const sheet = sheets[play.sheet];
        if (!sheet) continue;
        const at = field.toWorld(effect.x + play.dx, effect.y);
        const startedMs = effect.startedMs + play.atMs;
        spots.push({
            sheet: play.sheet,
            x: at.x,
            y: at.y + (sheet.frame_height / 2 - play.dy) * HOME_3D_WORLD_PER_PX,
            z: at.z,
            startedMs,
            endMs: startedMs + particleFlipbookMs(sheet),
        });
    }
    return spots;
}

export interface Camp3dWaterOptions {
    /** The 2D particle manifest's row for a short key (`ParticleLoaderService.sheet`), or null. */
    readonly sheet: (shortKey: string) => ParticleFlipbookSheet | null;
    /** The sheet's picture (`particleSheetPath`, through the scene's textures). */
    readonly texture: (sheet: ParticleFlipbookSheet) => Promise<THREE.Texture>;
}

/**
 * A watering's drops and splash on the camp: the 2D sheets
 * (`Water_Spout_Drop`, `Water_Spout_Splash`) through `ParticleFlipbook`,
 * one flipbook a sheet, so every watering playing at once is at most two
 * draws, and none at rest (a flipbook with no spot hides its mesh).
 *
 * A watering starts on the first frame that lists its id (ids rise across
 * the page, so a higher one is a new one) and plays its whole timeline from
 * its own `startedMs`, so a view opened mid-pour picks it up where 2D is.
 * Each sheet plays to its last frame even after the frame stops listing
 * the effect, as 2D's fire-and-forget sprites do. Played under Reduce
 * Motion too: 2D plays them there.
 *
 * A sheet's picture is fetched the first time a watering needs it (2D's
 * own first play fetches it too); a missing sheet or picture plays
 * nothing and raises nothing.
 */
export class Camp3dWater {
    private readonly player: ParticleSheetPlayer;
    readonly group: THREE.Group;
    private lastId = 0;

    constructor(private readonly field: Ground, options: Camp3dWaterOptions) {
        this.player = new ParticleSheetPlayer({
            name: 'camp-3d-water-effects',
            ...options,
            meshName: part => `camp-3d-water-${part}`,
            worldPerPx: HOME_3D_WORLD_PER_PX,
            opacity: CAMP_3D.effects.waterOpacity,
            brightness: CAMP_3D.effects.waterBrightness,
        });
        this.group = this.player.group;
    }

    /** Start every watering this frame lists for the first time. */
    sync(effects: readonly WalkEffectFrame[] | undefined): void {
        if (!effects) return;
        for (const effect of effects) {
            if (effect.id <= this.lastId) continue;
            this.lastId = Math.max(this.lastId, effect.id);
            if (effect.kind !== 'water') continue;
            const drop = this.player.sheet('drop', WATERING.dropParticle);
            const splash = this.player.sheet('splash', WATERING.splashParticle);
            this.player.add(camp3dWaterSpots(effect, this.field, { drop, splash }));
        }
    }

    /** Lay this draw's frames at `nowMs`, a played-out sheet dropped. The time of day grades them in the curve. */
    step(nowMs: number, tint?: THREE.Color): void {
        this.player.step(nowMs, tint);
    }

    /** How many of each sheet drew on the last `step`: for a spec and the probe. */
    playing(): { readonly drops: number; readonly splashes: number } {
        return { drops: this.player.playing('drop'), splashes: this.player.playing('splash') };
    }

    /** The flipbooks' meshes: not surfaces, so GTAO's normal pass must not see them. */
    meshes(): THREE.Object3D[] {
        return this.player.meshes();
    }

    dispose(): void {
        this.player.dispose();
    }
}
