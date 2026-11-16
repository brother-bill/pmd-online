/**
 * The kitchen's RNG lives IN the state (doc 45 §3.1.1).
 *
 * `rng.ts`'s `gameplayRng` is process-global and `withSeededRng` only
 * borrows it for one synchronous call — neither survives a snapshot or a
 * host migration mid-service. So `KitchenState.rng` carries the raw 32-bit
 * mulberry32 state, and this returns a draw function bound to it that
 * advances it in place. Hand it to `chance/randInt/pick` as their explicit
 * `rng` argument: each is still exactly one draw, a snapshot carries the
 * stream, a new host continues it exactly, and the global stream — which a
 * parked dungeon run may be sitting on — is never touched.
 *
 * The same generator as `rng.ts`'s private `mulberry32`, step for step;
 * `kitchen-rng.spec.ts` proves the two streams are identical.
 */
export function kitchenRng(holder: { rng: number }): () => number {
    return () => {
        const a = (holder.rng + 0x6d2b79f5) | 0;
        holder.rng = a;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
