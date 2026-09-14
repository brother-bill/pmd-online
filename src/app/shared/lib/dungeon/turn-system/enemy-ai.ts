import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import { getPMDMove, calcPMDTypeEffectiveness, pmdGenerations } from '../../pokemon-data';
import { BALANCE, isMoveBpAllowedForEnemy } from '../../../config/balance.config';
import { chance, gameplayRng, randInt } from '../rng';
import { chebyshev, DIRECTION_OFFSETS, isAdjacent } from '../grid-util';
import { areHostile, isEnemy } from './entity-queries';
import type { DungeonEntity, EntityAction, GridPosition, TurnEngineContext } from './entity-types';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { RangeResolver } from './range-resolver';
import {
    iqEfficiencyExpert,
    iqExpGoGetter,
    iqWeakTypePicker,
    iqErraticPlayer,
    iqTrapAvoider,
    iqLavaEvader,
    iqHouseAvoider,
    iqDedicatedTraveler,
} from './iq-skills';
import { WEATHER_SETTING_MOVES } from './move-support';
import { allyTacticRules, type AllyTacticRules } from './ally-tactics';

/**
 * PMD-faithful enemy AI.
 *
 * Behavior modeled after Pokemon Mystery Dungeon: Red/Blue Rescue Team:
 * - Room/corridor awareness affects sight range and wander patterns
 * - Enemies remember the player's last known position for up to 4 turns
 * - Diagonal-first movement when pursuing a target
 * - Corridor wandering follows the corridor instead of random movement
 * - Action priority: ranged attack → melee attack → pursue → track memory → wander
 */


const ALL_DIRS: Direction8[] = [
    'down',
    'down-right',
    'right',
    'up-right',
    'up',
    'up-left',
    'left',
    'down-left',
];

function directionFromOffset(dx: number, dy: number): Direction8 {
    if (dy < 0) {
        if (dx < 0) return 'up-left';
        if (dx > 0) return 'up-right';
        return 'up';
    }
    if (dy > 0) {
        if (dx < 0) return 'down-left';
        if (dx > 0) return 'down-right';
        return 'down';
    }
    if (dx < 0) return 'left';
    if (dx > 0) return 'right';
    return 'down';
}

function getAdjacentPositions(pos: GridPosition): { pos: GridPosition; dir: Direction8 }[] {
    const result: { pos: GridPosition; dir: Direction8 }[] = [];
    for (const [dir, offset] of Object.entries(DIRECTION_OFFSETS)) {
        result.push({
            pos: { x: pos.x + offset.x, y: pos.y + offset.y },
            dir: dir as Direction8,
        });
    }
    return result;
}

export class EnemyAI {
    /**
     * Main decision entry point. Called once per enemy OR ally per turn —
     * targeting is side-relative (doc 03 §3: recruited allies reuse this AI
     * retargeted at hostile entities).
     *
     * Priority order (matching PMD):
     * 1. If a hostile is visible → try ranged attack → try melee → pursue
     * 2. If a hostile was recently seen (memory) → move toward last position
     * 3. Allies: follow the leader; enemies: wander (corridor-aware)
     */
    static decide(
        entity: DungeonEntity,
        context: TurnEngineContext,
        movementOnly = false,
    ): EntityAction {
        // Per-entity terrain rules (water/lava/ghost-walls) when available —
        // a Magikarp paths through pools, a Geodude paths around them.
        const isWalkable = (pos: GridPosition) =>
            context.isWalkableFor?.(entity, pos) ?? context.isWalkable(pos);
        // Movement-only overlay: the Trap Avoider / Lava Evader IQ skills steer
        // an ally's PATHING around hazards without blinding its sight/room
        // checks (those keep the plain isWalkable, so it still sees past a trap).
        const avoid = this.buildHazardAvoider(entity, context);
        const moveWalkable = avoid
            ? (pos: GridPosition) => isWalkable(pos) && !avoid(pos)
            : isWalkable;
        const inRoom = this.isInRoom(entity.position, isWalkable);
        const sightRange = inRoom ? BALANCE.roomSight : BALANCE.corridorSight;

        // Standing orders (doc 30 §1.5). Enemies carry none, so `orders` is
        // null for them and every gate below reads exactly as it did before
        // tactics existed — this is an overlay on the table, not a fork.
        const orders: AllyTacticRules | null = entity.isAlly
            ? allyTacticRules(context.getAllyTactic?.(entity.id))
            : null;
        const leader = entity.isAlly ? context.getEntitiesById?.('player') : undefined;

        // "Group safety": rejoining the leader outranks everything, foes
        // included — decided before we even look for a target.
        if (
            orders?.regroup &&
            orders.roam &&
            leader &&
            !this.isEffectivelyAdjacent(entity.position, leader.position, isWalkable)
        ) {
            return this.pursueTarget(entity, leader.position, context, moveWalkable);
        }

        // Try to detect the nearest hostile target
        let player = this.findTarget(entity, context, isWalkable, sightRange);

        // A target phased INTO a wall (Ghost traversal) is unattackable —
        // EoS rule: nothing hits into walls. Treat it as not seen at all,
        // or the AI parks beside the wall swinging at it forever.
        if (player && !context.isWalkable(player.position)) {
            player = undefined;
        }

        // Wary Fighter IQ: a fresh miss makes the holder back off a square this
        // turn (once) instead of pressing the attack. Flag is set in combat.
        if (entity.stats.waryRetreat) {
            entity.stats.waryRetreat = false;
            if (player && !movementOnly && orders?.roam !== false) {
                const away = this.retreatStep(entity, player.position, context, moveWalkable);
                if (away) return away;
            }
        }

        // "Avoid trouble": the foe is seen and deliberately ignored. Memory
        // still updates (the ally knows it is there) — it simply never buys
        // a turn with it.
        if (player && orders && !orders.engage) {
            this.updateMemory(entity, player.position, true);
            return this.holdStation(entity, context, moveWalkable, isWalkable, orders, leader);
        }

        if (player) {
            // Update memory — we can see the player right now
            this.updateMemory(entity, player.position, true);

            const dist = chebyshev(entity.position, player.position);

            // "Get away from here": break off from every visible foe — but a
            // CORNERED ally (no retreat step available) falls through and
            // fights normally.
            if (orders?.flee && orders.roam && !movementOnly) {
                const away = this.retreatStep(entity, player.position, context, moveWalkable);
                if (away) return away;
            }

            if (!movementOnly) {
                // "Avoid the front": fire from where it stands, and refuse to
                // share a tile edge with anything. Tried BEFORE the ranged
                // attack so backing off wins over a point-blank shot.
                if (orders?.keepBack && dist <= 1 && orders.roam) {
                    const away = this.retreatStep(entity, player.position, context, moveWalkable);
                    if (away) return away;
                }

                // Dedicated Traveler [Ally] closes the gap rather than sniping —
                // it "moves before attacking" when not already adjacent. Orders
                // that forbid closing the gap outrank the IQ skill.
                if (
                    entity.isAlly &&
                    dist > 1 &&
                    iqDedicatedTraveler(entity) &&
                    orders?.pursue !== false
                ) {
                    return this.pursueTarget(entity, player.position, context, moveWalkable);
                }
                // 1. Try ranged attack
                const rangedAttack = this.tryRangedAttack(entity, player, context);
                if (rangedAttack) {
                    // Boss variety (doc 03 §1): a legendary that can snipe from
                    // here but ALSO carries moves it can't use yet (melee /
                    // shorter range) sometimes closes the gap instead of
                    // spamming the same long-range attack. When every move
                    // already reaches, there's nothing to gain — it just fires.
                    if (
                        entity.isBoss &&
                        dist > 1 &&
                        this.hasUnreachableMove(entity, player, context) &&
                        chance(BALANCE.bossApproachChance)
                    ) {
                        return this.pursueTarget(entity, player.position, context, moveWalkable);
                    }
                    return rangedAttack;
                }

                // 2. Try melee attack (adjacent)
                if (dist === 1) {
                    const dx = player.position.x - entity.position.x;
                    const dy = player.position.y - entity.position.y;
                    const bestMove = this.pickBestMove(
                        entity,
                        [player],
                        context,
                        directionFromOffset(dx, dy),
                    );

                    // PMD corner-cutting rule: diagonal melee attacks can't hit through wall corners
                    if (dx !== 0 && dy !== 0) {
                        let moveCutsCorners = false;
                        try {
                            moveCutsCorners = getPMDMove(bestMove).cutsCorners;
                        } catch {
                            /* default false */
                        }

                        if (!moveCutsCorners) {
                            const c1 = { x: entity.position.x + dx, y: entity.position.y };
                            const c2 = { x: entity.position.x, y: entity.position.y + dy };
                            if (!isWalkable(c1) || !isWalkable(c2)) {
                                // Can't melee through corner — pursue instead
                                // (orders that forbid closing the gap hold it
                                // in place rather than walking it round).
                                if (orders && !orders.pursue) {
                                    return this.holdStation(
                                        entity,
                                        context,
                                        moveWalkable,
                                        isWalkable,
                                        orders,
                                        leader,
                                    );
                                }
                                return this.pursueTarget(
                                    entity,
                                    player.position,
                                    context,
                                    isWalkable,
                                );
                            }
                        }
                    }

                    return {
                        type: 'attack',
                        direction: directionFromOffset(dx, dy),
                        moveName: bestMove,
                    };
                }
            }

            // 3. Pursue — move toward player with diagonal preference.
            // Orders decide whether the gap may be closed at all, and how far
            // from the leader the chase is allowed to wander.
            if (orders && !this.mayChase(entity, player.position, orders, leader)) {
                return this.holdStation(
                    entity,
                    context,
                    moveWalkable,
                    isWalkable,
                    orders,
                    leader,
                );
            }
            return this.pursueTarget(entity, player.position, context, moveWalkable);
        }

        // Player not visible — check memory
        this.updateMemory(entity, undefined, false);
        const mem = this.getMemoryTarget(entity);

        if (mem && (!orders || this.mayChase(entity, mem, orders, leader))) {
            // Move toward last known position
            const atTarget = entity.position.x === mem.x && entity.position.y === mem.y;
            if (atTarget) {
                // Reached last known position but player not here — clear memory
                this.clearMemory(entity);
            } else {
                return this.pursueTarget(entity, mem, context, moveWalkable);
            }
        }

        // Allies with nothing to fight stay with the leader (PMD follow)
        if (entity.isAlly) {
            return this.holdStation(
                entity,
                context,
                moveWalkable,
                isWalkable,
                orders ?? allyTacticRules(undefined),
                leader,
            );
        }

        // No target — wander (corridor-aware)
        return this.wander(entity, context, moveWalkable);
    }

    /**
     * May this ally spend the turn closing on `target`?
     *
     * Two gates, in the order the orders table declares them: `pursue` is the
     * outright ban ("Avoid the front", "Wait there", "Group safety" — those
     * fight what comes to them), and `leash` bounds a permitted chase to
     * `BALANCE.allyLeashRange` of the leader so "Let's go together" stays
     * *together* instead of drifting off down a corridor after a Zubat.
     * Leaderless (an escort, or a leader the context can't resolve) means no
     * leash to measure — the chase is allowed.
     */
    private static mayChase(
        entity: DungeonEntity,
        target: GridPosition,
        orders: AllyTacticRules,
        leader: DungeonEntity | undefined,
    ): boolean {
        if (!orders.roam || !orders.pursue) return false;
        if (!orders.leash || !leader) return true;
        // Measured from the TARGET, not from the next step: a chase that ends
        // outside the leash is refused up front rather than one tile at a
        // time, which is what stops the ally oscillating at the boundary.
        return chebyshev(target, leader.position) <= BALANCE.allyLeashRange;
    }

    /**
     * What an ally does with a turn it refuses to spend fighting: close on
     * the leader if it has drifted, otherwise stand. "Wait there" does not
     * even do that — it holds the tile it was left on, which is the whole
     * point of the order.
     */
    private static holdStation(
        entity: DungeonEntity,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        isWalkable: (pos: GridPosition) => boolean,
        orders: AllyTacticRules,
        leader: DungeonEntity | undefined,
    ): EntityAction {
        if (!orders.roam) return { type: 'wait' };
        if (leader && !this.isEffectivelyAdjacent(entity.position, leader.position, isWalkable)) {
            return this.pursueTarget(entity, leader.position, context, moveWalkable);
        }
        return { type: 'wait' };
    }

    /**
     * Adjacency that respects the corner-cutting rule: a diagonal neighbor
     * only counts when the step between the tiles is actually traversable
     * (both shared cardinals walkable). Without this, a follower that ends
     * up diagonally across a corridor corner "waits" while visually a full
     * tile behind, leaving a gap until the leader moves again.
     */
    private static isEffectivelyAdjacent(
        a: GridPosition,
        b: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
    ): boolean {
        if (chebyshev(a, b) > 1) return false;
        if (a.x === b.x || a.y === b.y) return true;
        return isWalkable({ x: a.x, y: b.y }) && isWalkable({ x: b.x, y: a.y });
    }

    // ─── Room/Corridor Detection ───

    /**
     * Determine if a position is in a "room" by counting adjacent walkable tiles.
     * Rooms have open space (4+ walkable neighbors), corridors have 2-3.
     */
    private static isInRoom(pos: GridPosition, isWalkable: (p: GridPosition) => boolean): boolean {
        let count = 0;
        for (const dir of ALL_DIRS) {
            const offset = DIRECTION_OFFSETS[dir];
            if (isWalkable({ x: pos.x + offset.x, y: pos.y + offset.y })) {
                count++;
            }
        }
        return count >= BALANCE.roomNeighborThreshold;
    }

    // ─── Target Memory ───

    private static updateMemory(
        entity: DungeonEntity,
        playerPos: GridPosition | undefined,
        canSee: boolean,
    ): void {
        const e = entity as any;
        if (canSee && playerPos) {
            e.lastKnownPlayerPos = { ...playerPos };
            e.turnsSinceLastSeen = 0;
        } else {
            e.turnsSinceLastSeen = (e.turnsSinceLastSeen ?? 0) + 1;
            if (e.turnsSinceLastSeen > BALANCE.aiMemoryTurns) {
                e.lastKnownPlayerPos = undefined;
            }
        }
    }

    private static getMemoryTarget(entity: DungeonEntity): GridPosition | undefined {
        return (entity as any).lastKnownPlayerPos;
    }

    private static clearMemory(entity: DungeonEntity): void {
        (entity as any).lastKnownPlayerPos = undefined;
        (entity as any).turnsSinceLastSeen = BALANCE.aiMemoryTurns + 1;
    }

    /**
     * Build a hazard-avoidance predicate for the ally-pathing IQ skills, or null
     * when the entity has none (enemies always → null, so their pathing and the
     * combat goldens are untouched). Returns true for tiles the ally should route
     * around. Only overlays MOVEMENT — sight/room checks keep the plain walkable
     * so the ally still perceives the floor past a hazard.
     */
    private static buildHazardAvoider(
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): ((pos: GridPosition) => boolean) | null {
        const avoidTraps = iqTrapAvoider(entity) && !!context.hasTrapAt;
        const avoidLava = iqLavaEvader(entity) && !!context.isLavaAt;
        const avoidHouse = iqHouseAvoider(entity) && !!context.isArmedMonsterHouseAt;
        if (!avoidTraps && !avoidLava && !avoidHouse) return null;
        return (pos: GridPosition) =>
            (avoidTraps && context.hasTrapAt!(pos)) ||
            (avoidLava && context.isLavaAt!(pos)) ||
            (avoidHouse && context.isArmedMonsterHouseAt!(pos));
    }

    // ─── Detection ───

    /**
     * Find the nearest hostile entity within sight range with LOS check.
     */
    private static findTarget(
        entity: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        sightRange: number,
    ): DungeonEntity | undefined {
        // Ally-AI IQ target priority: Efficiency Expert picks the lowest-HP foe,
        // Exp. Go-Getter the highest-level (most EXP) foe; otherwise nearest.
        // Enemies carry no IQ, so both are false and the fast nearest-path runs.
        const preferLowHp = iqEfficiencyExpert(entity);
        const preferHighExp = iqExpGoGetter(entity);
        const priority = preferLowHp || preferHighExp;

        let best: DungeonEntity | undefined;
        let bestDist = Infinity;
        let bestScore = -Infinity;
        for (let dx = -sightRange; dx <= sightRange; dx++) {
            for (let dy = -sightRange; dy <= sightRange; dy++) {
                const dist = Math.max(Math.abs(dx), Math.abs(dy));
                if (dist > sightRange) continue;
                if (!priority && dist >= bestDist) continue; // nearest fast-path prune
                const pos = { x: entity.position.x + dx, y: entity.position.y + dy };
                const target = context.getEntityAt(pos);
                if (
                    !target ||
                    target.stats.hp <= 0 ||
                    !areHostile(entity, target) ||
                    !DungeonPathfinder.hasLineOfSight(entity.position, target.position, isWalkable)
                ) {
                    continue;
                }
                if (priority) {
                    // Lower HP / higher level scores higher; ties break on nearer.
                    const score = preferLowHp ? -target.stats.hp : target.stats.level;
                    if (score > bestScore || (score === bestScore && dist < bestDist)) {
                        best = target;
                        bestScore = score;
                        bestDist = dist;
                    }
                } else {
                    best = target;
                    bestDist = dist;
                }
            }
        }
        return best;
    }

    // ─── Attacking ───

    /**
     * Try to use a ranged move that can hit the player from current position.
     */
    /**
     * Would this move, fired in `faceDir`, catch anyone on the user's OWN
     * side? Only `target: 'all'` damaging moves can — Surf, Muddy Water,
     * Boomburst, Explosion and friends hit every non-user in range, which is
     * canon (doc 07 §3.5) and exactly how a partner used to delete its own
     * leader. `enemy`-target moves filter their own side out already, and
     * support moves are *meant* for allies, so both answer false.
     *
     * Restores the entity's facing before returning — the caller is only
     * probing, it hasn't committed to the attack yet.
     */
    private static wouldHitOwnSide(
        entity: DungeonEntity,
        moveName: string,
        faceDir: Direction8,
        context: TurnEngineContext,
    ): boolean {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return false;
        }
        if (move.target !== 'all' || move.category === 'Status') return false;

        const entityIsHostile = isEnemy(entity);
        const origDir = entity.direction;
        entity.direction = faceDir;
        const hitsOwnSide = RangeResolver.findTargetsInRange(entity, moveName, context).some(
            t => t.stats.hp > 0 && isEnemy(t) === entityIsHostile,
        );
        entity.direction = origDir;
        return hitsOwnSide;
    }

    private static tryRangedAttack(
        entity: DungeonEntity,
        player: DungeonEntity,
        context: TurnEngineContext,
    ): EntityAction | null {
        if (isAdjacent(entity.position, player.position)) return null;

        const dx = player.position.x - entity.position.x;
        const dy = player.position.y - entity.position.y;
        const faceDir = directionFromOffset(dx, dy);

        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;

            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }

            if (move.range === 'front-1' || move.range === 'self') continue;
            if (move.category === 'Status') continue;
            // BP cap by dungeon level (balance.config.ts): capped-out moves are
            // treated as unknown so early dungeons feel like early dungeons.
            // Player-side allies are exempt — the cap tunes enemies only.
            if (
                !entity.isAlly &&
                !isMoveBpAllowedForEnemy(
                    move.basePower || 0,
                    context.getDungeonLevel?.() ?? 1,
                    entity.isBoss,
                )
            ) {
                continue;
            }

            // No friendly fire from the AI: a room-wide move that would also
            // wash over its own side is simply not an option this turn.
            if (this.wouldHitOwnSide(entity, moveName, faceDir, context)) continue;

            const origDir = entity.direction;
            entity.direction = faceDir;
            const targets = RangeResolver.findTargetsInRange(entity, moveName, context);
            entity.direction = origDir;

            if (targets.some(t => t.id === player.id)) {
                return {
                    type: 'attack',
                    direction: faceDir,
                    moveName,
                };
            }
        }

        return null;
    }

    /**
     * Does the entity carry a usable damaging move that CANNOT hit the
     * player from its current tile (would need it to close the gap)? Drives
     * the boss approach-vs-snipe choice: true → "not all my moves reach, so
     * approaching could bring another one online." A move counts only if
     * it's off cooldown/PP and within the enemy BP cap — the same filters
     * the attack paths use, so a capped-out nuke doesn't fake a reason to
     * approach.
     */
    private static hasUnreachableMove(
        entity: DungeonEntity,
        player: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        const dx = player.position.x - entity.position.x;
        const dy = player.position.y - entity.position.y;
        const faceDir = directionFromOffset(dx, dy);
        const dungeonLevel = context.getDungeonLevel?.() ?? 1;

        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (move.category === 'Status' || move.range === 'self') continue;
            if (
                !entity.isAlly &&
                !isMoveBpAllowedForEnemy(move.basePower || 0, dungeonLevel, entity.isBoss)
            ) {
                continue;
            }

            const origDir = entity.direction;
            entity.direction = faceDir;
            const hits = RangeResolver.findTargetsInRange(entity, moveName, context).some(
                t => t.id === player.id,
            );
            entity.direction = origDir;
            if (!hits) return true; // a real move that closing the gap would unlock
        }
        return false;
    }

    /**
     * Score moves and pick one against targets. Damaging moves score by base
     * power × type effectiveness; status moves score 0.5 × the best damaging
     * score when the target carries no status yet (doc 07 §3 launch
     * heuristic). Selection is score-weighted random, PMD-style, so status
     * moves actually get used instead of losing every argmax.
     */
    private static pickBestMove(
        entity: DungeonEntity,
        targets: DungeonEntity[],
        context?: TurnEngineContext,
        /** Direction the attack would be thrown in — enables the
         *  friendly-fire filter (needs a facing to resolve target tiles). */
        faceDir?: Direction8,
    ): string {
        if (!entity.moves || entity.moves.length === 0) return 'Tackle';

        const gen = pmdGenerations.get(9);
        const dungeonLevel = context?.getDungeonLevel?.() ?? 1;
        const candidates: { name: string; score: number }[] = [];
        const statusMoves: string[] = [];

        for (const moveName of entity.moves) {
            if (context?.canEntityUseMove?.(entity.id, moveName) === false) continue;

            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }

            if (move.category === 'Status') {
                // A weather-setter is wasted while its weather is already up
                const setsWeather = WEATHER_SETTING_MOVES[moveName];
                if (setsWeather && context?.getWeather?.() === setsWeather) continue;
                // Scored after damaging moves — needs the best damage score
                if (move.range !== 'self') statusMoves.push(moveName);
                continue;
            }
            if (
                !entity.isAlly &&
                !isMoveBpAllowedForEnemy(move.basePower || 0, dungeonLevel, entity.isBoss)
            ) {
                continue;
            }
            // Same rule as the ranged path: never volunteer a move that
            // would splash the user's own side (Surf next to your leader).
            if (faceDir && context && this.wouldHitOwnSide(entity, moveName, faceDir, context)) {
                continue;
            }

            let score = move.basePower || 40;

            // Weak-Type Picker leans much harder on type advantage; Erratic
            // Player sharpens the underlying match-up. Both are IQ-gated, so a
            // no-IQ enemy uses the baseline ×1.5 / ×0.5 weighting.
            const weakTypePicker = iqWeakTypePicker(entity);
            const seMult = weakTypePicker ? 2.5 : 1.5;
            const nveMult = weakTypePicker ? 0.25 : 0.5;
            const erratic = iqErraticPlayer(entity);
            for (const target of targets) {
                if (target.stats.types.length > 0) {
                    const effectiveness = calcPMDTypeEffectiveness(
                        move.type,
                        target.stats.types,
                        gen,
                        erratic,
                    );
                    if (effectiveness > 1) {
                        score *= seMult;
                    } else if (effectiveness < 1 && effectiveness > 0) {
                        score *= nveMult;
                    }
                }
            }

            candidates.push({ name: moveName, score });
        }

        const bestDamageScore = candidates.reduce((max, c) => Math.max(max, c.score), 0);

        // Status moves are only worth using on un-statused targets
        const anyTargetUnstatused = targets.some(t => (t.statuses?.length ?? 0) === 0);
        if (bestDamageScore > 0 && anyTargetUnstatused) {
            for (const name of statusMoves) {
                candidates.push({ name, score: bestDamageScore * 0.5 });
            }
        }

        // Fall back to the basic attack when every known move is capped out
        if (candidates.length === 0) return 'Tackle';

        // Score-weighted random pick
        const total = candidates.reduce((sum, c) => sum + c.score, 0);
        let roll = gameplayRng() * total;
        for (const candidate of candidates) {
            roll -= candidate.score;
            if (roll <= 0) return candidate.name;
        }
        return candidates[candidates.length - 1].name;
    }

    // ─── Movement ───

    /**
     * Move toward a target using A* pathfinding.
     * PMD preference: diagonal movement before orthogonal when pursuing.
     */
    /**
     * Step one square directly away from `threat` (Wary Fighter). Tries the
     * straight-back tile first, then its two diagonal neighbours; returns null
     * (→ caller falls through to normal behaviour) if the holder is cornered.
     */
    private static retreatStep(
        entity: DungeonEntity,
        threat: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        const bx = Math.sign(entity.position.x - threat.x);
        const by = Math.sign(entity.position.y - threat.y);
        if (bx === 0 && by === 0) return null;
        const candidates: GridPosition[] = [
            { x: entity.position.x + bx, y: entity.position.y + by },
            { x: entity.position.x + bx, y: entity.position.y },
            { x: entity.position.x, y: entity.position.y + by },
        ];
        for (const pos of candidates) {
            if (
                (pos.x !== entity.position.x || pos.y !== entity.position.y) &&
                isWalkable(pos) &&
                context.canMoveTo(entity, pos)
            ) {
                return {
                    type: 'move',
                    direction: directionFromOffset(pos.x - entity.position.x, pos.y - entity.position.y),
                    targetPosition: pos,
                };
            }
        }
        return null;
    }

    private static pursueTarget(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction {
        // First try direct diagonal-first approach (PMD preference)
        const directStep = this.diagonalFirstStep(entity, target, context, isWalkable);
        if (directStep) {
            const dx = directStep.x - entity.position.x;
            const dy = directStep.y - entity.position.y;
            return {
                type: 'move',
                direction: directionFromOffset(dx, dy),
                targetPosition: directStep,
            };
        }

        // Fall back to A* pathfinding
        const pathWalkable = (pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = context.getEntityAt(pos);
            if (occupant && occupant.id !== entity.id) {
                if (pos.x === target.x && pos.y === target.y) return true;
                return false;
            }
            return true;
        };

        const nextStep = DungeonPathfinder.getNextStep(entity.position, target, pathWalkable);
        if (nextStep && context.canMoveTo(entity, nextStep)) {
            const dx = nextStep.x - entity.position.x;
            const dy = nextStep.y - entity.position.y;
            return {
                type: 'move',
                direction: directionFromOffset(dx, dy),
                targetPosition: nextStep,
            };
        }

        // Can see target but can't move toward it — wait (PMD behavior)
        return { type: 'wait' };
    }

    /**
     * PMD diagonal-first step: try diagonal toward target first, then cardinal.
     * Only returns a step if it moves closer to the target.
     */
    private static diagonalFirstStep(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        const from = entity.position;
        const dx = Math.sign(target.x - from.x);
        const dy = Math.sign(target.y - from.y);

        // Build preference list: diagonal first, then the two cardinals
        const candidates: GridPosition[] = [];

        // Diagonal step (if both dx and dy are non-zero)
        if (dx !== 0 && dy !== 0) {
            const diag = { x: from.x + dx, y: from.y + dy };
            // PMD corner-cutting rule: both adjacent cardinals must be walkable
            const c1 = { x: from.x + dx, y: from.y };
            const c2 = { x: from.x, y: from.y + dy };
            if (isWalkable(c1) && isWalkable(c2)) {
                candidates.push(diag);
            }
            // Then try the two cardinals
            candidates.push(c1, c2);
        } else if (dx !== 0) {
            candidates.push({ x: from.x + dx, y: from.y });
            // Also try diagonals that move in the right x direction
            candidates.push({ x: from.x + dx, y: from.y - 1 }, { x: from.x + dx, y: from.y + 1 });
        } else if (dy !== 0) {
            candidates.push({ x: from.x, y: from.y + dy });
            candidates.push({ x: from.x - 1, y: from.y + dy }, { x: from.x + 1, y: from.y + dy });
        }

        const currentDist = chebyshev(from, target);

        for (const pos of candidates) {
            // The real entity, not a probe stub: canMoveTo reads stats for
            // terrain rules (a stats-less stub crashed the whole turn loop).
            // isWalkable adds the caller's movement overlay (IQ hazard-avoidance)
            // — a no-op for normal pathing since canMoveTo already implies it.
            if (!context.canMoveTo(entity, pos) || !isWalkable(pos)) continue;
            // Only accept if it moves closer
            if (chebyshev(pos, target) < currentDist) {
                return pos;
            }
        }

        return null;
    }

    // ─── Wandering ───

    /**
     * PMD-faithful wandering:
     * - In rooms: pick a random walkable exit direction
     * - In corridors: follow the corridor (continue current direction, or pick
     *   the non-backtrack walkable direction)
     */
    private static wander(
        entity: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction {
        const inRoom = this.isInRoom(entity.position, isWalkable);

        if (!inRoom) {
            // Corridor wandering: prefer continuing current direction
            return this.corridorWander(entity, context);
        }

        // Room wandering: pick a random walkable adjacent tile
        return this.randomWander(entity, context);
    }

    /**
     * Corridor wander: try to follow the corridor by continuing in the
     * current facing direction. If blocked, try other non-backtrack directions.
     */
    private static corridorWander(entity: DungeonEntity, context: TurnEngineContext): EntityAction {
        const currentOffset = DIRECTION_OFFSETS[entity.direction];
        const backDir = directionFromOffset(-currentOffset.x, -currentOffset.y);

        // Try current direction first
        const forwardPos = {
            x: entity.position.x + currentOffset.x,
            y: entity.position.y + currentOffset.y,
        };
        if (context.canMoveTo(entity, forwardPos)) {
            return {
                type: 'move',
                direction: entity.direction,
                targetPosition: forwardPos,
            };
        }

        // Try other directions (excluding backtrack), preferring cardinal
        const candidates = getAdjacentPositions(entity.position).filter(
            a => a.dir !== backDir && a.dir !== entity.direction,
        );

        // Shuffle for variety
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = randInt(i + 1);
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }

        for (const { pos, dir } of candidates) {
            if (context.canMoveTo(entity, pos)) {
                return { type: 'move', direction: dir, targetPosition: pos };
            }
        }

        // Dead end — backtrack
        const backPos = {
            x: entity.position.x - currentOffset.x,
            y: entity.position.y - currentOffset.y,
        };
        if (context.canMoveTo(entity, backPos)) {
            return { type: 'move', direction: backDir, targetPosition: backPos };
        }

        return { type: 'wait' };
    }

    /**
     * Room wander: pick a random walkable adjacent tile.
     */
    private static randomWander(entity: DungeonEntity, context: TurnEngineContext): EntityAction {
        const adjacent = getAdjacentPositions(entity.position);
        for (let i = adjacent.length - 1; i > 0; i--) {
            const j = randInt(i + 1);
            [adjacent[i], adjacent[j]] = [adjacent[j], adjacent[i]];
        }

        for (const { pos, dir } of adjacent) {
            if (context.canMoveTo(entity, pos)) {
                return { type: 'move', direction: dir, targetPosition: pos };
            }
        }

        return { type: 'wait' };
    }

    // ─── Helpers ───

}
