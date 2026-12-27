import { PMD_DIRECTIONS, pmdDirIndex } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';

/**
 * Which directions a sheet draws: THE answer, for every reader (the sprite
 * manager, the driver, the DOM still, the sprite viewer, the CDN audits).
 *
 * The picture decides, not the manifest. A sheet has a row per direction, and
 * its atlas names each frame `<Anim>-Anim_<row>_<frame>.png`, so a direction
 * is drawn when the atlas has that row's frames.
 *
 * The CDN manifest's `available_directions` is NOT that answer. Measured on
 * the live CDN on 2026-12-24, 391 of its 56,247 lists (75 ids) leave out rows
 * that are fully drawn: Farigiraf's Idle sides, Weedle's Hurt, all of
 * Galarian Weezing's Sleep. The list fits a test of nine points a frame, the
 * 3x3 grid at a quarter, a half and three quarters of the cell: a row with
 * nothing on any of them in any frame was left out. A thin or off-center body
 * misses all nine. Those rows have their art, shadow and offset markers like
 * any other, so nothing has to stand in for them.
 *
 * The list is read only while there is no atlas to ask.
 */
export function sheetDirections(
    /** The frame names' stem: `Idle-Anim` for the art, `Idle-Shadow` for its shadow. */
    prefix: string,
    /** Does the sheet's atlas have this frame? Null when there is no atlas. */
    hasFrame: ((frame: string) => boolean) | null,
    /** The manifest's `available_directions`. Absent or empty, it says nothing: all eight. */
    listed?: readonly string[],
): Direction8[] {
    if (hasFrame) return PMD_DIRECTIONS.filter(d => atlasDraws(prefix, hasFrame, d));
    return listed?.length ? PMD_DIRECTIONS.filter(d => listed.includes(d)) : [...PMD_DIRECTIONS];
}

/** Does the atlas draw this one direction? The cheap form, for a body asking every frame. */
export function atlasDraws(prefix: string, hasFrame: (frame: string) => boolean, direction: Direction8): boolean {
    return hasFrame(atlasFrameName(prefix, pmdDirIndex(direction), 0));
}

/** `Idle-Anim_003_005.png`: the frame name the game asks Phaser for. */
export function atlasFrameName(prefix: string, row: number, frame: number): string {
    return `${prefix}_${String(row).padStart(3, '0')}_${String(frame).padStart(3, '0')}.png`;
}

/** `atlasFrameName` read back, as `row_frame`: `Idle-Anim_002_004.png` → `2_4`; also the `-Shadow_` sheets. */
export function atlasFrameCell(name: string): string | null {
    const match = /_(\d{3})_(\d{3})\.png$/.exec(name);
    return match ? `${Number(match[1])}_${Number(match[2])}` : null;
}

/** The part of Phaser's `TextureManager` {@link loadedAtlasFrames} asks. */
interface AtlasTextures {
    exists(key: string): boolean;
    get(key: string): { has(frame: string): boolean };
}

/**
 * The frames of a loaded atlas, for {@link sheetDirections}; null when the
 * texture is not in. `has`, never `getFrame`: Phaser answers a name it does
 * not have with the sheet's first frame (and a console warning).
 */
export function loadedAtlasFrames(textures: AtlasTextures, key: string): ((frame: string) => boolean) | null {
    if (!key || !textures.exists(key)) return null;
    const texture = textures.get(key);
    return frame => texture.has(frame);
}
