import { describe, expect, it, vi } from 'vitest';
import { releaseCollider } from './collider-swap';

/**
 * The shipped bug: entering a base was a black screen and
 * `TypeError: Cannot read properties of null (reading 'removeCollider')`.
 *
 * `refreshRoomPhysics` destroyed the player collider and left the field
 * pointing at it; `attachPlayerCollider` then destroyed the same dead object.
 * Phaser nulls a collider's `world` inside its own `destroy()`, so the second
 * call dereferenced null.
 */

/** Behaves like Phaser's collider: destroy() nulls its own world. */
function collider() {
    const it = {
        world: { removeCollider: vi.fn() } as { removeCollider: () => void } | null,
        destroy: vi.fn(() => {
            if (!it.world) {
                throw new TypeError("Cannot read properties of null (reading 'removeCollider')");
            }
            it.world.removeCollider();
            it.world = null;
        }),
    };
    return it;
}

describe('releaseCollider', () => {
    it('destroys a live collider once and says so', () => {
        const live = collider();
        expect(releaseCollider(live)).toBe(true);
        expect(live.destroy).toHaveBeenCalledTimes(1);
        expect(live.world).toBeNull();
    });

    it('refuses one that something else already destroyed', () => {
        // The shipped crash, exactly: a second release on the same object.
        const dead = collider();
        dead.destroy();
        dead.destroy.mockClear();

        expect(() => releaseCollider(dead)).not.toThrow();
        expect(releaseCollider(dead)).toBe(false);
        expect(dead.destroy).not.toHaveBeenCalled();
    });

    it('is safe on nothing at all', () => {
        expect(releaseCollider(undefined)).toBe(false);
        expect(releaseCollider(null)).toBe(false);
    });

    it('is safe after the world was torn down under it', () => {
        // Scene shutdown nulls the world without going through destroy().
        const orphan = collider();
        orphan.world = null;
        expect(releaseCollider(orphan)).toBe(false);
        expect(orphan.destroy).not.toHaveBeenCalled();
    });
});
