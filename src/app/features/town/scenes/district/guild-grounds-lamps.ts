import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { LampLightDef } from '../../../../shared/lib/lighting/lamp-lights';

/**
 * The Guild Grounds' street lamps (owner 2026-10-27: "lamps in the north
 * section, where the stadium is").
 *
 * The posts are the square's own v5 lamp art, not new art: the two shipped
 * sheets (`feature/hub-world/square-v5/objects/…`), one with its lantern
 * hung right of the post and one hung left, so a pair flanking a door or a
 * road mirrors the way the square's do. They light through the same
 * `LampLightLayer` as the square (its `LampSchedule`: each lamp sputters on
 * at its own dusk threshold, flickers, and is out by day), smooth like the
 * square's, plus a ground pool, because this map has no light map to light
 * the ground.
 *
 * Measured off the two sheets (23×50, the base's last row 48): the post's
 * foot is column 8 (hung right) or 14 (hung left), and the lantern's flame
 * is 22 rows down, 17.5 or 4.5 px across. The collider is the square's,
 * 16×8 round the foot: `square-v5.json` has `[200, 384, 16, 8]` and
 * `[536, 432, 16, 8]` for the two posts these sheets were cut from, the
 * sheets' columns 0–16 and 6–22. Solid at run time like the Colosseum
 * (`addSolidRect`), so `guild-grounds-lamps.spec.ts` floods the map with
 * them as `extra`.
 *
 * Where (map px, the post's foot): the Stadium's door, either side of the
 * west road, either side of the plaza's north mouth, and past the south
 * garden's gate. Every one on grass beside a path, never on it, and none on
 * the east lawn the Colosseum stands up on.
 */

export type GuildLampHang = 'right' | 'left';

export interface GuildLampSheet {
    readonly key: string;
    readonly path: string;
    /** The post's column on the sheet's bottom row: the foot. */
    readonly footX: number;
    readonly footRow: number;
    /** The lantern's flame, on the sheet. */
    readonly light: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
}

export const GUILD_LAMP_SHEETS: Readonly<Record<GuildLampHang, GuildLampSheet>> = {
    right: {
        key: 'guild-lamp:hung-right',
        path: 'feature/hub-world/square-v5/objects/lamp-w-hedge-s-208-393.png',
        footX: 8,
        footRow: 49,
        light: { x: 17.5, y: 22 },
        width: 23,
        height: 50,
    },
    left: {
        key: 'guild-lamp:hung-left',
        path: 'feature/hub-world/square-v5/objects/lamp-s-plaza-e-543-440.png',
        footX: 14,
        footRow: 49,
        light: { x: 4.5, y: 22 },
        width: 23,
        height: 50,
    },
};

export interface GuildLampSpot {
    readonly id: string;
    /** The post's foot, map px. */
    readonly x: number;
    readonly y: number;
    readonly hang: GuildLampHang;
}

export const GUILD_GROUNDS_LAMPS: readonly GuildLampSpot[] = [
    { id: 'stadium-w', x: 68, y: 556, hang: 'right' },
    { id: 'stadium-e', x: 140, y: 556, hang: 'left' },
    { id: 'west-road-n', x: 140, y: 214, hang: 'right' },
    { id: 'west-road-s', x: 140, y: 344, hang: 'right' },
    { id: 'plaza-n-w', x: 390, y: 304, hang: 'right' },
    { id: 'plaza-n-e', x: 437, y: 304, hang: 'left' },
    { id: 'garden-gate', x: 280, y: 616, hang: 'right' },
];

/** Everything about one placed lamp, in map px. */
export interface GuildLampLayout {
    readonly spot: GuildLampSpot;
    readonly sheet: GuildLampSheet;
    /** The post's sheet, top-left origin. */
    readonly image: MapRect;
    /** The 16×8 solid round its foot. */
    readonly solid: MapRect;
    /** What `LampLightLayer` lights. */
    readonly light: LampLightDef;
}

export function guildLampLayout(spot: GuildLampSpot): GuildLampLayout {
    const sheet = GUILD_LAMP_SHEETS[spot.hang];
    const left = spot.x - sheet.footX;
    const top = spot.y - sheet.footRow;
    return {
        spot,
        sheet,
        image: { x: left, y: top, w: sheet.width, h: sheet.height },
        solid: { x: spot.x - 8, y: spot.y - 4, w: 16, h: 8 },
        light: { id: spot.id, x: spot.x + 0.5, y: spot.y + 4, light: { x: left + sheet.light.x, y: top + sheet.light.y } },
    };
}

export const GUILD_GROUNDS_LAMP_LAYOUTS: readonly GuildLampLayout[] = GUILD_GROUNDS_LAMPS.map(guildLampLayout);
