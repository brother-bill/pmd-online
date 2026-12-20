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
