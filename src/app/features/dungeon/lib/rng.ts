import { mulberry32 } from '@singularity/pmd-contracts';

/**
 * Gameplay RNG stream (design doc 10 §2 "determinism first").
 *
 * All combat/AI/spawn/status rolls route through gameplayRng() so a floor
 * seed reproduces the entire simulation — the prerequisite for shared-seed
 * multiplayer, same-seed rescue runs (doc 05 §4), and combat golden tests
 * (doc 11). Unseeded (single-player free roam) it falls back to
 * Math.random, so nothing changes until a seed is set.
 */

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

/**
 * Run `body` on a CALLER-OWNED stream, then put the previous stream back —
 * even if `body` throws.
 *
 * `withSeededRng` mints a fresh stream for one call; this one borrows a
 * stream that outlives the call, so a simulation can own its own sequence
 * across many synchronous steps (the Colosseum's `ColosseumSim.step`, doc 64
 * §3.2) while a live floor keeps its own between them. Synchronous only:
 * an `await` inside `body` would let another caller's draws land on this
 * stream.
 */
export function withGameplayRng<T>(stream: () => number, body: () => T): T {
    const previous = current;
    current = stream;
    try {
        return body();
    } finally {
        current = previous;
    }
}

/**
 * Mix a 32-bit seed with a small integer into a stable sub-seed (FNV-style
 * steps). THE sub-seed idiom: a floor of a run, a round of a match.
 */
export function mixSeed(seed: number, n: number): number {
    let h = 2166136261 ^ seed;
    h = Math.imul(h ^ n, 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
    return h | 0;
}

/** Derive a floor seed from a run seed (stable, string-hash based). */
export function floorSeedFrom(runSeed: number, floor: number): number {
    return mixSeed(runSeed, floor);
}

/**
 * The gameplay stream's seed for a floor whose layout seed is `floorSeed`.
 * The xor keeps the stream from replaying the layout generator's draws.
 * Every floor build (the scene's ordinary, detour and dojo floors, and
 * `floor-fingerprint.ts`'s mirror of them) seeds through this one function,
 * so the test mirror cannot drift from the scene.
 */
export function gameplaySeedForFloor(floorSeed: number): number {
    return floorSeed ^ 0x9e3779b9;
}

/**
 * A 32-bit integer finaliser (unsigned result). THE "hash of the floor seed,
 * never a gameplay draw" idiom: a value every client must agree on while
 * building a floor, however many gameplay rolls it has spent so far — a
 * Kecleon stall's shelf, a detour's destination, a chamber's box.
 */
export function hash32(n: number): number {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/** `hash32(seed ^ salt)` as a number in [0, 1) — never the gameplay stream. */
export function unitHash(seed: number, salt: number): number {
    return hash32(seed ^ salt) / 4294967296;
}

/** How `freshSeed` keeps a caller that cannot take 0 away from it. */
export interface FreshSeedOptions {
    /**
     * Omitted: [0, 2^31 - 1). `'shift'`: every roll plus one, [1, 2^31 - 1].
     * `'one'`: only a 0 becomes 1, so 1 is twice as likely as any other.
     */
    nonZero?: 'shift' | 'one';
    /** The source of the roll; `Math.random` unless a test injects one. */
    random?: () => number;
}

/**
 * Mint a fresh, unpredictable seed: a run, a table, a match, a garden plot.
 *
 * `Math.random`, never the gameplay stream, on purpose: the seed is carried
 * to everyone who needs it (a broadcast, a code, a save), so nothing has to
 * reproduce the roll, and a draw from the seeded stream would shift every
 * roll after it.
 */
export function freshSeed(opts: FreshSeedOptions = {}): number {
    const seed = Math.floor((opts.random ?? Math.random)() * 0x7fffffff);
    if (opts.nonZero === 'shift') return seed + 1;
    if (opts.nonZero === 'one') return seed || 1;
    return seed;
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

/**
 * Fisher–Yates, in place, from the last index down: one `randInt(i + 1)`
 * draw per position, so swapping an inline loop of that shape for this
 * never shifts the stream. Returns `arr` for chaining.
 */
export function shuffleInPlace<T>(arr: T[], rng: () => number = gameplayRng): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = randInt(i + 1, rng);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}
