/**
 * Framing a boss arena's painting (owner 2026-11-23: "for the boss dungeon
 * arenas, we use dungeon tiles for the edges that aren't drawn. but they
 * look really ugly. we should just have the camera positioned and zoomed so
 * we don't need to fill any extra gap").
 *
 * Every arena painting is a whole scene: the floor the fight is on in the
 * middle, and its cliffs, clouds, sea or lava all round it. The backdrop used
 * to crop it to the walkable room (13 x 11 tiles, 312 x 264 world px) and
 * left the room's walls to the dungeon's tileset, so the 384 x 216 view at
 * `dungeonZoom.base` showed a frame of repeated wall tiles round the art on
 * every screen. Now:
 *
 * - the WHOLE painting is drawn, on the same pixels as before (the room still
 *   shows the painting's centre, so nothing a fight stands on moves), and
 *   every tile of the arena floor is hidden under it or under the padding;
 * - the dungeon camera is bounded to the painting, so following the leader
 *   to a wall stops at the art's edge instead of showing past it;
 * - on a game wider than the painting (21:9, 22:9, a phone's 19.5:9) the
 *   dungeon's zoom rises just far enough that the view fits inside it,
 *   capped at `BALANCE.bossArenaFrame.maxFillZoom`.
 *
 * Every arena fills the view at 16:9 and every shipped game width with no
 * padding at all (`boss-arena-framing.spec.ts`). Only what the player or a
 * story chooses can still show past the art: the Specs' zoom-out, and a boss
 * scene that has to pull back to hold everyone who speaks, the painting
 * then centred in the view (`keepOnFloor`). There the soft padding
 * (`boss-arena-padding.ts`) is what shows, never a tile.
 */

import { BALANCE } from '../../../../shared/config/balance.config';
import type { ZonePaintingDimensions } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import {
    nativeCoverZoneAmbiencePresentation,
    type ZoneAmbiencePresentation,
} from '../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import type { WorldRect } from '../../../../shared/lib/rendering/room-camera-bounds';

/**
 * The whole painting on the room: the same scale and the same pixel under
 * the room's top-left as the old cover crop, with the crop widened to the
 * whole painting. So the ambience's effects outside the room show too, at
 * the places their sidecar puts them.
 */
export function wholePaintingPresentation(
    native: ZonePaintingDimensions,
    room: WorldRect,
    depth?: number,
): ZoneAmbiencePresentation {
    const cover = nativeCoverZoneAmbiencePresentation(native, room, depth);
    const crop = cover.crop ?? { x: 0, y: 0 };
    return Object.freeze({
        scale: cover.scale,
        origin: Object.freeze({ x: room.x - crop.x * cover.scale, y: room.y - crop.y * cover.scale }),
        crop: Object.freeze({ x: 0, y: 0, width: native.width, height: native.height }),
        ...(depth === undefined ? {} : { depth }),
    });
}

/** The painting's rect in world px under a presentation. */
export function paintedRect(native: ZonePaintingDimensions, presentation: ZoneAmbiencePresentation): WorldRect {
    return {
        x: presentation.origin.x,
        y: presentation.origin.y,
        width: native.width * presentation.scale,
        height: native.height * presentation.scale,
    };
}

/** What the fill zoom is sized against: the camera's viewport, game px. */
export interface FillView {
    width: number;
    height: number;
}

/**
 * The dungeon's resting zoom on this arena: `base`, raised (in `step`s) only
 * as far as it takes for the view to fit inside the painting on both axes,
 * and never past `max`. A view the cap still leaves wider than the art is
 * centred on it (`roomCameraBounds`), with the padding either side.
 */
export function arenaFillZoom(
    painted: WorldRect,
    view: FillView,
    base: number = BALANCE.dungeonZoom.base,
    tuning: { maxFillZoom: number; fillZoomStep: number } = BALANCE.bossArenaFrame,
): number {
    if (painted.width <= 0 || painted.height <= 0 || view.width <= 0 || view.height <= 0) return base;
    const need = Math.max(view.width / painted.width, view.height / painted.height);
    if (need <= base) return base;
    const step = tuning.fillZoomStep > 0 ? tuning.fillZoomStep : 1;
    // A hair of slack so 6.0000000001 is not rounded up a whole step.
    const stepped = Math.ceil(need / step - 1e-9) * step;
    return Math.min(Math.max(base, stepped), Math.max(base, tuning.maxFillZoom));
}

/** Is the camera's view at `center` wholly inside `painted`? (Half a world px of slack.) */
export function viewInsidePainting(
    center: { x: number; y: number },
    painted: WorldRect,
    view: FillView & { zoom: number },
): boolean {
    const halfW = view.width / view.zoom / 2;
    const halfH = view.height / view.zoom / 2;
    const slack = 0.5;
    return (
        center.x - halfW >= painted.x - slack &&
        center.y - halfH >= painted.y - slack &&
        center.x + halfW <= painted.x + painted.width + slack &&
        center.y + halfH <= painted.y + painted.height + slack
    );
}
