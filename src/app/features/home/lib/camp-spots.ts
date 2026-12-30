import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Where a player moved their house and Sudowoodo's shop on their camp (owner
 * 2026-12-25: "Moving a house is fine as long as it doesn't softlock the
 * player"), as the save and a visitor's copy of the home carry it. What is
 * read here may stand anywhere: `camp-spots-check.ts` decides whether it
 * does. Pure.
 */

/** So many yard cells right of and below where the camp itself puts it, to a hundredth of one. */
export interface CellsAway {
    readonly x: number;
    readonly y: number;
}

/** The two that can be moved. */
export const CAMP_MOVABLES = ['house', 'shop'] as const;
export type CampMovable = (typeof CAMP_MOVABLES)[number];

export interface CampSpots {
    /** The camp the shop was moved on: every camp puts it somewhere else, so on another one it stands there again. The house is always in the middle of the yard. */
    readonly camp: string;
    readonly house?: CellsAway;
    readonly shop?: CellsAway;
}

/** No yard is as wide as this, in cells. */
export const MOST_CELLS_AWAY = 32;

/** A hundredth of a cell is a centimeter, the finest step furniture is placed by. */
const hundredth = (cells: number): number => Math.round(cells * 100) / 100 || 0;

function readCells(value: unknown): CellsAway | undefined {
    if (!isRecord(value)) return undefined;
    const near = (cells: unknown): cells is number => typeof cells === 'number' && Math.abs(cells) <= MOST_CELLS_AWAY;
    if (!near(value['x']) || !near(value['y'])) return undefined;
    const [x, y] = [hundredth(value['x']), hundredth(value['y'])];
    return x || y ? { x, y } : undefined;
}

/** Undefined for what is no such record, and for one that moves nothing. */
export function readSpots(value: unknown): CampSpots | undefined {
    if (!isRecord(value) || typeof value['camp'] !== 'string') return undefined;
    const [house, shop] = [readCells(value['house']), readCells(value['shop'])];
    return house || shop ? { camp: value['camp'].slice(0, 40), ...(house && { house }), ...(shop && { shop }) } : undefined;
}
