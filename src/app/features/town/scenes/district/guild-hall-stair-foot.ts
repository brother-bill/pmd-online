import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { Scenes } from '../../../../shared/enums/scenes';

/**
 * The stairs' foot in the guild hall's ladder alcove (doc 87 §3.5.4, G-3,
 * #6236).
 *
 * Since G-3 the hall's way out goes up the stairs to the square, but the
 * hall's painting (Explorers of Sky's guild middle level, `GUILD_HALL_IMAGE`)
 * still showed the guild's bamboo ladder where those stairs arrive. The foot
 * is an overlay laid on the painting at 1:1, cut by
 * `scripts/guild-entrance/tile_concepts.py hall` the way `ship` cut the H2
 * stairwell on the square: the same earth steps, rising north out of the
 * alcove instead of falling away, into the same flat arched opening, in the
 * hall's own colors. The ladder's reach over the roof goes back to the hall's
 * dark, and the roof band and the brick behind its rungs are the painting's
 * own, carried across. Everything the sheet does not change is transparent.
 *
 * It is only art: the alcove was already walled off in the map's colliders
 * (`public/maps/guild-hall.json`, frozen in `guild-hall-obstacles.json`), and
 * the way up stays the front of the room (doc 87 §3.2).
 *
 * Phaser-free (the scene hands in what it needs), so the spec draws it on a
 * stand-in.
 */

/** A piece of art laid over a painting, by its top-left in painting px. */
export interface PaintingOverlayArt {
    /** CDN-relative path. */
    readonly file: string;
    /**
     * On the CDN: requested and drawn. Not yet: never requested, and the
     * painting shows as it is (the ladder). Flip it only once the file
     * answers at `file` (`pnpm run audit:asset-refs` then holds it there).
     */
    readonly shipped: boolean;
    /** Painting px of the sheet's top-left corner. */
    readonly x: number;
    readonly y: number;
    /** The sheet's size in px, which its placement depends on. */
    readonly size: { readonly w: number; readonly h: number };
}

/**
 * The foot's sheet, `HALL_FOOT_KEY` and `HALL_FOOT`'s box in
 * `tile_concepts.py` (its test reads these numbers out of this file, so the
 * two cannot drift). Waiting on the operator's upload: the run's record and
 * the command that cuts it are `cdn-upload/README.md`'s.
 */
export const GUILD_HALL_STAIR_FOOT: PaintingOverlayArt = {
    file: 'feature/district/guild-hall-stair-foot.png',
    shipped: false,
    x: 306,
    y: 28,
    size: { w: 54, h: 154 },
};

/**
 * The bamboo ladder the foot takes away, in painting px: x 319 to 342, from
 * its top in the dark over the roof (y 32) to the alcove floor (y 178, the
 * foot's lowest step). `tile_concepts.py hall` refuses a sheet that leaves
 * any of its pixels showing (`hall_audit`).
 */
export const GUILD_HALL_LADDER: MapRect = { x: 319, y: 32, w: 24, h: 146 };

/** The foot's texture key: in the hall's own namespace, so the texture budget counts it as the hall's art. */
export const GUILD_HALL_STAIR_FOOT_TEXTURE = `${Scenes.GuildHall}:stair-foot`;

/** What the foot needs from the hall's scene. */
export interface StairFootScene {
    readonly textures: { exists(key: string): boolean };
    readonly load: { image(key: string, url: string): unknown };
    readonly add: {
        image(x: number, y: number, key: string): StairFootImage;
    };
}

/** The image the foot is drawn as (a `Phaser.GameObjects.Image`). */
export interface StairFootImage {
    setOrigin(x: number, y: number): StairFootImage;
    setDepth(depth: number): StairFootImage;
}

/**
 * Queue the foot's sheet in the hall's preload, once it is published and
 * not already held. True when a load was queued.
 */
export function queueGuildHallStairFoot(
    scene: StairFootScene,
    assetUrl: (path: string) => string,
    art: PaintingOverlayArt = GUILD_HALL_STAIR_FOOT,
): boolean {
    if (!art.shipped || scene.textures.exists(GUILD_HALL_STAIR_FOOT_TEXTURE)) return false;
    scene.load.image(GUILD_HALL_STAIR_FOOT_TEXTURE, assetUrl(art.file));
    return true;
}

/**
 * Lay the foot over the painting: at its painting px, over the painting and
 * under everything that stands on it (`DISTRICT_DEPTHS.patch`, the depth of
 * art that patches the painting itself). Nothing when it is not published,
 * or its load failed (no texture): the painting is left as it is, ladder and
 * all, never a missing-texture box.
 */
export function drawGuildHallStairFoot(
    scene: StairFootScene,
    art: PaintingOverlayArt = GUILD_HALL_STAIR_FOOT,
): StairFootImage | null {
    if (!art.shipped || !scene.textures.exists(GUILD_HALL_STAIR_FOOT_TEXTURE)) return null;
    return scene.add.image(art.x, art.y, GUILD_HALL_STAIR_FOOT_TEXTURE).setOrigin(0, 0).setDepth(DISTRICT_DEPTHS.patch);
}
