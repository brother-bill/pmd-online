import { BALANCE } from '../../../../shared/config/balance.config';
import { isThrowOnlyItem } from '../../../../shared/config/item-registry';
import type { ItemDef } from '../../../../shared/config/item-registry';
import type { Direction8 } from '../../../../shared/types/grid';
import { chebyshev, DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { exclusiveItemOfKind } from '../exclusive/exclusive-mechanics';
import { isCalmShopkeeper } from './entity-queries';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { iqGapProber } from './iq-skills';
import type { GridPosition } from '../../../../shared/types/grid';

type ThrowContext = Pick<TurnEngineContext, 'isWalkable' | 'getEntityAt' | 'getAllEnemies'>;

/** What a thrower's own gifts change about a flight (`throwerFlight`). Absent is no gift. */
export interface ThrowerFlight {
    /** Gap Prober IQ: whatever is thrown flies past teammates. */
    readonly gapProber?: boolean;
    /** `allyPassThrough` (doc 88 §8 EX-6f): so does anything that is no help to them. */
    readonly sparesTeam?: boolean;
    /** Long Toss (`longToss`, EX-6f): a straight throw flies until something stops it. */
    readonly longToss?: boolean;
}

/** `thrower`'s flight, off its IQ skills and its bag's grant: the same on its own screen and the floor host's. */
export function throwerFlight(thrower: DungeonEntity): ThrowerFlight {
    return {
        gapProber: iqGapProber(thrower),
        sparesTeam: exclusiveItemOfKind(thrower.stats, 'allyPassThrough') !== undefined,
        longToss: exclusiveItemOfKind(thrower.stats, 'longToss') !== undefined,
    };
}

/**
 * How many tiles `def` flies. Long Toss lengthens a straight throw only: a
 * lob (the Gravelerock family) picks where it lands, as in Explorers of Sky,
 * whose Long Toss sets the range `HandleRegularProjectileThrow` reads.
 */
export function throwRangeOf(def: ItemDef, { longToss = false }: ThrowerFlight = {}): number {
    const range = def.throwable?.range ?? BALANCE.throwRange;
    return longToss && !def.throwable?.arc ? Math.max(range, BALANCE.exclusiveItems.longTossRange) : range;
}

/**
 * The effects a thrown item may apply to the TEAMMATE it hits, on that
 * teammate's own client. Food is deliberately absent (`heal-belly`): an
 * Apple thrown to a friend is CAUGHT and goes in their bag, and eating it
 * is their decision (owner report 2026-09-25) — see `isCatchableThrow`.
 */
export function isSupportiveEffect(kind: string): boolean {
    // Never a `lookalike` (doc 06 §3.12): an Oren Berry looks like help and
    // hurts, so a teammate's client is never handed one to apply as help.
    return kind === 'heal-hp' || kind === 'cure-status' || kind === 'restore-pp';
}

/**
 * Does a teammate this item hits CATCH it? True for everything a throw does
 * nothing with — no damage, no effect on hit: Apples, Gummis, orbs, TMs,
 * held items. Those are handed over rather than spent (PMD's own rule for
 * an item thrown at an ally), where they used to bounce off a teammate and
 * vanish. Ammunition, and the berries and seeds that go off on whoever they
 * hit, keep their hit semantics.
 */
export function isCatchableThrow(def: ItemDef): boolean {
    return !def.throwable?.damage && !def.throwable?.applyEffectOnHit;
}

/**
 * Is a throw of `def` any use to a teammate it reaches: caught, or a help on
 * the hit? EoS asks the same before a throw passes a teammate
 * (`TestItemAiFlag`, its "throw at an ally" flag).
 */
function helpsTeammate(def: ItemDef): boolean {
    return isCatchableThrow(def) || (!def.throwable?.damage && isSupportiveEffect(def.effect.kind));
}

/** Shared by the owner and peer visuals; no RNG draws or entity mutations. */
export function itemThrowPath(
    def: ItemDef,
    from: GridPosition,
    direction: Direction8,
    throwerId: string,
    context: ThrowContext,
    pierce = def.throwable?.pierce ?? false,
    flight: ThrowerFlight = {},
): {
    path: GridPosition[];
    targets: DungeonEntity[];
    landing: GridPosition;
    /** The calm shopkeeper stopped it: nothing hits him, so he is no target and the item lands at his feet. */
    stoppedByShopkeeper: boolean;
} {
    const range = throwRangeOf(def, flight);
    // Ammunition picks its target within the item's own range, so a Long Toss
    // never turns it towards a foe across the floor.
    const aimRange = throwRangeOf(def);
    const arc = def.throwable?.arc ?? false;
    // A lob (the Gravelerock family) goes over a teammate as it goes over a
    // wall, as in Explorers of Sky, whose `HandleCurvedProjectileThrow` looks
    // at the landing tile alone. Gap Prober is for straight throws, which a
    // teammate in the way does stop.
    const passesTeam = arc || flight.gapProber === true || (flight.sparesTeam === true && !helpsTeammate(def));
    // Peer directions arrive as strings; preserve the replay fallback.
    const facing = DIRECTION_OFFSETS[direction] ?? DIRECTION_OFFSETS.down;
    let aim = facing;
    if (isThrowOnlyItem(def)) {
        const candidates = (context.getAllEnemies?.() ?? []).filter(enemy => {
            if (enemy.id === throwerId || enemy.isPlayer || enemy.isAlly ||
                enemy.isRemotePeer || enemy.isPassive || enemy.stats.hp <= 0) return false;
            const dx = enemy.position.x - from.x;
            const dy = enemy.position.y - from.y;
            const forward = dx * facing.x + dy * facing.y;
            const sideways = Math.abs(dx * facing.y - dy * facing.x);
            return forward > 0 && sideways <= forward * BALANCE.throwAimConeSlope &&
                chebyshev(from, enemy.position) <= aimRange;
        }).sort((a, b) => chebyshev(from, a.position) - chebyshev(from, b.position) ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        for (const enemy of candidates) {
            const distance = chebyshev(from, enemy.position);
            const delta = {
                x: (enemy.position.x - from.x) / distance,
                y: (enemy.position.y - from.y) / distance,
            };
            // Straight ammunition cannot lock through a wall. A lob can.
            if (!arc && Array.from({ length: distance }, (_, i) => tileAt(delta, i + 1))
                .some(pos => !context.isWalkable(pos))) continue;
            aim = delta;
            break;
        }
    }

    const path: GridPosition[] = [{ ...from }];
    const targets: DungeonEntity[] = [];
    let stoppedByShopkeeper = false;
    for (let step = 1; step <= range; step++) {
        const pos = tileAt(aim, step);
        // A thrown ITEM is not its thrower: it stops at the first wall
        // whoever throws it, a Ghost inside the rock included (EoS drops an
        // item that hits a wall, pmdsky-debug's overlay29). So it never
        // reaches a body inside a wall. A move does when its user could
        // stand there (`reachFor`); an item has no traversal to lend it.
        if (!context.isWalkable(pos)) {
            if (!arc) break;
            continue;
        }
        path.push(pos);
        const target = context.getEntityAt(pos);
        if (!target || target.id === throwerId) continue;
        if (passesTeam && (target.isAlly || target.isPlayer)) continue;
        if (isCalmShopkeeper(target)) {
            stoppedByShopkeeper = !pierce;
        } else {
            targets.push(target);
        }
        if (!pierce) break;
    }
    return { path, targets, landing: path[path.length - 1], stoppedByShopkeeper };

    function tileAt(delta: GridPosition, step: number): GridPosition {
        return { x: from.x + Math.round(delta.x * step), y: from.y + Math.round(delta.y * step) };
    }
}

/** Find the actual resting tile before animating, including occupied-tile backtracking. */
export function thrownItemRest(
    path: readonly GridPosition[],
    occupied: (pos: GridPosition) => boolean,
): GridPosition | undefined {
    return [...path].reverse().find(pos => !occupied(pos));
}
