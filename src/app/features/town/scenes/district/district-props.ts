import { districtArtVisit, registerDistrictArt } from '../../../../core/scenes/district-kit/district-lighting';
import type { LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';
import type Phaser from 'phaser';
import type { DistrictObject, MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS, districtPropDepth, sortMonByFeet } from '../../../../core/scenes/district-kit/district-plumbing';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    playAnimatedProp,
    stillFrameName,
} from '../../../dungeon/lib/sheets/animated-prop';
import { animatedObject } from '../../../../shared/config/animated-objects.config';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUB_STATION_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { townsfolkFor } from '../../../../shared/config/town/townsfolk.config';
import type { TownsfolkMap } from '../../../../shared/config/town/townsfolk.config';
import { TALK_TO_KEY, interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';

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
 *
 * The NPCs are no longer only scenery (ticket #1887): each drawn one comes
 * back with the walk-up interactable its `townsfolk.config.ts` row makes,
 * and the scene registers it next to its body.
 */

/**
 * PMDO's `Dir8` (RogueElements), the order a converted map's `dir` property
 * is written in: down, then CLOCKWISE on screen — down-left, left, up-left.
 *
 * NOT `PMD_DIRECTIONS`, which is SpriteCollab's row order and runs the other
 * way round (down, down-right, right…). Read through that table every map
 * facing came out mirrored left↔right (owner, 2026-11-04: "a lot of them are
 * looking at the grass/walls"): the Landing's catch pair stood back to back,
 * Meowth stared into the east palms and Noctowl off the west edge. The map's
 * own markers say which order it is — `entrance_east` is `dir: 2` and
 * `entrance_west` is `dir: 6`, each facing INTO the map.
 */
export const PMDO_DIR8 = [
    'down',
    'down-left',
    'left',
    'up-left',
    'up',
    'up-right',
    'right',
    'down-right',
] as const satisfies readonly Direction8[];

/** A `dir` property off the map (PMDO `Dir8`), as a driver facing. Unknown reads as 'down'. */
export function facingFor(dir: unknown): Direction8 {
    return typeof dir === 'number' && Number.isInteger(dir) && dir >= 0 && dir < PMDO_DIR8.length
        ? PMDO_DIR8[dir]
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
export function objectSheetFor(loader: Pick<SheetLoaderService, 'exists'>, name: string): string | null {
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
 * `ySort` uses each sprite's bottom edge; absent keeps the authored flat depth.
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
            const sprite = scene.add.sprite(point.x, point.y, texture, stillFrameName(sheet));
            sprite.setDepth(opts.ySort ? districtPropDepth(sprite.y + sprite.displayHeight / 2) : depth);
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

/**
 * The walk-up interactable a drawn placement becomes: "Talk to <species>"
 * at the body's own point, answering with its `townsfolk.config.ts` row and
 * speaking with its own face. Null when the row is scenery or there is none.
 *
 * Keyed `npc:<scene>:<object name>` — the map JSON's own name for it, which
 * is unique per map and never a station key (no station key has a colon).
 */
export function ambientNpcInteractable(
    sceneKey: string,
    map: TownsfolkMap,
    placement: DistrictObject,
    info: { name: string; spriteId: string },
): DistrictInteractable | null {
    const row = townsfolkFor(map, {
        name: placement.name,
        species: String(placement.props['species'] ?? ''),
    });
    const response = row?.response;
    if (!response) return null;
    return {
        key: interactableKey('npc', sceneKey, placement.name),
        x: placement.x,
        y: placement.y,
        label: { key: TALK_TO_KEY, speciesParams: { name: info.name } },
        response:
            response.kind === 'talk'
                ? {
                      kind: 'talk',
                      lines: response.lines,
                      ...(response.pick ? { pick: response.pick } : {}),
                      speaker: {
                          species: info.name,
                          dexNo: Number(info.spriteId),
                          ...(response.emotion ? { emotion: response.emotion } : {}),
                      },
                  }
                : response,
    };
}

/** One drawn townsfolk: its body, and what `[E]` at it does (if anything). */
export interface AmbientNpc {
    placement: DistrictObject;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    driver: PMDAnimationDriver;
    /** The facing the map gave them — what a talk turns them back to. */
    facing: Direction8;
    interactable: DistrictInteractable | null;
}

/** The map's drawn townsfolk, torn down together. */
export interface AmbientNpcSet extends DistrictPropSet {
    readonly npcs: readonly AmbientNpc[];
}

/**
 * Draw the map's `NPCs` layer — the placements `ambientNpcPlacements` keeps
 * — and pair each body with its interactable.
 *
 * The Guild Grounds and the Landing each had a copy of this; it is one now.
 * Every townsfolk stands where the map put them with no walk path, so the
 * load is the hub keepers' one Idle group (`HUB_STATION_ANIMATIONS`), and
 * each is y-sorted by its feet (W8) — flat at 39 they were in front of the
 * leader from every side, including from south of them.
 *
 * Un-awaited by the map's fade-in: they are the town being busy, and nobody
 * notices which second one turns up. A visit that ends mid-load stops
 * drawing; whatever was drawn is the scene's to tear down with the rest.
 */
export async function mountAmbientNpcs(
    scene: Phaser.Scene,
    pokemon: Pick<PokemonLoaderService, 'loadPokemon'>,
    opts: {
        npcs: readonly DistrictObject[];
        /** Live station points: a townsfolk on a keeper's marker is not drawn. */
        stations: readonly MapPoint[];
        /** The scene key the interactables are namespaced under. */
        sceneKey: string;
        /** Which `townsfolk.config.ts` rows answer for this map. */
        map: TownsfolkMap;
        stillAlive?: () => boolean;
    },
): Promise<AmbientNpcSet> {
    const npcs: AmbientNpc[] = [];
    const visit = districtArtVisit(scene);
    const alive = () => visit() && (opts.stillAlive?.() ?? true);
    const placements = ambientNpcPlacements(opts.npcs, opts.stations, {
        hasSprite: species => getPMDSpriteInfo(species).hasSprite,
        // A townsfolk inside a keeper's own footprint would be drawn over
        // them; the square's ambient rule is the same 24px.
        minStationDistance: 24,
    });
    for (const placement of placements) {
        if (!alive()) break;
        try {
            const info = getPMDSpriteInfo(String(placement.props['species']));
            const manager = await pokemon.loadPokemon(scene, info.spriteId, info.name, {
                animations: HUB_STATION_ANIMATIONS,
            });
            if (!manager || !alive()) continue;
            const driver = new PMDAnimationDriver(scene, manager);
            const sprites = driver.initSprites(placement.x, placement.y);
            driver.ensureAnimations();
            const facing = facingFor(placement.props['dir']);
            driver.setIdle(facing);
            sortMonByFeet(sprites.sprite, sprites.shadow);
            npcs.push({
                placement,
                ...sprites,
                driver,
                facing,
                interactable: ambientNpcInteractable(opts.sceneKey, opts.map, placement, info),
            });
        } catch {
            /* one absent neighbour is a quieter town, never an error */
        }
    }
    return {
        npcs,
        count: () => npcs.length,
        destroy: () => {
            for (const npc of npcs.splice(0)) {
                npc.sprite.destroy();
                npc.shadow.destroy();
            }
        },
    };
}
