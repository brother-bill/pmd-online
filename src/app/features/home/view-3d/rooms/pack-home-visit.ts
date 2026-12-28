import { HOME_LIMITS, type HomePack, type HomeSpots, type HomeYard } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../../shared/config/balance.config';
import { clampHomeTier } from '../../../../shared/config/home.config';
import type { CampSpots } from '../../lib/camp-spots';
import { readPlan, type HomePlan } from './home-plan';
import { readPackHome, startPlan, type KeptRoom } from './pack-home';
import { BIG_HOME } from './pack-room';
import { parseDecor, type DecorPiece } from './pack-room-decor';
import { YARD_ID } from './pack-yard';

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

/** Pieces as they are sent: whole centimeters and degrees, those past `most` left out from the end. */
function sendPieces(pieces: readonly DecorPiece[], most: number): HomePack['pieces'] {
    const sent = hostsFirst(pieces).slice(0, most);
    const at = new Map(sent.map(({ id }, index) => [id, index]));
    return sent.map(({ id, file, name, x, y, z, turn, on }) => {
        const copy = id.startsWith(`${name}+`) ? Number(id.slice(name.length + 1)) : 0;
        const whole = ((Math.round(turn) % 360) + 360) % 360;
        const host = on === null ? undefined : at.get(on);
        return {
            f: file, n: name, ...(copy > 0 && { c: copy }), x: hundredth(x), ...(hundredth(y) !== 0 && { y: hundredth(y) }), z: hundredth(z),
            ...(whole !== 0 && { t: whole }), ...(host !== undefined && { o: host }),
        };
    });
}

/** Lets the last pieces go until the whole fits. */
function fit<T extends { readonly pieces: HomePack['pieces'] }>(sent: T, most: number): T {
    while (sent.pieces.length && bytes(sent) > most) sent.pieces.splice(-Math.ceil(sent.pieces.length / 20));
    return sent;
}

/** Pieces as they came, or null when two are not told apart. */
function readPieces(pieces: HomePack['pieces']): readonly DecorPiece[] | null {
    const ids = pieces.map(({ n, c }) => (c ? `${n}+${c}` : n));
    return parseDecor(pieces.map(({ f, n, x, y = 0, z, t = 0, o }, index) => ({ id: ids[index], file: f, name: n, x, y, z, turn: t, on: o === undefined ? null : ids[o] })));
}

/**
 * A home as a visitor is given it, or null for one nobody has built or
 * furnished yet: its visitors are shown the rooms it starts with
 * (`homeToVisit`). What is too much for `HOME_LIMITS` is left out from the end
 * of the list.
 */
export function packForVisitors({ plan, pieces }: KeptRoom, start: HomePlan): HomePack | null {
    if (!plan && !pieces?.length) return null;
    const { rooms, ways } = readPlan(plan, start);
    return fit({
        rooms: rooms.map(({ id, x, z, w, d, kind, floor, looks }) => ({ id, x, z, w, d, kind, floor, looks: { ...looks } })),
        ways: Object.fromEntries(Object.entries(ways).slice(0, HOME_LIMITS.packWays)),
        pieces: sendPieces(pieces ?? [], HOME_LIMITS.packPieces),
    }, HOME_LIMITS.packBytes);
}

/** What stands in the yard as a visitor is given it, or null for a bare one. */
export function yardForVisitors({ pieces }: KeptRoom): HomeYard | null {
    return pieces?.length ? fit({ pieces: sendPieces(pieces, HOME_LIMITS.yardPieces) }, HOME_LIMITS.yardBytes) : null;
}

/** Where the house and the shop stand on this camp, or null where the camp puts them. */
export function spotsForVisitors(spots: CampSpots | undefined, camp: string): HomeSpots | null {
    const house = spots?.house;
    const shop = spots?.camp === camp ? spots.shop : undefined;
    return house || shop ? { ...(house && { house }), ...(shop && { shop }) } : null;
}

/** All of the save's `placed`, for a player whose home starts with so many rooms, on this camp. */
export function savedHomeForVisitors(placed: Parameters<typeof readPackHome>[0], rooms: number, camp: string): { readonly pack: HomePack | null; readonly yard: HomeYard | null; readonly spots: HomeSpots | null } {
    const { rooms: kept, spots } = readPackHome(placed);
    return { pack: packForVisitors(kept[BIG_HOME.id] ?? {}, startPlan(rooms)), yard: yardForVisitors(kept[YARD_ID] ?? {}), spots: spotsForVisitors(spots, camp) };
}

/** The rooms a visitor walks through, and what stands in them. */
export interface VisitedHome {
    readonly plan: HomePlan;
    readonly pieces: readonly DecorPiece[];
}

/**
 * The home behind a host's door, whatever they sent: never the old rooms
 * (owner 2026-12-27). One with no home of the packs in it (published before
 * there were any, or by a player who has built nothing yet), or with one that
 * cannot be read, is the bare home its level starts with, as its owner sees
 * it. A tent has one room, as its owner finds behind the flap.
 */
export function homeToVisit({ tier, pack }: { readonly tier: number; readonly pack?: HomePack }): VisitedHome {
    return (pack && visitedHome(pack)) ?? { plan: startPlan(BALANCE.packHomeRoomsByTier[clampHomeTier(tier)]), pieces: [] };
}

/** The home a visitor was given, or null for one whose rooms do not fit together or whose pieces are not told apart. */
export function visitedHome({ rooms, ways, pieces }: HomePack): VisitedHome | null {
    const none: HomePlan = { rooms: [], ways: {} };
    const plan = readPlan({ rooms, ways }, none);
    if (plan === none) return null;
    const read = readPieces(pieces);
    return read && { plan, pieces: read };
}

/** What stands in the yard a visitor was given. */
export function visitedYard({ pieces }: HomeYard): readonly DecorPiece[] {
    return readPieces(pieces) ?? [];
}
