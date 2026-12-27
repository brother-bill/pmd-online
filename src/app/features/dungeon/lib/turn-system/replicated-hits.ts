import type { ReplicatedHit } from '../../../multiplayer/lib/protocol';
import type { CombatResult } from './combat-resolver';
import type { DungeonEntity } from './entity-types';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { STATUS_META } from './status-engine';

/**
 * Where each target's log lines end (doc 55 §4.2, `ReplicatedHit.logTo`):
 * the length of the strike's log as the resolver's `endTargetHit` closed
 * that target, keyed by its result. Lines logged after a target's end and
 * before the next one's belong to the next; past the last, they are the
 * strike's tail.
 */
export type HitLogEnds = ReadonlyMap<CombatResult, number>;

/** How a hit's target is named on the wire, from this client's grid. */
export interface ReplicatedHitLookup {
    /** The local entity a result's `targetId` names, if it is still on the grid. */
    entityById(id: string): DungeonEntity | undefined;
    /** This client's own peer id, for a hit that landed on its leader. */
    localPeerId?: string;
}

/**
 * Serialize resolved combat outcomes for the wire (doc 10 §2). Target
 * identity crosses clients as a peer id (player-side) or an enemy id; entity
 * ids for remote mirrors are `peer-<peerId>` local conventions, so this maps
 * through the entity flags instead.
 *
 * `withOutcome` adds each hit's `hpAfter` and `fainted` (doc 55 §4.2): a
 * host-resolved strike carries the target's HP once it landed, read when
 * this is called, so call it right after the swing it describes. It also
 * marks the hits that helped (`markSupport`), which only an actor's own
 * action carries.
 *
 * `logEnds` adds each hit's `logTo`, from where its target's lines ended
 * (`HitLogEnds`): observers print each hit's own lines when that hit lands.
 * A result the hook never closed (Struggle, a move the resolver branches by
 * name) carries none, and its lines go with the next hit that has one.
 */
export function replicatedHitsFromResults(
    results: CombatResult[],
    lookup: ReplicatedHitLookup,
    withOutcome = false,
    logEnds?: HitLogEnds,
): ReplicatedHit[] {
    const hits: ReplicatedHit[] = [];
    for (const result of results) {
        if (!result.targetId) continue; // whiff into empty air
        const target = lookup.entityById(result.targetId);
        // Struggle removes a KO'd target before returning its result, so
        // its stable escort id is the only remaining way to serialize it.
        if (!target && !result.targetId.startsWith('escort-')) continue;
        const hit: ReplicatedHit = {
            miss: !result.hit,
            damage: result.damage,
            crit: result.isCritical === true,
            eff: result.typeEffectiveness,
            status: result.statusApplied?.length ? result.statusApplied : undefined,
            boosts:
                result.boostDeltas && Object.keys(result.boostDeltas).length > 0
                    ? result.boostDeltas
                    : undefined,
            heal: result.healed && result.healed > 0 ? result.healed : undefined,
        };
        // A team cure (Heal Bell, Healing Wish): gone on every copy.
        if (result.cured?.length) hit.cured = [...result.cured];
        // A spent shield or a spat catch (#6486, part 19): on every copy.
        if (result.abilityForme) hit.formeAfter = result.abilityForme;
        // A teammate's bag item sends it away (doc 88 §8 EX-6c): its owner warps it.
        if (result.warpedBy && target?.isRemotePeer) hit.warp = true;
        // A player's bag item changed its type (doc 88 §8 EX-6g): on every copy.
        if (result.typeShift && (target?.isRemotePeer || target?.isPlayer)) hit.typeShift = result.typeShift;
        // What only a player's own game keeps (Lunar Veil's Stockpile, Grudge).
        if (target?.isRemotePeer || target?.isPlayer) {
            if (result.stockpile !== undefined) hit.stockpile = result.stockpile;
            if (result.grudge) hit.grudge = true;
        }
        if (!target) {
            hit.targetEscortId = result.targetId;
        } else if (target.isRemotePeer) {
            hit.targetPeerId = (target as { peerId?: string }).peerId;
        } else if (target.isPlayer) {
            hit.targetPeerId = lookup.localPeerId;
        } else if (!target.isAlly) {
            hit.targetEnemyId = target.id;
        } else if (target.id.startsWith('escort-')) {
            hit.targetEscortId = target.id;
        } else {
            continue; // roster allies are local-only; shared escorts use their explicit target above
        }
        if (withOutcome) {
            if (target) hit.hpAfter = Math.max(0, target.stats.hp);
            if (result.targetDefeated) hit.fainted = true;
            markSupport(hit);
        }
        const logTo = logEnds?.get(result);
        if (logTo !== undefined) hit.logTo = logTo;
        if (hit.targetPeerId || hit.targetEnemyId || hit.targetEscortId) hits.push(hit);
    }
    return hits;
}

/** Does this hit change its target at all? A move with no effect on it is nothing to report. */
export function hitDoesAnything(hit: ReplicatedHit): boolean {
    return (
        hit.damage > 0 ||
        (hit.heal ?? 0) > 0 ||
        (hit.status?.length ?? 0) > 0 ||
        (hit.cured?.length ?? 0) > 0 ||
        Object.keys(hit.boosts ?? {}).length > 0 ||
        hit.formeAfter !== undefined ||
        hit.typeShift !== undefined ||
        hit.stockpile !== undefined ||
        hit.grudge === true ||
        hit.warp === true
    );
}

/** A status that is done TO its holder; an unknown name is neither. */
function isAffliction(status: string): boolean {
    const meta = Object.hasOwn(STATUS_META, status) ? STATUS_META[status as keyof typeof STATUS_META] : undefined;
    return meta !== undefined && meta.beneficial !== true && meta.ownPrice !== true;
}

/**
 * Did this hit HELP its actor's side (`ReplicatedHit.support`, the
 * supporters' EXP share, owner 2026-12-06)?
 * - On an enemy: it lowered a stat or laid an affliction, whatever damage
 *   came with it (a debuff).
 * - On a player: it healed, cured, raised a stat or laid a beneficial
 *   state (Reflect, Wish), and did no harm on the way (a buff). Friendly
 *   fire, or a Swagger that raises Attack and confuses, is not support.
 * A miss helped nobody, and an escort is nobody's fight.
 */
export function isSupportHit(hit: ReplicatedHit): boolean {
    if (hit.miss) return false;
    const statuses = hit.status ?? [];
    const stages = Object.values(hit.boosts ?? {});
    const afflicts = statuses.some(isAffliction);
    const lowers = stages.some(delta => delta < 0);
    if (hit.targetEnemyId !== undefined) return afflicts || lowers;
    if (hit.targetPeerId === undefined) return false;
    if (hit.damage > 0 || afflicts || lowers) return false;
    return (
        (hit.heal ?? 0) > 0 ||
        (hit.cured?.length ?? 0) > 0 ||
        stages.some(delta => delta > 0) ||
        statuses.length > 0
    );
}

/** Sets `support` on a hit that helped (`isSupportHit`); returns the hit. */
export function markSupport<T extends ReplicatedHit>(hit: T): T {
    if (isSupportHit(hit)) hit.support = true;
    return hit;
}

/** An event's `log`, split by its hits' `logTo` (`hitLogGroups`). */
export interface HitLogGroups {
    /** Each hit's own lines, in wire order; empty for a hit without `logTo`. */
    perHit: LogLine[][];
    /** The lines past the last hit's end (recoil, a level-up, a KO's aftermath). */
    tail: LogLine[];
}

/**
 * The reading of `ReplicatedHit.logTo` (doc 55 §4.2): a hit's own lines are
 * `log.slice(previous hit's logTo ?? 0, logTo)`, counted across `hits` in
 * wire order (every swing's, one after another), so the lines before the
 * first group go with the first hit. A hit without the field has none of
 * its own: its lines go with the next hit that has one. Null when no hit
 * carries it (an older host), and the log prints as one block.
 *
 * The parse has already refused a `logTo` past the log or below an earlier
 * one; this checks again, for an event the host renders without parsing it.
 */
export function hitLogGroups(hits: readonly ReplicatedHit[], log: readonly LogLine[]): HitLogGroups | null {
    if (!hits.some(hit => hit.logTo !== undefined)) return null;
    let from = 0;
    const perHit = hits.map(hit => {
        if (hit.logTo === undefined || hit.logTo < from) return [];
        const to = Math.min(hit.logTo, log.length);
        const lines = log.slice(from, to);
        from = to;
        return lines;
    });
    return { perHit, tail: log.slice(from) };
}
