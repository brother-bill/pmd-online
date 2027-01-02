/**
 * The HUD pieces a player can size and place, per device, in
 * `UiSettingsService`: the dungeon's move bar (owner, 2026-12-31), and the
 * pieces of doc 116. One map by piece id, as `panel-prefs.ts` keeps the
 * floating panels, so another piece joins by its id. Only what the player
 * chose is stored; absent means the piece's own size in its usual place.
 *
 * The log is not here: it keeps its own layout (`chat-layout-prefs.ts`).
 */
import { PANEL_LAYOUT_MAX_EM } from '../../../shared/lib/floating-panel/panel-layout';
import { isRecord } from '../../../shared/lib/util/is-record';

export const HUD_PIECES = ['move-bar', 'vitals', 'minimap', 'party', 'requests', 'floor', 'toolbar'] as const;
export type HudPieceId = (typeof HUD_PIECES)[number];

/**
 * The HUD's `em` in design px (`design-em()` in `_chat-chrome.scss`): the
 * floating panels' unit, which follows the window and the HUD size.
 */
export const HUD_EM_DESIGN_PX = 36;

/**
 * Where a piece stands: the side it is nearest to on each axis, and how far
 * from it in the HUD's `em`, so a piece at the right edge stays there in a
 * wider window. `middle` is the center line itself, and its `dxEm` is 0. There
 * is no middle up and down: a piece that folds would move off it.
 */
export interface HudPlace {
    readonly x: 'left' | 'middle' | 'right';
    readonly dxEm: number;
    readonly y: 'top' | 'bottom';
    readonly dyEm: number;
}

export interface HudPiecePrefs {
    /** How wide the player made it, in the HUD's `em`. The piece holds it to its own least and most when drawn. */
    readonly widthEm?: number;
    /** How tall, by the same rule. */
    readonly heightEm?: number;
    readonly place?: HudPlace;
    /** The player hid it. Of the moves bar that is its moves: the quick items, Bag and Menu always stay. */
    readonly hidden?: true;
}
export type HudPiecePrefsMap = Readonly<Partial<Record<HudPieceId, HudPiecePrefs>>>;

/**
 * The pieces whose `hidden` is kept here. The map's is M's own size (`dungeonHud.minimap`)
 * and the log's is Settings' chat choice (`chatUi`), so neither has a second
 * one (`UiSettingsService.hudHidden`). HP and Belly are never hidden: their
 * numbers are nowhere else (doc 116 §10).
 */
const HIDDEN_HERE: readonly HudPieceId[] = ['party', 'requests', 'floor', 'toolbar', 'move-bar'];

/**
 * Text over the normal size has an arrangement of its own, empty at first
 * (doc 116 §5): the pieces grow with the text until the other one no longer
 * fits. Two things are one for both (`sharedHudPrefs`), kept with the normal one.
 */
export type HudArrangementId = 'normal' | 'large';

/** What holds at every text size: the moves bar's width, as it was before there were two arrangements, and what is hidden. */
export function sharedHudPrefs(id: HudPieceId, { widthEm, hidden }: HudPiecePrefs = {}): HudPiecePrefs {
    return { ...(id === 'move-bar' && widthEm !== undefined ? { widthEm } : {}), ...(hidden ? { hidden } : {}) };
}

const inEm = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= PANEL_LAYOUT_MAX_EM;

function parsePlace(raw: unknown): HudPlace | undefined {
    if (!isRecord(raw)) return undefined;
    const { x, y, dxEm, dyEm } = raw;
    if ((x !== 'left' && x !== 'middle' && x !== 'right') || (y !== 'top' && y !== 'bottom')) return undefined;
    if (!inEm(dxEm) || !inEm(dyEm)) return undefined;
    return { x, dxEm: x === 'middle' ? 0 : dxEm, y, dyEm };
}

/** Read them back: an unknown piece, and a size or a place that cannot be one, are dropped. */
export function parseHudPiecePrefs(raw: unknown): HudPiecePrefsMap {
    if (!isRecord(raw)) return {};
    const out: Partial<Record<HudPieceId, HudPiecePrefs>> = {};
    for (const id of HUD_PIECES) {
        const row = raw[id];
        if (!isRecord(row)) continue;
        const { widthEm, heightEm } = row;
        const place = parsePlace(row['place']);
        const prefs: HudPiecePrefs = {
            ...(inEm(widthEm) && widthEm > 0 ? { widthEm } : {}),
            ...(inEm(heightEm) && heightEm > 0 ? { heightEm } : {}),
            ...(place ? { place } : {}),
            ...(row['hidden'] === true && HIDDEN_HERE.includes(id) ? { hidden: true as const } : {}),
        };
        if (Object.keys(prefs).length > 0) out[id] = prefs;
    }
    return out;
}

/**
 * The pieces have a key of their own beside the settings blob. A tab opened
 * before an update writes that whole blob from what its build knows, so a
 * place kept only there is lost the next time such a tab saves any setting
 * (doc 116 §8, trap 6). The blob keeps its `hudPieces`, which older builds
 * read the bar's width from.
 */
const STORAGE_KEYS: Readonly<Record<HudArrangementId, string>> = { normal: 'pmd:hud-pieces', large: 'pmd:hud-pieces-large' };

function readStored(which: HudArrangementId): Record<string, unknown> | undefined {
    try {
        const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS[which]) ?? 'null');
        return isRecord(raw) ? raw : undefined;
    } catch {
        return undefined;
    }
}

/** What is stored, or for normal text the settings blob's copy from before the pieces had a key. */
export function loadHudPieces(which: HudArrangementId, blobCopy?: unknown): HudPiecePrefsMap {
    return parseHudPiecePrefs(readStored(which) ?? blobCopy);
}

/**
 * Store one piece's row out of `pieces`. The other rows stay as they are
 * stored, so a tab that has not seen another tab's change keeps it. A reset
 * leaves an empty map, never no key: the blob's copy must not come back.
 */
export function storeHudPiece(which: HudArrangementId, id: HudPieceId, pieces: HudPiecePrefsMap): void {
    try {
        const { [id]: _old, ...others } = readStored(which) ?? pieces;
        localStorage.setItem(STORAGE_KEYS[which], JSON.stringify({ ...others, ...(pieces[id] ? { [id]: pieces[id] } : {}) }));
    } catch {
        /* storage full/blocked: session-only, as the settings */
    }
}
