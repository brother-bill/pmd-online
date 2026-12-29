import type { Object3D } from 'three';

import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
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
    /** The Crafting Table it is, by its id. */
    readonly table?: string;
}

export interface YardPlot {
    /** A cell of the camp's own grid is a meter of the packs', so that a Pokémon is as large beside them as indoors. */
    readonly w: number;
    readonly d: number;
    /** Where nothing can be put: past the camp's own ground, and on the way into the house and the shop. */
    readonly taken: readonly YardBox[];
    /** What stands there and is reached into, but never stood inside: the house and the shop, and the garden's beds. */
    readonly stands?: { readonly bodies: readonly YardBox[]; readonly beds: readonly YardBox[] };
    /** The camp round it as it looks now, to stand it in; its maker's to free. */
    readonly around?: () => YardScenery | null;
    /** The house and Sudowoodo's shop, to be moved; absent where they stay put. */
    readonly moves?: YardMoves;
    /** Its garden beds, to be moved; absent where nobody may. */
    readonly beds?: YardBeds;
}

/** What changed of the beds: where the one in hand is, how they look, or the ground they take up. */
export type BedNews = 'moved' | 'looks' | 'ground';

/** The garden beds, as the view of the yard moves them: whole cells of the yard's own grid, by the garden's own rules. */
export interface YardBeds {
    /** The one in hand, by its top left cell. `fast`: chosen, but it may not be moved. */
    held(): { readonly id: string; readonly x: number; readonly y: number; readonly fits: boolean; readonly fast: boolean } | null;
    /** The yard as it is to be drawn, the one in hand where it is held. */
    drawn(): RoomLayout | null;
    moveBy(cols: number, rows: number): void;
    setDown(): Promise<boolean>;
    putBack(): void;
    watch(view: ((news: BedNews) => void) | null): void;
}

/** Where the two stand, as cells from where the camp puts them. */
export type YardSpots = Readonly<Record<CampMovable, CellsAway>>;

/** The ground the house and the shop take up somewhere, and the ground in front of each, which is walked up to them on. */
export interface YardNeeds {
    readonly bodies: readonly YardBox[];
    readonly ways: readonly YardBox[];
}

/** Why one of them may not stand there (`camp-spots-check.ts`), or `pieces`: over something of the player's. */
export type YardTrouble = 'outside' | 'blocked' | 'near' | 'way' | 'pieces';

export interface YardMoves {
    /** Where the camp round the yard has them. */
    readonly drawn: YardSpots;
    /** Where they are kept now. */
    now(): YardSpots;
    trouble(at: YardSpots): YardTrouble | null;
    needs(at: YardSpots): YardNeeds;
    keep(at: YardSpots): void;
}

export interface YardScenery {
    readonly group: Object3D;
    /** What of it only fills the view: no soft shadows are worked out for it. */
    readonly far: readonly Object3D[];
    /** What of it can be moved, each one's parts in a group of its own; and how long a cell is in there. */
    readonly movable?: Readonly<Record<CampMovable, Object3D>>;
    readonly cell?: number;
    /** Each garden bed's parts in a group of its own, by its id; and the lot drawn anew. */
    readonly beds?: YardBedScenery;
    dispose(): void;
}

export interface YardBedScenery {
    parts(): ReadonlyMap<string, Object3D>;
    /** Resolves once their models are there; false when it was asked again meanwhile. */
    redraw(yard: RoomLayout): Promise<boolean>;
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
