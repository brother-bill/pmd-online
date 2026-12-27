import { familyOf, normalTurn, putAway, type DecorMount, type DecorPiece } from './pack-room-decor';

/**
 * Several pieces chosen at once and moved as one, at home and in the yard
 * (owner 2026-12-26). As data: who is chosen, what a box on the screen takes,
 * which ways a group may go and where that puts it. Free of three.js; the
 * editor asks it, and lifts, checks and draws.
 */

/** How far a group is from where it was taken up: along the room, meters, and about its middle, degrees. */
export interface GroupBy {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly turn: number;
}

export const GROUP_STILL: GroupBy = { x: 0, y: 0, z: 0, turn: 0 };

/** What holds one of a group: a wall that looks this way, degrees, or anything else. */
export interface GroupHold {
    readonly mount: DecorMount;
    readonly wall: number;
}

export interface GroupWays {
    readonly x: boolean;
    readonly y: boolean;
    readonly z: boolean;
    readonly turn: boolean;
}

export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
}

/** Add a piece to the chosen, or take it out again. */
export function toggled(chosen: readonly string[], id: string): string[] {
    return chosen.includes(id) ? chosen.filter(each => each !== id) : [...chosen, id];
}

/** The chosen and these, each once. */
export function joined(chosen: readonly string[], ids: Iterable<string>): string[] {
    return [...new Set([...chosen, ...ids])];
}

/** Whose middle is in a box drawn between two points of the screen. */
export function inBox(spots: Iterable<ScreenPoint & { readonly id: string }>, a: ScreenPoint, b: ScreenPoint): string[] {
    const between = (value: number, one: number, other: number): boolean => value >= Math.min(one, other) && value <= Math.max(one, other);
    return [...spots].filter(({ x, y }) => between(x, a.x, b.x) && between(y, a.y, b.y)).map(({ id }) => id);
}

/** The chosen that stand on no other of them: the rest are carried, and moved once. */
export function leadersOf(pieces: readonly DecorPiece[], chosen: readonly string[]): DecorPiece[] {
    const carried = new Set(chosen.flatMap(id => [...familyOf(pieces, id)].filter(each => each !== id)));
    return pieces.filter(({ id }) => chosen.includes(id) && !carried.has(id));
}

/** Everything that moves with the chosen: them, and all that stands on them. */
export function wholeOf(pieces: readonly DecorPiece[], chosen: readonly string[]): Set<string> {
    return new Set(chosen.flatMap(id => [...familyOf(pieces, id)]));
}

/** What a group turns about: the middle of the ground its pieces take up. */
export function middleOf(leaders: readonly DecorPiece[]): { readonly x: number; readonly z: number } {
    const middle = (values: readonly number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
    return { x: middle(leaders.map(({ x }) => x)), z: middle(leaders.map(({ z }) => z)) };
}

/**
 * The ways every piece of a group can go. One on a wall goes along that wall
 * only, and is never turned with the others; up and down go only those that
 * all hang.
 */
export function waysOf(holds: readonly GroupHold[]): GroupWays {
    const walls = holds.filter(({ mount }) => mount === 'wall');
    const looksAlongX = ({ wall }: GroupHold): boolean => Math.abs(Math.sin((wall * Math.PI) / 180)) > 0.7;
    return {
        x: !walls.some(looksAlongX),
        z: !walls.some(each => !looksAlongX(each)),
        y: holds.every(({ mount }) => mount !== 'stand'),
        turn: !walls.length,
    };
}

/** A way asked for, less what one of the group cannot go. */
export function allowed(by: GroupBy, ways: GroupWays): GroupBy {
    return { x: ways.x ? by.x : 0, y: ways.y ? by.y : 0, z: ways.z ? by.z : 0, turn: ways.turn ? by.turn : 0 };
}

/** The pieces with the group so far from where it was in them: nothing between two of it changes. */
export function moveGroup(pieces: readonly DecorPiece[], chosen: readonly string[], by: GroupBy): DecorPiece[] {
    const middle = middleOf(leadersOf(pieces, chosen));
    const whole = wholeOf(pieces, chosen);
    const angle = (by.turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return pieces.map(piece => {
        if (!whole.has(piece.id)) return piece;
        const [dx, dz] = [piece.x - middle.x, piece.z - middle.z];
        return {
            ...piece,
            x: middle.x + by.x + dx * cos + dz * sin,
            y: piece.y + by.y,
            z: middle.z + by.z - dx * sin + dz * cos,
            turn: normalTurn(piece.turn + by.turn),
        };
    });
}

/** Take the whole group out, with everything on it. */
export function putAwayGroup(pieces: readonly DecorPiece[], chosen: readonly string[]): DecorPiece[] {
    return chosen.reduce((left, id) => putAway(left, id), [...pieces]);
}
