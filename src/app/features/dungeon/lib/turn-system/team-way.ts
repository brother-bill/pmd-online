import { TrapType, trapDef } from '../../../../shared/config/trap-table';
import { getItemDef, isLookalike } from '../../../../shared/config/item-registry';
import { getMoveMechanics, megaFormeByStone, megaOffer, type MegaForme } from '../../../../shared/lib/pokemon-data';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StairStart } from '../dungeon-generator/floor-reachability';
import type { DungeonTileData } from '../dungeon-renderer/dungeon-data-manager';
import { hasWay, NO_DIGGING, openStairs, reachedFrom, type Digging, type WayFloor } from '../way-to-stairs';
import { abilityResistsWarp } from './ability-engine';
import type { DungeonEntity } from './entity-types';
import { iqTrapAvoider, iqTrapSeer } from './iq-skills';
import { liveTypes } from './live-types';
import { TELEPORT_MOVE } from './move-support';
import { statusTraversal } from './status-engine';
import {
    canEnterTile,
    isAirborne,
    traversalFor,
    traversalOf,
    type SecondaryTerrainKind,
    type TerrainTraversal,
} from './terrain-traversal';
import { WALL_SMASHING_MOVES } from './wall-dig';

/**
 * What can still get this team to the stairs (Unstuck's last step, owner
 * 2027-01-02). The first thing found is named, so Unstuck can say it; `none`
 * is the one answer that lets it set somebody down.
 *
 * Counted as a way: walking as each living member walks (swimming, flying, a
 * Ghost's walls, an Absolute Mover's digging, a Slip that is on), and, for
 * whoever leads or could be handed the lead, what they know and what the team
 * carries: Teleport and every item that warps its eater (a warp lands only on
 * ground with a way to the stairs, `TurnEngine.warpLandingRegion`, so it is no
 * gamble), Rock Smash, an explosion, a Tunnel Wand, a Slip Seed, a Mega
 * Stone, and a Warp or Pitfall Trap in plain sight that they can walk to.
 *
 * Not counted, because it takes luck or somebody else: a wild Pokémon's throw,
 * an ability that warps its holder when it is hurt, a recruit, and a trap
 * nobody has seen. Not "no way", either: a foe or a shopkeeper in the road,
 * sleep, a hold, or a Ghost's Exposed, which all pass or can be fought.
 */
export type TeamWay =
    /** The floor has no stairs: nobody is ever moved. */
    | { kind: 'no-stairs' }
    /** The leader can walk it. */
    | { kind: 'leader' }
    | { kind: 'member'; body: DungeonEntity }
    | { kind: 'trap'; body: DungeonEntity }
    | { kind: 'move'; body: DungeonEntity; move: string }
    | { kind: 'mega'; body: DungeonEntity }
    /** `itemKey` is null for a lookalike, which nothing in the game may give away. */
    | { kind: 'item'; itemKey: string | null }
    | { kind: 'none' };

export interface TeamWayInput {
    leader: DungeonEntity;
    /** The leader's living teammates on this screen: its own, never a client, a guest or another player's. */
    mates: readonly DungeonEntity[];
    /** May a teammate be handed the lead on this floor? Only a leader uses its moves and items at will. */
    matesMayLead: boolean;
    /** What the team can use: the bag's loose stacks. Hands are read off the bodies. */
    bag: readonly { itemKey: string; count: number }[];
    stairs: readonly StairStart[];
    /** The traps the player can see. */
    seenTraps: readonly (GridPosition & { trapType: string })[];
    secondary: SecondaryTerrainKind;
    tileAt(x: number, y: number): Pick<DungeonTileData, 'type' | 'impassable' | 'breakable'> | undefined;
    /** PP left in a move of theirs. */
    ppOf(body: DungeonEntity, move: string): number;
    /** Would Damp or rain stop this explosion here? */
    fizzles(body: DungeonEntity, move: string): boolean;
}

/** Where `body` walks with nothing in the way of it for good: Exposed wears off, so a Ghost keeps its walls. */
export function lastingTraversal(body: DungeonEntity): TerrainTraversal {
    return { ...statusTraversal(body), walls: traversalOf(body.stats).walls };
}

/** The floor as somebody with this traversal crosses it. */
export function wayFloor(input: Pick<TeamWayInput, 'tileAt' | 'secondary'>, traversal: TerrainTraversal): WayFloor {
    const stands = (x: number, y: number): boolean => {
        const tile = input.tileAt(x, y);
        return !!tile && canEnterTile(tile.type, traversal, input.secondary, tile.breakable, tile.impassable);
    };
    return {
        stands,
        // Water and lava never block a corner (`movementCornersClear`), only rock does.
        blocksCorner: (x, y) => (input.tileAt(x, y)?.type ?? 0) === 0 && !stands(x, y),
        breakable: (x, y) => {
            const tile = input.tileAt(x, y);
            return tile?.type === 0 && tile.breakable === true;
        },
    };
}

const WARPS_EATER = (itemKey: string): boolean => {
    const effect = getItemDef(itemKey)?.effect;
    return effect?.kind === 'warp' || (effect?.kind === 'lookalike' && effect.variant === 'see-ya-warp');
};
const GIVES_SLIP = (itemKey: string): boolean => {
    const effect = getItemDef(itemKey)?.effect;
    return effect?.kind === 'apply-status' && effect.status === 'slip';
};
const DIGS = (itemKey: string): boolean => getItemDef(itemKey)?.effect.kind === 'tunnel';

/** Everything either of them crosses. */
const both = (a: TerrainTraversal, b: TerrainTraversal): TerrainTraversal => ({
    ...a,
    walls: a.walls || b.walls,
    water: a.water || b.water,
    lava: a.lava || b.lava,
    chasm: a.chasm || b.chasm,
});

const itemWay = (itemKey: string): TeamWay => {
    const def = getItemDef(itemKey);
    return { kind: 'item', itemKey: def && !isLookalike(def) ? itemKey : null };
};

export function teamWay(input: TeamWayInput): TeamWay {
    if (input.stairs.length === 0) return { kind: 'no-stairs' };
    const goals = openStairs(input.stairs);
    const walks = (body: DungeonEntity, traversal = lastingTraversal(body), digging: Digging = NO_DIGGING): boolean =>
        hasWay(wayFloor(input, traversal), body.position, goals, digging);

    if (walks(input.leader)) return { kind: 'leader' };
    for (const body of input.mates) if (walks(body)) return { kind: 'member', body };

    const hands = [input.leader, ...input.mates].flatMap(body =>
        body.heldItem && !body.heldItemSticky ? [{ itemKey: body.heldItem, count: 1 }] : []);
    const items = [...input.bag, ...hands].filter(stack => stack.count > 0);
    const carried = (wanted: (itemKey: string) => boolean) => items.find(stack => wanted(stack.itemKey))?.itemKey;
    const warp = carried(WARPS_EATER);
    const slip = carried(GIVES_SLIP);
    const wand = carried(DIGS);
    const tunnels = items.reduce((sum, stack) => sum + (DIGS(stack.itemKey) ? stack.count : 0), 0);

    for (const body of input.matesMayLead ? [input.leader, ...input.mates] : [input.leader]) {
        const own = lastingTraversal(body);
        const moves = body.moves.filter(move => input.ppOf(body, move) > 0);
        if (!abilityResistsWarp(body)) {
            if (moves.includes(TELEPORT_MOVE)) return { kind: 'move', body, move: TELEPORT_MOVE };
            if (warp) return itemWay(warp);
        }
        if (canReachWayOutTrap(input, body, own)) return { kind: 'trap', body };

        const digs = diggingMoves(input, body, moves);
        if (digs.move && walks(body, own, digs.digging)) return { kind: 'move', body, move: digs.move };

        const { forme: held } = megaOf(body, body.heldItem ? [body.heldItem] : []);
        const mega = held ? both(own, megaTraversal(held)) : own;
        if (held && walks(body, mega, digs.digging)) return { kind: 'mega', body };

        // One item on its own first, so the line names the one that does it.
        const slipped = { ...mega, water: true };
        if (slip && walks(body, slipped, digs.digging)) return itemWay(slip);
        if (wand && walks(body, mega, { ...digs.digging, tunnels })) return itemWay(wand);
        const bagStone = megaOf(body, items.map(stack => stack.itemKey));
        const stoned = bagStone.forme ? both(mega, megaTraversal(bagStone.forme)) : mega;
        const all = { ...stoned, water: stoned.water || slip !== undefined };
        const used = bagStone.stone ?? slip ?? wand;
        if (used && walks(body, all, { ...digs.digging, tunnels })) return itemWay(used);
    }
    return { kind: 'none' };
}

/** A body's moves that open rock, and the first of them. */
function diggingMoves(
    input: TeamWayInput,
    body: DungeonEntity,
    moves: readonly string[],
): { move?: string; digging: Digging } {
    const digging = { ...NO_DIGGING };
    let first: string | undefined;
    for (const move of moves) {
        const blast = getMoveMechanics(move).explosion;
        if (!WALL_SMASHING_MOVES.has(move) && (!blast || input.fizzles(body, move))) continue;
        first ??= move;
        digging.casts += input.ppOf(body, move);
        digging.blastRadius = Math.max(digging.blastRadius, blast?.radius ?? 0);
    }
    return { move: first, digging };
}

/** The Mega Evolution one of these stones (or a move, with none) gives `body` from here. */
function megaOf(body: DungeonEntity, stones: readonly string[]): { forme?: MegaForme; stone?: string } {
    for (const stone of stones) {
        if (!megaFormeByStone(stone)) continue;
        const forme = megaOffer({ ...candidate(body), heldItem: stone });
        if (forme) return { forme, stone };
    }
    return { forme: megaOffer({ ...candidate(body), heldItem: null }) };
}

const candidate = ({ speciesName, moves, megaForme, formeSpecies }: DungeonEntity) =>
    ({ speciesName, moves, megaForme, formeSpecies });

const megaTraversal = (forme: MegaForme): TerrainTraversal => traversalFor(forme.types, [forme.ability]);

/** A Warp or Pitfall Trap in plain sight, in walking reach, that would take this body. */
function canReachWayOutTrap(input: TeamWayInput, body: DungeonEntity, traversal: TerrainTraversal): boolean {
    if (iqTrapSeer(body) || iqTrapAvoider(body)) return false;
    const flies = isAirborne(liveTypes(body), [body.stats.ability]);
    const traps = input.seenTraps.filter(({ trapType }) =>
        (trapType === TrapType.Warp && !abilityResistsWarp(body)) ||
        // Only the leader's own fall takes the team down (a mate that leads is the leader).
        trapType === TrapType.Pitfall,
    ).filter(({ trapType }) => !(flies && trapDef(trapType)?.ground));
    if (traps.length === 0) return false;
    const reached = reachedFrom(wayFloor(input, traversal), [body.position]);
    return traps.some(trap => reached(trap.x, trap.y));
}
