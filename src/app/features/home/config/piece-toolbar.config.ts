/**
 * The home editor's piece toolbar (#4474): the verbs offered beside a placed
 * piece, or beside the piece in hand, each with its label and its icon.
 *
 * Labels are i18n keys, resolved by the view with the editor's translator;
 * the ones the action bar already says (`story.home.editor.action.*`) are
 * reused so the two never name one verb two ways. "Move" is the action
 * bar's Lift: it lifts the piece to carry it.
 *
 * Icons are CDN asset keys (`AssetService.getAssetUrl`), one per verb.
 */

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
    /** CDN asset key of the button's icon. */
    iconKey: string;
}

export const PIECE_TOOLBAR_ITEMS: Readonly<Record<PieceToolbarItemId, PieceToolbarItemDef>> = {
    move: { labelKey: 'story.home.editor.action.lift', iconKey: 'icon/Editor_Move.None.png' },
    rotate: { labelKey: 'story.home.editor.action.rotate', iconKey: 'icon/Editor_Rotate.None.png' },
    'put-away': { labelKey: 'story.home.editor.action.put-away', iconKey: 'icon/Editor_Put_Away.None.png' },
    'place-another': { labelKey: 'story.home.editor.action.place-another', iconKey: 'icon/Editor_Place_Another.None.png' },
    undo: { labelKey: 'story.home.editor.action.undo', iconKey: 'icon/Editor_Undo.None.png' },
    close: { labelKey: 'story.home.editor.action.close', iconKey: 'icon/Editor_Close.None.png' },
    place: { labelKey: 'story.home.editor.action.place', iconKey: 'icon/Editor_Place.None.png' },
    free: { labelKey: 'story.home.editor.action.free', iconKey: 'icon/Editor_Free.None.png' },
    'put-back': { labelKey: 'story.home.editor.action.put-back', iconKey: 'icon/Editor_Put_Back.None.png' },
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
