/**
 * The home editor's piece toolbar (#4474): the verbs offered beside a placed
 * piece, or beside the piece in hand, each with its label and its icon.
 *
 * Labels are i18n keys, resolved by the view with the editor's translator;
 * the ones the action bar already says (`story.home.editor.action.*`) are
 * reused so the two never name one verb two ways. "Move" is the action
 * bar's Lift: it lifts the piece to carry it.
 *
 * Icons are ngx-ui's `lib-icon` names (Material Symbols Rounded, the
 * sprite the camera strip's zoom and recentre buttons draw from), one per
 * verb. Never CDN art: the `icon/Editor_*.png` keys this used to name were
 * never uploaded, so every button fell back to its words (owner,
 * 2026-11-20: "large text buttons"). A missing glyph is added to ngx-ui's
 * `icon-names.json`, never drawn locally.
 */
import type { LibIconName } from '@singularity/ngx-ui';

/** Every verb the toolbar can offer, in no particular order. */
export type PieceToolbarItemId =
    | 'move'
    | 'rotate'
    | 'put-away'
    | 'place-another'
    | 'undo'
    | 'close'
    | 'place'
    | 'free'
    | 'put-back';

/** Over a placed piece with empty hands, or carrying a piece. */
export type PieceToolbarMode = 'selected' | 'carrying';

export interface PieceToolbarItemDef {
    /** i18n key of the button's words. */
    labelKey: string;
    /** The button's icon (`lib-icon`). */
    icon: LibIconName;
}

export const PIECE_TOOLBAR_ITEMS: Readonly<Record<PieceToolbarItemId, PieceToolbarItemDef>> = {
    // Four-way arrows: pick it up to carry it somewhere else.
    move: { labelKey: 'story.home.editor.action.lift', icon: 'open_with' },
    rotate: { labelKey: 'story.home.editor.action.rotate', icon: 'rotate_right' },
    // The storage box: back to the storeroom.
    'put-away': { labelKey: 'story.home.editor.action.put-away', icon: 'inventory_2' },
    // A stack with a plus: one more of the same.
    'place-another': { labelKey: 'story.home.editor.action.place-another', icon: 'library_add' },
    undo: { labelKey: 'story.home.editor.action.undo', icon: 'undo' },
    close: { labelKey: 'story.home.editor.action.close', icon: 'close' },
    // A box set down on a surface.
    place: { labelKey: 'story.home.editor.action.place', icon: 'place_item' },
    // Off the grid (a toggle, aria-pressed).
    free: { labelKey: 'story.home.editor.action.free', icon: 'grid_off' },
    // Back where it came from.
    'put-back': { labelKey: 'story.home.editor.action.put-back', icon: 'restore' },
};

/**
 * Each mode's verbs, in the order the bar shows them. Which of them are
 * actually offered (Place another, Put away while carrying) and which are
 * disabled (Undo) is the service's call, read from the editor's state.
 */
export const PIECE_TOOLBAR_ORDER: Readonly<Record<PieceToolbarMode, readonly PieceToolbarItemId[]>> = {
    selected: ['move', 'rotate', 'put-away', 'place-another', 'undo', 'close'],
    carrying: ['place', 'rotate', 'free', 'put-back', 'put-away'],
};

/** The bar's accessible name per mode: "Actions for {{item}}", "Placing {{item}}". */
export const PIECE_TOOLBAR_NAME_KEYS: Readonly<Record<PieceToolbarMode, string>> = {
    selected: 'story.home.editor.toolbar.selected',
    carrying: 'story.home.editor.toolbar.carrying',
};
