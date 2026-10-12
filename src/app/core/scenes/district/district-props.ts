import { districtArtVisit, registerDistrictArt } from './district-lighting';
import type { LightingRegistration } from '../../../shared/lib/lighting/lighting.types';
import type Phaser from 'phaser';
import type { DistrictObject, MapPoint } from './district-map';
import { DISTRICT_DEPTHS, districtPropDepth } from './district-plumbing';
import type { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    playAnimatedProp,
    stillFrameName,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import { animatedObject } from '../../../shared/config/animated-objects.config';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { chebyshev, PMD_DIRECTIONS } from '../../../shared/lib/dungeon/grid-util';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The set dressing a painted district ships ON the map (doc 32 §2, H2).
 *
 * `rsground-to-tiled.py` carries two PMDO layers across that the square never
 * had, because the square's scenery is painted into its one image and a
 * PMDO ground map's is not: `Decorations` (the flower beds and stump chairs
 * PMDO placed as entities) and `NPCs` (29 placements with a species and a
 * facing on the Guild Grounds). Both are drawn from the `objects/` and
 * `sprites/` families the game already loads, so a district is populated
 * without one new asset — and both are DATA, so this file is the whole of
 * "draw what the map says" and no scene grows a copy.
 *
 * Nothing here throws. Scenery is decoration on a path that is already
 * running: a missing sheet is a lawn with one less flower on it, and a
 * species outside sprite coverage is a townsfolk who is not there today.
 */

/** A `dir` property off the map, as a driver facing. Unknown reads as 'down'. */
export function facingFor(dir: unknown): Direction8 {
    return typeof dir === 'number' && dir >= 0 && dir < PMD_DIRECTIONS.length
        ? PMD_DIRECTIONS[dir]
        : 'down';
}

/**
 * The `objects/` manifest key for a Decorations entry.
 *
 * PMDO names the entity (`Flowers_Town_1`, `Stump_Chair`); the sheet family
 * suffixes it by how the art mirrors (`.Flip` for the ones with a flipped
 * twin, `.None` otherwise). Asked of the live manifest rather than tabled,
 * so a re-cut sheet that changes suffix costs no code change and an unknown
 * decoration costs nothing at all — no request, no 404, no console noise.
 */
export function objectSheetFor(loader: SheetLoaderService, name: string): string | null {
    if (!name) return null;
    for (const key of [name, `${name}.Flip`, `${name}.None`]) {
        if (loader.exists('objects', key)) return key;
    }
    return null;
}

/** One mounted prop family, so a scene can tear its dressing down at once. */
export interface DistrictPropSet {
    count(): number;
    destroy(): void;
}

/**
 * Draw the map's `Decorations` (and any extra props the scene asks for) from
 * the `objects/` sheets.
 *
 * Animated strips play with their INDEX as the phase, so two beds of the same
 * flower are visibly out of step and every player sees the same lawn — the
 * square's `createAmbientProps` rule, applied to a map that ships its own
 * placements. Still squares (the stump chairs and tables) mount frame 0.
 *
 * `ySort` sorts each prop by its feet (`districtPropDepth` of the art's
 * bottom edge — they mount at origin 0.5) instead of the flat `depth`, so the
 * walker passes in front of it from below and behind it from above. A point
 * of interest's props use it (`district-poi.ts`); the map's own beds keep
 * the flat band they have always had.
 */
export async function mountMapDecorations(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    decorations: readonly DistrictObject[],
    opts: { reducedMotion?: boolean; depth?: number; ySort?: boolean; stillAlive?: () => boolean } = {},
): Promise<DistrictPropSet> {
    const sprites: Phaser.GameObjects.Sprite[] = [];
    const lighting: LightingRegistration[] = [];
    const visit = districtArtVisit(scene);
    const alive = () => visit() && (opts.stillAlive?.() ?? true);
    const depth = opts.depth ?? DISTRICT_DEPTHS.prop;
    // One pass per SHEET, not per point: the Guild Grounds places 40 flowers
    // from two strips, and loading per point would be 40 waits on 2 fetches.
    const bySheet = new Map<string, DistrictObject[]>();
    for (const decoration of decorations) {
        const sheet = objectSheetFor(loader, decoration.name);
        if (!sheet) continue;
        const bucket = bySheet.get(sheet);
        if (bucket) bucket.push(decoration);
        else bySheet.set(sheet, [decoration]);
    }

    for (const [sheet, points] of bySheet) {
        const spec = animatedObject(sheet);
        const ok = spec
            ? await ensureAnimatedProp(scene, loader, sheet)
            : // A still square has no rate to declare: one frame, held.
              await loader.ensureLoaded(scene, 'objects', sheet, 1, 0);
        if (!alive()) break;
        if (!ok) continue;
        const handle = spec ? animatedPropHandle(scene, loader, sheet) : null;
        const texture = loader.textureKey('objects', sheet);
        if (!scene.textures.exists(texture)) continue;
        for (const [index, point] of points.entries()) {
            const sprite = scene.add
                .sprite(point.x, point.y, texture, stillFrameName(sheet))
                .setDepth(depth);
            if (opts.ySort) sprite.setDepth(districtPropDepth(sprite.y + sprite.displayHeight / 2));
            if (handle) {
                playAnimatedProp(sprite, handle, {
                    phase: index,
                    reducedMotion: opts.reducedMotion,
                });
            }
            // Readable sign artwork must be excluded by the authored placement.
            if (point.props['readableText'] !== true) {
                const registration = registerDistrictArt(scene, { sprite, kind: 'actor' });
                if (registration) lighting.push(registration);
            }
            sprites.push(sprite);
        }
    }

    return {
        count: () => sprites.length,
        destroy: () => {
            for (const registration of lighting.splice(0)) registration.destroy();
            for (const sprite of sprites) sprite.destroy();
            sprites.length = 0;
        },
    };
}

/**
 * Which of the map's NPC placements actually get drawn.
 *
 * Keep map order, reserving each accepted NPC's footprint before considering
 * the next. Unsupported species reserve nothing. A later overlapping NPC is
 * omitted rather than moved blindly onto a wall or table.
 *
 * - a placement within `minStationDistance` of a station point, because the
 *   station draws its OWN keeper there (the Guild Grounds' `shop` stall
 *   already has a Kecleon painted into the NPC layer, and doc 32 §3 puts the
 *   mega-stone Kecleon on the same counter);
 * - a species outside sprite coverage, which would render as the Substitute
 *   "?" doll — a question mark standing in a park is worse set dressing than
 *   an empty patch of grass.
 * - a placement overlapping an accepted ambient NPC's square footprint,
 *   including diagonals and points straddling a tile boundary.
 */
export function ambientNpcPlacements(
    npcs: readonly DistrictObject[],
    stations: readonly MapPoint[],
    opts: { hasSprite(species: string): boolean; minStationDistance: number },
): DistrictObject[] {
    const placed: DistrictObject[] = [];
    return npcs.filter(npc => {
        const species = npc.props['species'];
        if (typeof species !== 'string' || !species) return false;
        if (!opts.hasSprite(species)) return false;
        if (
            stations.some(
                station =>
                    Math.hypot(station.x - npc.x, station.y - npc.y) < opts.minStationDistance,
            )
        )
            return false;
        if (placed.some(other => chebyshev(npc, other) < BALANCE.ambientNpcSpacingPx)) return false;
        placed.push(npc);
        return true;
    });
}
