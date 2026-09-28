/**
 * Gameplay RNG stream (design doc 10 §2 "determinism first").
 *
 * All combat/AI/spawn/status rolls route through gameplayRng() so a floor
 * seed reproduces the entire simulation — the prerequisite for shared-seed
 * multiplayer, same-seed rescue runs (doc 05 §4), and combat golden tests
 * (doc 11). Unseeded (single-player free roam) it falls back to
 * Math.random, so nothing changes until a seed is set.
 */

function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

let current: () => number = () => Math.random();

/** Roll [0, 1) from the active gameplay stream. */
export function gameplayRng(): number {
    return current();
}

/** Seed the stream for a floor (call on every floor build in seeded runs). */
export function seedGameplayRng(seed: number): void {
    current = mulberry32(seed | 0);
}

/** Back to non-deterministic Math.random (free-roam debug). */
export function resetGameplayRng(): void {
    current = () => Math.random();
}

/** Inject an arbitrary stream (tests, future MP event replay). */
export function setGameplayRng(fn: () => number): void {
    current = fn;
}

/**
 * Run `fn` on a private stream seeded from `seed`, then put the previous
 * stream back — even if `fn` throws.
 *
 * This is how the Play Yard (doc 26 §1) gets seeded, reproducible draws
 * without owning the global stream: a table deal must be identical on every
 * peer, but the hub may be sitting on a parked run's stream, and permanently
 * re-seeding it from a board game would shift a dungeon's whole sequence.
 */
export function withSeededRng<T>(seed: number, fn: () => T): T {
    const previous = current;
    current = mulberry32(seed | 0);
    try {
        return fn();
    } finally {
        current = previous;
    }
}

/** Derive a floor seed from a run seed (stable, string-hash based). */
export function floorSeedFrom(runSeed: number, floor: number): number {
    let h = 2166136261 ^ runSeed;
    h = Math.imul(h ^ floor, 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
    return h | 0;
}

// ─── Roll helpers ───────────────────────────────────────────────────────
// Each consumes EXACTLY one draw from the stream, so replacing an inline
// roll with a helper never shifts the deterministic sequence.

/** True with probability p (one draw). */
export function chance(p: number, rng: () => number = gameplayRng): boolean {
    return rng() < p;
}

/** Uniform integer in [0, n) (one draw). */
export function randInt(n: number, rng: () => number = gameplayRng): number {
    return Math.floor(rng() * n);
}

/** Uniform element of arr (one draw). */
export function pick<T>(arr: readonly T[], rng: () => number = gameplayRng): T {
    return arr[randInt(arr.length, rng)];
}

/**
 * Weighted roulette: index `i` with probability weights[i] / total (one
 * draw). The roll walks down the weights and stops at the first index that
 * takes it to `<= 0`, so a roll landing exactly on a boundary belongs to the
 * LOWER entry, and an all-zero list always answers 0. Only a roll the walk
 * never absorbs (float residue, a NaN weight) reaches the last-index
 * fallback. Callers compute their own weights (clamping, defaults) — this
 * only rolls; an empty list answers -1.
 */
export function weightedIndex(
    weights: readonly number[],
    rng: () => number = gameplayRng,
): number {
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * total;
    for (let i = 0; i < weights.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return i;
    }
    return weights.length - 1;
}
