import { DistrictGroundSurfaces } from './district-ground-surfaces-renderer';
import { safeGroundSurfaces, supportedGroundColliders } from './district-ground-surfaces';
import type Phaser from 'phaser';
import type { DistrictAmbienceOptions } from './ambience/district-ambience';
import type { LightingProfile } from '../../../shared/lib/lighting/lighting.types';
import type { Scenes } from '../../../shared/enums/scenes';
import type { ColumnEvent } from '../../../shared/config/column-vfx.config';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import type { Direction8 } from '../../../shared/types/grid';
import type { DistrictMapData, MapPoint, MapRect, TiledMapJson } from './district-map';
import { readDistrictMap } from './district-map';
import { buildColliders } from './district-plumbing';
import { DISTRICT_DEPTHS } from './district-plumbing';
import { BASE_FRAME } from './district-painting-frame';
import type { LetterboxMargin, PaintingInset } from './district-letterbox';

/**
 * What an outdoor map IS, as data (doc 32 §6, H1).
 *
 * A district scene is a descriptor plus whatever that place does for a
 * living: the plumbing — anchors, colliders, camera, player, prompt, exits,
 * presence, the click logger — comes from `DistrictScene`, and this is the
 * only thing each map has to state for itself.
 */
export interface DistrictExit {
    /** Scene to hand off to. */
    to: Scenes;
    /** The `from` value the target reads to pick its paired spawn point. */
    spawnOnArrival: string;
    /**
     * The direction the player must be WALKING for this exit to fire.
     * Standing in the rect never departs (the hub/plot rule): it is input
     * intent, not body velocity — at a map's edge Arcade zeroes velocity
     * every step, so the body is not moving even while the player holds a key.
     */
    intent?: 'left' | 'right' | 'up' | 'down';
    /** Fallback rect for a map whose "Exits" layer has no rect of this name. */
    rect?: MapRect;
    /**
     * Column of light played on the leader as they leave (doc 30 §3.3, A5).
     * A road out reads as a portal; omit it and the exit is a plain fade,
     * which is what the west road has always been.
     */
    portal?: ColumnEvent;
}

export interface DistrictDescriptor {
    /** Explicit opt-in. Omitted for interiors: no outdoor controller or cycle. */
    lighting?: LightingProfile;
    /** Painted districts only; omitted unless this visit explicitly opts in. */
    ambience?: DistrictAmbienceOptions;
    /** Scene key. Also the tilemap/texture cache prefix, unless `cacheKey` is set. */
    key: string;
    /**
     * Tilemap/texture cache prefix, when it must not be the scene key.
     *
     * Exactly one scene needs this: the plot (doc 33 §3, W5a). There is one
     * west road and therefore one `PlotScene`, but the ground under it is the
     * player's choice out of seven camps — and Phaser's loader is keyed, not
     * versioned. `load.image('PlotScene-below', …)` is a no-op once the key
     * exists, so a player who re-picked their terrain would keep walking on
     * the painting of the one they left.
     */
    cacheKey?: string;
    /**
     * Map JSON path. In-repo by default (`maps/north.json`, served out of
     * `public/`) — set `mapOnCdn` when it is CDN-relative instead.
     */
    mapJson: string;
    /**
     * `mapJson` is a path on the asset CDN, to be joined through
     * `AssetService`. The square's map is: it lives under the hand-managed
     * `feature/` prefix, which the converted districts cannot be written to.
     */
    mapOnCdn?: boolean;
    /**
     * The painting below the player, CDN-relative (doc 32 §2: the painting IS
     * the map). Drawn with `add.image` at native size — never resampled.
     */
    image?: string;
    /** Optional second painting drawn OVER the player (cliffs, hut tops). */
    imageAbove?: string;
    /**
     * Painting px at the edges that are not part of the picture (a
     * generator's border, `PaintingInset` in district-letterbox.ts). The
     * camera is bounded to what is left and its fit zoom covers the view
     * with it, the painting is cropped to it, and the letterbox mirrors its
     * edges. The map's grid, colliders and exits are unchanged.
     */
    paintingInset?: PaintingInset;
    /**
     * What fills the margin when the map is smaller than the view
     * (`mountLetterboxBackdrop`, district-letterbox.ts). `'mirror'`, the
     * default and every outdoor map's, continues the painting's own edges
     * into the dark, which reads as the place going on. An interior asks for
     * `'black'`: its walls and corners mirrored into all four margins read
     * as the room repeating like a texture (owner 2026-12-17, #6940, the
     * Pelipper Post). Either way the room keeps its fit zoom and stays
     * centered, drawn once.
     */
    letterboxMargin?: LetterboxMargin;
    /**
     * Tile-layer maps name their tileset instead of an image. No outdoor map
     * ships one today (the square became a painting on 2026-10-12, #1887);
     * the path stays so the app can still draw a tile map.
     * `imageUrl` is loaded only when the texture is not already in the game.
     */
    tileset?: { name: string; textureKey: string; imageUrl?: string };
    /**
     * Authored base camera zoom. Town maps use the same integer, 3 (doc 32
     * §2), whatever grid its painting was authored on: the painting is drawn
     * 1:1 in world px, so the grid never enters the scale.
     * `district.scene.spec.ts` fails on an outdoor map that differs.
     */
    zoom: number;
    /** Raise the base integer zoom when the viewport is wider than this native painting. */
    fitViewportWidth?: boolean;
    /**
     * The Friend Area camera (`devicePixelFitZoom`, district-letterbox.ts):
     * never a zoom at which the painting is short of the view (operator
     * 2026-11-22), and among those the largest from `zoom` down to
     * `BALANCE.zoneZoomFloor` at which each painting px lands on a whole
     * number of DEVICE px (owner #4613: "the image quality is poor"). A
     * Friend Area visit sets it (`friendAreaDescriptor`); the plot's grounds,
     * the camps and the town maps never do, and keep the letterbox fit. The
     * region maps do (owner playtest 2026-11-29: Halfturn showed bars at
     * both sides), so each fills the view at every supported aspect.
     */
    wholeDevicePixelZoom?: boolean;
    bgm: string;
    /**
     * The map's track in the lighting clock's `night` phase, in place of
     * `bgm` (`placeTrackAt`, owner 2026-11-29). Only on a map with an
     * outdoor `lighting` cycle: the square and the base camps play the
     * owner's Night Town after dark. A map that stays up across dusk or dawn
     * crossfades between the two (`DistrictScene`).
     */
    nightBgm?: string;
    /**
     * The map's track in the lighting clock's `dusk` phase, in place of
     * `bgm` (`placeTrackAt`): Evensong's tower sings "Goodnight" at every
     * dusk (doc 71 A4-7c). Like `nightBgm`, only on a map with an outdoor
     * `lighting` cycle, and a map that stays up across the phase's edges
     * crossfades into and out of it (`DistrictScene`).
     */
    duskBgm?: string;
    presence: PresenceLocation;
    /**
     * The region this map IS, for a region's own map (doc 69 R2/R3): sent
     * as presence `placeKey`, so party cards and the world map's story layer
     * place a member in that region. Absent on town maps.
     */
    placeKey?: string;
    /** Used when the map's "Stations" layer has no matching spawn point. */
    spawnDefault: MapPoint;
    /**
     * Arrival `from` → the "Stations" point to spawn on. Unlisted arrivals
     * (and the first visit) use the point named `spawn`, then `spawnDefault`.
     */
    spawns?: Record<string, string>;
    /** Arrival `from` → face into the district, continuing along the road. */
    spawnFacings?: Record<string, Direction8>;
    /**
     * Arrival `from` → where to land when the map ships no such point.
     *
     * The square needs all of it — its tilemap has no "Stations" layer at
     * all (see `stationsOnMap`), so each road home would otherwise drop the
     * player on the one `spawnDefault` instead of at the mouth of the road
     * they just walked down.
     *
     * A painted district needs it for the one kind of arrival its map has no
     * word for: coming back out of a DOOR. Their "Stations" layers ship the
     * interactables — the point a keeper stands on — and the spot a player is
     * put down on beside one is a different thing that no converter emits.
     * The Guild Grounds' quiz tent is that (see `NORTH_DESCRIPTOR`), and it
     * names an anchor as well, so a later re-cut of `north.json` that does
     * ship the point takes over from the row here — which is what happened
     * to the stadium's `stadium-door` on 2026-09-23.
     */
    spawnFallbacks?: Record<string, MapPoint>;
    /**
     * Does this map ship its station anchors on a "Stations" object layer?
     *
     * The painted districts do, so a station naming a point that is not
     * there is a converter regression and `DistrictScene` says so out loud.
     * The square does NOT (verified: `pnpm run emit:map-obstacles hub`
     * records zero station points), so its table's own coordinates are the
     * source and a missing anchor is the normal case, not a warning per
     * station per visit.
     */
    stationsOnMap?: boolean;
    /** Exit name (as on the map's "Exits" layer) → where it goes. */
    exits: Record<string, DistrictExit>;
}

/** The loader/cache prefix for a map's own assets — `cacheKey`, else the scene key. */
export function districtCacheKey(descriptor: DistrictDescriptor): string {
    return descriptor.cacheKey ?? descriptor.key;
}

/** Texture key for a painted map's below-player art. */
export function belowTextureKey(descriptor: DistrictDescriptor): string {
    return `${districtCacheKey(descriptor)}-below`;
}

/** Texture key for a painted map's above-player art. */
export function aboveTextureKey(descriptor: DistrictDescriptor): string {
    return `${districtCacheKey(descriptor)}-above`;
}

export interface DistrictWorldArt {
    /** Keep tile layers separate, in their original draw order. */
    tileLayers: Phaser.Tilemaps.TilemapLayer[];
    below?: Phaser.GameObjects.Image;
    above?: Phaser.GameObjects.Image;
}

export interface MountedDistrictMap {
    art: DistrictWorldArt;
    data: DistrictMapData;
    obstacles: Phaser.Physics.Arcade.StaticGroup;
    /** Exit rects: the map's own where it has one, the descriptor's otherwise. */
    exits: Map<string, MapRect>;
    /** Where the player stands on arrival. */
    spawn: MapPoint;
    facing: Direction8;
}

/**
 * Put a map on screen and in the physics world: read it, draw it, build its
 * colliders, bound the world, resolve the spawn and the exit rects.
 *
 * This is the whole map layer of an outdoor scene, as one call with no DI in
 * it — `DistrictScene.onCreate` runs exactly this, and a spec can run it
 * against a scene double over a real `public/maps/*.json`.
 *
 * Painted maps draw with `add.image` at native size: camera zoom is the only
 * thing between world px and screen px (doc 32 §2), so the JSON's tile grid is
 * authoring metadata and nothing here scales by it.
 */
export function mountDistrictMap(
    scene: Phaser.Scene,
    descriptor: DistrictDescriptor,
    json: TiledMapJson,
    opts: { from?: string; debug?: boolean } = {},
): MountedDistrictMap {
    const data = readDistrictMap(json);
    const art: DistrictWorldArt = { tileLayers: [] };

    if (descriptor.tileset) {
        // The tile shape: tile layers through an image-as-tileset.
        const map = scene.make.tilemap({ key: districtCacheKey(descriptor) });
        const tileset = map.addTilesetImage(
            descriptor.tileset.name,
            descriptor.tileset.textureKey,
        );
        if (tileset) {
            for (const name of data.tileLayers) {
                const layer = map.createLayer(name, tileset, 0, 0, false) as Phaser.Tilemaps.TilemapLayer;
                if (!layer) continue;
                // Phaser 4 rounds tile corners only under a translate-only
                // matrix, and a zoomed camera on a device-pixel backing store
                // is a fractional scale: unrounded, each 16px tile edge lands
                // between device pixels and samples its neighbour's border
                // (the square's white hairlines, #1887). 'full' snaps every
                // corner, which is what a static map wants.
                layer.setVertexRoundMode('full');
                layer.setDepth(name === 'Above Player' ? DISTRICT_DEPTHS.above : DISTRICT_DEPTHS.below);
                art.tileLayers.push(layer);
            }
        } else {
            console.error(`[District] tileset '${descriptor.tileset.name}' not found`);
        }
    } else {
        // The district shape: the painting, once, at 1:1.
        //
        // `BASE_FRAME` is named rather than left off: a scene that cuts a
        // slice out of its own painting (the Landing's pier deck) moves the
        // texture's `firstFrame`, and a frameless draw follows it — which is
        // how the Landing drew a 56×8 plank instead of the map on its second
        // visit. `addPaintingFrame` pins it back; this says which frame the
        // map is regardless.
        if (descriptor.image) {
            art.below = scene.add
                .image(0, 0, belowTextureKey(descriptor), BASE_FRAME)
                .setOrigin(0, 0)
                .setDepth(DISTRICT_DEPTHS.below);
        }
        if (descriptor.imageAbove) {
            art.above = scene.add
                .image(0, 0, aboveTextureKey(descriptor), BASE_FRAME)
                .setOrigin(0, 0)
                .setDepth(DISTRICT_DEPTHS.above);
        }
        // A painting whose JSON names art the descriptor does not load would
        // otherwise be an invisible map — say so rather than draw nothing.
        // (A preview loading the same key from a local base is the same art.)
        if (data.belowImage && data.belowImage !== descriptor.image
            && !descriptor.image?.endsWith(`/${data.belowImage}`)) {
            console.warn(
                `[District] ${descriptor.key}: map draws '${data.belowImage}' but the ` +
                    `descriptor loads '${descriptor.image ?? 'nothing'}'`,
            );
        }
    }

    if (data.groundSurfaces.length) {
        const supports = new DistrictGroundSurfaces(scene, safeGroundSurfaces(data.rawColliders, data.groundSurfaces, data.supportableWater));
        Object.defineProperty(data, 'activeGroundSurfaces', { enumerable: true, get: () => supports.rendered });
        Object.defineProperty(data, 'colliders', { enumerable: true, get: () => supportedGroundColliders(data.rawColliders, supports.rendered, data.supportableWater) });
    }
    const obstacles = buildColliders(scene, data.colliders, { debug: opts.debug });
    scene.physics.world.setBounds(0, 0, data.widthPx, data.heightPx);

    const { spawn, facing } = arrivalPoint(descriptor, data, opts.from);

    const exits = districtExitRects(descriptor, data);
    for (const name of Object.keys(descriptor.exits)) {
        if (!exits.has(name)) console.warn(`[District] ${descriptor.key}: exit '${name}' has no rect`);
    }

    return { art, data, obstacles, exits, spawn, facing };
}

/**
 * A map's exit rects by name (`MountedDistrictMap.exits`): each exit the
 * descriptor lists, at the map's own rect where it has one and the
 * descriptor's otherwise; an exit with neither is left out. Pure, so a
 * scene that never mounts a map (the room scene reading its camp's cached
 * one) gets the rects the mounted map would have.
 */
export function districtExitRects(
    descriptor: Pick<DistrictDescriptor, 'exits'>,
    data: Pick<DistrictMapData, 'exits'>,
): Map<string, MapRect> {
    const exits = new Map<string, MapRect>();
    for (const [name, exit] of Object.entries(descriptor.exits)) {
        const rect = data.exits.get(name) ?? exit.rect;
        if (rect) exits.set(name, rect);
    }
    return exits;
}

/**
 * Where an arrival stands and which way it faces — `from` is the road (or
 * door) the player came in by, and none at all is a first visit.
 *
 * Its own function because two callers need the same answer: the mount, and
 * `DistrictScene.standOnDebugSpawn`, which puts a shared e2e page's walker
 * back where a fresh arrival would be.
 */
export function arrivalPoint(
    descriptor: DistrictDescriptor,
    data: DistrictMapData,
    from?: string,
): { spawn: MapPoint; facing: Direction8 } {
    if (from === 'plaza') return { spawn: descriptor.spawnDefault, facing: 'down' };
    const spawnName = (from && descriptor.spawns?.[from]) || 'spawn';
    const spawn =
        data.anchors.get(spawnName) ??
        (from ? descriptor.spawnFallbacks?.[from] : undefined) ??
        descriptor.spawnDefault;
    const facing = (from && descriptor.spawnFacings?.[from]) || 'down';
    return { spawn, facing };
}
