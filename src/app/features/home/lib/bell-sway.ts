import { BALANCE } from '../../../shared/config/balance.config';

/**
 * A rung bell piece's rock (the `ring` verb, the Chimecho Bell Stand) — a
 * PURE module; the scene tweens a sprite's angle by it.
 *
 * A decaying sine about the piece's base (its sprite's origin is its feet):
 * struck, it leans `degrees` one way, swings back past rest and settles over
 * `ms` (`BALANCE.homeBellRing`). Reduced Motion never starts it.
 */

/** The angle, degrees, `elapsedMs` after the ring; 0 before it and once it has settled. */
export function bellSwayAngle(elapsedMs: number): number {
    const { ms, cycles, degrees } = BALANCE.homeBellRing;
    if (!(elapsedMs > 0) || elapsedMs >= ms) return 0;
    const into = elapsedMs / ms;
    return degrees * (1 - into) * Math.sin(into * cycles * Math.PI * 2);
}

/** How long the rock lasts, ms. */
export function bellSwayMs(): number {
    return BALANCE.homeBellRing.ms;
}
