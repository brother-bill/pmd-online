import { isOutdoorRoom } from '../../lib/home-draw/yard-ground';
import { BALANCE } from '../balance.config';
import type { RoomLightTint } from '../room-effects.config';
import { mixTint } from '../../lib/lighting/lighting-clock';
import type { LightingFrame } from '../../lib/lighting/lighting.types';
import { DEFAULT_SWATCH_FPS } from '../swatch-registry';
import type { SheetSwatchRef, SwatchRef } from '../swatch-registry';

/**
 * What a room looks like before anybody decorates it (ticket #1583).
 *
 * `RoomLayout.wallpaper` and `RoomLayout.floor` are optional and a fresh room
 * has neither, so every new home used to open on `interior-set.ts`'s flat
 * colour — "the wall is flat brown and the floor flat light brown with no
 * texture" (playtest). Each structure now brings its own skin: a tent is
 * canvas, a house is planks, and a room with no swatch draws its STRUCTURE's.
 *
 * The art is two `objects/` sheets per style, `Floor_Home_<Style>.None` and
 * `Wall_Home_<Style>.None`. A wall sheet is one column of the two-cell face,
 * 24×48 source drawn at 16×32 (`WALL_FACE_PX`), which the sheet pipeline
 * ships as two 24×24 row frames; a floor sheet is one cell. Each ref also
 * carries a still fallback — the existing dungeon atlas tile that reads
 * closest to planks or canvas, picked by eye in the F3 Asset gallery — on
 * exactly the bargain `swatch-registry.ts`'s sheet rows make: the room draws
 * the still tile until the sheet appears in the live manifest, and starts
 * drawing the sheet the day it is uploaded, with no deploy. The tent and
 * house sheets are on the CDN (2026-10-06). The dome's and the hut's still
 * tiles ARE their look (2026-11-18, when their structures' art landed): a
 * stone dome, cut logs and a warm floor in a tree. The 3D room weaves them
 * like any atlas swatch (#4727), and their floors were picked again in that
 * room (see `HOME_STYLES` below).
 * Their sheet keys stay, so a sheet uploaded one day still takes over, and
 * doc 31 §7's art ledger (`homeStyleSheetRows` in `placeholder-art.ts`)
 * still lists the four keys as absent, because it has no way yet to tell an
 * intended still tile from a stand-in.
 *
 * The style comes from the structure ON SCREEN (`HouseDef.style`, read off
 * `viewStructure()`), so a visitor sees the host's canvas or planks.
 *
 * Nothing here is saved: the room still stores no swatch, so the default can
 * be re-skinned later without a migration, and the editor, the swatch
 * picker, the save and the contracts never see it.
 */

/** Which interior skin a structure has: one per building, and the starter tents share the tent's. */
export type HomeStyleId = 'tent' | 'house' | 'dome' | 'hut';

export interface HomeStyleDef {
    id: HomeStyleId;
    /** Default floor: a per-cell sheet, with its still atlas fallback. */
    floor: SheetSwatchRef;
    /** Default wall: a per-COLUMN face sheet, with its still atlas fallback. */
    wall: SheetSwatchRef;
}

/**
 * The fallback tiles, one dungeon atlas `{tileset, variant}` per surface.
 *
 * Variant '0' is every atlas's authored default. The tent and the house
 * draw their own sheets, so their tiles are only a stand-in, and were picked
 * by looking at the one tile the 2D room drew then:
 *
 *  - tent: Quicksand Cave's wall (soft tan folds, the nearest thing to
 *    canvas) over Pitfall Valley's floor (a woven straw mat);
 *  - house: Darknight Relic's wall (golden wooden planks) over Temporal
 *    Tower's floor (reddish-brown boards).
 *
 * The dome and the hut have no sheet, so their tiles are what a player
 * sees. They were judged in the 3D room, where each face is woven from the
 * atlas's frames (`home-3d-surface-weave.ts`), standing in the structure
 * itself under its own ambient and trim, against #4727's art bar: the
 * surface reads as that structure's material, and no cell grid shows
 * through it (`scripts/capture-home-3d-surfaces.cjs --styles`, the shots in
 * `docs/art/home-surfaces/styles/`, 2026-11-24):
 *
 *  - dome: Buried Relic Vault's pale sandstone brick for the wall, over Mt.
 *    Steel Depths' gray fieldstone cobbles. The vault's own floor scatters
 *    square grates, one to a cell, which drew the grid back on the floor
 *    and read as a dungeon;
 *  - hut: Pitfall Valley's wall (cut log ends) over Mt. Steel's honey
 *    packed earth. Northwind Field's floor was gray cobbles with flowers
 *    growing out of them: a meadow path, not the floor of a tree.
 */
export const HOME_STYLES: Readonly<Record<HomeStyleId, HomeStyleDef>> = {
    tent: {
        id: 'tent',
        floor: {
            sheet: 'Floor_Home_Tent.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'PitfallValley1',
            variant: '0',
        },
        wall: {
            sheet: 'Wall_Home_Tent.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'QuicksandCave',
            variant: '0',
        },
    },
    house: {
        id: 'house',
        floor: {
            sheet: 'Floor_Home_House.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'TemporalTower',
            variant: '0',
        },
        wall: {
            sheet: 'Wall_Home_House.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'DarknightRelic',
            variant: '0',
        },
    },
    dome: {
        id: 'dome',
        floor: {
            sheet: 'Floor_Home_Dome.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'MtSteel2',
            variant: '0',
        },
        wall: {
            sheet: 'Wall_Home_Dome.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'BuriedRelic2',
            variant: '0',
        },
    },
    hut: {
        id: 'hut',
        floor: {
            sheet: 'Floor_Home_Hut.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'MtSteel1',
            variant: '0',
        },
        wall: {
            sheet: 'Wall_Home_Hut.None',
            fps: DEFAULT_SWATCH_FPS,
            tileset: 'PitfallValley1',
            variant: '0',
        },
    },
};

export const HOME_STYLE_LIST: readonly HomeStyleDef[] = Object.values(HOME_STYLES);

/** Every sheet key the styles name — what the art ledger checks. */
export function homeStyleSheets(): string[] {
    return HOME_STYLE_LIST.flatMap(style => [style.floor.sheet, style.wall.sheet]);
}

/**
 * What a room's two surfaces draw from: its own swatch where it has one, its
 * structure's default where it does not.
 *
 * `wallIsFace` is true only when the wall is the STYLE's — the one sheet
 * shape that is a whole 16×32 column. A player's wallpaper, sheet or atlas,
 * is a 16px fill and stacks its tile twice to cover the same face.
 */
export interface RoomSurfaces {
    wall: SwatchRef;
    floor: SwatchRef;
    wallIsFace: boolean;
}

/**
 * Null for the YARD, whatever it stores (owner playtest 2026-10-07: "is the
 * yard supposed to have the same tiling as the room?"). The yard is outdoors:
 * its ground is the camp's (`yard-ground.ts`) and it has no wall, so neither
 * the style's default nor a swatch saved on it before the store refused them
 * (`no-swatch-outdoors`) may paint it. Null rather than a third shape so every
 * caller has to say what an outdoor room draws instead.
 */
export function roomSurfaces(
    room: { id: string; wallpaper?: SwatchRef; floor?: SwatchRef },
    style: HomeStyleDef,
): RoomSurfaces | null {
    if (isOutdoorRoom(room)) return null;
    return {
        wall: room.wallpaper ?? style.wall,
        floor: room.floor ?? style.floor,
        wallIsFace: !room.wallpaper,
    };
}

/** The ambient tint a style lays over its room when nothing declares a light. */
export function homeStyleAmbient(id: HomeStyleId): RoomLightTint {
    return BALANCE.homeInterior.styles[id].ambient;
}

/**
 * That ambient, leaned toward the town's light outside: cooler toward the
 * sky's tint as dusk comes on, and a little heavier at night. Noon (dusk 0,
 * night 0) returns the style's own tint unchanged.
 */
export function ambientAtHour(
    ambient: RoomLightTint,
    outside: Pick<LightingFrame, 'tint' | 'duskMix' | 'nightStrength'>,
): RoomLightTint {
    const bias = BALANCE.homeInterior.hourBias;
    return {
        colour: mixTint(ambient.colour, outside.tint, bias.colourMix * outside.duskMix),
        alpha: ambient.alpha + bias.nightAlpha * outside.nightStrength,
    };
}

/** The colour of a style's side-wall strips and front lip. */
export function homeStyleTrim(id: HomeStyleId): number {
    return BALANCE.homeInterior.styles[id].trim;
}
