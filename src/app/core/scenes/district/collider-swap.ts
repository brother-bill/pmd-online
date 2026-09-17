/**
 * Letting go of a physics collider without taking the scene down with it.
 *
 * Phaser's `Collider.destroy()` calls `this.world.removeCollider(this)` and
 * then nulls its own `world`. Destroy the same collider twice — or destroy one
 * after the physics world has been torn down — and that second call
 * dereferences null:
 *
 *     TypeError: Cannot read properties of null (reading 'removeCollider')
 *
 * Which is exactly what entering a base did after the room-scene rewrite:
 * `refreshRoomPhysics` destroyed the collider and left the field pointing at
 * the corpse, `attachPlayerCollider` destroyed it again, and the player got a
 * black screen. Both call sites are fixed, but the guard lives here because the
 * hazard belongs to the object rather than to either caller — the next scene to
 * rebuild its physics should not have to know this.
 */

/** The part of a Phaser collider this needs, so a test needs nothing else. */
export interface ReleasableCollider {
    /** Nulled by Phaser's own `destroy()`. Absent means already released. */
    world?: unknown;
    destroy(): void;
}

/**
 * Destroy a collider if it still belongs to a world, and report whether it did.
 *
 * Safe on `undefined`, safe twice, safe after a world teardown.
 */
export function releaseCollider(collider: ReleasableCollider | undefined | null): boolean {
    if (!collider?.world) return false;
    collider.destroy();
    return true;
}
