import type { Direction8 } from '../../types/grid';

/**
 * The facings the placement audit's per-body fit applies to: straight on,
 * straight away, left and right. NOT the four diagonals.
 *
 * Owner review, 2026-12-03 (Dev tools > Cosmetics preview), after the
 * per-facing measured seats (#2148) and the eyewear lens cuts (#2180): "the
 * side profiles look better for the sunglasses, but diagonal for all
 * cosmetics seems worse". So the sides keep both, and every cosmetic on a
 * diagonal draws as it did before #2148: on its slot's default seat
 * (`DEFAULT_SLOT_SEATS`, the catalogue's own offset) with no measured seat,
 * no lens cut (a pair shows both lenses as authored), and the catalogue's
 * pre-audit layer and visibility there (a hat behind the head turned away,
 * glasses hidden).
 *
 * This is the ONE switch. The audit (`pnpm run audit:cosmetics`) still
 * measures the diagonals and the generated table still carries them, so
 * nothing needs regenerating if a later review turns them back on; the
 * quarter cut (`eyewear-lenses.ts`) is kept for the same reason.
 */
export function usesBodyFit(direction: Direction8): boolean {
    return direction === 'down' || direction === 'up' || direction === 'left' || direction === 'right';
}
