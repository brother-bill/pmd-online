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
 * The dungeon bag row's sprite box, in design px (doc 85 §4, owner question
 * Q2, answered 2026-12-20: "16 px item art, keeping 9 items a page in the
 * dungeon"). A fixed side, not a multiple of the text: it sits under the
 * dungeon rows' 0.625 line box (`UI_FONT_LINE_HEIGHT`), so the Items and
 * Throw rows keep the list pages' 38 px and nine a page at 1920x1080. It
 * replaced #3114's `DUNGEON_BAG_ART_PX`, the same 16. The town Bag passes none and
 * draws the sprite at the text's size (1em), its rows unchanged.
 */
export const BAG_ROW_ART_PX = 16;

/**
 * How big the move box under a move list is (doc 85 §3, owner question Q3).
 * `'compact'` is the recommended default, built until the owner answers:
 * the type chip and category, Power, Accuracy, Range and PP as four labeled
 * values, the rank line and the effect, in the info line's place at one
 * fixed height (`MOVE_BOX_LINES`). `'full'` is the alternative: the whole
 * `app-move-details` panel (Target too, and the long range sentence) in a
 * taller fixed slot. Every move page of the dungeon ground menu and the
 * hub Tab menu reads this one constant through `app-move-box`, so the
 * answer is one edit.
 */
export type MoveBoxSize = 'compact' | 'full';
export const MOVE_BOX_SIZE: MoveBoxSize = 'compact';
