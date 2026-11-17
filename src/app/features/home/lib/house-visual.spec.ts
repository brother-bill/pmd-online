import { describe, expect, it } from 'vitest';
import ACCEPTANCE from '../../../../../docs/art/house-redraw-2015/accepted/acceptance.json';
import NIGHT_ATLAS from '../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.Night.json';
import DAY_ATLAS from '../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.None.json';
import { BALANCE } from '../../../shared/config/balance.config';
import { getHouse } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { SheetEntry } from '../../../shared/lib/rendering/sheet-manifest';
import {
    confirmHouseVisual, houseDoorRowAt, houseFlickerColumn, houseFrameAt, houseFrameName, houseNightFrame,
    houseSheetGeometryValid, houseSheetUsable, houseVisualDefValid, resolveHouseVisual,
} from './house-visual';
import type { ResolvedHouseVisual } from './house-visual';

/**
 * The committed owner-accepted entries and atlases (2026-10-15), never the
 * CDN: publication is an operator step, and these are what it publishes.
 */
const HOUSE = getHouse('house')!;
const VISUAL = HOUSE.visual!;
const ENTRIES = ACCEPTANCE.manifestEntries as SheetEntry[];
const manifest = (entries: readonly SheetEntry[]) => (key: string) => entries.find(entry => entry.key === key);
const DAY_ENTRY = ENTRIES.find(entry => entry.key === VISUAL.day)!;
const NIGHT_ENTRY = ENTRIES.find(entry => entry.key === VISUAL.night)!;

interface Atlas { frames: Record<string, { frame: { w: number; h: number } }> }
const ATLASES: Record<string, Atlas> = { [VISUAL.day]: DAY_ATLAS as Atlas, [VISUAL.night]: NIGHT_ATLAS as Atlas };
const loaded = (atlases: Record<string, Atlas>) => (key: string, name: string) => {
    const frame = atlases[key]?.frames[name]?.frame;
    return frame ? { width: frame.w, height: frame.h } : undefined;
};
const RESOLVED = resolveHouseVisual(HOUSE, manifest(ENTRIES))!;

describe('the accepted house geometry', () => {
    it('is the art the owner accepted: 448x336, 3 door rows x 4 flicker columns of 112px', () => {
        expect(ACCEPTANCE.status).toBe('OWNER_ACCEPTED_2026-10-15');
        expect(houseVisualDefValid(VISUAL)).toBe(true);
        expect(VISUAL).toMatchObject({
            day: 'House_Normal_V2.None', night: 'House_Normal_V2.Night',
            geometry: { width: 448, height: 336, frameWidth: 112, frameHeight: 112 },
            doorRows: ['closed', 'ajar', 'open'], flickerColumns: 4,
        });
        for (const entry of [DAY_ENTRY, NIGHT_ENTRY]) expect(houseSheetGeometryValid(entry, VISUAL, entry.key)).toBe(true);
        // Every committed cell is where sheetFrameName says, at the cell size.
        for (const [key, atlas] of Object.entries(ATLASES)) {
            expect(Object.keys(atlas.frames)).toHaveLength(12);
            for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
                const name = `${key}_${String(row).padStart(3, '0')}_${String(col).padStart(3, '0')}.png`;
                expect(atlas.frames[name]).toMatchObject({ frame: { x: col * 112, y: row * 112, w: 112, h: 112 } });
            }
        }
        expect(confirmHouseVisual(RESOLVED, loaded(ATLASES))).toEqual({
            day: VISUAL.day, night: VISUAL.night, doorRows: ['closed', 'ajar', 'open'], flickerColumns: 4,
            frame: { w: 112, h: 112 },
        });
    });

    it('refuses a manifest entry that is absent, re-cut, renamed or relabelled', () => {
        const bad: Partial<SheetEntry>[] = [
            { width: 336 }, { height: 448 }, { frame_width: 56 }, { frame_height: 120 }, { rows: 4 },
            { frames_per_row: 3 }, { row_directions: ['down', 'left', 'up'] }, { row_directions: ['closed', 'ajar'] },
            { key: 'House_Normal_V2.Other' },
        ];
        expect(houseSheetGeometryValid(undefined, VISUAL, VISUAL.day)).toBe(false);
        for (const patch of bad) expect(houseSheetGeometryValid({ ...DAY_ENTRY, ...patch }, VISUAL, VISUAL.day)).toBe(false);
        // A definition whose cells do not tile its own sheet is refused before any entry is read.
        const torn = { ...VISUAL, geometry: { ...VISUAL.geometry, width: 440 } };
        expect(houseVisualDefValid(torn)).toBe(false);
        expect(houseSheetGeometryValid(DAY_ENTRY, torn, VISUAL.day)).toBe(false);
        expect(houseVisualDefValid({ ...VISUAL, night: VISUAL.day })).toBe(false);
    });
});

describe('resolving the pair', () => {
    it('is day-only for an absent or malformed night key, and nothing for a bad day key', () => {
        expect(resolveHouseVisual(HOUSE, manifest([DAY_ENTRY]))?.night).toBeNull();
        expect(resolveHouseVisual(HOUSE, manifest([DAY_ENTRY, { ...NIGHT_ENTRY, rows: 1 }]))?.night).toBeNull();
        expect(resolveHouseVisual(HOUSE, manifest([NIGHT_ENTRY]))).toBeNull();
        expect(resolveHouseVisual(HOUSE, manifest([{ ...DAY_ENTRY, frames_per_row: 1 }, NIGHT_ENTRY]))).toBeNull();
        // The legacy painting and every held-frame structure have no pair at all.
        expect(resolveHouseVisual(VISUAL.legacy, manifest(ENTRIES))).toBeNull();
        expect(resolveHouseVisual(getHouse('tent')!, manifest(ENTRIES))).toBeNull();
    });

    it('drops a night atlas that never loaded or lacks a cell, and keeps the day house', () => {
        expect(confirmHouseVisual(RESOLVED, loaded({ [VISUAL.day]: ATLASES[VISUAL.day] }))?.night).toBeNull();
        const holed = structuredClone(ATLASES[VISUAL.night]);
        delete holed.frames['House_Normal_V2.Night_002_003.png'];
        expect(confirmHouseVisual(RESOLVED, loaded({ ...ATLASES, [VISUAL.night]: holed }))).toMatchObject({
            day: VISUAL.day, night: null,
        });
        const shrunk = structuredClone(ATLASES[VISUAL.night]);
        shrunk.frames['House_Normal_V2.Night_001_001.png'].frame.w = 111;
        expect(confirmHouseVisual(RESOLVED, loaded({ ...ATLASES, [VISUAL.night]: shrunk }))?.night).toBeNull();
        // A day atlas with a hole is no authored house: the caller holds the still frame.
        const day = structuredClone(ATLASES[VISUAL.day]);
        delete day.frames['House_Normal_V2.None_001_000.png'];
        expect(confirmHouseVisual(RESOLVED, loaded({ ...ATLASES, [VISUAL.day]: day }))).toBeNull();
        expect(confirmHouseVisual(null, loaded(ATLASES))).toBeNull();
    });

    it('judges only an authored day sheet by its geometry', () => {
        const entries = manifest(ENTRIES);
        expect(houseSheetUsable(HOUSE, VISUAL.day, entries)).toBe(true);
        expect(houseSheetUsable(HOUSE, VISUAL.day, manifest([{ ...DAY_ENTRY, width: 112, height: 112 }]))).toBe(false);
        expect(houseSheetUsable(HOUSE, VISUAL.day, () => undefined)).toBe(false);
        const tent: HouseDef = getHouse('tent')!;
        const anyEntry = (key: string) => ({ ...DAY_ENTRY, key, width: 80, height: 80 });
        expect(houseSheetUsable(tent, tent.sheet, anyEntry)).toBe(true);
        expect(houseSheetUsable(VISUAL.legacy, VISUAL.legacy.sheet, anyEntry)).toBe(true);
    });
});

describe('frame names', () => {
    it('maps a day cell to the night cell by row and column, never by copying the prefix', () => {
        expect(houseFrameName(RESOLVED, 1, 2)).toBe('House_Normal_V2.None_001_002.png');
        expect(houseNightFrame(RESOLVED, 'House_Normal_V2.None_001_002.png')).toBe('House_Normal_V2.Night_001_002.png');
        expect(houseNightFrame(RESOLVED, 'House_Normal_V2.None_002_003.png')).toBe('House_Normal_V2.Night_002_003.png');
        for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
            const night = houseNightFrame(RESOLVED, houseFrameName(RESOLVED, row, col))!;
            expect(NIGHT_ATLAS.frames).toHaveProperty([night]);
        }
    });

    it('maps nothing off the grid, off the sheet, or without a night sheet', () => {
        for (const name of ['__BASE', 'House_Normal_V2.None_003_000.png', 'House_Normal_V2.None_000_004.png',
            'House_Normal.None_000_000.png', 'House_Normal_V2.Night_000_000.png', 'House_Normal_V2.None_0_0.png',
            'House_Normal_V2.None_000_000.png.bak']) {
            expect(houseNightFrame(RESOLVED, name)).toBeUndefined();
        }
        const dayOnly: ResolvedHouseVisual = { ...RESOLVED, night: null };
        expect(houseNightFrame(dayOnly, 'House_Normal_V2.None_000_000.png')).toBeUndefined();
        // Out-of-range picks clamp onto the grid rather than naming a frame that is not there.
        expect(houseFrameName(RESOLVED, 9, -3)).toBe('House_Normal_V2.None_002_000.png');
        expect(houseFrameName(RESOLVED, Number.NaN, 1.7)).toBe('House_Normal_V2.None_000_001.png');
    });
});

describe('timing', () => {
    it('keeps its numbers in BALANCE: four phases at 2 fps, three door poses over 240ms', () => {
        expect(BALANCE.houseVisual).toEqual({ flickerFps: 2, doorTransitionMs: 240 });
        expect(RESOLVED.flickerColumns).toBe(4);
        expect(RESOLVED.doorRows).toHaveLength(3);
    });

    it('cycles the flicker on the scene clock, and holds the first phase under reduced motion', () => {
        expect([0, 499, 500, 999, 1000, 1500, 2000, 2499].map(t => houseFlickerColumn(t, 4, false)))
            .toEqual([0, 0, 1, 1, 2, 3, 0, 0]);
        expect(houseFlickerColumn(-1, 4, false)).toBe(3);
        for (const t of [0, 500, 1000, 1500]) expect(houseFlickerColumn(t, 4, true)).toBe(0);
        expect(houseFlickerColumn(Number.NaN, 4, false)).toBe(0);
        expect(houseFlickerColumn(1500, 1, false)).toBe(0);
    });

    it('steps the door through every pose in 240ms, and snaps under reduced motion', () => {
        const open = { from: 'closed', to: 'open', startedAt: 1000 } as const;
        expect([999, 1000, 1079, 1080, 1159, 1160, 1239, 1240, 5000].map(t => houseDoorRowAt(RESOLVED, open, t, false)))
            .toEqual([0, 0, 0, 1, 1, 2, 2, 2, 2]);
        const shut = { from: 'open', to: 'closed', startedAt: 0 } as const;
        expect([0, 80, 160, 240].map(t => houseDoorRowAt(RESOLVED, shut, t, false))).toEqual([2, 1, 0, 0]);
        const ajar = { from: 'closed', to: 'ajar', startedAt: 0 } as const;
        expect([0, 119, 120, 240].map(t => houseDoorRowAt(RESOLVED, ajar, t, false))).toEqual([0, 0, 1, 1]);
        for (const t of [1000, 1080, 1160]) expect(houseDoorRowAt(RESOLVED, open, t, true)).toBe(2);
        expect(houseFrameAt(RESOLVED, open, 1000, true)).toBe('House_Normal_V2.None_002_000.png');
        expect(houseFrameAt(RESOLVED, open, 1500, false)).toBe('House_Normal_V2.None_002_003.png');
    });
});
