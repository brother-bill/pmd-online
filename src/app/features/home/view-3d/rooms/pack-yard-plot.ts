import type { Object3D } from 'three';

import type { CampMovable, CellsAway } from '../../lib/camp-spots';

/** A stretch of the ground, meters from the yard's middle. */
export interface YardBox {
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
}

/** Where a Pokémon sits on a piece, meters from the yard's middle, and which way it looks from there: away from the back, or nowhere (0, 0) without one. */
export interface YardSeat {
    readonly x: number;
    readonly z: number;
    readonly faceX: number;
    readonly faceZ: number;
    /** The seat's height over the ground, in the camp's own units. */
    readonly lift: number;
}

/** A piece out there: the ground it takes up, and for one to sit on, the place on it nearest to a point. */
export interface YardPiece extends YardBox {
    readonly seat?: (from: { readonly x: number; readonly z: number }) => YardSeat | null;
}

export interface YardPlot {
    /** A cell of the camp's own grid is a meter of the packs', so that a Pokémon is as large beside them as indoors. */
    readonly w: number;
    readonly d: number;
    /** Where nothing can be put: the house, the garden's beds and whatever else already stands there. */
    readonly taken: readonly YardBox[];
    /** The camp round it as it looks now, to stand it in; its maker's to free. */
    readonly around?: () => YardScenery | null;
    /** The house and Sudowoodo's shop, to be moved; absent where they stay put. */
    readonly moves?: YardMoves;
}

/** Where the two stand, as cells from where the camp puts them. */
export type YardSpots = Readonly<Record<CampMovable, CellsAway>>;

/** Why one of them may not stand there (`camp-spots-check.ts`), or `pieces`: on something of the player's. */
export type YardTrouble = 'outside' | 'blocked' | 'near' | 'way' | 'pieces';

export interface YardMoves {
    /** Where the camp round the yard has them. */
    readonly drawn: YardSpots;
    /** Where they are kept now. */
    now(): YardSpots;
    trouble(at: YardSpots): YardTrouble | null;
    /** The ground the two take up there, the house's doorstep with it. */
    needs(at: YardSpots): readonly YardBox[];
    keep(at: YardSpots): void;
}

export interface YardScenery {
    readonly group: Object3D;
    /** What of it only fills the view: no soft shadows are worked out for it. */
    readonly far: readonly Object3D[];
    /** What of it can be moved, each one's parts in a group of its own; and how long a cell is in there. */
    readonly movable?: Readonly<Record<CampMovable, Object3D>>;
    readonly cell?: number;
    dispose(): void;
}

/** What the yard's panel shows of the one being moved. */
export interface MoveState {
    readonly which: CampMovable | null;
    /** Why it may not stay where it is held. */
    readonly trouble: YardTrouble | null;
    /** Which are not where the camp puts them. */
    readonly away: readonly CampMovable[];
}

export const NOT_MOVING: MoveState = { which: null, trouble: null, away: [] };
