/**
 * How the shared list rows of doc 85 (`app-move-row`, and `app-bag-row`
 * after it) draw a move's type.
 *
 * `MOVE_ROW_TINT` is owner question Q4 (doc 85 §9): should each move row be
 * faintly colored by its type, as the battle cards are? The recommended
 * default, built until the owner answers, is NO: the row shows its type by
 * the 4px edge (`typeTint().accent`) and the type badge only, because four
 * tinted rows under a gold cursor wash read as noise in a list. Setting this
 * to `true` paints each row's body in `typeTint().body`, the card's own
 * tint (`TYPE_TINT_SHARE`), whose text contrast `type-colours.config.spec.ts`
 * already holds. One constant, so the answer is one edit.
 */
export const MOVE_ROW_TINT = false;

/**
 * The bag row's art and height (doc 85 §4), owner question Q2 (doc 85 §9):
 * the item's sprite at 24 px in a 36 px row (the recommended default, built
 * until the owner answers), or 16 px art in today's 26 px row (the
 * alternative). One pair of constants, so the answer is one edit.
 *
 * Both are lengths at the row's 14 px type, the unit the hub Bag already
 * states its 26 px row in: `x var(--ui-font-scale)` in design space (the
 * dungeon ground menu and the hub panel), and real px in the band sheet on
 * a phone held upright, which sets the font scale to the magnification and
 * floors the row at 44 px. Every row on a page is the same height, so the
 * windowed list's `pageSize="auto"` still fits whole rows (doc 29 §6.1).
 */
export const BAG_ROW_ART_PX = 24;

/** The bag row's height, at the row's 14 px type (see `BAG_ROW_ART_PX`). */
export const BAG_ROW_HEIGHT_PX = 36;

/** A length at the row's type, as CSS: `px` x the context's font scale. */
export function rowTypeLength(px: number): string {
    return `calc(${px}px * var(--ui-font-scale, 1))`;
}
