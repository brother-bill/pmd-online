import type { Direction8 } from '../../types/grid';

/** Where a worn piece goes; one piece per slot. */
export type AccessorySlot = 'hat' | 'face' | 'neck';

/**
 * Does the placement audit's per-body fit (`CosmeticBodyFit`) apply to a
 * slot's piece in this facing?
 *
 * - **A hat: always.** The default seat is one offset for every body, and
 *   turned away on a diagonal it left the hat in the air beside the head
 *   (the Crown on a Charmander; 2026-12-21).
 * - **Glasses: straight on, straight away, left and right**, NOT on the four
 *   diagonals. Owner review, 2026-12-03 (Dev tools > Cosmetics preview),
 *   after the measured seats (#2148) and the eyewear lens cuts (#2180): "the
 *   side profiles look better for the sunglasses, but diagonal for all
 *   cosmetics seems worse". There a pair keeps its slot's default seat
 *   (`DEFAULT_SLOT_SEATS`), shows both lenses as authored, and is hidden
 *   turned away. That review turned the hats' diagonals off as well; only
 *   theirs are back.
 * - A neck piece has no measured seat (`FIT_SLOTS`): it hangs from the body
 *   dot in every facing.
 *
 * This is the ONE switch. The audit (`pnpm run audit:cosmetics`) measures
 * every facing and the generated table carries them all; the quarter cut
 * (`eyewear-lenses.ts`) is kept for the same reason.
 */
export function usesBodyFit(direction: Direction8, slot: AccessorySlot): boolean {
    return slot === 'hat' || direction === 'down' || direction === 'up' || direction === 'left' || direction === 'right';
}
