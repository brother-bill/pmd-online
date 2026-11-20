import type { Direction8 } from '../../types/grid';

/**
 * One animation played once on a staged body, then back to its rest pose
 * (a Keeper scene's `{ anim }`, `keeper-scene.ts`). Shared by every body a
 * scene can direct: a cutscene actor's driver, the leader's and an ally's.
 *
 * The name is checked against the sprite's MANIFEST, not against what has
 * loaded, as `EmoteStage` does: a narrowed load is repaired on demand by
 * `PMDAnimationDriver`, so degrading on "not loaded yet" would downgrade an
 * animation the species really has. A species whose manifest lacks the
 * name plays the fallback, and with neither the body simply stays at rest.
 */
export interface OneShotDriver {
    /** Absent: a body that only walks and stands (nothing is played). */
    playNamed?(animName: string, direction: Direction8): void;
    setIdle(direction: Direction8): void;
    hasAnimationInManifest?(animName: string): boolean;
    /** Length in ms of one play (0: no timing for it). */
    getAnimDurationMs?(animName: string): number;
}

/**
 * Which of `name`, then `fallback`, this body's manifest holds; null for
 * neither. A driver that cannot say (a test double) gets `name`.
 */
export function oneShotName(driver: Pick<OneShotDriver, 'hasAnimationInManifest'>, name: string, fallback?: string): string | null {
    const has = driver.hasAnimationInManifest?.bind(driver);
    if (!has) return name;
    if (has(name)) return name;
    if (fallback && has(fallback)) return fallback;
    return null;
}

/**
 * Play the one-shot, wait one play of it (at most `maxMs`, and `maxMs` when
 * the sprite has no timing for it) and stand back at rest, unless the body
 * has gone meanwhile (`alive`). Resolves with the name played, or null.
 */
export async function playOneShot(
    driver: OneShotDriver,
    request: { name: string; fallback?: string; direction: Direction8; maxMs: number },
    wait: (ms: number) => Promise<void>,
    alive: () => boolean = () => true,
): Promise<string | null> {
    const name = driver.playNamed ? oneShotName(driver, request.name, request.fallback) : null;
    if (!name) return null;
    driver.playNamed?.(name, request.direction);
    const played = driver.getAnimDurationMs?.(name) ?? 0;
    await wait(played > 0 ? Math.min(played, request.maxMs) : request.maxMs);
    if (alive()) driver.setIdle(request.direction);
    return name;
}
