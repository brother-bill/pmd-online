import type Phaser from 'phaser';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import { TALK_TO_KEY, interactableKey } from './district-interactables';
import type {
    DistrictInteractable,
    InteractableLabel,
    InteractableResponse,
} from './district-interactables';
import type { LightingRegistration } from '../../../shared/lib/lighting/lighting.types';
import { animatedObject } from '../../../shared/config/animated-objects.config';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    playAnimatedProp,
    stillFrameName,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import { districtArtVisit, registerDistrictArt } from './district-lighting';
import type { MapPoint, MapRect } from './district-map';
import { districtPropDepth } from './district-plumbing';
import { objectSheetFor } from './district-props';
import type { DistrictPropSet } from './district-props';

/**
 * Points of interest on a town map, as data (ticket #1887).
 *
 * The owner asked for "a system for introducing much more unique and densely
 * packed areas for players to explore rather than it being simply pokemon and
 * flowers". Before this, set dressing was a hand-written table per map
 * (`HUB_AMBIENT_PROPS`: flowers, nothing walkable) or whatever PMDO put in a
 * map's `Decorations` / `NPCs` layers. A point of interest is one SPOT on a
 * map with up to three kinds of thing at it:
 *
 * - `props` — `objects/` art around the spot (a well, a cart, a notice
 *   board), each with an optional `solid` footprint the walker bumps into;
 * - `npcs` — townsfolk standing there, each answering `[E]` with a
 *   `district-interactables.ts` response;
 * - `inspect` — an interactable on the spot itself: reading the notice,
 *   peering into the well.
 *
 * (Not "vignette": that word already means the partner story scenes.)
 *
 * Each map lists its rows in its own file beside its stations, and returns
 * them from `DistrictScene.districtPois()`. Nothing here is new machinery:
 * art is drawn the way `mountMapDecorations` draws a map's decorations (one
 * load per sheet, the index as the animation phase, `registerDistrictArt`
 * lighting) but sorted by its feet in the districts' one y-sort, townsfolk
 * load the named station role set (never a full variant), and every walk-up
 * is an `InteractableRegistry` row.
 *
 * Where a row stands is judged offline, against the map's frozen obstacle
 * layer, by `src/testing/poi-placement.ts` — a map's own POI spec calls it.
 *
 * Nothing here throws. Like the decorations it reuses, a missing sheet is a
 * spot with one less prop, an unknown anchor is a row that is not there
 * today, and a townsfolk whose sprite will not load is a quieter street.
 */

/** Where a point of interest is: a named "Stations" point, or map pixels. */
export type DistrictPoiAnchor = string | MapPoint;

/** One piece of art at a point of interest. */
export interface DistrictPoiProp {
    /**
     * An `objects/` sheet, by entity name or full manifest key — resolved
     * through `objectSheetFor`, so `Stump_Table` finds `Stump_Table.None`.
     */
    sheet: string;
    /** Offset from the anchor, world px. The art is drawn centred here. */
    dx?: number;
    dy?: number;
    /**
     * What the walker cannot walk through, relative to the prop's own point
     * (`dx`/`dy` from the anchor), as a top-left rect. Omit for art you can
     * walk over or past. Added to the scene's obstacle group, and to the reach
     * flood by the placement validator, so a footprint that seals a station
     * off fails a spec rather than a playtest.
     */
    solid?: MapRect;
    /**
     * `ground` (the default) stands clear of every map collider; `water`
     * floats on one (the river IS a collider). The validator judges each by
     * this, the rule `hub-ambient-props.spec.ts` applies to the square's beds.
     */
    over?: 'ground' | 'water';
}

/** One townsfolk standing at a point of interest. */
export interface DistrictPoiNpc {
    /**
     * Their id within the row — the interactable is `npc:<map>:<poi>.<id>`.
     * Defaults to their index in `npcs`.
     */
    id?: string;
    /** Species name: the sprite, the prompt and the portrait name. */
    species: string;
    /** National dex number: the sprite and the portrait id. */
    dexNo: number;
    /** Offset from the anchor, world px. */
    dx?: number;
    dy?: number;
    /** Which way they stand, and what a talk turns them back to. */
    facing: Direction8;
    /**
     * What `[E]` does. A `talk` with no `speaker` speaks with this
     * townsfolk's own face.
     */
    response: InteractableResponse;
}

/** The interactable on the spot itself. */
export interface DistrictPoiInspect {
    /** The walk-up prompt, without the `[E]`: the thing's name. */
    label: InteractableLabel;
    response: InteractableResponse;
}

/** One point of interest on one map. */
export interface DistrictPoi {
    /** Unique on its map; the namespace of every key the row registers. */
    id: string;
    anchor: DistrictPoiAnchor;
    props?: readonly DistrictPoiProp[];
    npcs?: readonly DistrictPoiNpc[];
    inspect?: DistrictPoiInspect;
}

/** Where a row stands, or null when it names a point this map does not have. */
export function resolvePoiAnchor(
    poi: DistrictPoi,
    anchors: ReadonlyMap<string, MapPoint>,
): MapPoint | null {
    if (typeof poi.anchor !== 'string') return { x: poi.anchor.x, y: poi.anchor.y };
    const point = anchors.get(poi.anchor);
    return point ? { x: point.x, y: point.y } : null;
}

/** A prop's own point on the map. */
export function poiPropPoint(at: MapPoint, prop: DistrictPoiProp): MapPoint {
    return { x: at.x + (prop.dx ?? 0), y: at.y + (prop.dy ?? 0) };
}

/** A townsfolk's own point on the map. */
export function poiNpcPoint(at: MapPoint, npc: DistrictPoiNpc): MapPoint {
    return { x: at.x + (npc.dx ?? 0), y: at.y + (npc.dy ?? 0) };
}

/** A prop's `solid` footprint in map pixels, or null for one with none. */
export function poiSolidRect(at: MapPoint, prop: DistrictPoiProp): MapRect | null {
    if (!prop.solid) return null;
    const point = poiPropPoint(at, prop);
    return {
        x: point.x + prop.solid.x,
        y: point.y + prop.solid.y,
        w: prop.solid.w,
        h: prop.solid.h,
    };
}

/**
 * Every `solid` footprint a map's rows declare, in map pixels — what the
 * placement validator adds to the reach flood. Rows whose anchor the map
 * does not have stand nowhere, so they declare nothing.
 */
export function poiSolidRects(
    pois: readonly DistrictPoi[],
    anchors: ReadonlyMap<string, MapPoint>,
): MapRect[] {
    const rects: MapRect[] = [];
    for (const poi of pois) {
        const at = resolvePoiAnchor(poi, anchors);
        if (!at) continue;
        for (const prop of poi.props ?? []) {
            const rect = poiSolidRect(at, prop);
            if (rect) rects.push(rect);
        }
    }
    return rects;
}

/** The interactable on a row's own spot, or null for a row with none. */
export function poiInspectInteractable(
    map: string,
    poi: DistrictPoi,
    at: MapPoint,
): DistrictInteractable | null {
    if (!poi.inspect) return null;
    return {
        key: interactableKey('poi', map, poi.id),
        x: at.x,
        y: at.y,
        label: poi.inspect.label,
        response: poi.inspect.response,
    };
}

/**
 * A townsfolk as the interactable the scene registers once they are drawn:
 * "Talk to <species>", in their own face unless the row names another.
 */
export function poiNpcInteractable(
    map: string,
    poi: DistrictPoi,
    npc: DistrictPoiNpc,
    index: number,
    at: MapPoint,
): DistrictInteractable {
    const point = poiNpcPoint(at, npc);
    const response = npc.response;
    return {
        key: interactableKey('npc', map, `${poi.id}.${npc.id ?? index}`),
        x: point.x,
        y: point.y,
        label: { key: TALK_TO_KEY, speciesParams: { name: npc.species } },
        response:
            response.kind === 'talk' && !response.speaker
                ? { ...response, speaker: { species: npc.species, dexNo: npc.dexNo } }
                : response,
    };
}

/** One prop, placed: its resolved sheet and its own point. */
interface PlacedPoiProp extends MapPoint {
    sheet: string;
}

/**
 * Draw placed props from their `objects/` sheets: `mountMapDecorations`'s
 * loop — one load per SHEET, the index within it as the animation phase,
 * still squares on frame 0, lit as world art — with each sprite sorted by its
 * feet (`districtPropDepth` of the art's bottom edge; they mount at origin
 * 0.5) rather than the decorations' flat band, so a cart is behind a walker
 * north of it and in front of one south of it.
 */
async function drawPoiProps(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    placed: readonly PlacedPoiProp[],
    opts: { reducedMotion?: boolean; alive: () => boolean },
): Promise<DistrictPropSet> {
    const sprites: Phaser.GameObjects.Sprite[] = [];
    const lighting: LightingRegistration[] = [];
    const visit = districtArtVisit(scene);
    const alive = () => visit() && opts.alive();
    const bySheet = new Map<string, PlacedPoiProp[]>();
    for (const prop of placed) {
        const bucket = bySheet.get(prop.sheet);
        if (bucket) bucket.push(prop);
        else bySheet.set(prop.sheet, [prop]);
    }

    for (const [sheet, points] of bySheet) {
        const spec = animatedObject(sheet);
        const ok = spec
            ? await ensureAnimatedProp(scene, loader, sheet)
            : await loader.ensureLoaded(scene, 'objects', sheet, 1, 0);
        if (!alive()) break;
        if (!ok) continue;
        const handle = spec ? animatedPropHandle(scene, loader, sheet) : null;
        const texture = loader.textureKey('objects', sheet);
        if (!scene.textures.exists(texture)) continue;
        for (const [index, point] of points.entries()) {
            const sprite = scene.add.sprite(point.x, point.y, texture, stillFrameName(sheet));
            sprite.setDepth(districtPropDepth(sprite.y + sprite.displayHeight / 2));
            if (handle) {
                playAnimatedProp(sprite, handle, { phase: index, reducedMotion: opts.reducedMotion });
            }
            const registration = registerDistrictArt(scene, { sprite, kind: 'actor' });
            if (registration) lighting.push(registration);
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

/** One townsfolk, placed: what the scene is asked to stand up. */
export interface PlacedPoiNpc {
    npc: DistrictPoiNpc;
    x: number;
    y: number;
}

/**
 * What `mountDistrictPois` needs from the scene. `Body` is whatever the scene
 * draws a townsfolk as, kept generic so this file stays Phaser-free at
 * runtime (`DistrictInteractableBody` in the scene).
 */
export interface PoiMountHost<Body> {
    /** The map's key: the interactables' namespace. */
    map: string;
    /** The map's named "Stations" points, for a row anchored by name. */
    anchors: ReadonlyMap<string, MapPoint>;
    loader: SheetLoaderService;
    reducedMotion?: boolean;
    /** False once the visit this mount belongs to has ended. */
    alive(): boolean;
    /** Make this rect solid on the scene's obstacle group. */
    addSolid(rect: MapRect): void;
    addInteractable(def: DistrictInteractable, body?: Body): void;
    /** Stand one townsfolk up; null when they could not be drawn. */
    standNpc(placed: PlacedPoiNpc): Promise<Body | null>;
}

/**
 * Mount a map's points of interest, in this order:
 *
 * 1. **Synchronously, before any await:** each `solid` footprint, and each
 *    `inspect`. A footprint is a wall, and a wall that arrived with the art
 *    would let the walker stand where the art then lands; an inspect is on
 *    painted ground or on a prop, and answers from the first frame like the
 *    square's landmarks do. A footprint whose sheet the manifest does not
 *    have is skipped with its prop — an invisible wall is worse than none.
 * 2. **The props**, in one pass per sheet (`drawPoiProps`), so two of the
 *    same strip are phased apart and every player sees the same spot,
 *    y-sorted by their feet. A sheet the manifest does not have is skipped
 *    silently, as a decoration is.
 * 3. **The townsfolk**, one at a time in row order, each registered as an
 *    interactable only once drawn — a prompt over empty grass is a bug.
 *
 * Rows with an anchor the map does not have are skipped whole. Resolves the
 * props it drew, so the caller can tear them down with the visit; if the
 * visit ends first it stops at the next step and has let them go already.
 */
export async function mountDistrictPois<Body>(
    scene: Phaser.Scene,
    pois: readonly DistrictPoi[],
    host: PoiMountHost<Body>,
): Promise<DistrictPropSet> {
    const placed: { poi: DistrictPoi; at: MapPoint }[] = [];
    for (const poi of pois) {
        const at = resolvePoiAnchor(poi, host.anchors);
        if (at) placed.push({ poi, at });
    }

    const art: PlacedPoiProp[] = [];
    for (const { poi, at } of placed) {
        for (const prop of poi.props ?? []) {
            const sheet = objectSheetFor(host.loader, prop.sheet);
            if (!sheet) continue;
            const solid = poiSolidRect(at, prop);
            if (solid) host.addSolid(solid);
            art.push({ sheet, ...poiPropPoint(at, prop) });
        }
        const inspect = poiInspectInteractable(host.map, poi, at);
        if (inspect) host.addInteractable(inspect);
    }

    const props = await drawPoiProps(scene, host.loader, art, {
        reducedMotion: host.reducedMotion,
        alive: () => host.alive(),
    });
    if (!host.alive()) {
        props.destroy();
        return props;
    }

    for (const { poi, at } of placed) {
        for (const [index, npc] of (poi.npcs ?? []).entries()) {
            const body = await host.standNpc({ npc, ...poiNpcPoint(at, npc) });
            if (!host.alive()) {
                props.destroy();
                return props;
            }
            if (body) host.addInteractable(poiNpcInteractable(host.map, poi, npc, index, at), body);
        }
    }
    return props;
}
