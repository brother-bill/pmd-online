import { HOME_LIMITS, type HomePack } from '@singularity/pmd-contracts';

import { readPlan, type HomePlan } from './home-plan';
import { readPackHome, startPlan, type KeptRoom } from './pack-home';
import { BIG_HOME } from './pack-room';
import { parseDecor, type DecorPiece } from './pack-room-decor';

/**
 * The home of the art packs on its way to a visitor and back
 * (`HomePackSchema`): how it is built and what stands in it, and nothing else
 * of the save. Free of three.js and of Angular.
 */

const hundredth = (value: number): number => Math.round(value * 100) / 100;
const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** Every piece after the one it stands on, so that the end of the list can go without anything left in the air. */
function hostsFirst(pieces: readonly DecorPiece[]): DecorPiece[] {
    const byId = new Map(pieces.map(piece => [piece.id, piece]));
    const out = new Set<DecorPiece>();
    for (const piece of pieces) {
        const stack: DecorPiece[] = [];
        for (let at: DecorPiece | undefined = piece; at && !out.has(at) && !stack.includes(at); at = at.on === null ? undefined : byId.get(at.on)) stack.push(at);
        for (const each of stack.reverse()) out.add(each);
    }
    return [...out];
}

/**
 * A home as a visitor is given it, or null for one nobody has furnished yet:
 * its player still shows the old rooms. Whole centimeters and degrees. What
 * is too much for `HOME_LIMITS` is left out from the end of the list.
 */
export function packForVisitors({ plan, pieces }: KeptRoom, start: HomePlan): HomePack | null {
    if (!pieces?.length) return null;
    const { rooms, ways } = readPlan(plan, start);
    const sent = hostsFirst(pieces).slice(0, HOME_LIMITS.packPieces);
    const at = new Map(sent.map(({ id }, index) => [id, index]));
    const pack: HomePack = {
        rooms: rooms.map(({ id, x, z, w, d, kind, floor, looks }) => ({ id, x, z, w, d, kind, floor, looks: { ...looks } })),
        ways: Object.fromEntries(Object.entries(ways).slice(0, HOME_LIMITS.packWays)),
        pieces: sent.map(({ id, file, name, x, y, z, turn, on }) => {
            const copy = id.startsWith(`${name}+`) ? Number(id.slice(name.length + 1)) : 0;
            const whole = ((Math.round(turn) % 360) + 360) % 360;
            const host = on === null ? undefined : at.get(on);
            return {
                f: file, n: name, ...(copy > 0 && { c: copy }), x: hundredth(x), ...(hundredth(y) !== 0 && { y: hundredth(y) }), z: hundredth(z),
                ...(whole !== 0 && { t: whole }), ...(host !== undefined && { o: host }),
            };
        }),
    };
    while (pack.pieces.length && bytes(pack) > HOME_LIMITS.packBytes) pack.pieces.splice(-Math.ceil(pack.pieces.length / 20));
    return pack;
}

/** The same of the save's `placed`, for a player whose home starts with so many rooms. */
export function savedHomeForVisitors(placed: Parameters<typeof readPackHome>[0], rooms: number): HomePack | null {
    return packForVisitors(readPackHome(placed).rooms[BIG_HOME.id] ?? {}, startPlan(rooms));
}

/** The home a visitor was given, or null for one whose rooms do not fit together or whose pieces are not told apart. */
export function visitedHome({ rooms, ways, pieces }: HomePack): { readonly plan: HomePlan; readonly pieces: readonly DecorPiece[] } | null {
    const none: HomePlan = { rooms: [], ways: {} };
    const plan = readPlan({ rooms, ways }, none);
    if (plan === none) return null;
    const ids = pieces.map(({ n, c }) => (c ? `${n}+${c}` : n));
    const read = parseDecor(pieces.map(({ f, n, x, y = 0, z, t = 0, o }, index) => ({ id: ids[index], file: f, name: n, x, y, z, turn: t, on: o === undefined ? null : ids[o] })));
    return read && { plan, pieces: read };
}
