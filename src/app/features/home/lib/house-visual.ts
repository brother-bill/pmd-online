import { BALANCE } from '../../../shared/config/balance.config';
import type { HouseDef, HouseDoorPose, HouseVisualDef } from '../../../shared/config/house-registry';
import { sheetFrameName } from '../../../shared/lib/dungeon/sheets/sheet-manifest';
import type { SheetEntry } from '../../../shared/lib/dungeon/sheets/sheet-manifest';

/**
 * The authored house sheets (`HouseDef.visual`), as the runtime may trust
 * them. Pure: no Phaser, no service, no clock of its own.
 *
 * Trust is earned twice. The live manifest has to describe the ACCEPTED
 * grid (`houseSheetGeometryValid`) before a sheet is drawn or loaded, and
 * the loaded atlases have to carry every cell at its cell size
 * (`confirmHouseVisual`) before a night pair is advertised. A night sheet
 * that fails either is dropped and the house stays a drawable daytime house;
 * a day sheet that fails the manifest test is not drawn at all, and
 * `drawableHouse` falls back to the legacy painting.
 *
 * Frames are `sheetFrameName(key, row, col)`: rows are door poses, columns
 * night-flicker phases. Day and night share the grid but not the prefix, so
 * mapping a day frame to its night twin parses the row and column back out
 * (`houseNightFrame`) rather than copying the name.
 */

/** A house sheet pair that passed the manifest test, and maybe the atlas test. */
export interface ResolvedHouseVisual {
    readonly day: string;
    /** The night sheet's key, or null to draw by day only. */
    readonly night: string | null;
    readonly doorRows: readonly HouseDoorPose[];
    readonly flickerColumns: number;
    /** One cell, in native px. */
    readonly frame: { readonly w: number; readonly h: number };
}

/** A door on its way from one pose to another, on the scene's clock. */
export interface HouseDoorMotion {
    readonly from: HouseDoorPose;
    readonly to: HouseDoorPose;
    /** Scene time (ms) the move began. */
    readonly startedAt: number;
}

type FrameSize = { readonly width: number; readonly height: number } | undefined;

const positiveInt = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The definition is self-consistent: its cells tile its sheet exactly. */
export function houseVisualDefValid(visual: HouseVisualDef): boolean {
    const { width, height, frameWidth, frameHeight } = visual.geometry;
    const rows = visual.doorRows.length;
    return [width, height, frameWidth, frameHeight, rows, visual.flickerColumns].every(positiveInt)
        && frameWidth * visual.flickerColumns === width
        && frameHeight * rows === height
        && new Set(visual.doorRows).size === rows
        && visual.day !== visual.night;
}

/**
 * A manifest entry describes exactly the accepted grid: sheet and cell size,
 * one row per door pose with the same `row_directions`, one column per
 * flicker phase. Anything else — a missing entry, a re-cut sheet, a renamed
 * row — is not the art this code was written against.
 */
export function houseSheetGeometryValid(
    entry: SheetEntry | undefined, visual: HouseVisualDef, key: string,
): boolean {
    if (!entry || entry.key !== key || !houseVisualDefValid(visual)) return false;
    const { geometry, doorRows } = visual;
    return entry.width === geometry.width && entry.height === geometry.height
        && entry.frame_width === geometry.frameWidth && entry.frame_height === geometry.frameHeight
        && entry.rows === doorRows.length && entry.frames_per_row === visual.flickerColumns
        && Array.isArray(entry.row_directions) && entry.row_directions.length === doorRows.length
        && doorRows.every((pose, row) => entry.row_directions[row] === pose);
}

/**
 * `drawableHouse`'s test for a sheet: in the manifest, and — for an authored
 * house's day sheet — on the accepted grid. Every other sheet is judged by
 * the manifest alone, as it always was.
 */
export function houseSheetUsable(
    house: HouseDef, sheet: string, entry: (key: string) => SheetEntry | undefined,
): boolean {
    const found = entry(sheet);
    if (!found) return false;
    return !house.visual || sheet !== house.visual.day || houseSheetGeometryValid(found, house.visual, sheet);
}

/**
 * The manifest stage: what may be loaded. Null for a house with no authored
 * sheets or a day sheet off the accepted grid; `night` null when only the
 * night sheet is missing or malformed.
 */
export function resolveHouseVisual(
    house: HouseDef, entry: (key: string) => SheetEntry | undefined,
): ResolvedHouseVisual | null {
    const visual = house.visual;
    if (!visual || house.sheet !== visual.day || !houseSheetGeometryValid(entry(visual.day), visual, visual.day)) {
        return null;
    }
    return {
        day: visual.day,
        night: houseSheetGeometryValid(entry(visual.night), visual, visual.night) ? visual.night : null,
        doorRows: [...visual.doorRows],
        flickerColumns: visual.flickerColumns,
        frame: { w: visual.geometry.frameWidth, h: visual.geometry.frameHeight },
    };
}

function atlasComplete(
    visual: ResolvedHouseVisual, key: string, frame: (key: string, name: string) => FrameSize,
): boolean {
    for (let row = 0; row < visual.doorRows.length; row++) {
        for (let col = 0; col < visual.flickerColumns; col++) {
            const size = frame(key, sheetFrameName(key, row, col));
            if (!size || size.width !== visual.frame.w || size.height !== visual.frame.h) return false;
        }
    }
    return true;
}

/**
 * The atlas stage, once the sheets are in the texture registry: `frame`
 * answers a loaded frame's size, or undefined. A day atlas missing any cell
 * is no authored house at all (null: draw the held still frame); a night
 * atlas missing any cell — or never loaded — is day-only.
 */
export function confirmHouseVisual(
    visual: ResolvedHouseVisual | null, frame: (key: string, name: string) => FrameSize,
): ResolvedHouseVisual | null {
    if (!visual || !atlasComplete(visual, visual.day, frame)) return null;
    if (visual.night && !atlasComplete(visual, visual.night, frame)) return { ...visual, night: null };
    return visual;
}

/** The day sheet's frame for a door row and flicker column. */
export function houseFrameName(visual: ResolvedHouseVisual, row: number, col: number): string {
    const r = Math.max(0, Math.min(visual.doorRows.length - 1, Math.trunc(row) || 0));
    const c = Math.max(0, Math.min(visual.flickerColumns - 1, Math.trunc(col) || 0));
    return sheetFrameName(visual.day, r, c);
}

/**
 * The night twin of a day frame: the same row and column under the night
 * key. Undefined with no night sheet, or for a name that is not one of the
 * day sheet's cells (`__BASE`, another sheet, a column past the grid).
 */
export function houseNightFrame(visual: ResolvedHouseVisual, dayFrame: string): string | undefined {
    if (!visual.night) return undefined;
    const prefix = `${visual.day}_`;
    if (!dayFrame.startsWith(prefix)) return undefined;
    const cell = /^(\d{3})_(\d{3})\.png$/.exec(dayFrame.slice(prefix.length));
    if (!cell) return undefined;
    const row = Number(cell[1]), col = Number(cell[2]);
    if (row >= visual.doorRows.length || col >= visual.flickerColumns) return undefined;
    return sheetFrameName(visual.night, row, col);
}

/** A door pose's row; an unknown pose is the first row. */
export function houseDoorRow(visual: ResolvedHouseVisual, pose: HouseDoorPose): number {
    return Math.max(0, visual.doorRows.indexOf(pose));
}

/**
 * The flicker column at scene time `timeMs`. Reduced motion, a single
 * column or a time that is not a number holds the first phase.
 */
export function houseFlickerColumn(
    timeMs: number, columns: number, reducedMotion: boolean, fps: number = BALANCE.houseVisual.flickerFps,
): number {
    if (reducedMotion || columns <= 1 || !Number.isFinite(timeMs) || !(fps > 0)) return 0;
    const step = Math.floor(timeMs * fps / 1000);
    return ((step % columns) + columns) % columns;
}

/**
 * The door row `elapsedMs` into a move: every pose from `from` to `to`
 * inclusive, shown for an equal share of `durationMs`, then `to` held.
 * Closed to open is closed, ajar, open at 80ms each. Reduced motion snaps.
 */
export function houseDoorRowAt(
    visual: ResolvedHouseVisual, door: HouseDoorMotion, nowMs: number, reducedMotion: boolean,
    durationMs: number = BALANCE.houseVisual.doorTransitionMs,
): number {
    const from = houseDoorRow(visual, door.from), to = houseDoorRow(visual, door.to);
    const elapsed = nowMs - door.startedAt;
    if (reducedMotion || from === to || !(durationMs > 0) || !Number.isFinite(elapsed) || elapsed >= durationMs) return to;
    if (elapsed < 0) return from;
    const step = from < to ? 1 : -1;
    const poses = Math.abs(to - from) + 1;
    return from + step * Math.min(poses - 1, Math.floor(elapsed / (durationMs / poses)));
}

/** The day frame to show at scene time `nowMs`: the door's row, the flicker's column. */
export function houseFrameAt(
    visual: ResolvedHouseVisual, door: HouseDoorMotion, nowMs: number, reducedMotion: boolean,
): string {
    return houseFrameName(
        visual,
        houseDoorRowAt(visual, door, nowMs, reducedMotion),
        houseFlickerColumn(nowMs, visual.flickerColumns, reducedMotion),
    );
}
