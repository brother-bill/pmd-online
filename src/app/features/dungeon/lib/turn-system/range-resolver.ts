import type { Direction8 } from '../../../../shared/types/grid';
import type { PMDMoveRange, PMDMoveTarget } from '../../../../shared/lib/pokemon-data';
import { getMoveMechanics, getPMDMove, hiddenPlaceOf, MOVE_RANGE_TILES, reachesHiddenPlace } from '../../../../shared/lib/pokemon-data';
import type { ShotEnd } from './combat-result';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { ALL_OFFSETS, DIRECTION_OFFSETS, DIR_ORDER, chebyshev } from '../../../../shared/lib/grid/grid-util';
import { exclusiveItemOfKind } from '../exclusive/exclusive-mechanics';
import { isCalmShopkeeper, isEnemy, isNeutralToAi } from './entity-queries';
import { iqGapProber } from './iq-skills';
import { reachFor } from './movement-corners';
import { floorMoveReach } from './floor-conditions';
import { REGULAR_ATTACK_MOVE } from './regular-attack-move';
import type { MoveReach } from '../../../../shared/lib/pokemon-data/move-rules/range';

/**
 * How many tiles a room move takes where the floor names no rooms at all (no
 * `getRoomIndex`): nothing else bounds that flood. In a room the room index
 * bounds it and there is no cap, so the far tiles of a large room are hit
 * like the near ones (owner 2026-12-24).
 */
const UNINDEXED_FLOOD_CAP = 100;

/**
 * Ranges that resolve to a LINE and therefore stop at the first body in the
 * way. Everything else is an area — every entity standing inside it is hit.
 * The one exception: a 2-tile move aimed at a foe passes its user's own side
 * (`passesOwnSide` in `resolveTargets`).
 */
const SINGLE_TARGET_RANGES = new Set<PMDMoveRange>([
    'front-1',
    'front-2',
    'front-10',
    'front-endlessly',
]);

/**
 * The ranges Explorers of Sky flies as a projectile: a straight line that
 * stops at the first wall or body. Its flight (`FUN_023230fc`'s pre-walk,
 * pmd-eos-battle-visuals `Systems/projectile_motion.md`) steps tile by tile
 * along the facing and never looks at the two tiles beside a diagonal step,
 * and the AI's `IsTargetInRange` does not either, so a line is never
 * stopped by a wall corner, whatever its row says.
 *
 * Walls (owner 2026-12-20, #7048 (d): Ghost "beams" stop at walls). The
 * pre-walk's wall test reads the tile's terrain (`terrain & 3 == 0`), never
 * its user's mobility, so a line stops at the first wall whoever fires it,
 * a Ghost included, piercing or not. Before that decision a line went on
 * through every tile its user could stand on, so a Ghost's Psywave crossed
 * the rock and out onto the floor (owner report 2026-12-04).
 *
 * The FIRST tile, fired from inside a wall: the decompile is silent. The
 * pre-walk runs the same terrain test on every step, but it is the
 * flight's drawn path, and the write-up says it does not cover a user
 * standing in a wall. So the first tile follows the front-tile rule
 * (`CanAttackInDirection`: the attacker's own reach, `reachFor`). If that
 * tile is a wall the attacker could stand in, a body there is hit and the
 * line goes no further. If it is open ground, the line flies on until the
 * first wall after it, which it does not enter. So two Ghosts side by side
 * in the rock still Psywave each other, and nothing behind the rock is hit.
 * The front tile and the dash keep their reach by mobility unchanged, and
 * so do the area ranges (`getInWallAreaTiles`) and the floor.
 */
const LINE_RANGES = new Set<PMDMoveRange>(['front-10', 'front-10-piercing', 'front-endlessly']);

/** How far a `front-endlessly` line is walked: longer than any floor's straight. */
const ENDLESS_TILES = 50;

/**
 * How many tiles straight ahead each AIMED range covers when nothing stops
 * it, for where a move that reached nobody ended (`RangeResolver.shotEnd`).
 * A room, the floor, the user itself and the two-deep areas are not here:
 * they take in tiles behind a wall, so no wall or body ends them.
 */
const AIMED_TILES: Partial<Record<PMDMoveRange, number>> = {
    'front-1': MOVE_RANGE_TILES['front-1'],
    'front-1-wide': MOVE_RANGE_TILES['front-1-wide'],
    'front-2': MOVE_RANGE_TILES['front-2'],
    'front-10': MOVE_RANGE_TILES['front-10'],
    'front-10-piercing': MOVE_RANGE_TILES['front-10-piercing'],
    'front-endlessly': ENDLESS_TILES,
    'around-1': MOVE_RANGE_TILES['around-1'],
};

/** What a strike reaches (`RangeResolver.findStrikeReach`). */
export interface StrikeReach {
    targets: DungeonEntity[];
    /** Set only when `targets` is empty: where the move ended. */
    end?: ShotEnd;
}

/** One target search, with what `shotEnd` reads off it. */
interface ResolvedReach {
    readonly targets: DungeonEntity[];
    readonly range: PMDMoveRange;
    /** Every tile the move covered, a wall tile an area reaches into included. */
    readonly covered: readonly GridPosition[];
    /** The body a line stopped at, a target or not. */
    readonly stoppedAt?: GridPosition;
}

/**
 * Who is asking what a move reaches.
 *
 * - `strike`: the move itself, as it lands. This is what every hit, every
 *   preview of the player's own move and every replay reads.
 * - `ai`: an AI choosing where to aim it. Explorers of Sky's AI picks a
 *   direction with its own rules (pret/pmd-sky `src/dungeon_ai_attack.c`,
 *   `AiConsiderMove`), and they differ from the strike in one place: a
 *   plain 2-tile move (EoS `RANGE_FRONT_2`, "also cuts corners but the AI
 *   doesn't account for that", pmdsky-debug `enums.h`) is only aimed where
 *   `CanAttackInDirection` allows, which keeps the corner rule. So the AI
 *   never throws a Quick Attack round a wall corner, though the same Quick
 *   Attack used there by the player connects.
 */
export type ReachView = 'strike' | 'ai';

/**
 * Does `move` pass a wall corner on its first diagonal step (doc 07 §3.5)?
 *
 * Explorers of Sky, by range (pmdsky-debug `enum move_range`, pret/pmd-sky
 * overlay 29):
 *
 * - **Front, no corners** (Tackle, the regular attack): no. Its tile comes
 *   from `GetMonsterInFront`, which asks `CanAttackInDirection`, the same
 *   corner test a step takes.
 * - **Front, cuts corners** (Ember): yes.
 * - **2 tiles** (Quick Attack and the other dashes): yes, as a strike. Its
 *   first tile is `ov29_022F8830` and its second `ov29_022F88C0`, and both
 *   refuse only a tile the user could not stand on (`ov29_022FFB90`: the
 *   map edge, a wall), never a corner, and the second is reached only
 *   past a first that is not a wall. The AI is another matter
 *   (`ReachView`): unless the row cuts corners (EoS's `RANGE_FRONT_2_WITH_
 *   CORNER_CUTTING`, our `cutsCorners: true` on a 2-tile row), it aims only
 *   where the corner rule allows.
 * - **Lines** (`LINE_RANGES`): yes, always.
 */
export function passesWallCorner(
    move: { readonly range: PMDMoveRange; readonly cutsCorners?: boolean },
    view: ReachView = 'strike',
): boolean {
    if (move.cutsCorners) return true;
    if (LINE_RANGES.has(move.range)) return true;
    return move.range === 'front-2' && view === 'strike';
}

/**
 * What `moveName` reaches as `attacker` uses it on this floor: the floor's
 * reach (`floorMoveReach`: Expanding Force on Psychic Terrain, Grassy Glide
 * on Grassy Terrain), else the move's own row. Every reader of a move's range
 * on a live floor goes through this or `RangeResolver`'s target search,
 * which asks it too, so the strike, the AI, the prediction and the HUD agree.
 */
export function liveMoveReach<M extends MoveReach>(
    moveName: string,
    move: M,
    attacker: DungeonEntity,
    context: Pick<TurnEngineContext, 'getFloorConditions'>,
): MoveReach {
    const conditions = context.getFloorConditions?.();
    if (!conditions || conditions.length === 0) return move;
    return floorMoveReach(moveName, attacker, conditions) ?? move;
}

/**
 * Where `pos` sits on the square ring of radius `r` around the origin,
 * counted clockwise from the tile straight up: 0 is up, `r` up-right, `2r`
 * right, and so on to `8r - 1`. Integer, so every client sorts alike.
 */
function ringStep(dx: number, dy: number, r: number): number {
    if (dy === -r && dx >= 0) return dx;
    if (dx === r) return 2 * r + dy;
    if (dy === r) return 4 * r - dx;
    if (dx === -r) return 6 * r - dy;
    return 8 * r + dx;
}

/**
 * The one order an area move hits in (doc 07 §3.5): Chebyshev distance from
 * the attacker, nearest first; a tie goes clockwise round that ring, starting
 * from the tile the attacker faces (DIR_ORDER). In place; stable.
 */
export function sortAreaTargets(
    origin: GridPosition,
    facing: Direction8,
    targets: DungeonEntity[],
): DungeonEntity[] {
    const face = Math.max(0, DIR_ORDER.indexOf(facing));
    const key = (entity: DungeonEntity) => {
        const r = chebyshev(origin, entity.position);
        if (r === 0) return { r, step: 0 };
        const dx = entity.position.x - origin.x;
        const dy = entity.position.y - origin.y;
        const ring = 8 * r;
        return { r, step: (ringStep(dx, dy, r) - face * r + ring) % ring };
    };
    const keyed = targets.map((entity, i) => ({ entity, i, ...key(entity) }));
    keyed.sort((a, b) => a.r - b.r || a.step - b.step || a.i - b.i);
    keyed.forEach((k, i) => (targets[i] = k.entity));
    return targets;
}

/**
 * Resolves PMDMoveRange to target tiles and finds entities in range.
 * Static utility class — no Phaser dependency.
 */
/**
 * The `floor` range's targets that name BODIES: the user's side of the floor
 * and the other side. Not `all`: a floor move aimed at everyone is aimed at
 * the floor itself (weather, terrain, Trick Room).
 */
const FLOOR_BODY_TARGETS: ReadonlySet<string> = new Set(['party', 'allies-only', 'ally', 'enemy']);

/**
 * A shopkeeper minding his counter is nobody's target, whoever attacks and
 * whatever the move (owner 2026-12-29, as Explorers of Sky's target pick
 * skips `SHOPKEEPER_MODE_SHOPKEEPER`). His body still stops a line.
 */
function withoutCalmShopkeeper(bodies: DungeonEntity[]): DungeonEntity[] {
    return bodies.some(isCalmShopkeeper) ? bodies.filter(body => !isCalmShopkeeper(body)) : bodies;
}

/**
 * Out of view for this move (doc 83 §3.8, Explorers of Sky): a body on the
 * charge turn of Fly, Bounce, Dig, Dive or Shadow Force is in the sky,
 * underground, underwater or nowhere, and no move reaches it there but the
 * few that name the place (`move-rules/deferred.ts`: Gust and Thunder reach
 * the sky, Earthquake underground, Surf underwater). Read where targets are
 * found, so a line passes its tile as if it were empty, an area leaves it
 * out, and the AI asking what a move would hit hears the same answer.
 *
 * The body's own `stats.charging` is the state, which is what the floor
 * host holds for everyone it resolves against (doc 55): its enemies' own
 * charges, and each teammate's off the combat sheet (`charging`).
 */
export function hiddenFromMove(target: DungeonEntity, moveName: string): boolean {
    const place = hiddenPlaceOf(target.stats.charging?.moveName);
    return place !== null && !reachesHiddenPlace(moveName, place);
}

export class RangeResolver {
    /**
     * Get all tiles targeted by a move range from a given origin and direction.
     */
    static getTargetTiles(
        origin: GridPosition,
        direction: Direction8,
        range: PMDMoveRange,
        isWalkable: (pos: GridPosition) => boolean,
        cutsCorners = false,
        getRoomIndex?: (pos: GridPosition) => number,
        /**
         * The terrain a LINE stops at: open ground by the floor's own read,
         * whoever fires it (`getFrontTiles`). Defaults to `isWalkable`, so a
         * caller that passes the terrain read there already gets the rule.
         */
        isOpen: (pos: GridPosition) => boolean = isWalkable,
    ): GridPosition[] {
        switch (range) {
            case 'front-1':
                return this.getFrontTiles(origin, direction, MOVE_RANGE_TILES['front-1'], false, isWalkable, cutsCorners);
            case 'front-1-wide':
                return this.getFrontWideTiles(origin, direction, MOVE_RANGE_TILES['front-1-wide'], isWalkable, cutsCorners);
            case 'front-2':
                return this.getFrontTiles(origin, direction, MOVE_RANGE_TILES['front-2'], false, isWalkable, cutsCorners);
            case 'front-area':
                return this.getFrontWideTiles(origin, direction, MOVE_RANGE_TILES['front-area'], isWalkable, cutsCorners);
            case 'front-10':
                return this.getFrontTiles(origin, direction, MOVE_RANGE_TILES['front-10'], false, isWalkable, cutsCorners, isOpen);
            case 'front-10-piercing':
                return this.getFrontTiles(origin, direction, MOVE_RANGE_TILES['front-10-piercing'], true, isWalkable, cutsCorners, isOpen);
            case 'front-endlessly':
                return this.getFrontTiles(origin, direction, ENDLESS_TILES, false, isWalkable, cutsCorners, isOpen);
            case 'around-1':
                return this.getAroundTiles(origin, MOVE_RANGE_TILES['around-1'], isWalkable);
            case 'around-2':
                return this.getAroundTiles(origin, MOVE_RANGE_TILES['around-2'], isWalkable);
            case 'room':
                return this.getRoomTiles(origin, isWalkable, getRoomIndex);
            case 'floor':
                // Not a tile list: `findTargetsInRange` reads the floor's
                // bodies off the board instead.
                return [];
            case 'self':
                return [{ x: origin.x, y: origin.y }];
        }
    }

    /**
     * Find all entities that a move can target from the attacker's position:
     * what the move hits when it is used (`ReachView` `strike`).
     */
    static findTargetsInRange(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        /**
         * Confusion (doc 07 §1): a flailing attacker hits whoever is standing
         * in the redirected direction, so an `enemy`-target move stops caring
         * which side the victim is on.
         */
        confused = false,
    ): DungeonEntity[] {
        return withoutCalmShopkeeper(this.resolveTargets(attacker, moveName, context, confused, 'strike').targets);
    }

    /**
     * `findTargetsInRange`, and where the move ended when that is nobody:
     * one search answers both, so what is drawn is what was resolved.
     */
    static findStrikeReach(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        confused = false,
    ): StrikeReach {
        const reached = this.resolveTargets(attacker, moveName, context, confused, 'strike');
        const targets = withoutCalmShopkeeper(reached.targets);
        if (targets.length > 0) return { targets };
        const end = this.shotEnd(attacker, reached, context);
        return end ? { targets, end } : { targets };
    }

    /**
     * Where a move that hit nobody ended: at the body that stopped it (a
     * partner, a calm shopkeeper), else on the last of the tiles it covered
     * straight ahead. `wall` when it fell short of its range there, which
     * only a wall or a wall's corner makes it do. A line that ended INSIDE
     * the first wall tile (`LINE_RANGES`, a Ghost firing from the rock) did
     * enter that tile, so it ends on it.
     */
    private static shotEnd(
        attacker: DungeonEntity,
        { range, covered, stoppedAt }: ResolvedReach,
        context: TurnEngineContext,
    ): ShotEnd | undefined {
        if (stoppedAt) return { x: stoppedAt.x, y: stoppedAt.y };
        const length = AIMED_TILES[range];
        const step = DIRECTION_OFFSETS[attacker.direction];
        if (length === undefined || !step) return undefined;
        const { x, y } = attacker.position;
        const ahead = (tiles: number) => ({ x: x + step.x * tiles, y: y + step.y * tiles });
        const covers = (pos: GridPosition) => covered.some(tile => tile.x === pos.x && tile.y === pos.y);
        let tiles = 0;
        while (tiles < length && covers(ahead(tiles + 1))) tiles++;
        const end = ahead(tiles);
        const short = tiles < length && (tiles === 0 || context.isWalkable(end));
        return short ? { ...end, wall: true } : end;
    }

    /**
     * Would this attack reach the calm shopkeeper and nobody else? He is
     * never a target (`withoutCalmShopkeeper`), so such an attack hits
     * nothing: the leader's is refused before it is spent, an ally holds
     * its back (`spare-shopkeeper.ts`).
     */
    static reachesOnlyCalmShopkeeper(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): boolean {
        const reached = this.resolveTargets(attacker, moveName, context, false, 'strike').targets.filter(
            body => body !== attacker && body.stats.hp > 0,
        );
        return reached.length > 0 && reached.every(isCalmShopkeeper);
    }

    /**
     * The one tile `attacker`'s regular attack reaches in `direction`, or
     * null when it reaches none: the same tile `findTargetsInRange` looks for
     * a body on, so a wall or a wall corner that stops the attack stops this
     * too. `from` is where it attacked, when it may have been moved since.
     * Reads the board only.
     */
    static regularAttackTile(
        attacker: DungeonEntity,
        direction: Direction8,
        context: TurnEngineContext,
        from: GridPosition = attacker.position,
    ): GridPosition | null {
        const move = getPMDMove(REGULAR_ATTACK_MOVE);
        const [tile] = this.getTargetTiles(
            from,
            direction,
            move.range,
            reachFor(attacker, context),
            passesWallCorner(move),
        );
        return tile ?? null;
    }

    /**
     * What an AI deciding where to aim `moveName` counts it as reaching
     * (`ReachView` `ai`): the strike's reach, except that a 2-tile move that
     * does not cut corners keeps the corner rule, as Explorers of Sky's AI
     * does. Every AI question ("does it reach the foe", "would it catch my
     * own side") asks this, so the AI never picks a direction its own rules
     * would not.
     */
    static findAiTargetsInRange(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): DungeonEntity[] {
        return withoutCalmShopkeeper(this.resolveTargets(attacker, moveName, context, false, 'ai').targets);
    }

    private static resolveTargets(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        confused: boolean,
        view: ReachView,
    ): ResolvedReach {
        let move: MoveReach;
        try {
            // The floor can change a move's reach (`liveMoveReach`).
            move = liveMoveReach(moveName, getPMDMove(moveName), attacker, context);
        } catch {
            // Fallback: front-1 enemy targeting
            move = {
                range: 'front-1' as PMDMoveRange,
                target: 'enemy' as PMDMoveTarget,
                cutsCorners: false,
            };
        }

        // What this attacker reaches: open ground, and the walls only when
        // it could stand in them itself (`reachFor`, EoS's
        // CanAttackInDirection). Every range reads it, so a swing, a burst
        // and a room flood all travel the same tiles the attacker could. A
        // line reads it for its first tile only, and past that stops at the
        // first wall (`LINE_RANGES`, the terrain read passed last).
        const reach = reachFor(attacker, context);
        const cutsCorners = passesWallCorner(move, view);
        const tiles = this.getTargetTiles(
            attacker.position,
            attacker.direction,
            move.range,
            reach,
            cutsCorners,
            context.getRoomIndex ? pos => context.getRoomIndex!(pos) : undefined,
            pos => context.isWalkable(pos),
        );

        // The bodies an AREA catches inside walls it does not walk itself
        // (`getInWallAreaTiles`): Explorers of Sky looks no further than the
        // front tile for a wall, so a burst, a room and the floor take in a
        // Ghost in the rock where a line and a swing do not.
        const inWallTiles = this.getInWallAreaTiles(
            attacker.position,
            attacker.direction,
            move.range,
            reach,
            pos => context.isWalkable(pos),
            cutsCorners,
            tiles,
            context.getRoomIndex ? pos => context.getRoomIndex!(pos) : undefined,
        );

        // For 'floor' range there are no tiles; its bodies are read below.
        // For other ranges, check each tile for entities.
        //
        // Only LINE ranges stop at the first body — a Tackle or an Ember
        // connects with whoever it reaches first and goes no further. Area
        // ranges (room, around-N, the wide arcs) catch everyone standing in
        // them; that's the whole identity of Surf/Discharge/Explosion. This
        // used to `break` on the first target for every non-piercing range,
        // so a room-wide move hit exactly ONE mon — whichever the flood-fill
        // happened to reach first.
        const piercing = move.range.includes('piercing');
        // A target INSIDE a wall (Ghost phasing) is reached by the front
        // tile, the dash or a line's first tile only when the attacker could
        // stand in that wall too: two Ghosts side by side in the rock hit
        // each other, a grounded attacker swinging at the wall's face does
        // not. A line goes no further than a wall (`LINE_RANGES`). An area
        // reaches it either way (`inWallTiles` above, the floor read below).
        const targets: DungeonEntity[] = [];
        // The `floor` range: the floor is not a tile list, so its bodies
        // come from the board. Two kinds of move use it this way: the team
        // on the floor (Moonlight, Morning Sun, Milk Drink) and the foes on
        // the floor (Perish Song). The floor's own moves (weather, terrain,
        // Trick Room, target `all`) are resolved before anyone asks for
        // targets, so they get nothing here.
        //
        // A body inside a wall (a Ghost phasing) is on the floor like any
        // other: EoS's floor range takes every Pokémon on it, with no room
        // or terrain test (dec7 pass). A calm shopkeeper is out of reach for
        // everyone, being no one's foe or teammate until the shop turns.
        // Confusion is not read: it misaims a swing, and a floor move has no
        // aim to miss.
        //
        // A team move takes in the other players too (`getFloorBodies`, which
        // keeps the remote-peer mirrors): Morning Sun cast in co-op healed the
        // caster's own team and skipped every other player (Discord
        // 2026-12-18). What lands on a mirror goes out on the strike's hits
        // (`targetPeerId`), as a room heal's already did. A foe-facing floor
        // move keeps `getAllCombatants`, whose foes are never a mirror.
        if (move.range === 'floor' && FLOOR_BODY_TARGETS.has(move.target)) {
            const bodies =
                move.target === 'enemy'
                    ? context.getAllCombatants?.()
                    : (context.getFloorBodies?.() ?? context.getAllCombatants?.());
            for (const entity of bodies ?? []) {
                if (
                    entity.id !== attacker.id &&
                    entity.stats.hp > 0 &&
                    !isNeutralToAi(entity) &&
                    this.matchesTarget(attacker, entity, move.target) &&
                    !hiddenFromMove(entity, moveName)
                ) {
                    targets.push(entity);
                }
            }
        }
        // A move that heals a teammate (Pollen Puff, `allyHeal`,
        // move-rules/ally-heal.ts) stops at the first Pokémon on either
        // side: a foe is hit, a teammate is healed.
        const eitherSide = getMoveMechanics(moveName).allyHeal !== null;
        // A non-piercing line stops at the first BODY, not the first valid
        // target (Explorers of Sky's projectile walk, and the wiki: "a line
        // stops at the first body in the way, your partner included"). So a
        // partner standing in front of a foe takes nothing from the player's
        // Ember and shields the foe behind: the move hits nothing. A body
        // out of this move's reach (in the sky, underground: `hiddenFromMove`)
        // is not in the way, so the line flies past it to the body behind
        // (deferred-moves.spec.ts, "a projectile passes the hidden body").
        // A 2-tile move passes its user's own side (`passesOwnSide` below).
        const stopsAtFirstBody = !piercing && SINGLE_TARGET_RANGES.has(move.range);
        // Slip Scarf and Virtual Bow (doc 88 §8 EX-6f, `allyPassThrough`),
        // and the Gap Prober IQ skill (owner 2026-12-24,
        // docs/audit/partner-physical-special.md §5.1): a teammate is not in
        // the way of the holder's line either, and takes nothing from it, a
        // confused one included. The lines only, as in Explorers of Sky: its
        // projectile walk is the one place that asks, for the skill and the
        // items alike. A line meant for a teammate still reaches it.
        const passesTeam =
            LINE_RANGES.has(move.range) &&
            (move.target === 'enemy' || move.target === 'all') &&
            !eitherSide &&
            (iqGapProber(attacker) || exclusiveItemOfKind(attacker.stats, 'allyPassThrough') !== undefined);
        // A 2-tile move aimed at a foe (Quick Attack, Vine Whip) passes a body
        // on its user's own side, whichever side that is, and takes the foe
        // behind it, as in the original games (owner 2026-12-24). A confused
        // user hits the first body it reaches. A calm shopkeeper is on no
        // one's side, so it still stops the move.
        const passesOwnSide = move.range === 'front-2' && move.target === 'enemy' && !eitherSide && !confused;
        let stoppedAt: GridPosition | undefined;
        for (const tile of tiles) {
            const entity = context.getEntityAt(tile);
            if (!entity || entity.id === attacker.id || hiddenFromMove(entity, moveName)) continue;
            const ownSide = isEnemy(entity) === isEnemy(attacker);
            if (ownSide && (passesTeam || (passesOwnSide && !isNeutralToAi(entity)))) continue;
            if (
                (this.matchesTarget(attacker, entity, move.target, confused) ||
                    (eitherSide && this.matchesTarget(attacker, entity, 'ally'))) &&
                reach(entity.position)
            ) {
                targets.push(entity);
            }
            if (stopsAtFirstBody) {
                stoppedAt = tile;
                break;
            }
        }
        for (const tile of inWallTiles) {
            const entity = context.getEntityAt(tile);
            if (
                entity &&
                entity.id !== attacker.id &&
                this.matchesTarget(attacker, entity, move.target, confused) &&
                !hiddenFromMove(entity, moveName)
            ) {
                targets.push(entity);
            }
        }

        // An area move resolves its targets one at a time (doc 07 §3.5), so
        // the order is part of the rule: nearest first, then clockwise from
        // the attacker's facing. A line's bodies are already nearest first.
        if (!SINGLE_TARGET_RANGES.has(move.range) && targets.length > 1) {
            sortAreaTargets(attacker.position, attacker.direction, targets);
        }

        // 'party' includes the user (Agility buffs the caster too, doc canon:
        // "all team members in the room")
        if (move.target === 'party') {
            targets.unshift(attacker);
        }

        const covered = inWallTiles.length > 0 ? [...tiles, ...inWallTiles] : tiles;
        return { targets, range: move.range, covered, stoppedAt };
    }

    /**
     * Everybody on `attacker`'s side on the floor but itself, the other
     * players' Pokémon included: whom a self move reaches when a bag item
     * shares it (doc 88 §8 EX-6f), which is EoS's party on the floor.
     */
    static teammatesOnFloor(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): DungeonEntity[] {
        return (context.getFloorBodies?.() ?? context.getAllCombatants?.() ?? []).filter(
            body =>
                body.id !== attacker.id &&
                body.stats.hp > 0 &&
                !body.isDecoy &&
                !isNeutralToAi(body) &&
                this.matchesTarget(attacker, body, 'party') &&
                !hiddenFromMove(body, moveName),
        );
    }

    private static getFrontTiles(
        origin: GridPosition,
        direction: Direction8,
        maxDist: number,
        piercing: boolean,
        isWalkable: (pos: GridPosition) => boolean,
        cutsCorners = false,
        /**
         * A LINE's terrain (`LINE_RANGES`, `getTargetTiles`' `isOpen`):
         * given, the walk stops at the first tile that is not open ground.
         * Left out for the front tile and the dash, which walk `isWalkable`.
         */
        lineOpen?: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        const offset = DIRECTION_OFFSETS[direction];
        if (!offset) return [];

        // The corner rule: a diagonal attack that does not cut corners is
        // stopped by a wall on either tile beside its first step (the
        // caller decides which do, `passesWallCorner`).
        if (!cutsCorners && offset.x !== 0 && offset.y !== 0) {
            const c1 = { x: origin.x + offset.x, y: origin.y };
            const c2 = { x: origin.x, y: origin.y + offset.y };
            if (!isWalkable(c1) || !isWalkable(c2)) {
                return [];
            }
        }

        const tiles: GridPosition[] = [];
        for (let i = 1; i <= maxDist; i++) {
            const pos = { x: origin.x + offset.x * i, y: origin.y + offset.y * i };
            // The front tile and the dash stop at the first tile the user
            // could not stand on (`CanAttackInDirection`, `ov29_022FFB90`):
            // the first wall, unless the user phases through walls.
            if (!isWalkable(pos)) break;
            if (lineOpen && !lineOpen(pos)) {
                // A line stops at the first wall whoever fires it, piercing
                // or not (owner 2026-12-20, #7048 (d)). Its FIRST tile keeps
                // the front tile's reach, so a Ghost in the rock still hits
                // the Ghost in the next wall tile; the line ends in that
                // wall and goes no further (`LINE_RANGES`).
                if (i === 1) tiles.push(pos);
                break;
            }
            tiles.push(pos);
        }
        return tiles;
    }

    /**
     * Get a wide arc of tiles: center + two diagonal flanks at each row.
     * rows=1 → front-1-wide (3 tiles), rows=2 → front-area (6 tiles).
     */
    private static getFrontWideTiles(
        origin: GridPosition,
        direction: Direction8,
        rows: number,
        isWalkable: (pos: GridPosition) => boolean,
        cutsCorners = false,
        /** What the corner check reads, when it is not the tile filter. */
        cornerOpen: (pos: GridPosition) => boolean = isWalkable,
    ): GridPosition[] {
        const idx = DIR_ORDER.indexOf(direction);
        if (idx < 0) return [];

        // Three directions: center + clockwise flank + counter-clockwise flank
        const dirs = [DIR_ORDER[idx], DIR_ORDER[(idx + 1) % 8], DIR_ORDER[(idx + 7) % 8]];

        const tiles: GridPosition[] = [];
        for (let dist = 1; dist <= rows; dist++) {
            for (const dir of dirs) {
                const offset = DIRECTION_OFFSETS[dir];
                const pos = { x: origin.x + offset.x * dist, y: origin.y + offset.y * dist };

                // Corner check for diagonal tiles (only at distance 1 from origin)
                if (!cutsCorners && dist === 1 && offset.x !== 0 && offset.y !== 0) {
                    const c1 = { x: origin.x + offset.x, y: origin.y };
                    const c2 = { x: origin.x, y: origin.y + offset.y };
                    if (!cornerOpen(c1) || !cornerOpen(c2)) continue;
                }

                if (isWalkable(pos)) {
                    tiles.push(pos);
                }
            }
        }
        return tiles;
    }

    private static getAroundTiles(
        origin: GridPosition,
        radius: number,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        const tiles: GridPosition[] = [];
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                if (dx === 0 && dy === 0) continue;
                const pos = { x: origin.x + dx, y: origin.y + dy };
                if (isWalkable(pos)) {
                    tiles.push(pos);
                }
            }
        }
        return tiles;
    }

    /**
     * The WALL tiles an area move reaches, whose bodies it hits although
     * the attacker could not stand there (dec7 pass, owner-approved
     * 2026-12-06: "non-wall Pokémon usually cannot hit wall-dwellers, but
     * it may depend on the move").
     *
     * It does depend on the move, in Explorers of Sky's
     * `BuildMoveTargetList` (pmdsky-debug overlay29; decompiled in
     * vinzmyko/pmd-eos-battle-visuals, `move_target_resolution.md`). Only
     * the front range asks whether the attacker could attack into the tile
     * (`CanAttackInDirection`), and straight throws stop at the first wall
     * (`itemThrowPath`). Every area range picks its bodies with no terrain
     * test at all: front-and-sides its three tiles, nearby its eight, room
     * every Pokémon inside the room's bounds (or, from a corridor, within
     * the 2-tile pocket), floor every Pokémon on it. So a Ghost in the
     * rock beside you shrugs off Tackle and Psywave but not Thunderbolt,
     * Discharge, Growl or Perish Song, which is how a grounded team gets at one.
     *
     *  - `around-N`: every wall tile within N.
     *  - `front-1-wide`, `front-area`: the arc's wall tiles, behind the
     *    same corner check the arc's open tiles have.
     *  - `room`: every wall tile touching the room the flood found (the
     *    bordering ring a room move covers; its open tiles, a corridor's
     *    mouth, are in `getRoomTiles` already). From a corridor or the rock,
     *    the wall tiles touching the walked pocket and within
     *    `HALLWAY_ROOM_REACH`, so a body deeper in the rock, behind the
     *    corridor's face, stays out like the corridor beyond it (#2433).
     *  - lines, the front tile and the user: none. A line stops at the first
     *    wall (`LINE_RANGES`), so it never reaches deeper into one.
     *
     * `areaTiles` is what `getTargetTiles` returned for the same move, so a
     * room's ring is drawn round the room the flood actually found. Tiles
     * the attacker reaches anyway (a Ghost's own walls) come back here too;
     * `findTargetsInRange` never visits them twice because the open walk
     * already stopped short of them only when they were out of `reach`.
     */
    static getInWallAreaTiles(
        origin: GridPosition,
        direction: Direction8,
        range: PMDMoveRange,
        reach: (pos: GridPosition) => boolean,
        isOpen: (pos: GridPosition) => boolean,
        cutsCorners: boolean,
        areaTiles: readonly GridPosition[],
        getRoomIndex?: (pos: GridPosition) => number,
    ): GridPosition[] {
        // Out of the attacker's own reach: what the open walk left out.
        const sealed = (pos: GridPosition) => !isOpen(pos) && !reach(pos);
        switch (range) {
            case 'around-1':
                return this.getAroundTiles(origin, MOVE_RANGE_TILES['around-1'], sealed);
            case 'around-2':
                return this.getAroundTiles(origin, MOVE_RANGE_TILES['around-2'], sealed);
            case 'front-1-wide':
                return this.getFrontWideTiles(origin, direction, MOVE_RANGE_TILES['front-1-wide'], sealed, cutsCorners, reach);
            case 'front-area':
                return this.getFrontWideTiles(origin, direction, MOVE_RANGE_TILES['front-area'], sealed, cutsCorners, reach);
            case 'room':
                return this.getRoomWallTiles(origin, sealed, areaTiles, getRoomIndex);
            default:
                return [];
        }
    }

    /** `getInWallAreaTiles`'s room ring, or its corridor pocket. */
    private static getRoomWallTiles(
        origin: GridPosition,
        sealed: (pos: GridPosition) => boolean,
        areaTiles: readonly GridPosition[],
        getRoomIndex?: (pos: GridPosition) => number,
    ): GridPosition[] {
        const HALLWAY = 0xff;
        // The same test `getRoomTiles` makes: no room index means the whole
        // flood is the room. From a hallway the ring is held to the pocket's
        // own 2 tiles.
        const originRoom = getRoomIndex?.(origin) ?? HALLWAY;
        const inHallway = !!getRoomIndex && originRoom === HALLWAY;
        const inPocket = (pos: GridPosition) =>
            !inHallway || chebyshev(pos, origin) <= RangeResolver.HALLWAY_ROOM_REACH;
        // From a room, the ring is drawn round the room's own tiles only:
        // `areaTiles` also holds the open ring (a corridor's mouth), and the
        // rock beside a mouth is two tiles out of the room, past EoS's
        // bounds.
        const core =
            getRoomIndex && !inHallway
                ? areaTiles.filter(tile => getRoomIndex(tile) === originRoom)
                : areaTiles;
        const ring: GridPosition[] = [];
        const seen = new Set<string>();
        for (const tile of [origin, ...core]) {
            for (const offset of ALL_OFFSETS) {
                const next = { x: tile.x + offset.x, y: tile.y + offset.y };
                const key = `${next.x},${next.y}`;
                if (seen.has(key)) continue;
                seen.add(key);
                if (sealed(next) && inPocket(next)) ring.push(next);
            }
        }
        return ring;
    }

    /**
     * Reach of a room-wide move used in a hallway. Explorers of Sky
     * (`IsPositionActuallyInSight`, pmdsky-debug): from a hallway, a body is
     * in sight when it is within the floor's visibility range of the user,
     * 2 tiles on every floor this game has, whatever it stands on. So the
     * pocket takes in the room tiles at a corridor's mouth too, not only
     * the corridor. What it does not take is a body behind a wall (doc 83
     * §5.2): the pocket is walked, 8-way, over ground the user could stand
     * on, so a parallel corridor two tiles away through the rock is out.
     */
    private static readonly HALLWAY_ROOM_REACH = 2;

    /**
     * The open tiles a room-range move covers. Explorers of Sky picks a room
     * move's bodies with `IsValidTargetEntity` → `IsPositionActuallyInSight`
     * (pmdsky-debug overlay29; decompiled in pret/pmd-sky
     * `src/dungeon_range.c`):
     *
     *  - from a room, every body inside the room's rectangle grown by one
     *    tile on every side (`[min - 1, max]` over the room's exclusive max
     *    corner). So a foe in a corridor's mouth, beside the room, is hit;
     *  - from a corridor, every body within the floor's visibility range of
     *    the user (`HALLWAY_ROOM_REACH`), so a foe just inside the room is hit.
     *
     * Either way, a body right beside the user is never out of a room move.
     * Here the room is the flood of the user's room index, so the ring is
     * the open tiles touching it; its wall tiles are `getRoomWallTiles`'s.
     */
    private static getRoomTiles(
        origin: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
        getRoomIndex?: (pos: GridPosition) => number,
    ): GridPosition[] {
        const HALLWAY = 0xff;
        const originRoom = getRoomIndex?.(origin) ?? HALLWAY;
        const inHallway = originRoom === HALLWAY && !!getRoomIndex;
        const cap = getRoomIndex ? Infinity : UNINDEXED_FLOOD_CAP;

        const tiles: GridPosition[] = [];
        // The room's 1-tile ring, the open part of it: a corridor's mouth.
        const border: GridPosition[] = [];
        const visited = new Set<string>();
        const queue: { pos: GridPosition; depth: number }[] = [{ pos: origin, depth: 0 }];
        visited.add(`${origin.x},${origin.y}`);

        while (queue.length > 0 && tiles.length < cap) {
            const { pos: current, depth } = queue.shift()!;

            // Include all walkable tiles except origin
            if (current.x !== origin.x || current.y !== origin.y) {
                tiles.push(current);
            }

            // In a hallway the "room" is the user's immediate pocket: 2
            // tiles, not the whole corridor.
            if (inHallway && depth >= RangeResolver.HALLWAY_ROOM_REACH) continue;

            for (const offset of ALL_OFFSETS) {
                const next = { x: current.x + offset.x, y: current.y + offset.y };
                const key = `${next.x},${next.y}`;
                if (visited.has(key)) continue;
                visited.add(key);
                if (!isWalkable(next)) continue;

                // In a room: the tiles with the same room index, and the
                // open tiles touching them, which go no further. That is
                // EoS's room range from a room (`IsPositionActuallyInSight`):
                // the room's rectangle grown by one tile on every side, so
                // a body standing in a corridor's mouth, right beside the
                // room, is hit, and one a step further down the corridor is
                // not. In a hallway the depth bound above is the whole
                // rule, and a room tile inside it is in reach (EoS: within
                // 2 tiles, whatever the tile).
                if (getRoomIndex && !inHallway && getRoomIndex(next) !== originRoom) {
                    border.push(next);
                    continue;
                }

                queue.push({ pos: next, depth: depth + 1 });
            }
        }

        return border.length > 0 ? [...tiles, ...border] : tiles;
    }

    /**
     * Check if an entity matches the move's target type relative to the attacker.
     *
     * Sides are relative to the USER, as in Explorers of Sky's
     * `BuildMoveTargetList` (pmdsky-debug `enum move_target`; the target
     * filter decompiled in vinzmyko/pmd-eos-battle-visuals,
     * `move_target_resolution.md`): `TARGET_ENEMIES` keeps a body
     * `GetTreatmentBetweenMonsters` treats as an enemy, and
     * `TARGET_ALL_EXCEPT_USER` keeps every body but the user. So a wild
     * Pokémon's Discharge or Blizzard ("Enemies in the room") skips the other
     * wild Pokémon, and its Earthquake, Magnitude, Explosion or Self-Destruct
     * ("Enemies and allies in the room", "All Pokémon within a 2-tile range")
     * hits them as it hits the team (checked 2026-12-09, Discord player
     * report; `range-resolver.spec.ts` pins both).
     */
    private static matchesTarget(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveTarget: PMDMoveTarget,
        confused = false,
    ): boolean {
        if (moveTarget === 'self') return false; // self-target doesn't hit others
        if (moveTarget === 'all') return true;

        const attackerIsHostile = isEnemy(attacker);
        const targetIsHostile = isEnemy(target);

        if (moveTarget === 'enemy') {
            // A confused swing doesn't check whose side it lands on — that's
            // the whole point of the status. Support moves (ally/party) keep
            // their side filter: confusion misaims them, it doesn't invert
            // who they're for.
            if (confused) return true;
            // "enemy" means the target is on the opposing side
            return attackerIsHostile !== targetIsHostile;
        }

        // ally / party / allies-only all match the same side here; the
        // user's own inclusion (party) is handled by the caller since the
        // tile loop never visits the attacker
        if (moveTarget === 'ally' || moveTarget === 'party' || moveTarget === 'allies-only') {
            return attackerIsHostile === targetIsHostile;
        }

        return false;
    }
}
