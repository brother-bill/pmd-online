/**
 * The web's evaluator (doc 21 §2, milestone M-B): which regions you have
 * arrived at, which lateral routes are open, and which dungeons that leaves
 * unlocked — as ONE pure function over a `GateSnapshot`.
 *
 * Pure and dependency-free on purpose, exactly like `gate.ts`: no Angular,
 * no services, no IO. That is doc 21 §6's OFF-1 ("no progression gate may
 * depend on a server answer") expressed as a module boundary rather than a
 * promise — there is nothing in scope here that could reach the network.
 * `offline-gates.spec.ts` holds the line.
 */

import { evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import type { Gate, GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { REGIONS, THREADS, allPlacements } from '../../../../shared/config/regions/regions.config';

/** What the web evaluates to. All three sets are ids. */
export interface UnlockState {
    /** Regions arrived at (doc 21 §2.2). */
    regions: ReadonlySet<string>;
    /** Lateral routes whose gate passes (doc 21 §2.3). */
    threads: ReadonlySet<string>;
    /** Dungeons the player may enter. */
    dungeons: ReadonlySet<string>;
}

/**
 * State carried over from the save: ids that are open because they were
 * ALREADY open, whatever the gates now say.
 *
 * This is doc 21 §3.5's hard rule — "no existing player is ever re-locked
 * out of a dungeon they could already enter" — and it is why the union is
 * seeded rather than recomputed from scratch. A player mid-game keeps their
 * whole map; the web governs what opens next.
 */
export interface UnlockSeed {
    regions?: Iterable<string>;
    dungeons?: Iterable<string>;
}

export function emptyUnlockState(): UnlockState {
    return { regions: new Set(), threads: new Set(), dungeons: new Set() };
}

/**
 * Regions arrived at: a least-fixed-point, because a region's `travel` gate
 * may name another region (doc 21 §2.4d's chain of arrivals) and a single
 * pass would then depend on declaration order.
 *
 * Bounded by `REGIONS.length` passes — each pass either adds a region or
 * stops — so a cyclic travel gate (A needs B needs A) terminates with both
 * simply shut rather than spinning. That is the same "a door that stays shut
 * is recoverable" posture `evaluateGate` takes on an unknown kind.
 */
function arrivedRegions(snapshot: GateSnapshot, seeded: ReadonlySet<string>): Set<string> {
    const regions = new Set(seeded);
    for (let pass = 0; pass < REGIONS.length; pass++) {
        let grew = false;
        for (const region of REGIONS) {
            if (regions.has(region.id)) continue;
            if (evaluateGate(region.travel, { ...snapshot, regions })) {
                regions.add(region.id);
                grew = true;
            }
        }
        if (!grew) break;
    }
    return regions;
}

/**
 * Evaluate the whole web. `seed` is the save's grandfathered state (§3.5);
 * the result is always a superset of it.
 */
export function evaluateUnlocks(snapshot: GateSnapshot, seed: UnlockSeed = {}): UnlockState {
    // Both sources count. A caller that built the snapshot from the save
    // (ProgressionService) already put the arrivals in `snapshot.regions`
    // and passes the same set as the seed; a caller that only has the seed
    // (a spec, a migration) should not have to say it twice, and dropping
    // `snapshot.regions` here would have been a silent way to re-lock a
    // region — the one thing doc 21 §3.5 forbids.
    const regions = arrivedRegions(snapshot, new Set([...snapshot.regions, ...(seed.regions ?? [])]));
    // One snapshot with the arrivals folded in: every dungeon and thread
    // gate below sees the same regions, so `{ kind: 'region' }` means the
    // same thing everywhere in one evaluation.
    const withRegions: GateSnapshot = { ...snapshot, regions };

    const threads = new Set<string>();
    for (const thread of THREADS) {
        if (evaluateGate(thread.gate, withRegions)) threads.add(thread.id);
    }

    const dungeons = new Set(seed.dungeons ?? []);
    for (const [dungeonId, placement] of allPlacements()) {
        if (evaluateGate(placement.gate, withRegions)) dungeons.add(dungeonId);
    }

    return { regions, threads, dungeons };
}

// ─── Why a door is shut ───

/**
 * The first unmet clause of a gate, as data rather than a sentence: the UI
 * turns it into an i18n string and nothing here knows about a locale.
 *
 * `alternatives` is how many `any` branches the reason was picked from, so
 * the UI can say "…, or another way" instead of implying the named clause is
 * the only road. That distinction matters under doc 21 §4.1: every gate here
 * has a slow path, and a reason that hid it would read as a chore-lock.
 */
export interface LockReason {
    kind: Gate['kind'];
    beat?: string;
    dungeonId?: string;
    times?: number;
    regionId?: string;
    keyId?: string;
    tokenId?: string;
    count?: number;
    tier?: number;
    choiceId?: string;
    is?: string;
    alternatives?: number;
}

/**
 * Why `gate` is shut, or null if it is open.
 *
 * `all` reports its first failing child — the nearest thing to do. `any`
 * reports its FIRST child and marks the alternatives, rather than trying to
 * rank them: the branches of an `any` are deliberately different kinds of
 * effort (a story road, a rank, a token chain) and there is no ordering
 * between them that is true for every player. Declaration order is the
 * author's recommendation, which is the only ranking this table carries.
 */
export function lockReason(gate: Gate, snapshot: GateSnapshot): LockReason | null {
    if (evaluateGate(gate, snapshot)) return null;
    switch (gate.kind) {
        case 'beat':
            return { kind: 'beat', beat: gate.beat };
        case 'cleared':
            return { kind: 'cleared', dungeonId: gate.dungeonId, times: gate.times ?? 1 };
        case 'region':
            return { kind: 'region', regionId: gate.regionId };
        case 'key':
            return { kind: 'key', keyId: gate.keyId };
        case 'token':
            return { kind: 'token', tokenId: gate.tokenId, count: gate.count };
        case 'rank':
            return { kind: 'rank', tier: gate.tier };
        case 'choice':
            return { kind: 'choice', choiceId: gate.choiceId, is: gate.is };
        case 'all': {
            for (const child of gate.of) {
                const reason = lockReason(child, snapshot);
                if (reason) return reason;
            }
            // Unreachable: an `all` whose children all pass, passes.
            return { kind: 'all' };
        }
        case 'any': {
            if (gate.of.length === 0) return { kind: 'any', alternatives: 0 };
            const first = lockReason(gate.of[0], snapshot) ?? { kind: 'any' as const };
            return { ...first, alternatives: gate.of.length };
        }
        default:
            // A kind this build does not know (config newer than the client).
            // `evaluateGate` already warned once and returned false.
            return { kind: (gate as { kind: Gate['kind'] }).kind };
    }
}
